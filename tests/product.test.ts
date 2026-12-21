import test from 'node:test';
import assert from 'node:assert/strict';
import { summarizeCases } from '../lib/statistics.ts';
import { seedCases } from '../lib/seed-data.ts';
import { rankRepairCases } from '../lib/search.ts';
import { parseCreateCase, parseOutcome } from '../lib/validation.ts';
import { webMcpToolContracts } from '../lib/webmcp-contracts.ts';
import { validateToolInput } from '../lib/tool-input.ts';
import { readSession } from '../lib/session.ts';

void test('statistics exclude examples, cover over 50 cases and use only completed outcomes', () => {
  const cases = Array.from({ length: 63 }, (_, index) => ({
    ...structuredClone(seedCases[0]),
    id: `MS-${index}`,
    demo_record: false,
  }));
  cases[0].outcome = null;
  const stats = summarizeCases([...cases, ...seedCases]);
  assert.equal(stats.total_repair_cases, 63);
  assert.equal(stats.completed_cases, 62);
  assert.equal(stats.success_rate, 100);
  assert.equal(stats.example_cases, 30);
  assert.equal(stats.median_recorded_cost, cases[1].outcome?.cost);
  assert.equal(summarizeCases(seedCases).success_rate, null);
});
void test('examples are an explicit search source and recorded cost is not a made-up range', () => {
  assert.equal(rankRepairCases(seedCases, { source: 'community' }).length, 0);
  const [result] = rankRepairCases(seedCases, {
    source: 'examples',
    query: 'stick, drift!',
  });
  assert.ok(result);
  assert.equal(result.evidence.recorded_cost, `$${result.outcome?.cost}`);
});
void test('search normalizes punctuation and limits partial matches to model identifiers', () => {
  const search = (query: string) =>
    rankRepairCases(seedCases, { source: 'examples', query });
  const drift = search('stick drift');
  assert.equal(drift.length, 4);
  assert.deepEqual(search('stick-drift'), drift);
  assert.deepEqual(search('joy con'), search('Joy-Con'));
  const models = rankRepairCases(seedCases, {
    source: 'examples',
    model: 'CFI-ZCT',
  }).map(({ id }) => id);
  assert.equal(models.length, 2);
  for (const query of ['CFI-ZCT', 'cfi zct', 'CFIZCT', 'ZCT1']) {
    assert.deepEqual(
      search(query).map(({ id }) => id),
      models,
    );
  }
  for (const query of ['---', 'a', 'CF', 'drif', 'mast']) {
    assert.deepEqual(search(query), []);
  }
});
void test('search keeps non-Latin terms and matches equivalent accented text', () => {
  const item = { ...seedCases[0], product_name: '電池', brand: 'Café' };
  const search = (query: string) => rankRepairCases([item], { query });
  assert.equal(search('電池').length, 1);
  assert.equal(search('電源').length, 0);
  assert.equal(search('CAFE\u0301').length, 1);
  assert.equal(search('caf').length, 0);
});
void test('curated examples exclude verification and practice before ranking and limiting', () => {
  const lookup = seedCases[0];
  const legacy = { ...lookup, id: 'MS-FF8FKZ' };
  const practice = { ...lookup, id: 'MS-PRACTICE' };
  const cases = [legacy, practice, lookup];
  const filters = { source: 'examples', query: 'analog-stick drift' };
  const curated = rankRepairCases(cases, {
    ...filters,
    collection: 'seed',
    limit: 1,
  });
  assert.deepEqual(
    curated.map(({ id }) => id),
    [lookup.id],
  );
  assert.equal(rankRepairCases(cases, filters).length, cases.length);
  assert.equal(rankRepairCases(cases, { source: 'community' }).length, 0);
  assert.deepEqual(rankRepairCases([], { ...filters, collection: 'seed' }), []);
});

void test('practice flag and integer time are validated', () => {
  const input = { ...seedCases[0], practice: true };
  assert.equal(parseCreateCase(input).practice, true);
  assert.throws(() => parseCreateCase({ ...input, practice: 'true' }));
  assert.throws(() =>
    parseOutcome({ ...seedCases[0].outcome, time_minutes: 1.5 }),
  );
});
void test('tool input validation rejects wrong types, unknown keys and out-of-range search', () => {
  assert.throws(() =>
    validateToolInput(webMcpToolContracts.searchRepairs.inputSchema, {
      limit: 21,
    }),
  );
  assert.throws(() =>
    validateToolInput(webMcpToolContracts.searchRepairs.inputSchema, {
      source: 'fake',
    }),
  );
  assert.throws(() =>
    validateToolInput(webMcpToolContracts.getRepairStatistics.inputSchema, {
      extra: true,
    }),
  );
  assert.throws(() =>
    validateToolInput(webMcpToolContracts.getRepairCase.inputSchema, {}),
  );
  validateToolInput(webMcpToolContracts.searchRepairs.inputSchema, {
    source: 'examples',
    limit: 20,
  });
});
void test('browser editing key is opaque, hashed, and stable across requests', async () => {
  const session = (await readSession(new Request('https://pulse.test'), true))!;
  assert.match(session.cookie, /HttpOnly; SameSite=Strict/);
  assert.match(session.cookie, /Secure/);
  assert.ok(!session.cookie.includes(session.id));
  const restored = await readSession(
    new Request('https://pulse.test', { headers: { cookie: session.cookie } }),
    false,
  );
  assert.equal(restored?.id, session.id);
  assert.equal(
    await readSession(new Request('https://pulse.test'), false),
    null,
  );
});
