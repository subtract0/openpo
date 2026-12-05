import { Guide } from '../_components/Guide';

export const metadata = { title: 'Invoice review guide | OpenPO', description: 'Try a sample, understand a hold and prepare files for finance. Includes file and archive limitations.' };

export default function DocsPage() {
  return (
    <Guide title="Invoice review guide" intro="Use the checker for a single document. Use a demo workspace to see how purchase orders, receipts and invoices fit together.">
      <section>
        <h2>Try a sample first</h2>
        <p>Open the <a href="/check">invoice checker</a> and select a sample. Compare the document totals and the bank details with the expected values. You can also try UBL, CII or a supported PDF with an embedded invoice. Scanned images do not contain the structured fields the checker needs.</p>
      </section>
      <section>
        <h2>What a passing check covers</h2>
        <p>The report shows the rules that ran. These include selected arithmetic and address checks and, when you supply a reference, a comparison with the expected IBAN, order number or total. A complete XRechnung or EN 16931 validation requires a separate validator with the applicable rule set. Confirm bank account ownership independently.</p>
      </section>
      <section>
        <h2>Follow an invoice through a workspace</h2>
        <ol className="list-decimal space-y-2 pl-6">
          <li>Open the <a href="/dashboard?autostart=demo">demo workspace</a> with sample data. Use fictional details for your own tests.</li>
          <li>Find the purchase order and its supplier portal. In a real purchasing process, record the quantities received before matching the invoice.</li>
          <li>Submit a sample against its matching purchase order. Review the finance dashboard for quantity, price and bank-detail discrepancies.</li>
          <li>If bank details differ, call a trusted supplier contact using a number already on file. Document what you verified before releasing a hold.</li>
        </ol>
      </section>
      <section>
        <h2>Exports and storage</h2>
        <p>The accounting download is a general CSV. A DATEV EXTF posting batch requires a separate mapping and import check. SEPA output is a separate EUR payment-instruction file in pain.001.001.09 format. The hosted demo can generate a sample. Real hosted payment exports are paused pending bank acceptance. Keep original invoices in your primary archive. Hosted original files currently use local disk storage without an enforced retention lock.</p>
      </section>
      <section>
        <h2>Access and common problems</h2>
        <dl className="space-y-4">
          <div><dt className="font-semibold">Opening an existing workspace on another device</dt><dd>Use the workspace admin key you saved when creating the workspace, and mint a backup admin key directly inside <a href="/dashboard" className="underline">/dashboard</a> so a lost device never locks you out. Keep a copy in your password manager.</dd></div>
          <div><dt className="font-semibold">Managing or cancelling a subscription</dt><dd>Open the Stripe Customer Portal from <a href="/billing" className="underline">/billing</a> (works with your billing email even without a saved workspace token) to download VAT invoices, update payment methods, or cancel at period end with zero support tickets.</dd></div>
          <div><dt className="font-semibold">An order reference differs</dt><dd>Check the purchase order number used in the structured invoice, including punctuation. Ask the supplier to correct the order reference if necessary.</dd></div>
          <div><dt className="font-semibold">A PDF cannot be read</dt><dd>Ask for the supplier&rsquo;s original e-invoice XML or a hybrid PDF with embedded XML. Printing a PDF usually removes its embedded invoice.</dd></div>
        </dl>
      </section>
      <section>
        <h2>Connect an application</h2>
        <p>Use the <a href="/developers">developer guide</a> for the MCP interface and the source-build instructions for the CLI and SDK.</p>
      </section>
    </Guide>
  );
}
