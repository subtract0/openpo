// Older inspection responses only contain the gross total.
export function statedPayable(minor: string | null | undefined, currency: string): string | null {
  if (typeof minor !== 'string' || !/^-?\d+$/.test(minor)) return null;
  const amount = BigInt(minor);
  const absolute = amount < 0n ? -amount : amount;
  const cents = String(absolute % 100n).padStart(2, '0');
  return `${amount < 0n ? '-' : ''}${absolute / 100n}.${cents} ${currency}`;
}
