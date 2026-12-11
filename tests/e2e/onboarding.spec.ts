import { expect, test } from '@playwright/test';

const languages = [
  { code: 'en', direction: 'ltr' },
  { code: 'fa', direction: 'rtl' },
] as const;

async function prepareFirstRun(page: import('@playwright/test').Page, language: 'en' | 'fa') {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.addInitScript(({ language }) => {
    localStorage.removeItem('forge-ai.onboarding-complete');
    localStorage.setItem('forge-ai.settings.v1', JSON.stringify({
      profiles: [{ id: 'p', name: 'OpenAI', kind: 'openai-compatible', baseUrl: 'https://api.openai.com/v1', model: 'gpt-4.1-mini', customHeaders: {}, temperature: 0.7, maxTokens: 4096, timeoutMs: 120000 }],
      activeProfileId: 'p', language, theme: 'light', usePersianDigits: false, replyInUiLanguage: true,
    }));
    localStorage.setItem('forge-ai.sessions.v1', '[]');
  }, { language });
  await page.route('**/v1/models', route => route.fulfill({ json: { data: [{ id: 'qwen2.5-coder:7b', name: 'Qwen 2.5 Coder' }] } }));
  await page.goto('/');
  await expect(page.getByTestId('onboarding-provider')).toBeVisible();
  await expect(page.locator('html')).toHaveAttribute('dir', language === 'fa' ? 'rtl' : 'ltr');
}

test('first-run demo opens in one tap', async ({ page }) => {
  await prepareFirstRun(page, 'en');
  await page.getByTestId('onboarding-demo').click();
  await expect(page.getByText('Interactive demo')).toBeVisible();
  await expect(page.getByText('Permission required')).toBeVisible();
  await expect(page.locator('.diff-file').getByText('src/greeting.ts', { exact: true })).toBeVisible();
});

for (const language of languages) {
  test(`first-run setup completes in three steps at 390px (${language.code})`, async ({ page }) => {
    await prepareFirstRun(page, language.code);
    await page.getByTestId('onboarding-provider').selectOption('ollama');
    await page.getByTestId('onboarding-next').click();
    await expect(page.getByTestId('onboarding-api-key')).toBeVisible();
    await page.getByTestId('onboarding-next').click();
    await expect(page.getByTestId('onboarding-model')).toBeVisible();
    await page.getByTestId('onboarding-fetch-models').click();
    await expect(page.getByTestId('onboarding-model-picker')).toBeVisible();
    await page.getByTestId('onboarding-model-picker').selectOption('qwen2.5-coder:7b');
    await page.getByTestId('onboarding-finish').click();
    await expect(page.locator('.onboarding-modal')).toHaveCount(0);
    await expect(page.locator('.composer-box textarea')).toBeVisible();
    const settings = await page.evaluate(() => JSON.parse(localStorage.getItem('forge-ai.settings.v1')!));
    expect(settings.profiles.find((item: { id: string }) => item.id === settings.activeProfileId)?.model).toBe('qwen2.5-coder:7b');
    await expect(page.locator('html')).toHaveAttribute('dir', language.direction);
  });
}

test('user can switch interface language to Persian', async ({ page }) => {
  await prepareFirstRun(page, 'en');
  await page.getByTestId('onboarding-demo').click();
  await page.locator('.chat-topbar').getByRole('button', { name: 'Settings', exact: true }).click();
  await page.getByTestId('tab-more').click();
  await page.getByRole('dialog', { name: 'Settings' }).getByRole('combobox', { name: 'Language', exact: true }).selectOption('fa');
  await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
  await expect(page.getByRole('heading', { name: 'تنظیمات' })).toBeVisible();
});

test('settings opens in the simple view and keeps technical controls under Advanced', async ({ page }) => {
  await prepareFirstRun(page, 'en');
  await page.getByTestId('onboarding-demo').click();
  await page.locator('.chat-topbar').getByRole('button', { name: 'Settings', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Settings' });
  await expect(dialog.getByRole('combobox', { name: 'Choose a provider preset' })).toBeVisible();
  await expect(dialog.getByLabel('API key', { exact: true })).toBeVisible();
  await expect(dialog.getByLabel('Model name')).toBeVisible();
  await expect(dialog.locator('.settings-advanced')).toBeHidden();
  await expect(dialog.getByLabel('Maximum output tokens', { exact: true })).not.toBeVisible();
  await dialog.getByTestId('tab-advanced').click();
  await expect(dialog.getByLabel('Maximum output tokens')).toBeVisible();
});

test('chat starts with one clear next action and no unavailable run-mode control', async ({ page }) => {
  await prepareFirstRun(page, 'en');
  await page.locator('.onboarding-close').click();
  await expect(page.locator('.mode-select, .android-mode-notice, .suggestion-grid')).toHaveCount(0);
  await expect(page.getByText('Type below to start a chat with your selected model.')).toBeVisible();
});

test('memory stays disabled when an OS key store is unavailable', async ({ page }) => {
  await prepareFirstRun(page, 'en');
  await page.getByTestId('onboarding-demo').click();
  await page.locator('.chat-topbar').getByRole('button', { name: 'Settings', exact: true }).click();
  await page.getByTestId('tab-memory').click();
  await page.getByRole('button', { name: 'Memory', exact: true }).click();
  const memory = page.getByRole('dialog', { name: 'Memory' });
  await expect(memory.getByText('Encrypted memory needs an operating-system key store.')).toBeVisible();
  await expect(memory.getByRole('checkbox', { name: 'Enable memory' })).toBeDisabled();
});

test('settings categories preserve provider draft and hide unrelated controls', async ({ page }) => {
  await prepareFirstRun(page, 'en');
  await page.getByTestId('onboarding-demo').click();
  await page.locator('.topbar-settings').click();
  const dialog = page.getByRole('dialog', { name: 'Settings' });
  await expect(dialog.locator('.settings-category-nav button')).toHaveCount(8);
  await dialog.getByLabel('Model name', { exact: true }).fill('draft-model');
  await dialog.getByTestId('tab-files').click();
  await expect(dialog.getByRole('button', { name: 'Export profiles and settings' })).toBeVisible();
  await expect(dialog.getByLabel('Model name', { exact: true })).toHaveCount(0);
  await dialog.getByTestId('tab-more').click();
  await dialog.getByRole('combobox', { name: 'Theme', exact: true }).selectOption('dark');
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  await dialog.getByTestId('tab-connection').click();
  await expect(dialog.getByLabel('Model name', { exact: true })).toHaveValue('draft-model');
  await expect(dialog.getByRole('button', { name: 'Save provider', exact: true })).toBeVisible();
});
