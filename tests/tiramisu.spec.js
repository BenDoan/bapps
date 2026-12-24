const { test, expect } = require('./fixtures');

test('scale both layers and distinguish the total from shots per layer', async ({ page }) => {
  await page.goto('/tiramisu');
  const result = page.locator('#result');
  await expect(page.locator('#weight')).toHaveValue('312');
  await expect(result).toHaveText('Finished coffee 585 g 292.5 g per layer');
  await expect(page.getByRole('checkbox', { name: /Egg yolks 10/ })).toBeVisible();
  await page.locator('#weight').fill('384');
  await expect(result).toHaveText('Finished coffee 720 g 360 g per layer');
  await page.getByRole('button', { name: 'Add espresso dose' }).click();
  await page.locator('#dose').fill('18');
  await expect(result).toContainText('12 shots total for both layers');
  await expect(result).toContainText('6 shots per layer (360 g of finished coffee)');
  await expect(page.getByRole('checkbox', { name: /coffee/i })).toHaveCount(1);
  await page.getByRole('button', { name: 'Reset' }).click();
  await expect(page.locator('#dose')).toHaveValue('');
  await expect(result).toHaveText('Finished coffee 585 g 292.5 g per layer');
});

test('use the scaled quantities in cooking mode and keep the checklist on mobile', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/tiramisu');
  await expect(page.locator('#dose')).toBeHidden();
  await expect(page.getByRole('checkbox').last()).toBeInViewport();
  const biscuits = page.getByRole('checkbox', { name: /Ladyfingers/ });
  await biscuits.check();
  await page.locator('#weight').fill('384');
  await page.getByRole('button', { name: 'Start cooking' }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog).toContainText('216 g of ground coffee');
  await expect(dialog).toContainText('720 g');
  const next = dialog.getByRole('button', { name: 'Next step' });
  for (let i = 0; i < 3; i++) await next.click();
  await expect(dialog).toContainText('360 g of coffee');
  await expect(dialog).toContainText('192 g');
  await dialog.getByRole('button', { name: 'Previous' }).click();
  await expect(dialog).toContainText('Make the filling');
  for (let i = 0; i < 3; i++) await next.click();
  await dialog.getByRole('button', { name: 'Finish' }).click();
  await expect(dialog).toBeHidden();
  await expect(biscuits).toBeChecked();
  await page.getByRole('button', { name: 'Reset' }).click();
  await expect(biscuits).not.toBeChecked();
  await expect(page.locator('#weight')).toHaveValue('312');
});

test('recover from invalid inputs and remove a fractional espresso dose', async ({ page }) => {
  await page.goto('/tiramisu');
  const result = page.getByRole('status');
  const start = page.getByRole('button', { name: 'Start cooking' });
  await page.locator('#weight').fill('');
  await expect(result).toContainText('Enter a biscuit weight');
  await expect(start).toBeDisabled();
  await page.locator('#weight').fill('312');
  await page.getByRole('button', { name: 'Add espresso dose' }).click();
  await page.locator('#dose').fill('0');
  await expect(result).toContainText('Enter an espresso dose');
  await page.locator('#dose').fill('18');
  await expect(result).toContainText('9.75 shots total');
  await expect(result).toContainText('75% of the last shot');
  await page.getByRole('button', { name: 'Remove espresso dose' }).click();
  await expect(page.locator('#dose')).toBeHidden();
  await expect(result).toContainText('292.5 g per layer');
  await expect(start).toBeEnabled();
});
