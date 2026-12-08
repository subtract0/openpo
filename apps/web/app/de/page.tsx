import { FinanceHome } from '../_components/FinanceHome';
import { buildBrandJsonLd, serializeJsonLd } from '../_lib/brand';

export const metadata = {
  title: 'OpenPO — Offene E-Rechnungs- & Beschaffungs-Engine (API · MCP · SDK)',
  description:
    'EN-16931-E-Rechnungen in der eigenen Software oder im KI-Agenten prüfen, erzeugen und vor Zahlung absichern. Open-Source-Kern (AGPLv3), MIT-SDK & MCP, öffentliche API ohne Schlüssel. Kommerzielle Einbettungslizenz verfügbar.',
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
