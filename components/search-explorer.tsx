'use client';

import Link from 'next/link';
import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Filter,
  LoaderCircle,
  Search,
  SlidersHorizontal,
  X,
} from 'lucide-react';
import { RepairCard } from './repair-card';
import type { RepairSearchResult } from '@/lib/domain';

type Filters = {
  query: string;
  category: string;
  outcome: string;
  difficulty: string;
  source: string;
};

export function SearchExplorer({
  initial,
  categories,
}: {
  initial: Filters;
  categories: string[];
}) {
  const [source, setSource] = useState(initial.source);
  const requestId = useRef(0);
  const [query, setQuery] = useState(initial.query);
  const [category, setCategory] = useState(initial.category);
  const [outcome, setOutcome] = useState(initial.outcome);
  const [difficulty, setDifficulty] = useState(initial.difficulty);
  const [applied, setApplied] = useState(initial);
  const summary = [
    applied.query.trim() && `“${applied.query.trim()}”`,
    applied.category,
    applied.outcome.replaceAll('_', ' '),
    applied.difficulty,
  ]
    .filter(Boolean)
    .join(' · ');
  const [results, setResults] = useState<RepairSearchResult[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const runSearch = useCallback(async (filters: Filters, updateUrl = true) => {
    const request = ++requestId.current;
    setApplied(filters);
    setLoading(true);
    setResults([]);
    setError('');
    const params = new URLSearchParams({ limit: '50' });
    const url = new URL(window.location.href);
    for (const [key, value] of Object.entries(filters)) {
      const text = value.trim();
      if (text) {
        params.set(key, text);
        url.searchParams.set(key, text);
      } else {
        url.searchParams.delete(key);
      }
    }
    // Keep existing example links curated and the shared API's inclusive default.
    if (filters.source === 'examples') params.set('collection', 'seed');
    if (filters.source === 'examples-practice')
      params.set('source', 'examples');
    try {
      if (updateUrl) window.history.replaceState(window.history.state, '', url);
      const response = await fetch(`/api/repairs?${params}`);
      const data = (await response.json()) as {
        repairs: RepairSearchResult[];
        error?: string;
      };
      if (!response.ok) throw new Error(data.error ?? 'Search failed.');
      if (request === requestId.current) setResults(data.repairs);
    } catch {
      if (request === requestId.current) {
        setError(
          'Search is unavailable. Try again; no example records have been substituted.',
        );
      }
    } finally {
      if (request === requestId.current) setLoading(false);
    }
  }, []);

  function changeSource(nextSource: string) {
    setSource(nextSource);
    void runSearch({
      query,
      category,
      outcome,
      difficulty,
      source: nextSource,
    });
  }

  useEffect(() => {
    const timer = window.setTimeout(() => void runSearch(initial, false), 0);
    return () => window.clearTimeout(timer);
  }, [initial, runSearch]);

  return (
    <div className="explorer-layout">
      <aside className="filter-panel">
        <div className="filter-title">
          <Filter /> <strong>Filter evidence</strong>
        </div>
        <label>
          Record source
          <select
            value={source}
            onChange={(event) => changeSource(event.target.value)}
          >
            <option value="community">Community cases</option>
            <option value="examples">Fictional examples</option>
            <option value="examples-practice">Examples / practice</option>
            <option value="all">All records</option>
          </select>
        </label>
        <output style={{ fontSize: '80%', overflowWrap: 'anywhere' }}>
          {summary ? `Current search · ${summary}` : 'All cases in this source'}
        </output>
        <label>
          Category
          <select
            value={category}
            onChange={(event) => setCategory(event.target.value)}
          >
            <option value="">All categories</option>
            {categories.map((value) => (
              <option key={value}>{value}</option>
            ))}
          </select>
        </label>
        <label>
          Outcome
          <select
            value={outcome}
            onChange={(event) => setOutcome(event.target.value)}
          >
            <option value="">Any outcome</option>
            <option value="fixed">Fixed</option>
            <option value="improved">Improved</option>
            <option value="not_fixed">Not fixed</option>
            <option value="professional_repair_required">
              Professional repair
            </option>
            <option value="replacement_required">Replacement</option>
            <option value="abandoned">Abandoned</option>
          </select>
        </label>
        <label>
          Difficulty
          <select
            value={difficulty}
            onChange={(event) => setDifficulty(event.target.value)}
          >
            <option value="">Any difficulty</option>
            <option value="easy">Easy</option>
            <option value="moderate">Moderate</option>
            <option value="advanced">Advanced</option>
          </select>
        </label>
        <button
          className="secondary-button"
          onClick={() =>
            void runSearch({ query, category, outcome, difficulty, source })
          }
        >
          <SlidersHorizontal /> Apply filters
        </button>
        {(category || outcome || difficulty) && (
          <button
            className="text-button"
            onClick={() => {
              setCategory('');
              setOutcome('');
              setDifficulty('');
              void runSearch({
                query,
                category: '',
                outcome: '',
                difficulty: '',
                source,
              });
            }}
          >
            Clear filters <X />
          </button>
        )}
        <div className="filter-note">
          <strong>Evidence, not confidence.</strong>
          <p>
            We show what people attempted and what actually happened—not an
            unexplained AI score.
          </p>
        </div>
      </aside>
      <section className="results-panel">
        <form
          className="explorer-search"
          onSubmit={(event) => {
            event.preventDefault();
            void runSearch({ query, category, outcome, difficulty, source });
          }}
        >
          <Search />
          <label className="sr-only" htmlFor="repair-query">
            Search the repair memory
          </label>
          <input
            id="repair-query"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Brand, model, symptom, or problem"
          />
          <button type="submit">
            {loading ? <LoaderCircle className="spin" /> : 'Search'}
          </button>
        </form>
        <div className="results-heading">
          <div>
            <p className="mono-label">PUBLIC REPAIR MEMORY</p>
            <h1>
              {error
                ? 'Search unavailable'
                : loading
                  ? 'Searching repair evidence…'
                  : `${results.length} repair case${results.length === 1 ? '' : 's'}`}
            </h1>
          </div>
          <span>
            Ranked by model match, symptom overlap, outcome, and reported
            feedback.
          </span>
        </div>
        <p className="inline-notice">
          Showing up to 50 matches. Examples and practice cases contain
          fictional data; community outcomes are self-reported.
        </p>
        {error && <p className="inline-notice">{error}</p>}
        <div className="repair-grid">
          {results.map((repair) => (
            <RepairCard key={repair.id} repair={repair} />
          ))}
        </div>
        {!loading && !error && !results.length && (
          <div className="empty-state">
            <Search />
            <h2>No matching repair evidence yet</h2>
            <p>
              Start a case and help create the first reported trail for this
              problem.
            </p>
            {source === 'community' && (
              <div>
                <button
                  className="secondary-button"
                  onClick={() => changeSource('examples')}
                >
                  Search fictional examples
                </button>
              </div>
            )}
            <Link href="/repair/new">Start this repair</Link>
          </div>
        )}
      </section>
    </div>
  );
}
