import { expect, test, type Page } from '@playwright/test';

async function seed(page: Page, count = 0, language = 'en') {
  await page.addInitScript(({ count, language }) => {
    if (localStorage.getItem('stage-a-fixture')) return;
    localStorage.setItem('stage-a-fixture', '1');
    const profile = { id: 'p', name: 'Synthetic provider', kind: 'openai-compatible', baseUrl: location.origin + '/v1', model: 'text-test', customHeaders: {}, temperature: 0, maxTokens: 256, timeoutMs: 30000 };
    localStorage.setItem('forge-ai.onboarding-complete', '1');
    localStorage.setItem('forge-ai.settings.v1', JSON.stringify({ profiles: [profile], activeProfileId: 'p', language, theme: 'dark', usePersianDigits: false, replyInUiLanguage: true }));
    localStorage.setItem('forge-ai.sessions.v1', JSON.stringify([{ id: 's', title: 'Fixture', profileId: 'p', mode: 'chat-only', createdAt: 1, updatedAt: 2, pinned: false, messages: Array.from({ length: count }, (_, i) => ({ id: 'm'+i, role: i % 2 ? 'assistant' : 'user', content: 'Fixture message ' + i, status: 'complete', createdAt: i+1 })) }]));
  }, { count, language });
  await page.goto('/');
  await expect(page.locator('.composer-box textarea')).toBeVisible();
}
async function mockChat(page: Page, requests: unknown[]) {
  await page.route('**/v1/chat/completions', async route => {
    requests.push(route.request().postDataJSON());
    await route.fulfill({ contentType: 'text/event-stream', body: 'data: {"choices":[{"delta":{"content":"Synthetic response"}}]}\n\ndata: [DONE]\n\n' });
  });
}
test('A1 virtualizes legacy history and keeps mobile Persian composer visible', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await seed(page, 200, 'fa');
  await expect(page.locator('html')).toHaveAttribute('dir','rtl');
  await expect(page.locator('.virtual-timeline')).toBeVisible();
  await expect.poll(() => page.locator('.message-row').count()).toBeGreaterThan(0);
  expect(await page.locator('.message-row').count()).toBeLessThan(80);
  const geometry = await page.locator('.composer-box textarea').boundingBox();
  expect(geometry!.y + geometry!.height).toBeLessThanOrEqual(844);
});
test('A2 connection test sends real generation request to mock', async ({ page }) => {
  const requests: unknown[] = [];
  await mockChat(page, requests); await seed(page);
  await page.locator('.topbar-settings').click();
  await page.getByRole('button', { name: 'Test connection', exact: true }).click();
  await expect.poll(() => requests.length).toBe(1);
  await expect(page.locator('.settings-status')).toHaveClass(/status-success/);
});
test('A3 fetch and choose chat model without changing profile', async ({ page }) => {
  await page.route('**/v1/models', route => route.fulfill({ json: { data: [{ id: 'chosen-model', name: 'Chosen model', context_length: 8192, supports_vision: true }] } }));
  await seed(page, 2); await page.locator('.topbar-model-button').click();
  await page.locator('.model-option').filter({ hasText: 'Chosen model' }).click();
  await expect(page.locator('.topbar-model-button')).toContainText('chosen-model');
  const saved = await page.evaluate(() => JSON.parse(localStorage.getItem('forge-ai.settings.v1')!));
  expect(saved.profiles[0].model).toBe('text-test');
  await expect(page.getByText('Fixture message 1', { exact: true })).toBeVisible();
  // Wait for the real debounced IndexedDB commit, not a fixed sleep or pagehide race.
  await expect.poll(() => page.evaluate(() => new Promise<string | undefined>((resolve, reject) => {
    const request = indexedDB.open('forge-ai-sessions', 2);
    request.onerror = () => reject(request.error);
    request.onsuccess = () => {
      const db = request.result;
      const tx = db.transaction('sessions', 'readonly');
      const row = tx.objectStore('sessions').get('s');
      tx.oncomplete = () => { const model = row.result?.modelOverride; db.close(); resolve(model); };
      tx.onerror = () => { db.close(); reject(tx.error); };
      tx.onabort = () => { db.close(); reject(tx.error); };
    };
  }))).toBe('chosen-model');
  await page.reload();
  await expect(page.locator('.topbar-model-button')).toContainText('chosen-model');
  await expect(page.getByText('Fixture message 1', { exact: true })).toBeVisible();
});
test('A4 selected text is sent once, not repeated in later turns', async ({ page }) => {
  const requests: Array<{ messages: unknown[] }> = [];
  await mockChat(page, requests); await seed(page);
  await page.locator('.attachment-controls input[type=file]').first().setInputFiles({ name: 'example.txt', mimeType: 'text/plain', buffer: Buffer.from('ATTACHMENT_SENTINEL_42') });
  try {
    await expect(page.locator('.attachment-chip')).toContainText('example.txt');
  } catch (error) {
    throw new Error('Attachment UI: ' + await page.locator('.attachment-controls').innerText(), { cause: error });
  }
  const input = page.locator('.composer-box textarea');
  await input.fill('Read the attachment'); await page.locator('.send-button').click();
  await expect.poll(() => requests.length).toBe(1);
  await expect(page.locator('.send-button:not(.stop-button)')).toBeVisible();
  expect(JSON.stringify(requests[0])).toContain('ATTACHMENT_SENTINEL_42');
  await input.fill('Now say hello'); await page.locator('.send-button').click();
  await expect.poll(() => requests.length).toBe(2);
  expect(JSON.stringify(requests[1])).not.toContain('ATTACHMENT_SENTINEL_42');
});
