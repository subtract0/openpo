import { FinanceHome } from '../_components/FinanceHome';

export const metadata = {
  title: 'Rechnungsabweichungen vor dem Zahllauf erkennen | OpenPO',
  description: 'OpenPO gleicht E-Rechnungen mit Bestellung, Wareneingang und hinterlegter Lieferanten-IBAN ab. Probiere den Ablauf mit einer Musterrechnung aus.',
  alternates: { canonical: '/de', languages: { en: '/', de: '/de' } },
};

export default function GermanHomePage() {
  return <FinanceHome locale="de" />;
}
