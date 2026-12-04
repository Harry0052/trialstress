import { type Locator, type Page, expect, test } from '@playwright/test';

test('loads cleanly, self-contained, with a build stamp and provenance', async ({ page, baseURL }) => {
  const errors: string[] = [];
  const foreign: string[] = [];
  const origin = new URL(baseURL ?? '').origin;
  page.on('console', (message) => {
    if (message.type() === 'error') errors.push(message.text());
  });
  page.on('pageerror', (error) => errors.push(String(error)));
  page.on('requestfailed', (request) => errors.push(`request failed: ${request.url()}`));
  page.on('request', (request) => {
    const url = new URL(request.url());
    if (url.protocol.startsWith('http') && url.origin !== origin) foreign.push(request.url());
  });

  await page.goto('./');
  await expect(page.locator('h1')).toBeVisible();
  await expect(page.locator('#result-table')).toBeVisible({ timeout: 120_000 });
  await expect(page.locator('footer')).toContainText(/commit [0-9a-f]{7}/);
  await expect(page.locator('footer')).toContainText('License');

  const version = await (await page.request.get('./version.json')).json();
  expect(version.commit).toMatch(/^[0-9a-f]{40}$/);

  await expect(page.locator('body')).not.toContainText('TODO');
  expect(errors, 'console errors and failed requests').toEqual([]);
  expect(foreign, 'requests to other origins').toEqual([]);
});

const row = (page: Page, name: string): Locator =>
  page.locator('#result-table tbody tr').filter({ has: page.getByRole('rowheader', { name, exact: true }) });

test('core feature: the real engine reproduces exact power and the real-trial dropout stress', async ({ page }) => {
  await page.goto('./');
  // The Python engine (Pyodide + NumPy + SciPy) starts, then runs the seeded default scenarios.
  await expect(page.locator('#result-table')).toBeVisible({ timeout: 120_000 });
  await expect(page.locator('#status')).toContainText('Engine: trialstress 0.2.0');
  // Baseline: seed 20261123, 2000 replications. The same count the command line prints.
  await expect(row(page, 'Rejections').locator('td').nth(0)).toHaveText('1,691 of 2,000');
  await expect(row(page, 'Exact power (applies only at full data)').locator('td').nth(0)).toHaveText('84.39%');
  await expect(row(page, 'Enrolled by readout').locator('td').nth(0)).toHaveText('100');
  // Stressed with the real placebo (32.6%) and high-dose (67.9%) dropout of the CDISC pilot study.
  await expect(row(page, 'Rejections').locator('td').nth(1)).toHaveText('975 of 2,000');
  await expect(row(page, 'Mean analyzable n (after dropout)').locator('td').nth(1)).toHaveText('49.9');
  await expect(row(page, 'Exact power (applies only at full data)').locator('td').nth(1)).toHaveText('not applicable');
  await expect(page.getByTestId('delta')).toHaveText('−35.8 pp');
  await expect(page.locator('.callout.simulated').first()).toContainText('Simulated outputs');
  // Real-data panel: the observed arm counts come from the verified tables.
  await expect(page.locator('#arm-table')).toContainText('Placebo');
  await expect(page.locator('#arm-table tbody tr').first()).toContainText('Placebo');
  await expect(page.locator('#arm-table')).toContainText('28');
  await expect(page.locator('#heldout-table tbody tr')).toHaveCount(6);
});

test('presets, resets and invalid inputs behave', async ({ page }) => {
  await page.goto('./');
  await expect(page.locator('#result-table')).toBeVisible({ timeout: 120_000 });
  await page.locator('#preset-reset').click();
  await expect(row(page, 'Change vs baseline').locator('td').nth(1)).toHaveText('+0.0 pp');
  await page.locator('#stress-dropout_control_pct').fill('100');
  await page.locator('#stress-dropout_treatment_pct').fill('100');
  await page.locator('#run').click();
  await expect(row(page, 'Invalid analyses').locator('td').nth(1)).toContainText('2,000 of 2,000');
  await expect(row(page, 'Conditional on a valid analysis').locator('td').nth(1)).toHaveText('none: no valid analysis');
  await page.locator('#stress-planned_n').fill('101');
  await page.locator('#run').click();
  await expect(page.locator('#error')).toContainText('planned_n');
});

test('usable at phone width', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('./');
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(overflow, 'horizontal overflow in px').toBeLessThanOrEqual(1);
});

test('still renders when the browser blocks storage', async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(window, 'localStorage', {
      get() {
        throw new DOMException('Access is denied for this document.', 'SecurityError');
      },
    });
  });
  await page.goto('./');
  await expect(page.locator('h1')).toBeVisible();
  await page.getByRole('button', { name: /theme/i }).click();
  await expect(page.locator('html')).toHaveAttribute('data-theme', /^(light|dark)$/);
});
