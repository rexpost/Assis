import { expect, test } from '@playwright/test';

test('first-run demo shows a simulated permission review', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Welcome to ForgeAI' })).toBeVisible();
  await page.getByRole('button', { name: 'Explore the demo first' }).click();
  await expect(page.getByText('Interactive demo')).toBeVisible();
  await expect(page.getByText('Permission required')).toBeVisible();
  await expect(page.getByText('src/greeting.ts', { exact: true })).toBeVisible();
});

test('user can switch interface language to Persian', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Explore the demo first' }).click();
  await page.getByRole('button', { name: 'Settings' }).click();
  await page.getByRole('combobox', { name: 'Language' }).selectOption('fa');
  await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
  await expect(page.getByRole('heading', { name: 'تنظیمات' })).toBeVisible();
});
