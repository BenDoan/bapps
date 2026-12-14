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

test('every question fits its entire neighborhood before the reveal', async ({ page }) => {
  await page.goto(app);
  const clipped = await page.evaluate(() => {
    const failures = [];
    for (const key of Object.keys(cities)) {
      changeCity(key);
      for (const target of neighborhoods[key]) {
        const outline = maps[key].districts[target.name];
        for (const [w,h] of [[294,230], [364,287], [690,350], [716,570], [390,750]]) {
          const { left, top, scale } = quizViewport(w,h,target);
          for (let i = 0; i < outline.length; i += 2) {
            const x = (outline[i]-left)*scale;
            const y = (outline[i+1]-top)*scale;
            if (x < 40 || x > w-40 || y < 40 || y > h-40) {
              failures.push([key, target.name, w, h]);
              break;
            }
          }
        }
      }
    }
    return failures;
  });
  expect(clipped).toEqual([]);
});

test('the quiz can zoom past its old limit and recenter before and after a guess', async ({ page }) => {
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
  await expect.poll(async () => (await feetPerPixel()) / initial).toBeCloseTo(2, 1);
  await expect(minus).toBeEnabled();
  await minus.click();
  await expect.poll(async () => (await feetPerPixel()) / initial).toBeGreaterThan(2.4);
  await page.getByRole('button', { name: 'Recenter map' }).click();
  await expect.poll(feetPerPixel).toBeCloseTo(initial);
  await page.getByRole('button', { name: 'Skip' }).click();
  await expect(page.locator('#placeLabel')).toBeVisible();
  const revealed = await feetPerPixel();
  await minus.click();
  await expect.poll(feetPerPixel).toBeGreaterThan(revealed);
  await expect.poll(() => hasOutline(page)).toBe(true);
  for (let i = 0; i < 3; i++) await page.locator('canvas').press('-');
  await expect(minus).toBeEnabled();
  await expect(page.locator('#placeLabel')).toHaveText('Fremont');
  await page.getByRole('button', { name: 'Recenter map' }).click();
  await expect.poll(feetPerPixel).toBeCloseTo(revealed);
});

