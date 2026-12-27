import { test, expect, type Page } from '@playwright/test';
import { mkdir } from 'node:fs/promises';
import { seedCases } from '../lib/seed-data';
import { MAX_JSON_BODY_BYTES } from '../lib/validation';

const caseInput = {
  category: 'Desk accessories',
  brand: 'Example',
  model: 'Practice',
  product_name: 'Cable clip',
  problem_description: 'Fictional practice: clip does not hold the cable.',
  symptoms: ['loose clip'],
  safety_classification: 'low_risk',
  practice: true,
};
async function create(page: Page, extra = {}) {
  const response = await page.request.post('/api/repairs', {
    data: { ...caseInput, ...extra },
  });
  expect(response.status()).toBe(201);
  return (await response.json()).repair as { id: string };
}

test('owner routes check edit access before reading malformed JSON', async ({
  page,
}) => {
  const denied = await page.request.post('/api/repairs/MS-1001/steps', {
    data: '{',
    headers: { 'Content-Type': 'application/json' },
  });
  expect(denied.status()).toBe(403);
});
test('ordinary browser completes the full journal, reloads saved evidence and exports JSON', async ({
  page,
}) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.goto('/repair/new');
  for (const [label, value] of Object.entries({
    Category: 'Desk accessories',
    Brand: 'Example',
    Model: 'Practice',
    'Product name': 'Cable clip',
    'Problem description': caseInput.problem_description,
  }))
    await page.getByLabel(label, { exact: true }).fill(value);
  await page.getByLabel('Symptoms').fill('loose clip');
  await page.getByLabel('This is a practice case').check();
  await page
    .getByRole('button', { name: 'Create repair case', exact: true })
    .click();
  await page.getByRole('link', { name: 'Open repair case' }).click();
  await expect(
    page.getByRole('heading', { name: 'Continue this case', exact: true }),
  ).toBeVisible();
  await page
    .getByText('1. Propose a diagnostic check', { exact: true })
    .click();
  await page
    .getByLabel('Diagnostic check', { exact: true })
    .fill('Inspect the external clip shape.');
  await page
    .getByLabel('Expected result', { exact: true })
    .fill('The clip matches the cable diameter.');
  await page
    .getByLabel('Reason for this check')
    .fill('Compare the fit without altering the clip.');
  await page.getByRole('button', { name: 'Save diagnostic check' }).click();
  await expect(page.locator('.timeline')).toContainText(
    'Inspect the external clip shape.',
  );
  await page.getByText('2. Record an observation', { exact: true }).click();
  await page
    .getByLabel('Observed result', { exact: true })
    .fill('Fictional example: the clip is too wide.');
  await page.getByLabel('Observation notes').fill('Practice data only.');
  await page.getByRole('button', { name: 'Save observation' }).click();
  await expect(page.locator('.timeline')).toContainText('the clip is too wide');
  await page.getByText('3. Record a repair attempt', { exact: true }).click();
  await page
    .getByLabel('What was attempted')
    .fill('Fictional example: tried a smaller clip.');
  await page.getByLabel('Parts used').fill('small clip');
  await page.getByLabel('Estimated cost (USD)', { exact: true }).fill('2');
  await page.getByRole('button', { name: 'Save repair attempt' }).click();
  await expect(page.locator('.timeline')).toContainText('tried a smaller clip');
  await page
    .getByText('4. Record or correct the outcome', { exact: true })
    .click();
  await page
    .getByRole('combobox', { name: 'Outcome', exact: true })
    .selectOption('fixed');
  await page
    .getByLabel('Final fix or conclusion')
    .fill('Fictional example: smaller clip fit correctly.');
  await page.getByLabel('Total cost (USD)', { exact: true }).fill('2');
  await page.getByLabel('Time spent (whole minutes)').fill('5');
  await page
    .getByLabel('Outcome notes')
    .fill('This is not a real repair report.');
  await page.getByRole('button', { name: 'Save outcome' }).click();
  await expect(page.locator('.timeline')).toContainText(
    'smaller clip fit correctly',
  );
  // Correct only the cost, leaving all other fields on their saved values.
  await expect(
    page.getByRole('combobox', { name: 'Outcome', exact: true }),
  ).toHaveValue('fixed');
  await page.getByLabel('Total cost (USD)', { exact: true }).fill('2.50');
  const correction = page.waitForResponse((response) =>
    response.url().endsWith('/outcome'),
  );
  await page.getByRole('button', { name: 'Save outcome' }).click();
  expect((await correction).ok()).toBe(true);
  await page.reload();
  await expect(page.locator('.timeline')).toContainText(
    'This is not a real repair report.',
  );
  const download = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('link', { name: 'Export case JSON' }).click(),
  ]);
  expect(download[0].suggestedFilename()).toMatch(/^pulse-MS-.*\.json$/);
  const result = await page.request.get(
    `${new URL(page.url()).pathname.replace('/repairs/', '/api/repairs/')}/export`,
  );
  const exported = await result.json();
  expect(exported.repair.outcome).toMatchObject({
    outcome: 'fixed',
    final_fix: 'Fictional example: smaller clip fit correctly.',
    cost: 2.5,
    time_minutes: 5,
    notes: 'This is not a real repair report.',
  });
  expect(exported.repair.demo_record).toBe(true);
  expect(exported.repair.diagnostic_steps[0].status).toBe('completed');
  expect(errors).toEqual([]);
  await mkdir('../../outputs', { recursive: true });
  await page.screenshot({
    path: '../../outputs/pulse-desktop.png',
    fullPage: true,
  });
});

