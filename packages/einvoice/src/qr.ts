/**
 * Pure-TypeScript ISO/IEC 18004 QR Code matrix generator (Byte mode, EC Level M, Versions 1–8).
 * Zero external dependencies — supports payloads up to 152 UTF-8 bytes (ideal for verification URLs).
 */

export interface QrCodeMatrix {
  version: number;
  size: number;
  /** Row-major 2D matrix: true = dark module, false = light module (excluding quiet zone). */
  modules: boolean[][];
}

interface VersionSpecM {
  version: number;
  totalDataCodewords: number;
  ecCodewordsPerBlock: number;
  groups: ReadonlyArray<{ blocks: number; dataCodewords: number }>;
  alignmentCenters: readonly number[];
}

/** ISO/IEC 18004 Table 9 (Error Correction Level M) & Annex E alignment coordinates, Versions 1–8. */
const VERSION_SPECS_M: readonly VersionSpecM[] = [
  { version: 1, totalDataCodewords: 16, ecCodewordsPerBlock: 10, groups: [{ blocks: 1, dataCodewords: 16 }], alignmentCenters: [] },
  { version: 2, totalDataCodewords: 28, ecCodewordsPerBlock: 16, groups: [{ blocks: 1, dataCodewords: 28 }], alignmentCenters: [6, 18] },
  { version: 3, totalDataCodewords: 44, ecCodewordsPerBlock: 26, groups: [{ blocks: 1, dataCodewords: 44 }], alignmentCenters: [6, 22] },
  { version: 4, totalDataCodewords: 64, ecCodewordsPerBlock: 18, groups: [{ blocks: 2, dataCodewords: 32 }], alignmentCenters: [6, 26] },
  { version: 5, totalDataCodewords: 86, ecCodewordsPerBlock: 24, groups: [{ blocks: 2, dataCodewords: 43 }], alignmentCenters: [6, 30] },
  { version: 6, totalDataCodewords: 108, ecCodewordsPerBlock: 16, groups: [{ blocks: 4, dataCodewords: 27 }], alignmentCenters: [6, 34] },
  { version: 7, totalDataCodewords: 124, ecCodewordsPerBlock: 18, groups: [{ blocks: 4, dataCodewords: 31 }], alignmentCenters: [6, 22, 38] },
  {
    version: 8,
    totalDataCodewords: 154,
    ecCodewordsPerBlock: 22,
    groups: [
      { blocks: 2, dataCodewords: 38 },
      { blocks: 2, dataCodewords: 39 },
    ],
    alignmentCenters: [6, 24, 42],
  },
];

// GF(256) log/antilog tables with primitive polynomial x^8 + x^4 + x^3 + x^2 + 1 (0x11D)
const GF_EXP = new Uint8Array(512);
const GF_LOG = new Uint8Array(256);
(() => {
  let x = 1;
  for (let i = 0; i < 255; i++) {
    GF_EXP[i] = x;
    GF_LOG[x] = i;
    x <<= 1;
    if (x & 0x100) x ^= 0x11d;
  }
  for (let i = 255; i < 512; i++) {
    GF_EXP[i] = GF_EXP[i - 255];
  }
})();

function gfMul(a: number, b: number): number {
  if (a === 0 || b === 0) return 0;
  return GF_EXP[GF_LOG[a] + GF_LOG[b]];
}

function rsGeneratorPoly(degree: number): Uint8Array {
  let poly = new Uint8Array([1]);
  for (let i = 0; i < degree; i++) {
    const next = new Uint8Array(poly.length + 1);
    const root = GF_EXP[i];
    for (let j = 0; j < poly.length; j++) {
      next[j] ^= poly[j];
      next[j + 1] ^= gfMul(poly[j], root);
    }
    poly = next;
  }
  return poly;
}

function rsRemainder(data: Uint8Array, ecCount: number): Uint8Array {
  const gen = rsGeneratorPoly(ecCount);
  const rem = new Uint8Array(ecCount);
  for (let i = 0; i < data.length; i++) {
    const factor = data[i] ^ rem[0];
    for (let j = 0; j < ecCount - 1; j++) {
      rem[j] = rem[j + 1];
    }
    rem[ecCount - 1] = 0;
    if (factor !== 0) {
      for (let j = 0; j < ecCount; j++) {
        rem[j] ^= gfMul(gen[j + 1], factor);
      }
    }
  }
  return rem;
}

