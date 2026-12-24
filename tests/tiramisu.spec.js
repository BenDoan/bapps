const { test, expect } = require('./fixtures');

test('scale both layers and distinguish the total from shots per layer', async ({ page }) => {
  await page.goto('/tiramisu');
  const result = page.locator('#result');
  await expect(page.locator('#weight')).toHaveValue('312');
  await expect(result).toContainText('292.5 g coffee liquid per layer');
  await expect(page.getByRole('checkbox', { name: /Egg yolks 10/ })).toBeVisible();
  await page.locator('#weight').fill('384');
  await page.locator('#dose').fill('18');
  await expect(result).toContainText('12 shots total for both layers');
  await expect(result).toContainText('6 shots per layer (360 g of finished coffee)');
  await expect(page.getByRole('checkbox', { name: /coffee/i })).toHaveCount(1);
  await page.getByRole('button', { name: 'Reset' }).click();
  await expect(page.locator('#dose')).toHaveValue('');
  await expect(result).toContainText('292.5 g coffee liquid per layer');
});
