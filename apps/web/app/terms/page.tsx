import { headers } from 'next/headers';
import { Guide } from '../_components/Guide';
import { detectBrandFromHost, getBrandContactInfo } from '../_lib/brand';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Draft business service terms | OpenPO & OpenBeleg', description: 'Scope and evaluation conditions for the hosted procurement and e-invoice service.' };

export default async function TermsPage() {
  const hdrs = await headers();
  const brand = detectBrandFromHost(hdrs.get('x-forwarded-host') ?? hdrs.get('host'));
  const contact = getBrandContactInfo(brand);

  return (
    <Guide title="Business service terms · Draft" intro="These proposed terms explain the scope of the hosted evaluation for businesses. Paid subscriptions are closed to new purchases pending release.">
      <section>
        <h2>Hosted evaluation</h2>
        <p>Use fictional data to evaluate invoice inspection, purchase order and receipt matching, and the finance review workflow. A match reports the checks the software performed. Your organisation verifies supplier identity and banking details, approves payment files in its banking system, and maintains its statutory accounting archive.</p>
      </section>
      <section>
        <h2>Access and exports</h2>
        <p>Protect workspace credentials and supplier links. Confirm your accounting import format and your bank&rsquo;s acceptance of payment files with test data. Review the <a href="/docs">guide to exports and storage</a> before relying on an output.</p>
      </section>
      <section>
        <h2>Existing subscriptions</h2>
        <p>Refer to the order and terms applicable to your subscription. The <a href="/billing">billing page</a> shows workspace plan information. For a billing or cancellation request, contact <a href={`mailto:${contact.primaryEmail}`}>{contact.primaryEmail}</a>. This draft does not amend existing agreements.</p>
      </section>
      <section>
        <h2>Data and source licenses</h2>
        <p>See <a href="/privacy">privacy and data handling</a> and the <a href="/dpa">draft data processing agreement</a>. For self-hosted code, the applicable licenses are published in the <a href="https://github.com/subtract0/openpo">source repository</a>.</p>
      </section>
    </Guide>
  );
}