function encodeDataCodewords(bytes: Uint8Array, totalDataCodewords: number): Uint8Array {
  const bits: number[] = [];
  const pushBits = (val: number, count: number) => {
    for (let i = count - 1; i >= 0; i--) {
      bits.push((val >>> i) & 1);
    }
  };

  // Byte mode indicator (0100) + 8-bit character count (valid for Versions 1–9)
  pushBits(0b0100, 4);
  pushBits(bytes.length, 8);
  for (let i = 0; i < bytes.length; i++) {
    pushBits(bytes[i], 8);
  }

  const maxBits = totalDataCodewords * 8;
  const terminator = Math.min(4, maxBits - bits.length);
  for (let i = 0; i < terminator; i++) bits.push(0);
  while (bits.length % 8 !== 0) bits.push(0);

  const out = new Uint8Array(totalDataCodewords);
  let byteIdx = 0;
  for (let i = 0; i < bits.length; i += 8) {
    let b = 0;
    for (let j = 0; j < 8; j++) b = (b << 1) | bits[i + j];
    out[byteIdx++] = b;
  }

  const pads = [0xec, 0x11];
  let padIdx = 0;
  while (byteIdx < totalDataCodewords) {
    out[byteIdx++] = pads[padIdx++ & 1];
  }
  return out;
}

function interleaveCodewords(data: Uint8Array, spec: VersionSpecM): Uint8Array {
  const dataBlocks: Uint8Array[] = [];
  const ecBlocks: Uint8Array[] = [];
  let offset = 0;
  let maxDataLen = 0;

  for (const group of spec.groups) {
    for (let b = 0; b < group.blocks; b++) {
      const slice = data.subarray(offset, offset + group.dataCodewords);
      offset += group.dataCodewords;
      dataBlocks.push(slice);
      ecBlocks.push(rsRemainder(slice, spec.ecCodewordsPerBlock));
      if (group.dataCodewords > maxDataLen) maxDataLen = group.dataCodewords;
    }
  }

  const totalLen = spec.totalDataCodewords + ecBlocks.length * spec.ecCodewordsPerBlock;
  const result = new Uint8Array(totalLen);
  let idx = 0;

  for (let i = 0; i < maxDataLen; i++) {
    for (const block of dataBlocks) {
      if (i < block.length) result[idx++] = block[i];
    }
  }
  for (let i = 0; i < spec.ecCodewordsPerBlock; i++) {
    for (const block of ecBlocks) {
      result[idx++] = block[i];
    }
  }
  return result;
}

function computeFormatBitsLevelM(mask: number): number {
  // EC Level M = 00
  const data = (0b00 << 3) | (mask & 0b111);
  let rem = data << 10;
  const gen = 0x537;
  for (let i = 14; i >= 10; i--) {
    if ((rem >>> i) & 1) rem ^= gen << (i - 10);
  }
  return ((data << 10) | rem) ^ 0x5412;
}

function computeVersionBits(version: number): number {
  let rem = version << 12;
  const gen = 0x1f25;
  for (let i = 17; i >= 12; i--) {
    if ((rem >>> i) & 1) rem ^= gen << (i - 12);
  }
  return (version << 12) | rem;
}

function maskCondition(mask: number, r: number, c: number): boolean {
  switch (mask) {
    case 0:
      return (r + c) % 2 === 0;
    case 1:
      return r % 2 === 0;
    case 2:
      return c % 3 === 0;
    case 3:
      return (r + c) % 3 === 0;
    case 4:
      return (Math.floor(r / 2) + Math.floor(c / 3)) % 2 === 0;
    case 5:
      return ((r * c) % 2) + ((r * c) % 3) === 0;
    case 6:
      return (((r * c) % 2) + ((r * c) % 3)) % 2 === 0;
    default:
      return (((r + c) % 2) + ((r * c) % 3)) % 2 === 0;
  }
}

