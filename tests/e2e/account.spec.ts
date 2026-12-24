import { expect, test } from "@playwright/test";

test("guest sign-in opens as a dialog and degrades safely without remote services", async ({ page }) => {
  await page.goto("/?no-remote=1");
  await expect(page.locator("#sidebarGamesEmpty")).toHaveText("У вас нет ни одной игры.");
  await expect(page.locator("#sidebarAvatar")).toBeHidden();
  await page.locator("#sidebarProfileButton").click();
  await expect(page.locator("#accountModal")).toHaveClass(/open/);
  await expect(page.locator("#accountPage")).toBeHidden();
  await expect(page.locator("#accountTitle")).toHaveText("Вход");
  const closeAlignment = await page.locator("#accountModal .account-panel").evaluate((panel) => {
    const panelRect = panel.getBoundingClientRect();
    const closeRect = panel.querySelector("#closeAccountButton").getBoundingClientRect();
    return panelRect.right - closeRect.right;
  });
  expect(closeAlignment).toBeLessThanOrEqual(24);
  await expect(page.locator("#accountLoading")).toContainText("тестовом режиме");
  await expect(page.locator("#accountGuestView")).toBeHidden();
  await expect(page.locator("#retryAccountButton")).toBeHidden();
  await page.goBack();
  await expect(page.locator("#accountModal")).not.toHaveClass(/open/);
  await expect(page.locator("#homeView")).toBeVisible();
});

test("guest sign-in dialog fits mobile and closes with browser back", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/?no-remote=1");
  await page.locator("#mobileSidebarButton").click();
  await page.locator("#sidebarProfileButton").click();
  await expect(page.locator("#accountModal")).toHaveClass(/open/);
  const geometry = await page.locator("#accountModal .account-panel").evaluate((node) => {
    const rect = node.getBoundingClientRect();
    return { top: rect.top, right: rect.right, bottom: rect.bottom, left: rect.left };
  });
  expect(geometry.top).toBeGreaterThanOrEqual(0);
  expect(geometry.left).toBeGreaterThanOrEqual(0);
  expect(geometry.right).toBeLessThanOrEqual(390);
  expect(geometry.bottom).toBeLessThanOrEqual(844);
  await page.goBack();
  await expect(page.locator("#accountModal")).not.toHaveClass(/open/);
  await expect(page.locator("#mobileSidebarButton")).toHaveAttribute("aria-expanded", "false");
});

test("settings stay a full page while guest account stays a dialog", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/?no-remote=1");
  await page.locator("#sidebarSettingsButton").click();
  await expect(page.locator("#settingsPage")).toBeVisible();
  await expect(page.locator("#closeSettingsButton")).toHaveText("Назад");
  await page.locator("#closeSettingsButton").click();
  await expect(page.locator("#homeView")).toBeVisible();

  await page.locator("#sidebarProfileButton").click();
  await expect(page.locator("#accountModal")).toHaveClass(/open/);
  await expect(page.locator("#accountPage")).toBeHidden();
  await page.locator("#closeAccountButton").click();
  await expect(page.locator("#accountModal")).not.toHaveClass(/open/);
});
