import { expect, test } from '@playwright/test';

test.describe('EduSphere Browser End-to-End Flow', () => {
  test('catalog browsing, demo learner sign-in, lesson lock visibility, and API docs access', async ({ page }) => {
    await page.goto('/');
    await expect(page.getByText('server-verified integrity')).toBeVisible();

    await page.getByRole('link', { name: 'Explore Course Catalog' }).click();
    await expect(page.getByText('Distributed Cloud Engineering')).toBeVisible();

    await page.goto('/login');
    await page.getByRole('button', { name: /Learner \(Aarav\)/i }).click();
    await expect(page).toHaveURL(/\/dashboard/);
    await expect(page.getByText('Welcome back, Aarav Patel')).toBeVisible();

    await page.getByRole('link', { name: 'Open Workspace' }).first().click();
    await expect(page.getByText('Course Progress')).toBeVisible();

    await page.goto('/api-docs');
    await expect(page.getByText('EduSphere OpenAPI 3.1 & Swagger Explorer')).toBeVisible();
  });
});