test('failed outcome writes preserve the draft and correcting an outcome preserves earlier evidence', async ({
  page,
}) => {
  const repair = await create(page);
  const step = await page.request.post(`/api/repairs/${repair.id}/steps`, {
    data: {
      test: 'Fictional fit check.',
      expected_result: 'Clip fits.',
      reason: 'Practice only.',
    },
  });
  expect(step.status()).toBe(201);
  expect(
    (
      await page.request.post(`/api/repairs/${repair.id}/attempts`, {
        data: {
          repair_description: 'Fictional clip-size attempt.',
          parts_used: ['clip'],
          estimated_cost: 1,
          difficulty: 'easy',
        },
      })
    ).status(),
  ).toBe(201);
  await page.goto(`/repairs/${repair.id}`);
  await page
    .getByText('4. Record or correct the outcome', { exact: true })
    .click();
  const conclusion = page.getByLabel('Final fix or conclusion');
  await conclusion.fill('Fictional first outcome.');
  await page.getByLabel('Total cost (USD)', { exact: true }).fill('1');
  await page.getByLabel('Time spent (whole minutes)').fill('2');
  // Forward the request to actual D1 handlers with an invalid cost; do not mock a response.
  await page.route(`**/api/repairs/${repair.id}/outcome`, async (route) => {
    const input = route.request().postDataJSON();
    await route.continue({ postData: JSON.stringify({ ...input, cost: -1 }) });
  });
  const rejected = page.waitForResponse((response) =>
    response.url().endsWith(`/api/repairs/${repair.id}/outcome`),
  );
  await page.getByRole('button', { name: 'Save outcome' }).click();
  expect((await rejected).status()).toBe(400);
  await expect(conclusion).toHaveValue('Fictional first outcome.');
  expect(
    (await (await page.request.get(`/api/repairs/${repair.id}`)).json()).repair
      .outcome,
  ).toBeNull();
  await page.unroute(`**/api/repairs/${repair.id}/outcome`);
  await page.getByRole('button', { name: 'Save outcome' }).click();
  await expect(page.locator('.timeline')).toContainText(
    'Fictional first outcome.',
  );
  const stale = await page.context().newPage();
  await stale.goto(page.url());
  await stale.getByText('4. Record or correct the outcome').click();
  const cost = stale.getByLabel('Total cost (USD)', { exact: true });
  await expect(cost).toHaveValue('1');

  await conclusion.fill('Fictional corrected outcome.');
  await page.getByLabel('Total cost (USD)', { exact: true }).fill('3');
  await page.getByLabel('Time spent (whole minutes)').fill('4');
  await page.getByRole('button', { name: 'Save outcome' }).click();
  await expect(page.locator('.timeline')).toContainText(
    'Fictional corrected outcome.',
  );
  await page.reload();
  const saved = (
    await (await page.request.get(`/api/repairs/${repair.id}`)).json()
  ).repair;
  expect(saved.outcome.final_fix).toBe('Fictional corrected outcome.');
  expect(saved.outcome.cost).toBe(3);
  expect(saved.diagnostic_steps).toHaveLength(1);
  expect(saved.repair_attempts).toHaveLength(1);

  // A cost-only edit in the older tab must not revert the corrected outcome.
  const activity = async () =>
    (await (await page.request.get('/api/activity')).json()).activity;
  const before = await activity();
  await cost.fill('2.75');
  const conflict = stale.waitForResponse((r) => r.url().endsWith('/outcome'));
  await stale.getByRole('button', { name: 'Save outcome' }).click();
  expect((await conflict).status()).toBe(409);
  await expect(stale.getByRole('alert')).toContainText('saved outcome changed');
  await expect(cost).toHaveValue('2.75');
  const exported = await page.request.get(`/api/repairs/${repair.id}/export`);
  expect((await exported.json()).repair).toEqual(saved);
  expect(await activity()).toEqual(before);
  await stale.close();
});

