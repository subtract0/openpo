import crypto from 'node:crypto';
import { formatMinorBigInt } from './hardened-services';

const IV_LEN = 12;
const TAG_LEN = 16;

export function normalizeIban(raw: string): string {
  return raw.replace(/\s+/g, '').toUpperCase();
}

/** ISO 13616 Mod-97 IBAN checksum verification */
export function isValidIban(raw: string): boolean {
  const iban = normalizeIban(raw);
  if (!/^[A-Z]{2}\d{2}[A-Z0-9]{11,30}$/.test(iban)) return false;
  const rearranged = iban.slice(4) + iban.slice(0, 4);
  const numeric = rearranged.replace(/[A-Z]/g, (ch) => String(ch.charCodeAt(0) - 55));
  let remainder = 0n;
  for (let i = 0; i < numeric.length; i += 9) {
    remainder = BigInt(`${remainder}${numeric.slice(i, i + 9)}`) % 97n;
  }
  return remainder === 1n;
}

export function encryptSensitiveField(
  plaintext: string,
  masterKeyHex: string,
  aadWorkspaceId: string
): Buffer {
  const key = Buffer.from(masterKeyHex, 'hex');
  if (key.length !== 32) {
    throw new Error('OPENPO_MASTER_KEY_HEX must be 32 bytes (64 hex chars)');
  }
  const iv = crypto.randomBytes(IV_LEN);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  cipher.setAAD(Buffer.from(aadWorkspaceId, 'utf8'));
  const encrypted = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  const authTag = cipher.getAuthTag();
  return Buffer.concat([iv, authTag, encrypted]);
}

export function decryptSensitiveField(
  blob: Buffer,
  masterKeyHex: string,
  aadWorkspaceId: string
): string {
  const key = Buffer.from(masterKeyHex, 'hex');
  if (key.length !== 32) {
    throw new Error('OPENPO_MASTER_KEY_HEX must be 32 bytes (64 hex chars)');
  }
  if (blob.length < IV_LEN + TAG_LEN) {
    throw new Error('INVALID_ENCRYPTED_BLOB');
  }
  const iv = blob.subarray(0, IV_LEN);
  const authTag = blob.subarray(IV_LEN, IV_LEN + TAG_LEN);
  const ciphertext = blob.subarray(IV_LEN + TAG_LEN);
  const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv);
  decipher.setAAD(Buffer.from(aadWorkspaceId, 'utf8'));
  decipher.setAuthTag(authTag);
  return Buffer.concat([decipher.update(ciphertext), decipher.final()]).toString('utf8');
}

export interface SepaTransferItem {
  endToEndId: string;
  amountMinor: bigint;
  currency: 'EUR';
  creditorName: string;
  creditorIban: string;
  remittanceText: string;
}

const escapeXml = (s: string) =>
  s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');

/** Transliterates German/Latin accents and strips chars outside the EPC SEPA text set (allows & for XML escaping). */
function sanitizeSepaText(raw: string, allowAmpersand = true): string {
  const translit = raw
    .replace(/ä/g, 'ae')
    .replace(/ö/g, 'oe')
    .replace(/ü/g, 'ue')
    .replace(/ß/g, 'ss')
    .replace(/Ä/g, 'Ae')
    .replace(/Ö/g, 'Oe')
    .replace(/Ü/g, 'Ue')
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '');
  const re = allowAmpersand
    ? /[^a-zA-Z0-9/?:().,'+& -]/g
    : /[^a-zA-Z0-9/?:().,'+ -]/g;
  return translit.replace(re, ' ').replace(/\s+/g, ' ').trim();
}

/** Validates YYYY-MM-DD is a real Gregorian calendar date (rejects e.g. 2026-02-31). */
function isValidIsoCalendarDate(iso: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(iso)) return false;
  const [y, m, d] = iso.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
}

/** Truncates to SEPA XSD MaxNText character length BEFORE XML escaping so entities are never split. */
const xmlText = (s: string, maxChars: number) =>
  escapeXml((sanitizeSepaText(s, true) || 'NOTPROVIDED').slice(0, maxChars));

/**
 * Generates EPC / German DFÜ v3.9 compliant ISO 20022 pain.001.001.09 XML.
 * Validates both debtor and every creditor IBAN, real calendar execution date, and BIC before emitting XML.
 */
