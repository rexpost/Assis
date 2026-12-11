import { expect, test } from '@playwright/test';

test('provider profile and encrypted preview credential persist across reload', async ({ page }) => {
  // Seed the migration fixture before application hydration, once per browser context.
  await page.addInitScript(() => {
    if (sessionStorage.getItem('stage-c-storage-seeded')) return;
    sessionStorage.setItem('stage-c-storage-seeded', '1');
    localStorage.setItem('forge-ai.onboarding-complete', '1');
    localStorage.setItem('forge-ai.settings.v1', JSON.stringify({ profiles: [{ id: 'c0-test', name: 'Test provider', kind: 'openai-compatible', baseUrl: 'https://example.test/v1', model: 'initial', customHeaders: {}, temperature: 0.7, maxTokens: 4096, timeoutMs: 120000 }], activeProfileId: 'c0-test', language: 'en', theme: 'dark', usePersianDigits: false, replyInUiLanguage: true }));
  });
  await page.goto('/');
  await page.locator('.chat-topbar').getByRole('button', { name: 'Settings', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Settings' });
  await dialog.locator('details.settings-advanced > summary').click();
  await expect(dialog.getByLabel('Base URL', { exact: true })).toHaveValue('https://example.test/v1');
  await dialog.getByLabel('API key', { exact: true }).fill('test-only-c0-credential');
  await dialog.getByLabel('Model name', { exact: true }).fill('persisted-model');
  await dialog.getByRole('button', { name: 'Save provider', exact: true }).click();
  await expect(dialog.getByRole('status')).toContainText('encrypted browser storage');
  expect(await page.evaluate(() => JSON.stringify(localStorage))).not.toContain('test-only-c0-credential');
  await page.reload();
  await page.locator('.chat-topbar').getByRole('button', { name: 'Settings', exact: true }).click();
  await expect(dialog.getByLabel('Model name', { exact: true })).toHaveValue('persisted-model');
  await expect(dialog.getByLabel('API key', { exact: true })).toHaveValue('••••••••');
  await page.route('https://example.test/v1/models', async route => {
    expect(route.request().headers().authorization).toBe('Bearer test-only-c0-credential');
    await route.fulfill({ json: { data: [{ id: 'persisted-model' }] } });
  });
  const [request] = await Promise.all([
    page.waitForRequest('https://example.test/v1/models', { timeout: 10000 }),
    dialog.getByRole('button', { name: 'Fetch models', exact: true }).click(),
  ]);
  expect(request.headers().authorization).toBe('Bearer test-only-c0-credential');
  await expect(dialog.getByRole('status')).toContainText('1');
});