test('another browser can read but cannot change an owned case; repeat feedback counts once', async ({
  page,
  browser,
}) => {
  const repair = await create(page);
  const other = await browser.newContext();
  const visitor = await other.newPage();
  await visitor.goto(`/repairs/${repair.id}`);
  await expect(
    visitor.getByText('Read-only in this browser.', { exact: false }),
  ).toBeVisible();
  const denied = await visitor.request.post(
    `/api/repairs/${repair.id}/outcome`,
    {
      data: {
        outcome: 'fixed',
        final_fix: 'A different visitor report',
        cost: 0,
        time_minutes: 0,
      },
    },
  );
  expect(denied.status()).toBe(403);
  for (let i = 0; i < 2; i++)
    expect(
      (
        await visitor.request.post(`/api/repairs/${repair.id}/votes`, {
          data: { vote_type: 'helpful' },
        })
      ).status(),
    ).toBe(200);
  const saved = await (
    await page.request.get(`/api/repairs/${repair.id}`)
  ).json();
  expect(saved.repair.votes.helpful).toBe(1);
  expect(saved.repair.outcome).toBeNull();
  expect(saved.can_edit).toBe(true);
  await other.close();
});

test('professional cases stay readable, reject diagnostic proposals and accept reported outcome', async ({
  page,
}) => {
  const repair = await create(page, {
    safety_classification: 'professional_recommended',
  });
  const result = await page.request.post(`/api/repairs/${repair.id}/steps`, {
    data: {
      test: 'Record a service appointment.',
      expected_result: 'Appointment recorded.',
      reason: 'A professional will assess the object.',
    },
  });
  expect(result.status()).toBe(403);
  expect(
    (
      await page.request.post(`/api/repairs/${repair.id}/outcome`, {
        data: {
          outcome: 'professional_repair_required',
          final_fix: 'Qualified service requested.',
          cost: 0,
          time_minutes: 0,
        },
      })
    ).status(),
  ).toBe(200);
  await page.goto(`/repairs/${repair.id}`);
  await expect(
    page.getByText('Qualified service recommended', { exact: true }),
  ).toBeVisible();
  await expect(
    page.getByText('1. Propose a diagnostic check', { exact: true }),
  ).toHaveCount(0);
});

test('search cards distinguish zero minutes from a missing outcome', async ({
  page,
}) => {
  const repairs = [
    { ...seedCases[0], outcome: { ...seedCases[0].outcome, time_minutes: 0 } },
    { ...seedCases[1], outcome: null },
  ];
  await page.route('**/api/repairs?**', (route) =>
    route.fulfill({ json: { repairs } }),
  );
  await page.goto('/repairs?source=examples');
  const cards = page.locator('.repair-card');
  await expect(cards.first()).toContainText('0 min');
  await expect(cards.last()).toContainText('— min');
});

