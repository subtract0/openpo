import { FinanceHome } from './_components/FinanceHome';

export const metadata = {
  alternates: { canonical: '/', languages: { en: '/', de: '/de' } },
};

export default function HomePage() {
  return <FinanceHome />;
}