export function buildSepaPain001v09Xml(params: {
  messageId: string;
  executionDateIso: string; // YYYY-MM-DD
  debtorName: string;
  debtorIban: string;
  debtorBic?: string;
  transfers: SepaTransferItem[];
}): string {
  if (params.transfers.length === 0) {
    throw new Error('SEPA batch requires at least 1 transfer');
  }
  if (!isValidIsoCalendarDate(params.executionDateIso)) {
    throw new Error(`INVALID_EXECUTION_DATE:${params.executionDateIso}`);
  }
  const debtorIban = normalizeIban(params.debtorIban);
  if (!isValidIban(debtorIban)) throw new Error(`INVALID_DEBTOR_IBAN:${debtorIban}`);
  const cleanBic = params.debtorBic?.trim().toUpperCase();
  if (cleanBic && !/^[A-Z0-9]{8}([A-Z0-9]{3})?$/.test(cleanBic)) {
    throw new Error(`INVALID_DEBTOR_BIC:${cleanBic}`);
  }

  let ctrlSumMinor = 0n;
  const txBlocks = params.transfers.map((t, idx) => {
    const creditorIban = normalizeIban(t.creditorIban);
    if (!isValidIban(creditorIban)) throw new Error(`INVALID_CREDITOR_IBAN:tx_${idx}`);
    if (t.amountMinor <= 0n) throw new Error(`NON_POSITIVE_TRANSFER_AMOUNT:tx_${idx}`);
    ctrlSumMinor += t.amountMinor;
    // Hyphen strictly at end of char class so / to ? is NOT treated as an ASCII range; no & in EndToEndId
    const rawE2e = sanitizeSepaText(t.endToEndId, false) || 'NOTPROVIDED';
    return `      <CdtTrfTxInf>
        <PmtId>
          <EndToEndId>${xmlText(rawE2e, 35)}</EndToEndId>
        </PmtId>
        <Amt>
          <InstdAmt Ccy="EUR">${formatMinorBigInt(t.amountMinor, '.')}</InstdAmt>
        </Amt>
        <Cdtr>
          <Nm>${xmlText(t.creditorName, 70)}</Nm>
        </Cdtr>
        <CdtrAcct>
          <Id><IBAN>${creditorIban}</IBAN></Id>
        </CdtrAcct>
        <RmtInf>
          <Ustrd>${xmlText(t.remittanceText, 140)}</Ustrd>
        </RmtInf>
      </CdtTrfTxInf>`;
  });

  const ctrlSumFormatted = formatMinorBigInt(ctrlSumMinor, '.');
  const dbtrAgtXml = cleanBic
    ? `<BICFI>${escapeXml(cleanBic)}</BICFI>`
    : `<Othr><Id>NOTPROVIDED</Id></Othr>`;
  const safeMsgId = params.messageId.trim().slice(0, 32) || 'OPENPO';

  return `<?xml version="1.0" encoding="UTF-8"?>
<Document xmlns="urn:iso:std:iso:20022:tech:xsd:pain.001.001.09" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance">
  <CstmrCdtTrfInitn>
    <GrpHdr>
      <MsgId>${xmlText(safeMsgId, 35)}</MsgId>
      <CreDtTm>${new Date().toISOString().replace(/\.\d{3}Z$/, 'Z')}</CreDtTm>
      <NbOfTxs>${params.transfers.length}</NbOfTxs>
      <CtrlSum>${ctrlSumFormatted}</CtrlSum>
      <InitgPty><Nm>${xmlText(params.debtorName, 70)}</Nm></InitgPty>
    </GrpHdr>
    <PmtInf>
      <PmtInfId>${xmlText(`${safeMsgId}-P1`, 35)}</PmtInfId>
      <PmtMtd>TRF</PmtMtd>
      <BtchBookg>true</BtchBookg>
      <NbOfTxs>${params.transfers.length}</NbOfTxs>
      <CtrlSum>${ctrlSumFormatted}</CtrlSum>
      <PmtTpInf>
        <SvcLvl><Cd>SEPA</Cd></SvcLvl>
      </PmtTpInf>
      <ReqdExctnDt><Dt>${params.executionDateIso}</Dt></ReqdExctnDt>
      <Dbtr><Nm>${xmlText(params.debtorName, 70)}</Nm></Dbtr>
      <DbtrAcct><Id><IBAN>${debtorIban}</IBAN></Id></DbtrAcct>
      <DbtrAgt><FinInstnId>${dbtrAgtXml}</FinInstnId></DbtrAgt>
      <ChrgBr>SLEV</ChrgBr>
${txBlocks.join('\n')}
    </PmtInf>
  </CstmrCdtTrfInitn>
</Document>`;
}