test('empty community search offers fictional examples with the same filters', async ({
  page,
}) => {
  const query = 'analog-stick drift';
  const examples = page.getByRole('button', {
    name: 'Search fictional examples',
  });
  await page.goto('/repairs');
  await page.getByLabel('Search the repair memory').fill(query);
  await page.getByLabel('Category').selectOption('Game controllers');
  await page.getByLabel('Outcome').selectOption('fixed');
  await page.getByLabel('Difficulty').selectOption('easy');
  const searched = page.waitForResponse(/\/api\/repairs\?.*&query=/);
  await page.getByRole('button', { name: 'Apply filters' }).click();
  expect((await searched).ok()).toBe(true);
  await expect(page.getByText('0 repair cases')).toBeVisible();
  await expect(examples).toBeVisible();
  for (const width of [1280, 390, 320]) {
    await page.setViewportSize({ width, height: 844 });
    const panel = await page.locator('.empty-state').boundingBox();
    const button = await examples.boundingBox();
    if (!panel || !button) throw new Error('Missing empty state');
    expect(
      Math.abs(button.x + button.width / 2 - panel.x - panel.width / 2),
    ).toBeLessThan(1);
    expect(button.x).toBeGreaterThanOrEqual(0);
    expect(button.x + button.width).toBeLessThanOrEqual(width);
  }
  const switched = page.waitForResponse(/\/api\/repairs\?.*source=examples/);
  await examples.click();
  const params = new URL((await switched).url()).searchParams;
  expect(Object.fromEntries(params)).toMatchObject({
    source: 'examples',
    query,
    category: 'Game controllers',
    outcome: 'fixed',
    difficulty: 'easy',
  });
  const heading = page.locator('.results-heading h1');
  await expect(heading).toHaveText('1 repair case');
  await expect(page.locator('.filter-panel').getByRole('status')).toHaveText(
    'Current search · “analog-stick drift” · Game controllers · fixed · easy',
  );
  await page.reload();
  await expect(heading).toHaveText('1 repair case');
  await expect(page.getByLabel('Record source')).toHaveValue('examples');
  await expect(page.getByLabel('Search the repair memory')).toHaveValue(query);
  await expect(page.getByLabel('Category')).toHaveValue('Game controllers');
  await expect(page.getByLabel('Outcome')).toHaveValue('fixed');
  await expect(page.getByLabel('Difficulty')).toHaveValue('easy');
  await expect(
    page.getByText('Left analog stick drifts upward during gameplay'),
  ).toBeVisible();
  await expect(page.getByText(/COMMUNITY CASE/)).toHaveCount(0);
  await expect(examples).toHaveCount(0);
  await expect(page.locator('.repair-card')).toContainText(
    'EXAMPLE / PRACTICE',
  );

  await page.goto(
    '/repairs?source=examples&query=DualSense&category=Game+controllers',
  );
  await expect(heading).toHaveText('2 repair cases');
  await expect(page.getByLabel('Difficulty')).toHaveValue('');
  await page.getByRole('button', { name: 'Clear filters' }).click();
  await expect(page).not.toHaveURL(/category=/);
  await page.reload();
  await expect(page.getByLabel('Category')).toHaveValue('');
  await expect(heading).toHaveText('2 repair cases');

  await page.goto('/repairs?source=community&query=DualSense');
  await expect(heading).toHaveText('0 repair cases');
  await expect(examples).toBeVisible();
});

test('newcomer drift search separates practice from built-in cases', async ({
  page,
}) => {
  const description = 'Fictional verification run for analog-stick drift';
  await create(page, { problem_description: description });
  await page.goto('/repairs?query=analog-stick+drift');
  await page.getByRole('button', { name: 'Search fictional examples' }).click();
  const cards = page.locator('.repair-card');
  await expect(cards.first()).toContainText(
    'Left analog stick drifts upward during gameplay',
  );
  await expect(cards.nth(1)).toContainText(
    'Character walks right without input',
  );
  await expect(cards.first().locator('.ranking-reasons')).toHaveText(
    'Why this rank · Matched “analog”, “stick”, “drift” (+27) · Fixed outcome (+12) · 12 “worked for me” votes (+12)',
  );
  await expect(cards.nth(1).locator('.ranking-reasons')).toHaveText(
    'Why this rank · Matched “stick”, “drift” (+18) · Fixed outcome (+12) · 20 “worked for me” votes (capped) (+16)',
  );
  await expect(cards.filter({ hasText: description })).toHaveCount(0);
  await page.getByLabel('Record source').selectOption('examples-practice');
  await expect(
    cards.filter({ hasText: description }).first().locator('.ranking-reasons'),
  ).toHaveText('Why this rank · Full phrase match (+45)');
  await page.reload();
  await expect(cards.filter({ hasText: description }).first()).toBeVisible();
  await page.goto('/repairs?source=examples');
  await expect(cards.first()).toBeVisible();
  await expect(cards.filter({ hasText: description })).toHaveCount(0);
});

