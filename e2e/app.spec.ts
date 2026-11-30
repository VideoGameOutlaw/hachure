import { test, expect, type Page } from '@playwright/test';

function watchConsole(page: Page): string[] {
  const errors: string[] = [];
  page.on('console', (message) => {
    if (message.type() === 'error') errors.push(message.text());
  });
  page.on('pageerror', (error) => errors.push(error.message));
  return errors;
}

async function waitForSheet(page: Page): Promise<void> {
  await page.waitForSelector('#map-holder svg', { timeout: 90000 });
  await expect(page.locator('#loading')).toHaveClass(/is-done/, { timeout: 90000 });
  await expect(page.locator('#map-holder svg .layer-towns')).toHaveCount(1);
  await expect
    .poll(async () => page.evaluate(() => {
      const group = document.querySelector('#map-holder .layer-labels');
      return group === null ? '0' : getComputedStyle(group).opacity;
    }), { timeout: 90000 })
    .toBe('1');
  await page.waitForTimeout(200);
}

test('loads straight into a complete, interactive atlas sheet', async ({ page }) => {
  const errors = watchConsole(page);
  await page.goto('/');
  await waitForSheet(page);

  await expect(page.locator('#map-holder svg')).toHaveCount(1);
  const towns = await page.locator('.town').count();
  expect(towns).toBeGreaterThan(10);
  await expect(page.locator('#sheet-caption')).toContainText('towns');
  await expect(page.locator('#sheet-caption')).toContainText('rivers');

  const visibleLayers = await page.evaluate(() => {
    const names = ['relief', 'rivers', 'towns', 'labels', 'ornaments'];
    return names.map((name) => {
      const group = document.querySelector(`.layer-${name}`);
      return group !== null && getComputedStyle(group).opacity === '1' && getComputedStyle(group).display !== 'none';
    });
  });
  expect(visibleLayers).toEqual([true, true, true, true, true]);

  const styleLayout = await page.evaluate(() => {
    return Array.from(document.querySelectorAll('.style-option')).map((option) => {
      const swatch = option.querySelector('.swatch');
      const strong = option.querySelector('strong');
      const small = option.querySelector('small');
      if (!swatch || !strong || !small) return { ok: false };
      const s = swatch.getBoundingClientRect();
      const h = strong.getBoundingClientRect();
      const p = small.getBoundingClientRect();
      return {
        ok: h.left >= s.right - 1 && p.left >= s.right - 1 && p.top >= h.bottom - 1,
        strongWidth: h.width,
        smallWidth: p.width,
      };
    });
  });
  expect(styleLayout.length).toBe(3);
  expect(styleLayout.every((item) => item.ok)).toBe(true);
  expect(styleLayout.every((item) => (item.strongWidth ?? 0) > 20 && (item.smallWidth ?? 0) > 20)).toBe(true);

  await page.locator('.town').first().dispatchEvent('pointerover');
  await expect(page.locator('#gazetteer-text')).toHaveClass(/is-town/);
  const entry = await page.locator('#gazetteer-text').textContent();
  expect((entry ?? '').length).toBeGreaterThan(10);

  expect(errors).toEqual([]);
});

test('seed, sliders, styles, layers and hash all work together', async ({ page }) => {
  const errors = watchConsole(page);
  await page.goto('/');
  await waitForSheet(page);

  const seed = 'e2e-iron-coast';
  await page.locator('#seed').fill(seed);
  await page.locator('#seed').press('Enter');
  await expect(page.locator('#map-holder svg')).toHaveAttribute('data-seed', seed, { timeout: 90000 });
  await expect(page.locator('#sheet-caption')).toContainText(seed);
  expect(new URL(page.url()).hash).toContain('s=e2e-iron-coast');

  await page.locator('label.style-option', { hasText: 'Night Chart' }).click();
  await expect(page.locator('#map-holder svg')).toHaveAttribute('data-style', 'night', { timeout: 90000 });
  expect(new URL(page.url()).hash).toContain('st=n');

  // Trees and mountains share one depth-sorted group; each toggle hides its own.
  const trees = page.locator('.sub-forests').first();
  const peaks = page.locator('.sub-relief').first();
  await page.locator('input[data-layer="forests"]').uncheck();
  await expect(trees).toHaveCSS('display', 'none');
  await expect(peaks).not.toHaveCSS('display', 'none');
  await page.locator('input[data-layer="relief"]').uncheck();
  await expect(peaks).toHaveCSS('display', 'none');
  await page.locator('input[data-layer="forests"]').check();
  await expect(trees).not.toHaveCSS('display', 'none');
  await page.locator('input[data-layer="relief"]').check();

  const riversToggle = page.locator('input[data-layer="rivers"]');
  await riversToggle.uncheck();
  await expect(page.locator('.layer-rivers')).toHaveCSS('display', 'none');
  await riversToggle.check();
  await expect(page.locator('.layer-rivers')).not.toHaveCSS('display', 'none');

  const before = await page.locator('#map-holder svg').getAttribute('data-seed');
  await page.locator('#new-land').click();
  await expect(page.locator('#seed')).not.toHaveValue(seed);
  await expect(page.locator('#map-holder svg')).not.toHaveAttribute('data-seed', before ?? '', { timeout: 90000 });

  const landSlider = page.locator('#land');
  await landSlider.fill('60');
  await expect(page.locator('#land-value')).toHaveText('60%');
  await expect(page.locator('#map-holder svg')).toHaveAttribute('data-seed', await page.locator('#seed').inputValue(), { timeout: 90000 });

  expect(errors).toEqual([]);
});

