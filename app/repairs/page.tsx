import Link from 'next/link';
import { DIFFICULTIES, OUTCOMES } from '@/lib/domain';
import { seedCases } from '@/lib/seed-data';
import { SiteHeader } from '@/components/site-header';
import { SearchExplorer } from '@/components/search-explorer';

const categories = [...new Set(seedCases.map((item) => item.category))].sort();

export default async function RepairsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { query, source, category, outcome, difficulty } = await searchParams;
  const initial = {
    query: typeof query === 'string' ? query : '',
    source:
      typeof source === 'string' &&
      ['community', 'examples', 'examples-practice', 'all'].includes(source)
        ? source
        : 'community',
    category: categories.find((value) => value === category) ?? '',
    outcome: OUTCOMES.find((value) => value === outcome) ?? '',
    difficulty: DIFFICULTIES.find((value) => value === difficulty) ?? '',
  };
  return (
    <main>
      <SiteHeader />
      <section className="page-intro">
        <p className="eyebrow">Explore the repair memory</p>
        <h1>
          Find what worked.
          <br />
          <span>And what didn’t.</span>
        </h1>
        <p>
          Search structured repair trails across products, symptoms, diagnostic
          tests, attempted fixes, and outcomes.
        </p>
        <div className="practice-entry">
          <Link href="/practice.html" prefetch={false}>Try a private guided practice repair</Link>
          <span>Learn the workflow with fictional data; nothing is published.</span>
        </div>
      </section>
      <SearchExplorer
        key={JSON.stringify(initial)}
        initial={initial}
        categories={categories}
      />
    </main>
  );
}
