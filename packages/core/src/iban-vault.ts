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
    .replace(/"/g, '&quot;');

/**
 * Generates EPC / German DFÜ v3.9 compliant ISO 20022 pain.001.001.09 XML.
 * Validates both debtor and every creditor IBAN before emitting XML.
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
  const debtorIban = normalizeIban(params.debtorIban);
  if (!isValidIban(debtorIban)) throw new Error(`INVALID_DEBTOR_IBAN:${debtorIban}`);

  let ctrlSumMinor = 0n;
  const txBlocks = params.transfers.map((t, idx) => {
    const creditorIban = normalizeIban(t.creditorIban);
    if (!isValidIban(creditorIban)) throw new Error(`INVALID_CREDITOR_IBAN:tx_${idx}`);
    if (t.amountMinor <= 0n) throw new Error(`NON_POSITIVE_TRANSFER_AMOUNT:tx_${idx}`);
    ctrlSumMinor += t.amountMinor;
    return `      <CdtTrfTxInf>
        <PmtId>
          <EndToEndId>${escapeXml(t.endToEndId.replace(/[^a-zA-Z0-9/-?:().,'+ ]/g, '')).slice(0, 35)}</EndToEndId>
        </PmtId>
        <Amt>
          <InstdAmt Ccy="EUR">${formatMinorBigInt(t.amountMinor, '.')}</InstdAmt>
        </Amt>
        <Cdtr>
          <Nm>${escapeXml(t.creditorName).slice(0, 70)}</Nm>
        </Cdtr>
        <CdtrAcct>
          <Id><IBAN>${creditorIban}</IBAN></Id>
        </CdtrAcct>
        <RmtInf>
          <Ustrd>${escapeXml(t.remittanceText).slice(0, 140)}</Ustrd>
        </RmtInf>
      </CdtTrfTxInf>`;
  });

  const ctrlSumFormatted = formatMinorBigInt(ctrlSumMinor, '.');
  const dbtrAgtXml = params.debtorBic
    ? `<BICFI>${escapeXml(params.debtorBic)}</BICFI>`
    : `<Othr><Id>NOTPROVIDED</Id></Othr>`;

  return `<?xml version="1.0" encoding="UTF-8"?>
<Document xmlns="urn:iso:std:iso:20022:tech:xsd:pain.001.001.09" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance">
  <CstmrCdtTrfInitn>
    <GrpHdr>
      <MsgId>${escapeXml(params.messageId).slice(0, 35)}</MsgId>
      <CreDtTm>${new Date().toISOString().replace(/\.\d{3}Z$/, 'Z')}</CreDtTm>
      <NbOfTxs>${params.transfers.length}</NbOfTxs>
      <CtrlSum>${ctrlSumFormatted}</CtrlSum>
      <InitgPty><Nm>${escapeXml(params.debtorName).slice(0, 70)}</Nm></InitgPty>
    </GrpHdr>
    <PmtInf>
      <PmtInfId>${escapeXml(`${params.messageId}-P1`).slice(0, 35)}</PmtInfId>
      <PmtMtd>TRF</PmtMtd>
      <BtchBookg>true</BtchBookg>
      <NbOfTxs>${params.transfers.length}</NbOfTxs>
      <CtrlSum>${ctrlSumFormatted}</CtrlSum>
      <PmtTpInf>
        <SvcLvl><Cd>SEPA</Cd></SvcLvl>
      </PmtTpInf>
      <ReqdExctnDt><Dt>${params.executionDateIso}</Dt></ReqdExctnDt>
      <Dbtr><Nm>${escapeXml(params.debtorName).slice(0, 70)}</Nm></Dbtr>
      <DbtrAcct><Id><IBAN>${debtorIban}</IBAN></Id></DbtrAcct>
      <DbtrAgt><FinInstnId>${dbtrAgtXml}</FinInstnId></DbtrAgt>
      <ChrgBr>SLEV</ChrgBr>
${txBlocks.join('\n')}
    </PmtInf>
  </CstmrCdtTrfInitn>
</Document>`;
}
