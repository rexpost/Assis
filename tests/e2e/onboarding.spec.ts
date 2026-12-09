import { expect, test } from '@playwright/test';

test('first-run demo shows a simulated permission review', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Welcome to ForgeAI' })).toBeVisible();
  await page.getByRole('dialog', { name: 'Welcome to ForgeAI' }).getByRole('button', { name: /^Explore the demo first/ }).click();
  await expect(page.getByText('Interactive demo')).toBeVisible();
  await expect(page.getByText('Permission required')).toBeVisible();
  await expect(page.getByText('src/greeting.ts', { exact: true }).first()).toBeVisible();
});

test('user can switch interface language to Persian', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('dialog', { name: 'Welcome to ForgeAI' }).getByRole('button', { name: /^Explore the demo first/ }).click();
  await page.locator('.chat-topbar').getByRole('button', { name: 'Settings', exact: true }).click();
  await page.getByRole('dialog', { name: 'Settings' }).getByRole('combobox', { name: 'Language', exact: true }).selectOption('fa');
  await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
  await expect(page.getByRole('heading', { name: 'تنظیمات', exact: true })).toBeVisible();
});
