'use client';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import type { RepairStatistics } from '@/lib/statistics';
export function HomeStatistics() {
  const [state, setState] = useState<
    RepairStatistics | 'loading' | 'failed' | 'retrying'
  >('loading');
  useEffect(() => {
    if (state !== 'loading' && state !== 'retrying') return;
    let active = true;
    void fetch('/api/statistics')
      .then(async (response) => {
        if (!response.ok) throw new Error();
        const { statistics } = (await response.json()) as {
          statistics: RepairStatistics;
        };
        const counts = [
          statistics?.total_repair_cases,
          statistics?.successful_repairs,
          statistics?.example_cases,
        ];
        if (!counts.every((n) => Number.isSafeInteger(n) && n >= 0))
          throw new Error('Invalid statistics');
        if (active) setState(statistics);
      })
      .catch(() => {
        if (active) setState('failed');
      });
    return () => {
      active = false;
    };
  }, [state]);
  const stats = typeof state === 'string' ? null : state;
  const retrying = state === 'retrying';
  return (
    <>
      <div className="hero-stats" aria-label="Reported community statistics">
        <div>
          <strong>{stats?.total_repair_cases ?? '—'}</strong>
          <span>community cases</span>
        </div>
        <div>
          <strong>{stats?.successful_repairs ?? '—'}</strong>
          <span>reported fixed / improved</span>
        </div>
        <div>
          <strong>{stats?.example_cases ?? '—'}</strong>
          <span>separate examples / practice</span>
        </div>
      </div>
      <p className="stats-note flex flex-wrap items-center gap-2">
        <output aria-live="polite" className="text-muted-foreground">
          {state === 'failed'
            ? 'Statistics unavailable.'
            : retrying
              ? 'Retrying statistics…'
              : 'Self-reported outcomes. Examples and practice cases are excluded from community totals.'}
        </output>
        {(state === 'failed' || retrying) && (
          <button
            type="button"
            className="secondary-button px-3 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring disabled:opacity-75"
            disabled={retrying}
            onClick={() => setState('retrying')}
          >
            Retry statistics
          </button>
        )}
        <LinkToExamples />
      </p>
    </>
  );
}
function LinkToExamples() {
  return <Link href="/repairs?source=examples">Browse examples</Link>;
}
