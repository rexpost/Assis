import { expect, test, type Page } from '@playwright/test';

async function seedLongHistory(page: Page) {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.addInitScript(() => {
    const profile = { id: 'p', name: 'Synthetic provider', kind: 'openai-compatible', baseUrl: location.origin + '/v1', model: 'text-test', customHeaders: {}, temperature: 0, maxTokens: 4096, timeoutMs: 30000 };
    localStorage.setItem('forge-ai.onboarding-complete', '1');
    localStorage.setItem('forge-ai.settings.v1', JSON.stringify({ profiles: [profile], activeProfileId: 'p', language: 'en', theme: 'dark', usePersianDigits: false, replyInUiLanguage: true }));
    localStorage.setItem('forge-ai.sessions.v1', JSON.stringify([{ id: 'stress', title: 'Streaming stress', profileId: 'p', mode: 'chat-only', createdAt: 1, updatedAt: 2, pinned: false, messages: Array.from({ length: 60 }, (_, i) => ({ id: `m${i}`, role: i % 2 ? 'assistant' : 'user', content: `History item ${i} — ${'older conversation text '.repeat(5)}`, status: 'complete', createdAt: i + 1 })) }]));
    const originalFetch = window.fetch.bind(window);
    window.fetch = async (input, init) => {
      const url = typeof input === 'string' ? input : input instanceof Request ? input.url : String(input);
      if (!url.endsWith('/v1/chat/completions')) return originalFetch(input, init);
      const encoder = new TextEncoder();
      let index = 0;
      return new Response(new ReadableStream({
        pull(controller) {
          if (index >= 240) { controller.enqueue(encoder.encode('data: [DONE]\n\n')); controller.close(); return; }
          const text = `chunk-${index} ${'streaming text keeps arriving '.repeat(2)}`;
          controller.enqueue(encoder.encode(`data: ${JSON.stringify({ choices: [{ delta: { content: text } }] })}\n\n`));
          index++;
          return new Promise(resolve => setTimeout(resolve, 12));
        },
      }), { headers: { 'Content-Type': 'text/event-stream' } });
    };
  });
  await page.goto('/');
  await expect(page.locator('.composer-box textarea')).toBeVisible();
  await expect(page.locator('.virtual-timeline')).toBeVisible();
}

test('long streaming response does not pull the reader back to the bottom', async ({ page }) => {
  await seedLongHistory(page);
  const scroller = page.locator('.virtual-timeline');
  await expect(scroller).toBeVisible();
  const input = page.locator('.composer-box textarea');
  await input.fill('Write a long answer while I read older messages.');
  await page.locator('.send-button').click();
  await expect(page.locator('.message-assistant').last().locator('.markdown-body')).toContainText('chunk-', { timeout: 10000 });
  await scroller.hover();
  await page.mouse.wheel(0, -100000);
  await expect.poll(() => scroller.evaluate(element => element.scrollTop)).toBeLessThan(120);
  await expect(page.locator('.send-button:not(.stop-button)')).toBeVisible({ timeout: 20000 });
  const scrollTop = await scroller.evaluate(element => element.scrollTop);
  expect(scrollTop).toBeLessThan(120);
  await scroller.evaluate(element => { element.scrollTop = element.scrollHeight; });
  const reply = page.locator('.message-assistant').last().locator('.markdown-body');
  await expect(reply).toContainText('chunk-239');
  await expect.poll(async () => (await reply.innerText()).length).toBeGreaterThan(5000);
});

test('session token budget warns and enforces the optional hard stop', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.addInitScript(() => {
    const profile = { id: 'p', name: 'Synthetic provider', kind: 'openai-compatible', baseUrl: location.origin + '/v1', model: 'text-test', customHeaders: {}, temperature: 0, maxTokens: 4096, timeoutMs: 30000 };
    localStorage.setItem('forge-ai.onboarding-complete', '1');
    localStorage.setItem('forge-ai.settings.v1', JSON.stringify({
      profiles: [profile], activeProfileId: 'p', language: 'en', theme: 'dark', usePersianDigits: false, replyInUiLanguage: true,
      conversation: { summaryEnabled: false, windowMessages: 40, maxSummaryTokens: 256, sessionTokenBudget: 10, warningPercent: 80, hardStop: true },
    }));
    localStorage.setItem('forge-ai.sessions.v1', JSON.stringify([{ id: 'budget', title: 'Budget', profileId: 'p', mode: 'chat-only', createdAt: 1, updatedAt: 2, pinned: false, messages: [
      { id: 'u', role: 'user', content: 'Hello', status: 'complete', createdAt: 1 },
      { id: 'a', role: 'assistant', content: 'Hello.', status: 'complete', createdAt: 2, usage: { inputTokens: 6, outputTokens: 4, totalTokens: 10 } },
    ] }]));
  });
  await page.goto('/');
  await expect(page.locator('.session-budget-note')).toContainText('reached its usage budget');
  await expect(page.locator('.send-button')).toBeDisabled();
});
