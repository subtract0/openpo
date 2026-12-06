import { headers } from 'next/headers';
import { Guide } from '../_components/Guide';
import { detectBrandFromHost, getBrandContactInfo } from '../_lib/brand';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Draft data processing terms | OpenPO & OpenBeleg', description: 'Data-processing scope for evaluating OpenPO/OpenBeleg and the status of the hosted agreement.' };

export default async function DpaPage() {
  const hdrs = await headers();
  const brand = detectBrandFromHost(hdrs.get('x-forwarded-host') ?? hdrs.get('host'));
  const contact = getBrandContactInfo(brand);

  return (
    <Guide title="Data processing agreement · Draft" intro="This draft describes the proposed scope for business customers. A concluded agreement and its annexes are required before entrusting personal data to OpenPO as your processor. Evaluate the software with fictional records in the meantime.">
      <section>
        <h2>Proposed processing scope</h2>
        <p>The business customer would act as controller for its procurement records. The operator named in the <a href="/impressum">legal notice</a> would host and process them for the duration of the agreed service. Records can identify buyers, approvers and individual suppliers and can include work contact details, account details, invoice contents, order history and approval records.</p>
      </section>
      <section>
        <h2>Agreement and annexes</h2>
        <p>The agreement must identify documented instructions, confidentiality duties, security measures and subprocessor arrangements. It must also cover assistance with individual rights and security incidents, audit information, and return or deletion when the service ends. The annexes must specify the parties, the actual hosting and transfer arrangements, retention, and the agreed measures. <a href="https://eur-lex.europa.eu/eli/reg/2016/679/oj/eng">GDPR, Article 28.</a></p>
      </section>
      <section>
        <h2>Preparation for signature</h2>
        <p>For a hosted agreement, the proposed starting point is the European Commission&rsquo;s <a href="https://eur-lex.europa.eu/eli/dec_impl/2021/915/oj/eng">controller–processor standard clauses (Decision 2021/915)</a>. The parties must complete the options and annexes applicable to their deployment.</p>
        <ul className="mt-3 list-disc space-y-2 pl-6">
          <li>Parties and contacts. Record the customer, the OpenPO operator, their authorised signatories, privacy contacts and effective date.</li>
          <li>Processing. Document invoice intake, matching, exceptions and exports. Agree the processing period, how the customer retrieves data at termination, and deletion, including backup copies and applicable retention duties.</li>
          <li>Security. The hosted system uses HTTPS, scoped access keys, encrypted supplier bank fields and encrypted off-host recovery copies. Original invoice files on the application host can contain bank details in their original form. The customer retains responsibility for its accounting archive.</li>
          <li>Providers. Confirm the contracted hosting entity, locations, roles, subprocessors, transfer arrangements and change-notification process before signature. Define incident contacts, audit arrangements and assistance with rights requests.</li>
        </ul>
      </section>
      <section>
        <h2>Request an agreement</h2>
        <p>Businesses on any plan may contact <a href={`mailto:${contact.primaryEmail}`}>{contact.primaryEmail}</a> for the agreement applicable to their deployment. Viewing or printing this draft does not execute an agreement.</p>
      </section>
    </Guide>
  );
}
