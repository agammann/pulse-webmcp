import { expect, test } from '@playwright/test';

test('homepage retries unavailable statistics without losing the search draft', async ({
  page,
}) => {
  const requests: string[] = [];
  const retryResponse = Promise.withResolvers<void>();
  await page.route('**/api/statistics', async (route) => {
    requests.push(route.request().method());
    if (requests.length === 1) return route.fulfill({ status: 503 });
    await retryResponse.promise;
    const statistics = {
      total_repair_cases: 8,
      successful_repairs: 0,
      example_cases: 30,
    };
    await route.fulfill({ json: { ok: true, statistics } });
  });

  await page.goto('/');
  const totals = page
    .getByLabel('Reported community statistics')
    .locator('strong');
  const search = page.getByRole('textbox', { name: 'Search repairs' });
  const retry = page.getByRole('button', { name: 'Retry statistics' });
  const status = page.getByRole('status');
  await expect(page.getByText(/Statistics unavailable/)).toBeVisible();
  await expect(totals).toHaveText(['—', '—', '—']);
  await search.fill('stick drift');
  await expect(retry).toHaveAttribute('type', 'button');
  await expect(status).toHaveText('Statistics unavailable.');
  expect(requests).toEqual(['GET']);

  await retry.press('Enter');
  await expect.poll(() => requests.length).toBe(2);
  await expect(retry).toBeDisabled();
  await expect(status).toHaveText('Retrying statistics…');
  await expect(totals).toHaveText(['—', '—', '—']);
  retryResponse.resolve();

  await expect(totals).toHaveText(['8', '0', '30']);
  await expect(status).toHaveText(
    'Self-reported outcomes. Examples and practice cases are excluded from community totals.',
  );
  await expect(retry).toHaveCount(0);
  await expect(search).toHaveValue('stick drift');
  expect(requests).toEqual(['GET', 'GET']);
});

test('incomplete statistics keep totals unknown and offer a retry', async ({
  page,
}) => {
  await page.route('**/api/statistics', (route) =>
    route.fulfill({ json: { statistics: { example_cases: 30 } } }),
  );
  await page.goto('/');
  await expect(
    page.getByRole('button', { name: 'Retry statistics' }),
  ).toBeEnabled();
  await expect(page.locator('.hero-stats strong')).toHaveText(['—', '—', '—']);
});