test('empty search parameters cannot bypass source and limit validation', async ({
  request,
}) => {
  for (const query of ['source=', 'limit=']) {
    const response = await request.get('/api/repairs?' + query);
    expect(response.status()).toBe(400);
  }
});

test('statistics exclude practice and example data, search never substitutes examples on failure', async ({
  page,
}) => {
  const before = (await (await page.request.get('/api/statistics')).json())
    .statistics;
  await create(page);
  const after = (await (await page.request.get('/api/statistics')).json())
    .statistics;
  expect(after.total_repair_cases).toBe(before.total_repair_cases);
  expect(after.example_cases).toBe(before.example_cases + 1);
  await page.goto('/repairs?source=examples');
  await expect(page.locator('.repair-card').first()).toBeVisible();
  await page.getByLabel('Record source').selectOption('community');
  await expect(
    page.locator('.repair-card').filter({ hasText: 'EXAMPLE / PRACTICE' }),
  ).toHaveCount(0);
  await page.route('**/api/repairs?**', (route) =>
    route.fulfill({ status: 503, json: { error: 'Unavailable' } }),
  );
  await page.getByRole('button', { name: 'Search', exact: true }).click();
  await expect(
    page.getByText('Search is unavailable.', { exact: false }),
  ).toBeVisible();
  await expect(page.locator('.repair-card')).toHaveCount(0);
  await expect(page.getByText('No matching repair evidence yet')).toHaveCount(
    0,
  );
  await expect(
    page.getByRole('button', { name: 'Search fictional examples' }),
  ).toHaveCount(0);
});

test('ten tool adapters return parseable complete JSON and update the visible case', async ({
  page,
}) => {
  // Test-only registry capture; native browser registration is verified separately after publication.
  await page.addInitScript(() => {
    const registry = new Map<string, WebMcpTool>();
    Object.defineProperty(document, 'modelContext', {
      configurable: true,
      value: {
        registerTool: async (
          tool: WebMcpTool,
          options?: { signal?: AbortSignal },
        ) => {
          registry.set(tool.name, tool);
          options?.signal?.addEventListener('abort', () =>
            registry.delete(tool.name),
          );
        },
      },
    });
    Object.defineProperty(window, 'pulseTestTools', { value: registry });
  });
  await page.goto('/');
  await expect(page.getByText('10 WebMCP tools registered')).toBeVisible();
  async function call(name: string, input: Record<string, unknown>) {
    return page.evaluate(
      async ({ name, input }) => {
        const registry = (
          window as unknown as { pulseTestTools: Map<string, WebMcpTool> }
        ).pulseTestTools;
        return JSON.parse(String(await registry.get(name)!.execute(input)));
      },
      { name, input },
    );
  }
  const search = await call('search_repairs', {
    source: 'examples',
    limit: 20,
  });
  expect(search.repairs).toHaveLength(20);
  const created = await call('create_repair_case', caseInput);
  const id = created.case.case_id;
  await page.goto(`/repairs/${id}`);
  await expect(page.getByText('10 WebMCP tools registered')).toBeVisible();
  const step = await call('add_diagnostic_step', {
    case_id: id,
    test: 'Inspect the external clip shape.',
    expected_result: 'Shape is intact.',
    reason: 'Check the visible shape first.',
  });
  await call('add_diagnostic_result', {
    case_id: id,
    step_id: step.diagnostic_step.id,
    observed_result: 'Fictional observation: shape is intact.',
    notes: 'Practice only.',
  });
  await call('record_repair_attempt', {
    case_id: id,
    repair_description: 'Fictional attempt: changed clip size.',
    parts_used: ['clip'],
    estimated_cost: 1,
    difficulty: 'easy',
  });
  await call('record_repair_outcome', {
    case_id: id,
    outcome: 'fixed',
    final_fix: 'Fictional outcome: clip fits.',
    cost: 1,
    time_minutes: 2,
    notes: 'Practice only.',
  });
  await expect(page.locator('.timeline')).toContainText(
    'Fictional outcome: clip fits.',
  );
  await call('mark_case_helpful', { case_id: id, vote_type: 'helpful' });
  const full = await call('get_repair_case', { case_id: id });
  expect(full.outcome_record.notes).toBe('Practice only.');
  expect(full.can_edit).toBe(true);
  expect(await call('list_common_failures', {})).toHaveProperty(
    'sample_limit',
    50,
  );
  expect(await call('get_repair_statistics', {})).toHaveProperty(
    'example_cases',
  );
  const rejected = await page.evaluate(async () => {
    try {
      await (
        window as unknown as { pulseTestTools: Map<string, WebMcpTool> }
      ).pulseTestTools
        .get('search_repairs')!
        .execute({ limit: 999 });
      return false;
    } catch {
      return true;
    }
  });
  expect(rejected).toBe(true);
});

