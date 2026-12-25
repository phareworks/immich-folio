import { test, expect } from '@playwright/test';

test.describe('Demo mode public gallery (#494)', () => {
  test('GET /api/health reports demo mode healthy', async ({ request }) => {
    const res = await request.get('/api/health');
    expect(res.ok()).toBeTruthy();
    const body = await res.json();
    expect(body).toMatchObject({ status: 'ok', immich: 'demo', demo: true });
  });

  test('homepage renders hero, navigation, and demo banner', async ({ page }) => {
    await page.goto('/');
    await expect(page.locator('.hero')).toBeVisible();
    await expect(page.locator('.hero__title')).toBeVisible();
    await expect(page.locator('.header__nav')).toBeVisible();
    await expect(page.locator('.demo-banner')).toBeVisible();
  });

  test('album grid loads real demo photos, opens lightbox, toggles EXIF, and navigates', async ({
    page,
  }) => {
    await page.goto('/landscapes');
    const albumLink = page.getByRole('link', { name: /Nordic Coast/i }).first();
    await expect(albumLink).toBeVisible();
    await albumLink.click();

    await expect(page).toHaveURL(/\/landscapes\/nordic-coast/);
    const grid = page.locator('.photo-grid');
    await expect(grid).toBeVisible();
    await expect(grid.locator('.photo-grid__item')).toHaveCount(2);

    const firstImg = grid.locator('.photo-grid__item img').first();
    await firstImg.scrollIntoViewIfNeeded();
    await expect
      .poll(async () =>
        firstImg.evaluate((el: HTMLImageElement) => el.complete && el.naturalWidth > 0),
      )
      .toBe(true);

    // Proofing heart surfaces the sticky selection bar.
    await grid.locator('.photo-grid__fav-btn').first().click();
    await expect(page.locator('.proofing-sticky-bar')).toBeVisible();

    // Open Lightbox on the first photo and verify EXIF + keyboard navigation.
    await grid.locator('.photo-grid__item').first().click();
    const dialog = page.getByRole('dialog', { name: 'Image viewer' });
    await expect(dialog).toBeVisible();
    await expect(page.locator('#exif-panel')).toHaveCount(0);
    await dialog.getByRole('button', { name: /Toggle photo info/i }).click();
    await expect(page.locator('#exif-panel')).toBeVisible();
    await expect(page.locator('#exif-panel')).toContainText(/LEICA/i);

    await page.keyboard.press('ArrowRight');
    await expect(dialog).toContainText('Photo 2 of 2');
    await page.keyboard.press('Escape');
    await expect(dialog).toHaveCount(0);
  });

  test('/api/map returns geotagged demo locations and /map renders', async ({ page, request }) => {
    const res = await request.get('/api/map');
    expect(res.ok()).toBeTruthy();
    const data = await res.json();
    expect(Array.isArray(data)).toBe(true);
    expect(data.length).toBeGreaterThanOrEqual(5);

    await page.goto('/map');
    await expect(page.locator('.map-container')).toBeVisible();
  });
});
