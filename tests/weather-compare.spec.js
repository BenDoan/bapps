const { test, expect } = require('./fixtures');

test('choose two cities, compare scores and swap them', async ({ page }) => {
  await page.goto('/weather-compare');
  await expect(page.locator('#cardA .city-name')).toHaveText('Denver, CO');
  await expect(page.locator('#cardB .city-name')).toHaveText('Miami, FL');
  await page.locator('#cityA').fill('San Diego');
  await page.locator('#listA [role="option"]').first().click();
  await expect(page.locator('#cardA .city-name')).toHaveText('San Diego, CA');
  await expect(page).toHaveURL(/#san-diego-ca\/miami-fl$/);
  const scoreRow = page.locator('#statsTable tr').filter({ hasText: 'BenFactor (100 = perfect)' });
  const scoreA = await scoreRow.locator('.val-a').first().textContent();
  const scoreB = await scoreRow.locator('.val-b').first().textContent();
  expect(Number(scoreA)).toBeGreaterThan(Number(scoreB));
  await expect(page.locator('#statsTable')).toContainText('points lost to cloud cover');
  await expect(page.locator('#charts canvas').first()).toBeVisible();
  await page.locator('#swapBtn').click();
  await expect(page.locator('#cardA .city-name')).toHaveText('Miami, FL');
  await expect(page.locator('#cardB .city-name')).toHaveText('San Diego, CA');
  await expect(scoreRow.locator('.val-a').first()).toHaveText(scoreB);
  await expect(scoreRow.locator('.val-b').first()).toHaveText(scoreA);
  await page.reload();
  await expect(page.locator('#cardA .city-name')).toHaveText('Miami, FL');
  await expect(page.locator('#cardB .city-name')).toHaveText('San Diego, CA');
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

test('score BenFactor with an estimated dew point when none is published', async ({ page }) => {
  await page.goto('/weather-compare#anaheim-ca/miami-fl');
  await expect(page.locator('#cardA .city-name')).toHaveText('Anaheim, CA');
  await expect(page.locator('#cardB .city-name')).toHaveText('Miami, FL');
  // Anaheim's station publishes no dew point normals: the table row stays empty,
  // but BenFactor still charges for dew point using an estimate.
  const publishedRow = page.locator('#statsTable tr').filter({ hasText: /^Average dew point \(year\)/ });
  await expect(publishedRow.getByRole('cell').nth(1)).toHaveText('—');
  const row = label => page.locator('#statsTable tr').filter({ hasText: label });
  const value = async (label, cls) => Number(await row(label).locator(cls).first().textContent());
  for (const cls of ['.val-a', '.val-b']) {
    const score = await value('BenFactor (100 = perfect)', cls);
    const lost = await value('points lost to 90°F days and below-freezing days', cls) +
      await value('points lost to cloud cover', cls) +
      await value('points lost to dew point', cls);
    expect(score).toBeGreaterThan(0);
    expect(Math.abs(100 - lost - score)).toBeLessThan(0.2);
  }
  await expect(page.locator('#provenance')).toContainText('estimated from temperature and humidity');
});

test('add a third city, then remove it', async ({ page }) => {
  await page.goto('/weather-compare#denver-co/miami-fl');
  await page.locator('#addBtn').click();
  await expect(page.locator('#cardC .city-name')).toBeVisible();
  await expect(page).toHaveURL(/#denver-co\/miami-fl\/[a-z-]+$/);
  await page.locator('#cityC').fill('Seattle');
  await page.locator('#listC [role="option"]').first().click();
  await expect(page.locator('#cardC .city-name')).toHaveText('Seattle, WA');
  await expect(page).toHaveURL(/#denver-co\/miami-fl\/seattle-wa$/);
  await expect(page.locator('#statsTable tr').first().locator('th')).toHaveCount(4);
  await expect(page.locator('#statsTable')).toContainText('Days staying at or below 32°F (high)');
  await page.getByRole('button', { name: 'Remove city C' }).click();
  await expect(page.locator('#cardC')).toHaveCount(0);
  await expect(page).toHaveURL(/#denver-co\/miami-fl$/);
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
  await expect(page.locator('#cardA .city-name')).toHaveText('San Diego, CA');
});
