import type { RepairCase, RepairSearchResult } from './domain.ts';
import { seedCases } from './seed-data.ts';

const exampleIds = new Set(seedCases.map(({ id }) => id));

const normalize = (text: string) =>
  text
    .toLowerCase()
    .normalize('NFC')
    .replace(/[^\p{L}\p{M}\p{N}]+/gu, ' ')
    .trim();

// Restrict substring matching to model codes, leaving ordinary words intact.
function matchesModelCode(model: string, query: string) {
  return (
    query.length >= 3 &&
    model
      .split(/\s+/)
      .some(
        (part) =>
          /\d/.test(part) &&
          normalize(part).replaceAll(' ', '').includes(query),
      )
  );
}

const evidenceFor = (item: RepairCase) => ({
  symptom_reports: 1,
  attempts: item.attempt_count ?? item.repair_attempts.length,
  fixed:
    item.outcome?.outcome === 'fixed'
      ? item.votes.worked_for_me + 1
      : item.votes.worked_for_me,
  improved: item.outcome?.outcome === 'improved' ? 1 : 0,
  did_not_work: item.votes.did_not_work,
  recorded_time_minutes: item.outcome?.time_minutes ?? 0,
  recorded_cost: item.outcome ? `$${item.outcome.cost}` : 'Unknown',
});

export function rankRepairCases(
  cases: RepairCase[],
  filters: Record<string, string | number | undefined>,
  history?: ReadonlyMap<string, string[]>,
): RepairSearchResult[] {
  const rawQuery = String(filters.query ?? '').trim();
  const query = normalize(rawQuery);
  const compactQuery = query.replaceAll(' ', '');
  if (rawQuery && compactQuery.length < 2) return [];
  const category = String(filters.category ?? '')
    .toLowerCase()
    .trim();
  const brand = String(filters.brand ?? '')
    .toLowerCase()
    .trim();
  const model = String(filters.model ?? '')
    .toLowerCase()
    .trim();
  const symptom = String(filters.symptom ?? '')
    .toLowerCase()
    .trim();
  const outcome = String(filters.outcome ?? '')
    .toLowerCase()
    .trim();
  const difficulty = String(filters.difficulty ?? '')
    .toLowerCase()
    .trim();
  const limit = Math.min(50, Math.max(1, Number(filters.limit ?? 20)));
  const queryTerms = query.split(' ').filter(Boolean);
  return cases
    .filter((item) =>
      filters.source === 'community'
        ? !item.demo_record
        : filters.source === 'examples'
          ? item.demo_record &&
            (filters.collection !== 'seed' || exampleIds.has(item.id))
          : true,
    )
    .map((item) => {
      const fields = [
        item.category,
        item.brand,
        item.model,
        item.product_name,
        item.problem_description,
        ...item.symptoms,
        item.outcome?.final_fix ?? '',
        ...(history?.get(item.id) ?? []),
        ...item.diagnostic_steps.flatMap((step) => [step.test, step.observed_result]),
        ...item.repair_attempts.flatMap((attempt) => [
          attempt.repair_description,
          ...attempt.parts_used,
        ]),
      ];
      const haystack = normalize(fields.join(' '));
      const haystackTerms = new Set(haystack.split(' '));
      const phraseMatch =
        ` ${haystack} `.includes(` ${query} `) ||
        matchesModelCode(item.model, compactQuery);
      const matches = queryTerms.filter((term) => haystackTerms.has(term));
      const ranking_reasons: string[] = [];
      let relevance = 0;
      function addPoints(label: string, points: number) {
        relevance += points;
        ranking_reasons.push(`${label} (+${points})`);
      }

      if (query && phraseMatch) addPoints('Full phrase match', 45);
      else if (matches.length)
        addPoints(`Matched “${matches.join('”, “')}”`, matches.length * 9);
      if (model && item.model.toLowerCase() === model)
        addPoints('Exact model match', 35);
      if (brand && item.brand.toLowerCase().includes(brand))
        addPoints('Brand match', 18);
      if (category && item.category.toLowerCase().includes(category))
        addPoints('Category match', 14);
      if (
        symptom &&
        item.symptoms.some((value) => value.toLowerCase().includes(symptom))
      )
        addPoints('Symptom match', 22);
      if (item.outcome?.outcome === 'fixed') addPoints('Fixed outcome', 12);
      if (item.outcome?.outcome === 'improved')
        addPoints('Improved outcome', 6);
      const votes = item.votes.worked_for_me;
      const feedback = Math.min(16, votes);
      if (feedback)
        addPoints(
          `${votes} “worked for me” ${votes === 1 ? 'vote' : 'votes'}${votes > feedback ? ' (capped)' : ''}`,
          feedback,
        );
      return {
        ...item,
        relevance,
        ranking_reasons,
        evidence: evidenceFor(item),
        queryMatches: phraseMatch || matches.length > 0,
      };
    })
    .filter(
      (item) =>
        (!query || item.queryMatches) &&
        (!category || item.category.toLowerCase().includes(category)) &&
        (!brand || item.brand.toLowerCase().includes(brand)) &&
        (!model || item.model.toLowerCase().includes(model)) &&
        (!symptom ||
          item.symptoms.some((value) =>
            value.toLowerCase().includes(symptom),
          )) &&
        (!outcome || item.outcome?.outcome === outcome) &&
        (!difficulty || item.difficulty === difficulty),
    )
    .sort((a, b) => b.relevance - a.relevance)
    .slice(0, limit)
    .map(({ queryMatches: _queryMatches, ...item }) => item);
}
