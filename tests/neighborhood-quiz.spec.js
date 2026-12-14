const { test, expect } = require('./fixtures');

const app = '/neighborhood-quiz';

test('each city has a playable map and keeps its place when switching cities', async ({ page }) => {
  await page.goto(app);
  const choices = page.locator('.answer');
  for (const [city, first] of [['Seattle', 'Fremont'], ['Chicago', 'Wicker Park'], ['Omaha', 'Old Market']]) {
    const button = page.getByRole('button', { name: new RegExp(city) }).first();
    await button.click();
    await expect(button).toHaveAttribute('aria-pressed', 'true');
    await expect(choices).toHaveCount(6);
    expect(new Set(await choices.locator('span:nth-child(2)').allTextContents()).size).toBe(6);
    await expect(page.locator('#counter')).toHaveText('Question 1 of 10');
    await expect(page.locator('#feedback')).toBeHidden();
    await expect(page.locator('#placeLabel')).toBeHidden();
    await page.getByRole('button', { name: 'Show hint' }).click();
    await expect(page.locator('#hint')).toBeVisible();
    await choices.filter({ hasText: first }).click();
    await expect(page.locator('#question')).toContainText('Correct!');
    await expect(page.locator('#points')).toHaveText('1 correct');
    await expect(page.locator('#feedback')).toBeVisible();
    await expect(page.locator('.answer:disabled')).toHaveCount(6);
    await expect(page.locator('#placeLabel')).toBeVisible();
    await expect(page.locator('#placeLabel')).toHaveText(first);
    await expect.poll(() => hasOutline(page)).toBe(true);
    await page.getByRole('button', { name: 'Next question' }).click();
    await expect(page.locator('#placeLabel')).toBeHidden();
    await expect.poll(() => hasOutline(page)).toBe(false);
  }
  await page.getByRole('button', { name: /Seattle/ }).first().click();
  await expect(page.locator('#counter')).toHaveText('Question 2 of 10');
  await expect(page.locator('#points')).toHaveText('1 correct');
  await expect(page.locator('#hint')).toBeHidden();
});

// The dark green border is painted on the canvas, separately from the name tag.
function hasOutline(page) {
  return page.locator('canvas').evaluate(el => {
    const { data } = el.getContext('2d').getImageData(0, 0, el.width, el.height);
    let count = 0;
    for (let i = 0; i < data.length; i += 4) {
      if (data[i] === 0 && data[i + 1] === 117 && data[i + 2] === 97) count++;
    }
    return count > 100;
  });
}

test('zooming out doubles the visible distance and recenter restores the view', async ({ page }) => {
  await page.goto(app);
  const minus = page.getByRole('button', { name: 'Zoom out' });
  const scale = page.locator('#scale');
  const feetPerPixel = () => scale.evaluate(el =>
    Number(el.textContent.replace(/\D/g, '')) / el.getBoundingClientRect().width);
  await expect(scale).toHaveText(/ft/);
  const initial = await feetPerPixel();
  await minus.click();
  await minus.click();
  await expect(minus).toBeEnabled();
  await page.locator('canvas').press('-');
  await expect(minus).toBeDisabled();
  expect((await feetPerPixel()) / initial).toBeCloseTo(2, 1);
  await page.getByRole('button', { name: 'Recenter map' }).click();
  await expect.poll(feetPerPixel).toBeCloseTo(initial);
  await page.getByRole('button', { name: 'Skip' }).click();
  await expect(page.locator('#placeLabel')).toBeVisible();
  const revealed = await feetPerPixel();
  await minus.click();
  await expect.poll(feetPerPixel).toBeGreaterThan(revealed);
  await expect.poll(() => hasOutline(page)).toBe(true);
});

test('offline map renders streets and a pin, supports zoom, recenter and expand', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(app);
  const canvas = page.locator('canvas');
  await expect(canvas).toBeVisible();
  await expect.poll(() => canvas.evaluate(el => {
    const ctx = el.getContext('2d');
    const pin = ctx.getImageData(el.width / 2, el.height / 2 - 12, 1, 1).data;
    const pixels = ctx.getImageData(0, 0, el.width, el.height).data;
    const colors = new Set(new Uint32Array(pixels.buffer));
    return pin[0] > 230 && pin[1] < 130 && colors.size > 100;
  })).toBe(true);
  const scale = page.locator('#scale');
  const initial = await scale.innerText();
  await page.getByRole('button', { name: 'Zoom in' }).click();
  await page.getByRole('button', { name: 'Zoom in' }).click();
  await expect(scale).not.toHaveText(initial);
  await page.getByRole('button', { name: 'Recenter map' }).click();
  await expect(scale).toHaveText(initial);
  await page.getByRole('button', { name: 'Expand map' }).click();
  await expect(page.getByRole('dialog').locator('canvas')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(page.locator('.game canvas')).toBeVisible();
  await page.locator('.answer').filter({ hasNotText: 'Fremont' }).first().click();
  await expect(page.locator('.answer.bad')).toBeVisible();
  await expect(page.locator('#placeLabel')).toHaveText('Fremont');
  await expect.poll(() => hasOutline(page)).toBe(true);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});

test('a full round has unique targets, scored answers, practice and persistent stats', async ({ page }) => {
  test.slow(); // Plays both a ten-question round and up to nine practice questions.
  await page.goto(app);
  const targets = new Set();
  for (let i = 0; i < 10; i++) {
    const answers = page.locator('.answer > span:nth-child(2)');
    const options = await answers.allTextContents();
    expect(new Set(options).size).toBe(6);
    if (i === 0) {
      await page.locator('.answer').filter({ hasText: 'Fremont' }).click();
    } else if (i === 1) {
      await page.keyboard.press('a');
      await expect(page.locator('.answer').first()).toHaveClass(/good|bad/);
    } else {
      await page.getByRole('button', { name: 'Skip' }).click();
    }
    const target = await page.locator('.good > span:nth-child(2)').textContent();
    expect(options).toContain(target);
    targets.add(target);
    await page.getByRole('button', { name: i === 9 ? 'See results' : 'Next question' }).click();
  }
  expect(targets.size).toBe(10);
  await expect(page.locator('.summary')).toHaveText(/[12] \/ 10/);
  await expect(page.locator('.review button')).toHaveCount(10);
  await page.locator('.review button').last().click();
  await expect(page.locator('canvas')).toHaveAttribute('aria-label', new RegExp([...targets][9]));
  await expect(page.locator('#placeLabel')).toHaveText([...targets][9]);
  await page.getByRole('button', { name: 'Practice missed neighborhoods' }).click();
  await expect(page.locator('#counter')).toHaveText(/Practice 1 of [89]/);
  while (await page.locator('#skip').isVisible()) {
    await page.locator('#skip').click();
    await page.locator('#next').click();
  }
  await page.getByRole('button', { name: 'Play again' }).click();
  await expect(page.locator('#counter')).toHaveText('Question 1 of 10');
  await page.reload();
  await page.getByRole('button', { name: 'My stats' }).click();
  const row = page.getByRole('row').filter({ hasText: 'Seattle' });
  await expect(row.getByRole('cell').nth(1)).toHaveText('1');
  await expect(row.getByRole('cell').nth(2)).toHaveText(/[12]\/10/);
});
