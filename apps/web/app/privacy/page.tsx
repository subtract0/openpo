import { headers } from 'next/headers';
import { Guide } from '../_components/Guide';
import { detectBrandFromHost, getBrandContactInfo } from '../_lib/brand';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Privacy and data handling | OpenPO & OpenBeleg', description: 'How the public checker, workspaces, hosted storage and subscriptions handle information.' };

export default async function PrivacyPage() {
  const hdrs = await headers();
  const brand = detectBrandFromHost(hdrs.get('x-forwarded-host') ?? hdrs.get('host'));
  const contact = getBrandContactInfo(brand);

  return (
    <Guide title="Privacy and data handling" intro="The public checker and a supplier portal handle files differently. For an evaluation, use the built-in samples.">
      <section>
        <h2>Who operates the service</h2>
        <p>Dr. Alexander Monas operates {contact.brandName}. The <a href="/impressum">legal notice</a> gives the postal address and contact information. For questions about personal data, email <a href={`mailto:${contact.primaryEmail}`}>{contact.primaryEmail}</a>.</p>
      </section>
      <section>
        <h2>Public checker</h2>
        <p>The checker sends your sample or file and the reference values you enter to the OpenPO server. The inspection handler processes them in memory and returns the findings. It has no document archive or database write step. A temporary rate-limit counter uses network information to limit repeated requests.</p>
      </section>
      <section>
        <h2>Workspaces and supplier portals</h2>
        <p>A workspace stores procurement records, supplier contact and banking information, orders, receipts and matching results. Supplier portal uploads can retain the original invoice. The hosted configuration uses Hostinger infrastructure and local storage for originals. Encrypted recovery copies are stored on a separate operator-controlled computer. Maintain your accounting archive separately. The workspace owner should determine which staff or suppliers may use its keys and private portal links.</p>
        <p className="mt-3">The dashboard uses browser storage to remember workspace access. Removing browser data may remove your saved key. Keep a separate secure copy. Use the <a href="/dpa">data-processing information</a> before considering identifiable supplier or employee data.</p>
      </section>
      <section>
        <h2>Billing, service operation and correspondence</h2>
        <p>Stripe handles subscription checkout and billing. The account identifiers and subscription status connect billing with the workspace. Contact messages are forwarded to the operator&rsquo;s mailbox. Hosting providers process network requests to deliver the service. Purposes include providing the requested service, handling enquiries, protecting service availability and meeting applicable accounting obligations.</p>
      </section>
      <section>
        <h2>Privacy requests</h2>
        <p>Contact the operator to request access, correction, erasure, restriction or portability of personal data, or to object to processing. Where a company submitted an invoice as the controller, contact that company about its records. You may lodge a complaint with a data protection supervisory authority. <a href="https://eur-lex.europa.eu/eli/reg/2016/679/oj/eng">GDPR, Articles 15–21 and 77.</a></p>
      </section>
    </Guide>
  );
}