test('offline map renders streets and a pin, supports zoom, recenter and expand', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(app);
  const canvas = page.locator('canvas');
  await expect(canvas).toBeVisible();
  const fitsNeighborhood = () => canvas.evaluate(el => {
    const [west, north, east, south] = maps[city].districts[current().target.name].bounds;
    return view.left <= west && view.top <= north &&
      view.left + el.clientWidth / view.scale >= east &&
      view.top + el.clientHeight / view.scale >= south;
  });
  await expect.poll(fitsNeighborhood).toBe(true);
  await expect.poll(() => canvas.evaluate(el => {
    const ctx = el.getContext('2d');
    const { x, y } = current().target;
    const pinX = (x-view.left)*view.scale;
    const pinY = (y-view.top)*view.scale;
    const pin = ctx.getImageData(pinX*el.width/el.clientWidth, (pinY-12)*el.height/el.clientHeight, 1, 1).data;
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
  await expect.poll(fitsNeighborhood).toBe(true);
  await page.getByRole('button', { name: 'Expand map' }).click();
  await expect(page.getByRole('dialog').locator('canvas')).toBeVisible();
  await expect.poll(fitsNeighborhood).toBe(true);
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

test('every neighborhood has an outline, an interior pin and unambiguous answer choices', async ({ page }) => {
  await page.goto(app);
  const issues = await page.evaluate(() => {
    const errors = [];
    for (const key of Object.keys(cities)) {
      changeCity(key);
      const pool = neighborhoods[key];
      const targets = [...round.questions];
      while (targets.length < pool.length) targets.push(...newRound().questions);
      const names = new Set(targets.slice(0,pool.length).map(q => q.target.name));
      if (names.size !== pool.length) errors.push(key + ' repeated a target before covering the city');
      for (const target of pool) {
        const { name, hint, fact, x, y } = target;
        const outline = maps[key].districts[name];
        if (!hint || !fact || !outline || outline.length < 8) {
          errors.push(name);
          continue;
        }
        const context = document.createElement('canvas').getContext('2d');
        for (const [district, points] of Object.entries(maps[key].districts)) {
          context.beginPath();
          for (let i = 0; i < points.length; i += 2) context.lineTo(points[i], points[i+1]);
          const inside = context.isPointInPath(x, y);
          if (district === name && !inside) errors.push(name + ' has an invalid pin');
          if (district !== name && inside && !target.related?.includes(district)) errors.push(name + ' overlaps ' + district);
        }
        const { choices } = newRound([target]).questions[0];
        if (new Set(choices).size !== 6 || !choices.includes(target) ||
            choices.some(p => target.related?.includes(p.name))) errors.push(name + ' has ambiguous choices');
      }
    }
    return errors;
  });
  expect(issues).toEqual([]);
});

test('city maps show labeled outlines, search, and preserve a quiz in progress', async ({ page }) => {
  await page.goto(app);
  await page.getByRole('button', { name: 'Skip' }).click();
  await page.getByRole('button', { name: 'Next question' }).click();
  const options = await page.locator('.answer').allTextContents();
  await page.getByRole('link', { name: 'Neighborhood maps' }).click();
  const search = page.getByRole('searchbox');
  const directory = page.locator('#places');
  for (const [city, name] of [['Seattle', 'Ravenna'], ['Chicago', 'Bronzeville'], ['Omaha', 'Florence']]) {
    await page.locator('.city').filter({ hasText: city }).click();
    await expect(page.locator('canvas')).toHaveAttribute('aria-label', new RegExp(city));
    await expect.poll(() => page.evaluate(() => labels.length)).toBeGreaterThan(1);
    await expect(directory.getByRole('button', { name, exact: true })).toBeVisible();
    await search.fill(name);
    await directory.getByRole('button', { name, exact: true }).click();
    await expect(page.locator('#selectedName')).toHaveText(name);
    await expect.poll(() => hasOutline(page)).toBe(true);
    await expect.poll(() => page.evaluate(() => labels[0]?.place.name)).toBe(name);
    await page.getByRole('button', { name: 'Show whole city' }).click();
    await expect(page.locator('#selectedName')).toBeHidden();
  }
  await page.getByRole('link', { name: 'Back to quiz' }).click();
  await expect(page.locator('#counter')).toHaveText('Question 2 of 10');
  expect(await page.locator('.answer').allTextContents()).toEqual(options);
  await expect(page.locator('#placeLabel')).toBeHidden();
});

test('a phone can open a city map directly, tap a label and reset the view', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 800 });
  await page.goto(app + '#maps/chi');
  await expect(page.locator('canvas')).toHaveAttribute('aria-label', /Chicago/);
  await expect.poll(() => page.evaluate(() => labels.length)).toBeGreaterThan(0);
  const { x, y, place } = await page.evaluate(() => labels[0]);
  await page.locator('canvas').click({ position: { x, y } });
  await expect(page.locator('#selectedName')).toHaveText(place.name);
  await page.getByRole('button', { name: 'Recenter map' }).click();
  await expect(page.locator('#selectedName')).toBeHidden();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});

test('extended zoom works on quiz and city maps, including regional scales', async ({ page }) => {
  await page.goto(app);
  const minus = page.getByRole('button', { name: 'Zoom out' });
  const scale = page.locator('#scale');
  const routes = { quiz: /mystery neighborhood/, 'maps/sea': /Seattle/, 'maps/chi': /Chicago/, 'maps/oma': /Omaha/ };
  for (const [route, heading] of Object.entries(routes)) {
    await page.goto(app + '#' + route);
    await expect(page.locator('canvas')).toHaveAttribute('aria-label', heading);
    await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => resolve())));
    const before = await scale.textContent();
    await expect(minus).toBeEnabled();
    await minus.evaluate(button => {
      for (let i = 0; i < 30; i++) button.click();
    });
    await expect(scale).toHaveText(/mi$/);
    await expect(scale).not.toHaveText(before);
    const far = await scale.textContent();
    await minus.evaluate(button => {
      for (let i = 0; i < 12; i++) button.click();
    });
    await expect(scale).not.toHaveText(far);
    await expect(minus).toBeEnabled();
    await page.locator('canvas').press('Home');
    await expect(scale).toHaveText(before);
    await expect(page.locator('#placeLabel')).toBeHidden();
  }
});
