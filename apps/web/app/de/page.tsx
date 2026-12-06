import { FinanceHome } from '../_components/FinanceHome';
import { buildBrandJsonLd, serializeJsonLd } from '../_lib/brand';

export const metadata = {
  title: 'Rechnungsabweichungen vor dem Zahllauf erkennen | OpenPO',
  description: 'OpenPO gleicht E-Rechnungen mit Bestellung, Wareneingang und hinterlegter Lieferanten-IBAN ab. Probiere den Ablauf mit einer Musterrechnung aus.',
  alternates: { canonical: '/de', languages: { en: '/', de: '/de' } },
};

export default function GermanHomePage() {
  const jsonLd = serializeJsonLd(buildBrandJsonLd('openpo', 'de'));
  return (
    <>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: jsonLd }} />
      <FinanceHome locale="de" />
    </>
  );
}