function computePenalty(m: boolean[][]): number {
  const n = m.length;
  let penalty = 0;

  // Rule 1: adjacent runs >= 5
  for (let r = 0; r < n; r++) {
    let run = 1;
    for (let c = 1; c < n; c++) {
      if (m[r][c] === m[r][c - 1]) {
        run++;
      } else {
        if (run >= 5) penalty += 3 + (run - 5);
        run = 1;
      }
    }
    if (run >= 5) penalty += 3 + (run - 5);
  }
  for (let c = 0; c < n; c++) {
    let run = 1;
    for (let r = 1; r < n; r++) {
      if (m[r][c] === m[r - 1][c]) {
        run++;
      } else {
        if (run >= 5) penalty += 3 + (run - 5);
        run = 1;
      }
    }
    if (run >= 5) penalty += 3 + (run - 5);
  }

  // Rule 2: 2x2 blocks of same color
  for (let r = 0; r < n - 1; r++) {
    for (let c = 0; c < n - 1; c++) {
      const v = m[r][c];
      if (m[r][c + 1] === v && m[r + 1][c] === v && m[r + 1][c + 1] === v) {
        penalty += 3;
      }
    }
  }

  // Rule 3: finder-like 1:1:3:1:1 patterns with 4 light modules on either side
  const p1 = [true, false, true, true, true, false, true, false, false, false, false];
  const p2 = [false, false, false, false, true, false, true, true, true, false, true];
  for (let r = 0; r < n; r++) {
    for (let c = 0; c <= n - 11; c++) {
      let m1 = true;
      let m2 = true;
      for (let k = 0; k < 11; k++) {
        if (m[r][c + k] !== p1[k]) m1 = false;
        if (m[r][c + k] !== p2[k]) m2 = false;
      }
      if (m1 || m2) penalty += 40;
    }
  }
  for (let c = 0; c < n; c++) {
    for (let r = 0; r <= n - 11; r++) {
      let m1 = true;
      let m2 = true;
      for (let k = 0; k < 11; k++) {
        if (m[r + k][c] !== p1[k]) m1 = false;
        if (m[r + k][c] !== p2[k]) m2 = false;
      }
      if (m1 || m2) penalty += 40;
    }
  }

  // Rule 4: dark module ratio balance
  let dark = 0;
  for (let r = 0; r < n; r++) {
    for (let c = 0; c < n; c++) {
      if (m[r][c]) dark++;
    }
  }
  const pct = (dark * 100) / (n * n);
  const dev = Math.floor(Math.abs(pct - 50) / 5);
  penalty += dev * 10;
  return penalty;
}

