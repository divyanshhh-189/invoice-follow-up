import { expect, test } from '@playwright/test';

test('a first visit on a phone opens at the introduction, not at the account form @phone', async ({ page }, info) => {
  await page.goto('/');
  const name = page.getByLabel('Account name');
  await expect(name).toBeVisible();
  if (info.project.name === 'phone') {
    // Focus would scroll to the form and bring up the keyboard.
    await expect(name).not.toBeFocused();
    await expect(page.getByRole('heading', { level: 1 })).toBeInViewport({ ratio: 1 });
    expect(await page.evaluate(() => window.scrollY)).toBe(0);
  } else {
    // Side by side, nothing scrolls, so the first field is ready to type in.
    await expect(name).toBeFocused();
    expect(await page.evaluate(() => window.scrollY)).toBe(0);
  }
});
