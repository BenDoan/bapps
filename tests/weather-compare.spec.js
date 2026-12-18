const { test, expect } = require('./fixtures');

const cityName = (page, slot) => page.locator(`#headline .city-card.${slot} .city-name`);
const statRow = (page, label) => page.locator('#statsTable tr').filter({ hasText: label });

// BenFactor is 100 minus the three deductions listed under it.
async function expectPartsAddUp(page, slot) {
  const value = async label => Number(await statRow(page, label).locator(`.val-${slot}`).first().textContent());
  const score = await value('BenFactor (100 = perfect)');
  const lost = await value('points lost to 90°F days and below-freezing days') +
    await value('points lost to cloud cover') + await value('points lost to dew point');
  expect(Math.abs(score + lost - 100)).toBeLessThanOrEqual(0.15);
}

test('choose two cities, compare scores and swap them', async ({ page }) => {
  await page.goto('/weather-compare');
  await expect(cityName(page, 'a')).toHaveText('Denver, CO');
  await expect(cityName(page, 'b')).toHaveText('Miami, FL');
  await page.locator('#cityA').fill('San Diego');
  await page.locator('#listA [role="option"]').first().click();
  await expect(cityName(page, 'a')).toHaveText('San Diego, CA');
  await expect(page).toHaveURL(/#san-diego-ca\/miami-fl$/);
  const scoreRow = page.locator('#statsTable tr').filter({ hasText: 'BenFactor (100 = perfect)' });
  const scoreA = await scoreRow.locator('.val-a').first().textContent();
  const scoreB = await scoreRow.locator('.val-b').first().textContent();
  expect(Number(scoreA)).toBeGreaterThan(Number(scoreB));
  await expectPartsAddUp(page, 'a');
  await expectPartsAddUp(page, 'b');
  await expect(page.locator('#charts canvas').first()).toBeVisible();
  await page.getByRole('button', { name: 'Swap cities' }).click();
  await expect(cityName(page, 'a')).toHaveText('Miami, FL');
  await expect(cityName(page, 'b')).toHaveText('San Diego, CA');
  await expect(scoreRow.locator('.val-a').first()).toHaveText(scoreB);
  await expect(scoreRow.locator('.val-b').first()).toHaveText(scoreA);
  await page.reload();
  await expect(cityName(page, 'a')).toHaveText('Miami, FL');
  await expect(cityName(page, 'b')).toHaveText('San Diego, CA');
});

test('change units and retain the preference without changing BenFactor', async ({ page }) => {
  await page.goto('/weather-compare');
  const tempRow = page.locator('#statsTable tr').filter({ hasText: /^Average daily high \(year\)/ });
  const scoreRow = page.locator('#statsTable tr').filter({ hasText: 'BenFactor (100 = perfect)' });
  const score = await scoreRow.locator('.val-a').first().textContent();
  await expect(tempRow.locator('.val-a').first()).toContainText('°F');
  await page.locator('#unitBtn').click();
  await expect(tempRow.locator('.val-a').first()).toContainText('°C');
  await expect(scoreRow.locator('.val-a').first()).toHaveText(score);
  await page.reload();
  await expect(tempRow.locator('.val-a').first()).toContainText('°C');
  await expect(scoreRow.locator('.val-a').first()).toHaveText(score);
});

test('estimate the dew point deduction for a station without dew point normals', async ({ page }) => {
  await page.goto('/weather-compare#anaheim-ca/miami-fl');
  await expect(cityName(page, 'a')).toHaveText('Anaheim, CA');
  await expect(cityName(page, 'b')).toHaveText('Miami, FL');
  const averageDewPoint = statRow(page, /^Average dew point \(year\)/);
  await expect(averageDewPoint.getByRole('cell').nth(1)).toHaveText('—');
  await expect(averageDewPoint.locator('.val-b').first()).toHaveText('67.0°F');
  // Anaheim's deduction comes from its temperature and humidity instead.
  const dewPointPart = statRow(page, 'points lost to dew point');
  await expect(dewPointPart.locator('.val-a').first()).toHaveText('0.5');
  await expect(dewPointPart.locator('.val-b').first()).toHaveText('3.2');
  await expectPartsAddUp(page, 'a');
  await expectPartsAddUp(page, 'b');
});

test('rank, reverse, filter and select a city for comparison', async ({ page }) => {
  await page.goto('/weather-compare#rankings');
  await expect(page.locator('#rankList .rank-row')).toHaveCount(202);
  await expect(page.locator('#mapDots circle').first()).toBeVisible();
  const bestFirst = (await page.locator('.rank-score').allTextContents()).map(Number);
  expect(bestFirst.every(score => Number.isFinite(score) && score >= 0 && score <= 100)).toBe(true);
  expect(bestFirst).toEqual([...bestFirst].sort((a, b) => b - a));
  await page.locator('#rankOrderBtn').click();
  const worstFirst = (await page.locator('.rank-score').allTextContents()).map(Number);
  expect(worstFirst).toEqual([...bestFirst].reverse());
  await page.locator('#rankFilter').fill('San Diego');
  await expect(page.locator('#rankList .rank-row')).toHaveCount(1);
  await expect(page.locator('#rankCount')).toHaveText('1 of 202 cities');
  await page.locator('#rankList .rank-row').click();
  await expect(page.locator('#viewCompare')).toBeVisible();
  await expect(cityName(page, 'a')).toHaveText('San Diego, CA');
});