function buildMatrixWithMask(
  spec: VersionSpecM,
  codewords: Uint8Array,
  mask: number
): boolean[][] {
  const size = spec.version * 4 + 17;
  const modules: boolean[][] = Array.from({ length: size }, () => Array<boolean>(size).fill(false));
  const reserved: boolean[][] = Array.from({ length: size }, () => Array<boolean>(size).fill(false));

  const setFunc = (r: number, c: number, val: boolean) => {
    if (r >= 0 && r < size && c >= 0 && c < size) {
      modules[r][c] = val;
      reserved[r][c] = true;
    }
  };

  // Finder patterns + 1-module white separator
  const drawFinder = (top: number, left: number) => {
    for (let dr = -1; dr <= 7; dr++) {
      for (let dc = -1; dc <= 7; dc++) {
        const r = top + dr;
        const c = left + dc;
        if (r < 0 || r >= size || c < 0 || c >= size) continue;
        const inside = dr >= 0 && dr <= 6 && dc >= 0 && dc <= 6;
        const dark =
          inside &&
          (dr === 0 ||
            dr === 6 ||
            dc === 0 ||
            dc === 6 ||
            (dr >= 2 && dr <= 4 && dc >= 2 && dc <= 4));
        setFunc(r, c, dark);
      }
    }
  };
  drawFinder(0, 0);
  drawFinder(0, size - 7);
  drawFinder(size - 7, 0);

  // Timing patterns
  for (let i = 8; i < size - 8; i++) {
    setFunc(6, i, i % 2 === 0);
    setFunc(i, 6, i % 2 === 0);
  }

  // Alignment patterns (skip corners overlapping the 3 finder patterns)
  const centers = spec.alignmentCenters;
  for (const cr of centers) {
    for (const cc of centers) {
      const overlapsFinder =
        (cr <= 8 && cc <= 8) ||
        (cr <= 8 && cc >= size - 9) ||
        (cr >= size - 9 && cc <= 8);
      if (overlapsFinder) continue;
      for (let dr = -2; dr <= 2; dr++) {
        for (let dc = -2; dc <= 2; dc++) {
          const dist = Math.max(Math.abs(dr), Math.abs(dc));
          setFunc(cr + dr, cc + dc, dist === 0 || dist === 2);
        }
      }
    }
  }

  // Reserve format info + place fixed dark module
  const fmt = computeFormatBitsLevelM(mask);
  const fmtBit = (idx: number): boolean => ((fmt >>> idx) & 1) === 1;
  // Top-left copy (MSB bit 14 -> LSB bit 0)
  const tlCoords: ReadonlyArray<[number, number]> = [
    [8, 0], [8, 1], [8, 2], [8, 3], [8, 4], [8, 5], [8, 7], [8, 8],
    [7, 8], [5, 8], [4, 8], [3, 8], [2, 8], [1, 8], [0, 8],
  ];
  for (let i = 0; i < 15; i++) {
    const [r, c] = tlCoords[i];
    setFunc(r, c, fmtBit(14 - i));
  }
  // Bottom-left (bits 14..8) + fixed dark module at (size - 8, 8)
  for (let i = 0; i < 7; i++) {
    setFunc(size - 1 - i, 8, fmtBit(14 - i));
  }
  setFunc(size - 8, 8, true);
  // Top-right (bits 7..0)
  for (let i = 0; i < 8; i++) {
    setFunc(8, size - 8 + i, fmtBit(7 - i));
  }

  // Version information (Versions >= 7)
  if (spec.version >= 7) {
    const vBits = computeVersionBits(spec.version);
    for (let i = 0; i < 18; i++) {
      const bit = ((vBits >>> i) & 1) === 1;
      const r = Math.floor(i / 3);
      const c = size - 11 + (i % 3);
      setFunc(r, c, bit);
      setFunc(c, r, bit);
    }
  }

  // Place interleaved data + EC bits in standard upward/downward zig-zag
  let bitIndex = 0;
  const totalBits = codewords.length * 8;
  let upward = true;
  for (let rightCol = size - 1; rightCol >= 1; rightCol -= 2) {
    if (rightCol === 6) rightCol = 5;
    for (let step = 0; step < size; step++) {
      const r = upward ? size - 1 - step : step;
      for (let dx = 0; dx < 2; dx++) {
        const c = rightCol - dx;
        if (reserved[r][c]) continue;
        let bit = false;
        if (bitIndex < totalBits) {
          bit = ((codewords[bitIndex >>> 3] >>> (7 - (bitIndex & 7))) & 1) === 1;
          bitIndex++;
        }
        modules[r][c] = maskCondition(mask, r, c) ? !bit : bit;
      }
    }
    upward = !upward;
  }

  return modules;
}

/**
 * Generates an ISO/IEC 18004 QR Code matrix (Byte mode, Error Correction Level M)
 * for any UTF-8 string up to 152 bytes.
 */
export function generateQrMatrix(text: string): QrCodeMatrix {
  const bytes = new TextEncoder().encode(text);
  // 4 mode bits + 8 count bits = 12 bits (2 bytes overhead for byte mode, versions 1–8)
  const spec = VERSION_SPECS_M.find((s) => bytes.length <= s.totalDataCodewords - 2);
  if (!spec) {
    throw new Error(`QR_PAYLOAD_TOO_LONG: ${bytes.length} bytes exceeds Level M V8 limit (152 bytes)`);
  }

  const data = encodeDataCodewords(bytes, spec.totalDataCodewords);
  const codewords = interleaveCodewords(data, spec);

  let bestModules: boolean[][] | null = null;
  let bestPenalty = Number.POSITIVE_INFINITY;
  for (let mask = 0; mask < 8; mask++) {
    const candidate = buildMatrixWithMask(spec, codewords, mask);
    const penalty = computePenalty(candidate);
    if (penalty < bestPenalty) {
      bestPenalty = penalty;
      bestModules = candidate;
    }
  }

  return {
    version: spec.version,
    size: spec.version * 4 + 17,
    modules: bestModules!,
  };
}
