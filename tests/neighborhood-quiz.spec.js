const { test, expect } = require('./fixtures');

const app = '/neighborhood-quiz';

test('each city has a playable map and keeps its place when switching cities', async ({ page }) => {
  await page.goto(app);
  const choices = page.locator('.answer');
  for (const [city, first] of [['Seattle', 'Fremont'], ['Chicago', 'Wicker Park'], ['Omaha', 'Old Market'], ['New York', 'Greenwich Village']]) {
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

test('How to play lists the ranked Easy pool and its sources for each city', async ({ page }) => {
  await page.setViewportSize({width:320, height:568});
  await page.goto(app);
  for (const [key, size, first] of [['sea', 24, 'Downtown'], ['chi', 29, 'The Loop'], ['oma', 21, 'Old Market'], ['nyc', 73, 'Greenwich Village']]) {
    await page.locator(`[data-city="${key}"]`).click();
    await page.locator('#help').click();
    const ranking = page.locator('#details details');
    await ranking.locator('summary').click();
    await expect(ranking.locator('li')).toHaveCount(size);
    await expect(ranking.locator('li').first()).toHaveText(first);
    await expect(ranking.getByRole('link')).toHaveCount(3);
    expect(await page.locator('#info').evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true);
    await page.keyboard.press('Escape');
  }
});

test('Easy and Hard cycle through the correct pools with six unambiguous choices', async ({ page }) => {
  await page.addInitScript(() => {
    for (const city of ['sea', 'chi', 'oma', 'nyc']) {
      localStorage.setItem(`neighborhood-quiz-hard-unlocked-${city}-v1`, 'true');
    }
  });
  await page.goto(app);
  const issues = await page.evaluate(() => {
    const errors = [];
    const expected = { sea: 24, chi: 29, oma: 21, nyc: 73 };
    for (const key of Object.keys(cities)) {
      changeCity(key);
      for (const level of ['easy', 'hard']) {
        changeMode(level);
        const pool = level === 'easy' ? easyPools[key] : neighborhoods[key];
        const size = level === 'easy' ? expected[key] : neighborhoods[key].length;
        if (new Set(pool).size !== size || pool.some(p => !neighborhoods[key].includes(p))) errors.push(key + level);
        const questions = [];
        let batch = round.questions;
        while (questions.length < size * 2) {
          if (new Set(batch.map(q => q.target)).size !== 10) errors.push('Repeated question');
          for (const {target, choices} of batch) {
            if (new Set(choices).size !== 6 || !choices.includes(target) ||
                choices.some(p => !pool.includes(p) || target.related?.includes(p.name))) {
              errors.push(key + level + ' invalid choices for ' + target.name);
            }
          }
          questions.push(...batch);
          batch = newRound().questions;
        }
        const names = new Set(questions.slice(0,size).map(q => q.target.name));
        if (names.size !== size) errors.push(key + level + ' repeated a target before covering its pool');
      }
      for (const target of neighborhoods[key]) {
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

test('related links go both ways and unrelated outlines do not overlap', async ({ page }) => {
  await page.goto(app);
  const issues = await page.evaluate(() => {
    const errors = [];
    const inside = (points, x, y) => {
      let hit = false;
      for (let i = 0, j = points.length - 2; i < points.length; j = i, i += 2) {
        const [xi, yi, xj, yj] = [points[i], points[i+1], points[j], points[j+1]];
        if ((yi > y) !== (yj > y) && x < (xj - xi) * (y - yi) / (yj - yi) + xi) hit = !hit;
      }
      return hit;
    };
    const polygonArea = points => {
      let sum = 0;
      for (let i = 0; i < points.length - 2; i += 2) sum += points[i] * points[i+3] - points[i+2] * points[i+1];
      return Math.abs(sum / 2);
    };
    const step = 25;
    for (const key of Object.keys(cities)) {
      const byName = Object.fromEntries(neighborhoods[key].map(p => [p.name, p]));
      const related = (a, b) => byName[a].related?.includes(b) || byName[b].related?.includes(a);
      for (const place of neighborhoods[key]) {
        for (const other of place.related || []) {
          if (!byName[other]?.related?.includes(place.name)) errors.push(`${key}: ${place.name} → ${other} is one-way`);
        }
      }
      const districts = Object.entries(maps[key].districts);
      for (let i = 0; i < districts.length; i++) {
        const [a, pa] = districts[i];
        for (let j = i + 1; j < districts.length; j++) {
          const [b, pb] = districts[j];
          if (related(a, b)) continue;
          const left = Math.max(pa.bounds[0], pb.bounds[0]), top = Math.max(pa.bounds[1], pb.bounds[1]);
          const right = Math.min(pa.bounds[2], pb.bounds[2]), bottom = Math.min(pa.bounds[3], pb.bounds[3]);
          if (left >= right || top >= bottom) continue;
          let cells = 0;
          for (let x = left + step / 2; x < right; x += step) {
            for (let y = top + step / 2; y < bottom; y += step) if (inside(pa, x, y) && inside(pb, x, y)) cells++;
          }
          // Allow simplification slivers, but not real overlaps between unrelated places.
          const area = cells * step * step;
          const share = area / Math.min(polygonArea(pa), polygonArea(pb));
          if (area >= 50000 || (area >= 20000 && share >= .04)) {
            errors.push(`${key}: ${a} overlaps ${b} by ${Math.round(area / 1000) / 1000} km²`);
          }
        }
      }
    }
    return errors;
  });
  expect(issues).toEqual([]);
});

// Use the answer key to reach specific scores, then finish through the results button.
async function finishRound(page, correct) {
  await page.evaluate(count => {
    for (let i = 0; i < 10; i++) {
      answer(i < count ? current().target : null);
      if (i < 9) next();
    }
  }, correct);
  await page.getByRole('button', { name: 'See results' }).click();
}

test('Hard stays locked for previous scores, an 8/10 and a perfect practice round', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('neighborhood-quiz-stats-v1',
    JSON.stringify({sea:{rounds:1, correct:10, best:10}})));
  await page.goto(app);
  const hard = page.getByRole('button', {name: 'Hard', exact: true});
  await expect(page.locator('#easy')).toHaveAttribute('aria-pressed', 'true');
  await expect(hard).toBeDisabled();
  await expect(page.locator('#goal')).toHaveText('9/10 unlocks Hard');
  await finishRound(page, 8);
  await expect(hard).toBeDisabled();
  await page.locator('#play').click();
  await finishRound(page, 0);
  await page.locator('#practice').click();
  await finishRound(page, 10);
  await expect(page.locator('#unlock')).toBeHidden();
  await expect(hard).toBeDisabled();
});

test('a legacy unlock carries over only when the qualifying city is unambiguous', async ({ page }) => {
  await page.goto(app);
  await page.evaluate(() => {
    localStorage.setItem('neighborhood-quiz-hard-unlocked-v1', 'true');
    localStorage.setItem('neighborhood-quiz-stats-v1', JSON.stringify({
      sea: {rounds:1, correct:8, best:8}, chi: {rounds:1, correct:9, best:9}
    }));
  });
  await page.reload();
  await expect(page.locator('#hard')).toBeDisabled();
  await page.locator('[data-city="chi"]').click();
  await expect(page.locator('#hard')).toBeEnabled();
  await expect(page.locator('#unlock')).toBeHidden();
  await page.locator('[data-city="oma"]').click();
  await expect(page.locator('#hard')).toBeDisabled();
  await page.evaluate(() => localStorage.removeItem('neighborhood-quiz-hard-unlocked-v1'));
  await page.reload();
  await page.locator('[data-city="chi"]').click();
  await expect(page.locator('#hard')).toBeEnabled();
});

test('a legacy global unlock never grants Hard to multiple high-scoring cities', async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem('neighborhood-quiz-hard-unlocked-v1', 'true');
    localStorage.setItem('neighborhood-quiz-stats-v1', JSON.stringify({
      sea: {rounds:1, correct:10, best:10}, chi: {rounds:1, correct:9, best:9}
    }));
  });
  await page.goto(app);
  for (const city of ['sea', 'chi', 'oma', 'nyc']) {
    await page.locator(`[data-city="${city}"]`).click();
    await expect(page.locator('#hard')).toBeDisabled();
  }
  await page.locator('#stats').click();
  await expect(page.locator('.stats')).toContainText('10/10');
  await expect(page.locator('.stats')).toContainText('9/10');
});

test('Hard unlocks once per city, restores each round and stays unlocked after reload', async ({ page }) => {
  await page.setViewportSize({width:390, height:844});
  await page.goto(app);
  await page.locator('[data-city="chi"]').click();
  await expect(page.locator('#poolSize')).toHaveText('29 neighborhoods');
  await finishRound(page, 9);
  const popup = page.getByRole('dialog', { name: /Congrats/ });
  await expect(popup).toBeVisible();
  await expect(popup).toContainText('9/10 in Chicago');
  await expect(popup).toContainText('116 neighborhoods');
  await expect(popup.locator('.burst')).toHaveCSS('animation-name', 'celebrate');
  await popup.getByRole('button', { name: 'Play Hard' }).click();
  await expect(page.locator('#hard')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('#poolSize')).toHaveText('116 neighborhoods');
  await page.locator('#skip').click();
  await page.locator('#next').click();
  const choices = await page.locator('.answer').allTextContents();
  await page.locator('#easy').click();
  await expect(page.locator('.summary')).toHaveText('9 / 10');
  await page.locator('#play').click();
  await finishRound(page, 10);
  await expect(popup).toBeHidden();
  await page.locator('#hard').click();
  await expect(page.locator('#counter')).toHaveText('Question 2 of 10');
  await expect(page.locator('.answer')).toHaveText(choices);
  await page.locator('[data-city="oma"]').click();
  await expect(page.locator('#easy')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('#hard')).toBeDisabled();
  await expect(page.locator('#goal')).toBeVisible();
  await expect(page.locator('#poolSize')).toHaveText('21 neighborhoods');
  await finishRound(page, 10);
  await expect(popup).toContainText('10/10 in Omaha');
  await popup.getByRole('button', { name: 'Play Hard' }).click();
  await expect(page.locator('#poolSize')).toHaveText('83 neighborhoods');
  await page.locator('[data-city="sea"]').click();
  await expect(page.locator('#hard')).toBeDisabled();
  await expect(page.locator('#poolSize')).toHaveText('24 neighborhoods');
  await page.locator('[data-city="chi"]').click();
  await expect(page.locator('#hard')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('#counter')).toHaveText('Question 2 of 10');
  await expect(page.locator('.answer')).toHaveText(choices);
  await page.reload();
  await expect(page.locator('#hard')).toBeDisabled();
  for (const city of ['chi', 'oma']) {
    await page.locator(`[data-city="${city}"]`).click();
    await expect(page.locator('#easy')).toHaveAttribute('aria-pressed', 'true');
    await expect(page.locator('#hard')).toBeEnabled();
    await expect(page.locator('#goal')).toBeHidden();
  }
});

test('a perfect Easy round unlocks Hard with a reduced-motion option to review results', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto(app);
  await finishRound(page, 10);
  await expect(page.locator('#unlock')).toBeVisible();
  await expect(page.locator('.burst')).toHaveCSS('animation-name', 'none');
  await page.getByRole('button', {name: 'Review results'}).click();
  await expect(page.locator('.summary')).toHaveText('10 / 10');
  await expect(page.locator('#hard')).toBeEnabled();
  await expect(page.locator('#easy')).toHaveAttribute('aria-pressed', 'true');
});

test('city maps show labeled outlines, search, and preserve a quiz in progress', async ({ page }) => {
  await page.goto(app);
  await page.getByRole('button', { name: 'Skip' }).click();
  await page.getByRole('button', { name: 'Next question' }).click();
  const options = await page.locator('.answer').allTextContents();
  await page.getByRole('link', { name: 'Neighborhood maps' }).click();
  const search = page.getByRole('searchbox');
  const directory = page.locator('#places');
  for (const [city, name] of [['Seattle', 'Ravenna'], ['Chicago', 'Bronzeville'], ['Omaha', 'Florence'], ['New York', 'Harlem']]) {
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

test('NYC maps search all five boroughs and start a separately unlockable quiz', async ({ page }) => {
  await page.goto(app + '#maps/nyc');
  const card = page.locator('[data-city="nyc"]');
  await expect(card.locator('.place')).toHaveText('New York');
  await expect(card.locator('.state')).toHaveText('New York');
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(card).toHaveText('New York', { useInnerText: true });
  await expect(page.locator('#total')).toHaveText('290');
  const search = page.getByRole('searchbox');
  const directory = page.locator('#places');
  const counts = { Manhattan: 55, Brooklyn: 61, Queens: 67, Bronx: 49, 'Staten Island': 58 };
  for (const [borough, count] of Object.entries(counts)) {
    await search.fill(borough);
    await expect(directory.getByRole('button')).toHaveCount(count);
  }
  await search.fill('Bed-Stuy');
  await directory.getByRole('button', { name: 'Bedford-Stuyvesant', exact: true }).click();
  await expect(page.locator('#description')).toContainText('Brooklyn');
  await expect(page.locator('#selectedName')).toHaveText('Bedford-Stuyvesant');
  await page.locator('#source').click();
  await expect(page.getByRole('dialog')).toContainText('CC BY-SA 4.0');
  await page.keyboard.press('Escape');
  await page.getByRole('link', { name: 'Back to quiz' }).click();
  await expect(page.locator('#poolSize')).toHaveText('73 neighborhoods');
  await expect(page.locator('#hard')).toBeDisabled();
  await finishRound(page, 9);
  const popup = page.getByRole('dialog', { name: /Congrats/ });
  await expect(popup).toContainText('9/10 in New York City');
  await popup.getByRole('button', { name: 'Play Hard' }).click();
  await expect(page.locator('#poolSize')).toHaveText('290 neighborhoods');
  await page.locator('[data-city="sea"]').click();
  await expect(page.locator('#hard')).toBeDisabled();
});

test('extended zoom works on quiz and city maps, including regional scales', async ({ page }) => {
  await page.goto(app);
  const minus = page.getByRole('button', { name: 'Zoom out' });
  const scale = page.locator('#scale');
  const routes = { quiz: /mystery neighborhood/, 'maps/sea': /Seattle/, 'maps/chi': /Chicago/, 'maps/oma': /Omaha/, 'maps/nyc': /New York City/ };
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