test('pan, zoom and keyboard controls change the sheet transform', async ({ page }) => {
  await page.goto('/');
  await waitForSheet(page);

  const holder = page.locator('#map-holder');
  const box = await holder.boundingBox();
  expect(box).not.toBeNull();
  if (box === null) return;

  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.wheel(0, -320);
  await page.waitForTimeout(250);
  let transform = await page.locator('#map-holder svg').evaluate((el) => el.getAttribute('style') ?? '');
  expect(transform).toContain('scale(');
  expect(transform).not.toContain('scale(1)');

  await page.locator('#map-holder').focus();
  await page.keyboard.press('0');
  await page.waitForTimeout(200);
  transform = await page.locator('#map-holder svg').evaluate((el) => el.getAttribute('style') ?? '');
  expect(transform).toContain('scale(1)');

  await page.keyboard.press('+');
  await page.waitForTimeout(200);
  transform = await page.locator('#map-holder svg').evaluate((el) => el.getAttribute('style') ?? '');
  expect(transform).toContain('scale(1.25)');

  await page.locator('[data-zoom="reset"]').click();
  await page.waitForTimeout(200);
  transform = await page.locator('#map-holder svg').evaluate((el) => el.getAttribute('style') ?? '');
  expect(transform).toContain('scale(1)');
});

test('exports valid SVG and PNG files', async ({ page }) => {
  await page.goto('/');
  await waitForSheet(page);

  const svgDownload = page.waitForEvent('download', { timeout: 60000 });
  await page.locator('#export-svg').click();
  const svg = await svgDownload;
  expect(svg.suggestedFilename()).toMatch(/^hachure-.*\.svg$/);
  const svgPath = await svg.path();
  expect(svgPath).not.toBeNull();
  if (svgPath !== null) {
    const text = await (await import('node:fs/promises')).readFile(svgPath, 'utf8');
    expect(text).toContain('<svg');
    expect(text).toContain('viewBox="0 0 1200 884"');
    expect(text).not.toContain('is-drawing');
  }

  const pngDownload = page.waitForEvent('download', { timeout: 120000 });
  await page.locator('#export-png').click();
  const png = await pngDownload;
  expect(png.suggestedFilename()).toMatch(/^hachure-.*\.png$/);
  const pngPath = await png.path();
  expect(pngPath).not.toBeNull();
  if (pngPath !== null) {
    const stats = await (await import('node:fs/promises')).stat(pngPath);
    expect(stats.size).toBeGreaterThan(10000);
  }
});

test('restores a shared hash with clamped values', async ({ page }) => {
  const errors = watchConsole(page);
  await page.goto('/#s=shared-harbour&l=61&r=44&w=77&e=22&n=3&st=s&ly=relief,rivers,labels');
  await waitForSheet(page);

  await expect(page.locator('#seed')).toHaveValue('shared-harbour');
  await expect(page.locator('#land')).toHaveValue('61');
  await expect(page.locator('#realms')).toHaveValue('3');
  await expect(page.locator('#map-holder svg')).toHaveAttribute('data-style', 'survey');
  await expect(page.locator('.layer-borders')).toHaveCSS('display', 'none');
  await expect(page.locator('.layer-relief')).not.toHaveCSS('display', 'none');

  await page.goto('/#s=nonsense&l=999&n=99&st=wat');
  await waitForSheet(page);
  const land = Number(await page.locator('#land').inputValue());
  expect(land).toBeLessThanOrEqual(68);
  await expect(page.locator('#realms')).toHaveValue('8');
  expect(errors).toEqual([]);
});

test.describe('mobile layout', () => {
  test.use({ viewport: { width: 360, height: 640 }, isMobile: true, hasTouch: true });

  test('fits a 360px screen and opens the marginalia drawer', async ({ page }) => {
    const errors = watchConsole(page);
    await page.goto('/');
    await waitForSheet(page);

    const overflow = await page.evaluate(() => ({
      doc: document.documentElement.scrollWidth,
      inner: window.innerWidth,
    }));
    expect(overflow.doc).toBeLessThanOrEqual(overflow.inner + 1);

    await expect(page.locator('#margin')).toHaveClass(/is-open/);
    await expect(page.locator('#seed')).toBeVisible();
    await page.locator('#drawer-toggle').click();
    await expect(page.locator('#margin')).not.toHaveClass(/is-open/);
    await page.locator('#drawer-toggle').click();
    await expect(page.locator('#margin')).toHaveClass(/is-open/);
    await page.locator('#drawer-toggle').click();
    await expect(page.locator('#margin')).not.toHaveClass(/is-open/);
    await page.waitForTimeout(500);

    const mapBox = await page.locator('#map-holder').boundingBox();
    expect(mapBox).not.toBeNull();
    if (mapBox !== null) {
      expect(mapBox.width).toBeGreaterThan(300);
      expect(mapBox.height).toBeGreaterThan(400);
    }
    expect(errors).toEqual([]);
  });
});

test.describe('reduced motion', () => {
  test.use({ reducedMotion: 'reduce' });

  test('reveals the finished plate immediately', async ({ page }) => {
    await page.goto('/');
    await page.waitForSelector('#map-holder svg', { timeout: 90000 });
    await page.waitForTimeout(600);
    const opacities = await page.evaluate(() => {
      return Array.from(document.querySelectorAll('#map-holder .layer[data-stage]')).map(
        (group) => getComputedStyle(group).opacity,
      );
    });
    expect(opacities.every((value) => value === '1')).toBe(true);
  });
});