test('mobile navigation and public pages render without overflow or console errors', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.goto('/');
  await expect(
    page.getByLabel('Reported community statistics'),
  ).not.toContainText('—');
  await page.getByLabel('Open navigation').click();
  await page
    .locator('.mobile-menu')
    .getByRole('link', { name: 'Explore Repairs' })
    .click();
  await page.getByLabel('Record source').selectOption('examples');
  await expect(page.locator('.repair-card').first()).toBeVisible();
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth,
    ),
  ).toBe(true);
  await mkdir('../../outputs', { recursive: true });
  await page.screenshot({
    path: '../../outputs/pulse-mobile.png',
    fullPage: false,
  });
  for (const url of ['/dashboard', '/webmcp', '/about']) {
    await page.goto(url);
    if (url === '/webmcp') {
      await expect(
        page.getByText('WebMCP not detected', { exact: true }),
      ).toBeVisible();
      await expect(
        page.locator('.tool-row').getByText('Unavailable', { exact: true }),
      ).toHaveCount(10);
      await expect(
        page.locator('.tool-row').getByText('Registered', { exact: true }),
      ).toHaveCount(0);
    }
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= window.innerWidth,
      ),
    ).toBe(true);
  }
  expect(errors).toEqual([]);
});

test('create route rejects oversized JSON before parsing', async ({ page }) => {
  const response = await page.request.post('/api/repairs', {
    data: { ...caseInput, padding: 'x'.repeat(MAX_JSON_BODY_BYTES) },
  });
  expect(response.status()).toBe(413);
});

test('search finds checks, observations and parts without returning full journals', async ({
  request,
}) => {
  for (const [query, id] of [
    ['touching', 'MS-1001'],
    ['discontinuity', 'MS-1003'],
    ['solder', 'MS-1002'],
  ]) {
    const response = await request.get('/api/repairs', {
      params: { source: 'examples', collection: 'seed', query },
    });
    expect(response.ok()).toBeTruthy();
    const { repairs } = await response.json();
    expect(repairs).toContainEqual(
      expect.objectContaining({
        id,
        diagnostic_steps: [],
        repair_attempts: [],
      }),
    );
  }
});

test('private guided repair records a local outcome and publishes nothing', async ({
  page,
}) => {
  await page.goto('/');
  await expect(
    page.getByRole('link', { name: 'Try a private guided practice repair' }),
  ).toBeVisible();
  await page.goto('/repairs?source=examples&query=CFI-ZCT');
  await page
    .getByRole('link', { name: 'Try a private guided practice repair' })
    .click();
  await expect(page).toHaveURL(/\/practice(?:\.html)?$/);
  const mutations: string[] = [];
  page.on('request', (request) => {
    if (request.method() !== 'GET') mutations.push(request.url());
  });
  await page.getByRole('button', { name: 'Record problem' }).click();
  await page.getByRole('button', { name: 'Record observation' }).click();
  await page
    .getByLabel('Verification outcome')
    .selectOption('Resolved in fictional check');
  await page.getByRole('button', { name: 'Finish practice repair' }).click();
  await expect(page.locator('#report')).toContainText(
    'Resolved in fictional check',
  );
  await expect(page.locator('#report')).toContainText('Nothing published');
  expect(mutations).toEqual([]);
});

const driftSearch = '/repairs?source=examples&query=CFI-ZCT';
const searchApi = '/api/repairs?*';

