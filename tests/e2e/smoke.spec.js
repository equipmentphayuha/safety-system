import { test, expect } from '@playwright/test';

test.describe('Phayuha Hospital Safety - E2E Smoke Tests', () => {
  test('loads dashboard without uncaught page errors and toggles profile menu', async ({ page }) => {
    const pageErrors = [];
    page.on('pageerror', (err) => pageErrors.push(err.message));

    await page.goto('/');
    await expect(page).toHaveTitle(/Phayuha Hospital Safety/i);

    // Profile button should be visible and toggle dropdown
    const profileBtn = page.locator('#profile-trigger-btn');
    await expect(profileBtn).toBeVisible();
    await profileBtn.click();
    await expect(page.locator('#profile-dropdown-menu')).toBeVisible();
    await profileBtn.click();
    await expect(page.locator('#profile-dropdown-menu')).toBeHidden();

    // Switch between Map view and List view
    await page.locator('#btn-view-list').click();
    await expect(page.locator('#tech-routing-list')).toBeVisible();
    await page.locator('#btn-view-map').click();
    await expect(page.locator('#floor-map')).toBeVisible();

    expect(pageErrors).toEqual([]);
  });

  test('mobile/tablet viewport shows bottom nav and hides desktop quick-switcher', async ({ page }) => {
    await page.setViewportSize({ width: 412, height: 892 });
    await page.goto('/');

    await expect(page.locator('.mobile-bottom-nav')).toBeVisible();
    await expect(page.locator('#building-quick-switcher')).toBeHidden();
    await expect(page.locator('#profile-trigger-btn')).toBeVisible();
  });
});
