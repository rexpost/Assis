import { expect, test, type Page, type TestInfo } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';

const widths = [360, 390, 768, 1280] as const;
const languages = ['en', 'fa'] as const;
const themes = ['light', 'dark'] as const;

async function prepare(page: Page, language: 'en' | 'fa', theme: 'light' | 'dark', width: number) {
  await page.setViewportSize({ width, height: 900 });
  await page.addInitScript(({ language, theme }) => {
    const profile = { id: 'p', name: 'Synthetic provider', kind: 'openai-compatible', baseUrl: location.origin + '/v1', model: 'text-test', customHeaders: {}, temperature: 0, maxTokens: 4096, timeoutMs: 30000 };
    const markdown = [
      '# Long visual fixture',
      ...Array.from({ length: 16 }, (_, index) => `Paragraph ${index + 1}: ${'A long sentence with mixed English, فارسی, numbers 12345, and punctuation. '.repeat(3)}`),
      '```typescript\nexport function visualFixture(value: string) {\n  return value.trim().toUpperCase();\n}\n```',
      '| Column A | Column B | Column C |\n|---|---|---|\n| one | two | three |\n| four | five | six |',
    ].join('\n\n');
    localStorage.setItem('forge-ai.onboarding-complete', '1');
    localStorage.setItem('forge-ai.settings.v1', JSON.stringify({ profiles: [profile], activeProfileId: 'p', language, theme, usePersianDigits: false, replyInUiLanguage: true }));
    localStorage.setItem('forge-ai.sessions.v1', JSON.stringify([{ id: 'visual', title: 'Visual fixture', profileId: 'p', mode: 'chat-only', createdAt: 1, updatedAt: 2, pinned: false, messages: [
      { id: 'u1', role: 'user', content: 'Please inspect this long formatted example.', status: 'complete', createdAt: 1 },
      { id: 'a1', role: 'assistant', content: markdown, status: 'complete', createdAt: 2 },
    ] }]));
    const originalFetch = window.fetch.bind(window);
    window.fetch = async (input, init) => {
      const url = typeof input === 'string' ? input : input instanceof Request ? input.url : String(input);
      if (!url.endsWith('/v1/chat/completions')) return originalFetch(input, init);
      const encoder = new TextEncoder();
      let index = 0;
      return new Response(new ReadableStream({
        pull(controller) {
          if (index >= 80) { controller.enqueue(encoder.encode('data: [DONE]\n\n')); controller.close(); return; }
          controller.enqueue(encoder.encode(`data: ${JSON.stringify({ choices: [{ delta: { content: `stream-${index} ${'long response content '.repeat(3)}` } }] })}\n\n`));
          index++;
          return new Promise(resolve => setTimeout(resolve, 14));
        },
      }), { headers: { 'Content-Type': 'text/event-stream' } });
    };
  }, { language, theme });
  await page.route('**/v1/models', route => route.fulfill({ json: { data: [{ id: 'text-test', name: 'Synthetic model' }] } }));
  await page.goto('/');
  await expect(page.locator('.composer-box textarea')).toBeVisible();
  await expect(page.locator('.code-block-wrap')).toBeVisible({ timeout: 15000 });
}

async function capture(page: Page, testInfo: TestInfo, name: string) {
  const file = testInfo.outputPath(`${name}.png`);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  await page.screenshot({ path: file, animations: 'disabled' });
}

for (const width of widths) {
  for (const language of languages) {
    for (const theme of themes) {
      test(`@visual visual audit captures chat/settings/model/attachments ${width}px ${language} ${theme}`, async ({ page }, testInfo) => {
        await prepare(page, language, theme, width);
        const suffix = `${width}-${language}-${theme}`;
        await capture(page, testInfo, `chat-${suffix}`);

        await page.locator('.topbar-settings').click();
        await expect(page.getByRole('dialog', { name: language === 'fa' ? 'تنظیمات' : 'Settings' })).toBeVisible();
        await capture(page, testInfo, `settings-${suffix}`);
        await page.keyboard.press('Escape');
        await expect(page.getByRole('dialog', { name: language === 'fa' ? 'تنظیمات' : 'Settings' })).toHaveCount(0);

        await page.locator('.topbar-model-button').click();
        await expect(page.getByRole('dialog', { name: language === 'fa' ? 'انتخاب مدل' : 'Select a model' })).toBeVisible();
        await capture(page, testInfo, `model-picker-${suffix}`);
        await page.keyboard.press('Escape');
        await expect(page.getByRole('dialog', { name: language === 'fa' ? 'انتخاب مدل' : 'Select a model' })).toHaveCount(0);

        await page.locator('.attachment-controls input[type="file"]').first().setInputFiles({ name: 'visual-fixture.txt', mimeType: 'text/plain', buffer: Buffer.from('Visual attachment fixture. '.repeat(40)) });
        await expect(page.locator('.attachment-chip')).toContainText('visual-fixture.txt', { timeout: 15000 });
        await capture(page, testInfo, `attachments-${suffix}`);

        const input = page.locator('.composer-box textarea');
        await input.fill('Generate a long streaming answer for the visual audit.');
        await page.locator('.send-button').click();
        await expect(page.locator('.message-assistant').last().locator('.markdown-body')).toContainText('stream-');
        await capture(page, testInfo, `streaming-${suffix}`);

        if (width <= 390) {
          await page.setViewportSize({ width, height: 520 });
          const composer = await page.locator('.composer-box textarea').boundingBox();
          expect(composer).not.toBeNull();
          expect(composer!.y + composer!.height).toBeLessThanOrEqual(520);
          await capture(page, testInfo, `keyboard-viewport-${suffix}`);
        }
        await page.setViewportSize({ width: 844, height: 390 });
        await capture(page, testInfo, `rotated-${suffix}`);
      });
    }
  }
}
