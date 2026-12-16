import { INVOICE_SEAL } from '@openpo/einvoice';
import { NextRequest } from 'next/server';
import { describe, expect, it } from 'vitest';
import { GET } from '../app/api/badge/route';

describe('Round invoice seal', () => {
  it.each([
    { host: 'openbeleg.de', brand: 'openbeleg', title: 'OpenBeleg', lang: 'de' },
    { host: 'openpo.dev', brand: 'openpo', title: 'OpenPO', lang: 'en' },
  ] as const)('uses the single-ink PDF artwork on $host', async ({ host, brand, title, lang }) => {
    const req = new NextRequest(`https://${host}/api/badge?style=seal&lang=${lang}`, { headers: { host } });
    const svg = await (await GET(req)).text();
    expect(svg).toContain(`aria-label="${title} · EN 16931`);
    expect(svg).toContain(`d="${INVOICE_SEAL.path[brand]}"`);
    expect(svg).toContain(`fill="rgb(${INVOICE_SEAL.gold.join(',')})"`);
    expect(svg).not.toMatch(/gradient|filter|<text|<image/i);
    const [sun] = INVOICE_SEAL.path[brand].split(' Z');
    expect(sun.match(/L/g)).toHaveLength(79); // one move + 79 lines = 40 tips and 40 valleys
  });
});
