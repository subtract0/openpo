import { describe, expect, it } from 'vitest';
import { statedPayable } from '../app/check/stated-payable';

describe('invoice checker amount due', () => {
  it('shows only a stated amount including fully prepaid invoices', () => {
    expect(statedPayable('1900', 'EUR')).toBe('19.00 EUR');
    expect(statedPayable('0', 'EUR')).toBe('0.00 EUR');
    expect(statedPayable('-1', 'EUR')).toBe('-0.01 EUR');
  });

  it('leaves legacy, missing and malformed amounts unavailable', () => {
    for (const value of [undefined, null, '', 'Missing', '119.00']) {
      expect(statedPayable(value, 'EUR')).toBeNull();
    }
  });
});