test('search recovers from HTML 503s with current filters and keyboard retry', async ({
  page,
  baseURL,
}) => {
  expect(baseURL).toMatch(/^http:\/\/(?:localhost|127\.0\.0\.1):\d+\/?$/);
  const requests: URLSearchParams[] = [];
  let offline = true;
  await page.route(searchApi, (route) => {
    const request = route.request();
    expect(request.method()).toBe('GET');
    requests.push(new URL(request.url()).searchParams);
    return offline
      ? route.fulfill({
          status: 503,
          contentType: 'text/html',
          body: '<h1>Proxy details</h1>',
        })
      : route.continue();
  });
  await page.goto(driftSearch);
  const query = page.getByLabel('Search the repair memory');
  const cards = page.locator('.repair-card');
  const alert = page.getByRole('alert');
  const retry = page.getByRole('button', { name: 'Retry search' });
  await expect(alert).toContainText('temporarily');
  await expect(query).toHaveValue('CFI-ZCT');
  await expect(page.getByText(/Proxy details|No matching repair/)).toHaveCount(
    0,
  );
  await expect(cards).toHaveCount(0);
  expect(requests).toHaveLength(1);

  offline = false;
  await retry.press('Enter');
  await expect(cards).toHaveCount(2);
  await expect(alert).toHaveCount(0);
  offline = true;
  await query.fill('stick drift');
  await page.getByLabel('Category').selectOption('Game controllers');
  await page.getByLabel('Outcome').selectOption('fixed');
  await page.getByLabel('Difficulty').selectOption('easy');
  await query.press('Enter');
  await expect(alert).toContainText('temporarily');
  await expect(page.getByText(/stale/i)).toBeVisible();
  await expect(cards).toHaveCount(2);
  await expect(query).toHaveValue('stick drift');
  await query.fill('DualSense');
  await page.keyboard.press('Tab');
  await page.keyboard.press('Tab');
  await expect(retry).toBeFocused();
  expect(requests).toHaveLength(3);
  offline = false;
  await page.keyboard.press('Enter');
  await expect(cards).toHaveCount(1);
  await expect(cards).toContainText('Left analog stick');
  await expect(page.getByText(/stale/i)).toHaveCount(0);
  await expect(retry).toHaveCount(0);
  expect(requests).toHaveLength(4);
  expect(Object.fromEntries(requests[3])).toMatchObject({
    query: 'DualSense',
    category: 'Game controllers',
    outcome: 'fixed',
    difficulty: 'easy',
    source: 'examples',
    collection: 'seed',
    limit: '50',
  });
  await expect(page).toHaveURL(/query=DualSense/);
});

test('search distinguishes rejected requests and malformed responses', async ({
  page,
  baseURL,
}) => {
  expect(baseURL).toMatch(/^http:\/\/(?:localhost|127\.0\.0\.1):\d+\/?$/);
  for (const [status, body, message] of [
    [400, '<p>Proxy details</p>', 'rejected'],
    [200, '<p>Proxy details</p>', 'invalid response'],
    [200, '{"repairs":[{}]}', 'invalid response'],
  ] as const) {
    await page.route(searchApi, (route) => route.fulfill({ status, body }), {
      times: 1,
    });
    await page.goto(driftSearch);
    await expect(page.getByRole('alert')).toContainText(message);
    await expect(
      page.getByText(/Proxy details|No matching repair|Retry search/),
    ).toHaveCount(0);
  }
});

test('a late 503 cannot replace a newer search', async ({ page, baseURL }) => {
  expect(baseURL).toMatch(/^http:\/\/(?:localhost|127\.0\.0\.1):\d+\/?$/);
  const pending = Promise.withResolvers<void>();
  await page.route(
    searchApi,
    async (route) => {
      await pending.promise;
      await route.fulfill({ status: 503, body: 'Unavailable' });
    },
    { times: 1 },
  );
  const first = page.waitForRequest(searchApi);
  await page.goto(driftSearch);
  const request = await first;
  const query = page.getByLabel('Search the repair memory');
  await query.fill('1914');
  await query.press('Enter');
  const heading = page.locator('.results-heading h1');
  await expect(heading).toHaveText('1 repair case');
  pending.resolve();
  await (await request.response())?.finished();
  await expect(heading).toHaveText('1 repair case');
  await expect(page.getByRole('alert')).toHaveCount(0);
});
