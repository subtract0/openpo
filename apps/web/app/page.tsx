import { FinanceHome } from './_components/FinanceHome';
import { buildBrandJsonLd, serializeJsonLd } from './_lib/brand';

export const metadata = {
  alternates: { canonical: '/', languages: { en: '/', de: '/de' } },
};

export default function HomePage() {
  const jsonLd = serializeJsonLd(buildBrandJsonLd('openpo', 'en'));
  return (
    <>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: jsonLd }} />
      <FinanceHome />
    </>
  );
}
