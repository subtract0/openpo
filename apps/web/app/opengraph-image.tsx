import { ImageResponse } from 'next/og';

export const runtime = 'nodejs';
export const alt = 'OpenPO | Check invoices before payment';
export const size = { width: 1200, height: 630 };
export const contentType = 'image/png';

export default function OpenGraphImage() {
  return new ImageResponse(
    (
      <div
        style={{
          height: '100%',
          width: '100%',
          display: 'flex',
          flexDirection: 'column',
          justifyContent: 'space-between',
          backgroundColor: '#09090b',
          color: '#fafafa',
          padding: '64px 72px',
          fontFamily: 'sans-serif',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '16px' }}>
            <div
              style={{
                width: '44px',
                height: '44px',
                borderRadius: '10px',
                border: '3px solid #10b981',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                color: '#34d399',
                fontSize: '22px',
                fontWeight: 700,
              }}
            >
              PO
            </div>
            <span style={{ fontSize: '28px', fontWeight: 700, letterSpacing: '-0.02em' }}>
              openpo.dev
            </span>
          </div>
          <div
            style={{
              fontSize: '18px',
              color: '#34d399',
              border: '1px solid #065f46',
              backgroundColor: '#022c22',
              padding: '8px 18px',
              borderRadius: '999px',
            }}
          >
            Invoice review
          </div>
        </div>

        <div style={{ display: 'flex', flexDirection: 'column', gap: '20px', maxWidth: '1000px' }}>
          <div style={{ fontSize: '54px', fontWeight: 700, lineHeight: 1.12, letterSpacing: '-0.03em' }}>
            Catch invoice discrepancies before the payment run.
          </div>
          <div style={{ fontSize: '24px', color: '#a1a1aa', lineHeight: 1.4 }}>
            Compare purchase orders, receipts and supplier bank details. Try the workflow with a sample invoice.
          </div>
        </div>

        <div
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            borderTop: '1px solid #27272a',
            paddingTop: '24px',
            fontSize: '20px',
            color: '#d4d4d8',
          }}
        >
          <span>Try the invoice checker at openpo.dev/check</span>
        </div>
      </div>
    ),
    { ...size }
  );
}
