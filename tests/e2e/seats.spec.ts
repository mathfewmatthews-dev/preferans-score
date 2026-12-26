import { expect, test } from "@playwright/test";

test("creator edits a table name inline and reorders sides from the game menu", async ({ page }) => {
  await page.goto("/");
  await page.locator("#sidebarNewGameButton").click();
  await expect(page.locator("[data-player-name]").nth(0)).toHaveValue("Восток");
  await expect(page.locator("[data-player-name]").nth(1)).toHaveValue("Юг");
  await expect(page.locator("[data-player-name]").nth(2)).toHaveValue("Запад");
  await page.locator("#startButton").click();
  const chooser = page.locator("#seatChooserModal");
  await expect(chooser).toBeVisible();
  await chooser.getByRole("button", { name: /Восток/ }).click();
  await expect(page.locator("#scoreBody .score-avatar")).toHaveCount(3);
  await expect(page.locator("#scoreBody .score-avatar-fallback")).toHaveCount(3);
  const summaryPlayer = page.locator("#scoreBody .score-player").filter({ hasText: "Восток" });
  const summaryName = summaryPlayer.locator(":scope > span:last-child");
  await summaryPlayer.scrollIntoViewIfNeeded();
  const summaryBefore = await summaryName.boundingBox();
  await summaryPlayer.click();
  const editor = page.locator(".inline-player-name-editor");
  await expect(editor).toBeFocused();
  const summaryAfter = await editor.boundingBox();
  expect(summaryBefore).not.toBeNull();
  expect(summaryAfter).not.toBeNull();
  expect(Math.abs(summaryAfter!.x + summaryAfter!.width / 2 - (summaryBefore!.x + summaryBefore!.width / 2))).toBeLessThanOrEqual(1);
  expect(Math.abs(summaryAfter!.y + summaryAfter!.height / 2 - (summaryBefore!.y + summaryBefore!.height / 2))).toBeLessThanOrEqual(1);
  await expect(editor).toHaveJSProperty("tagName", "SPAN");
  await expect(page.locator("input.inline-player-name-editor")).toHaveCount(0);
  await expect(editor).toHaveCSS("border-top-style", "none");
  await expect(editor).toHaveCSS("background-color", "rgba(0, 0, 0, 0)");
  await expect(editor).toHaveCSS("box-shadow", "none");
  await editor.fill("Матвей");
  await editor.press("Enter");
  await expect(page.locator("#scoreBody .score-player").filter({ hasText: "Матвей" })).toBeVisible();

  const tablePlayer = page.locator('#poolSheet [data-inline-player-index="0"]').first();
  const tableName = tablePlayer.locator("text.sector-name, text.five-name").first();
  await tablePlayer.scrollIntoViewIfNeeded();
  const tableBefore = await tableName.boundingBox();
  await tablePlayer.click();
  await expect(editor).toBeFocused();
  const tableAfter = await editor.boundingBox();
  expect(tableBefore).not.toBeNull();
  expect(tableAfter).not.toBeNull();
  expect(Math.abs(tableAfter!.x + tableAfter!.width / 2 - (tableBefore!.x + tableBefore!.width / 2))).toBeLessThanOrEqual(1);
  expect(Math.abs(tableAfter!.y + tableAfter!.height / 2 - (tableBefore!.y + tableBefore!.height / 2))).toBeLessThanOrEqual(1);
  await expect(editor).toHaveJSProperty("tagName", "SPAN");
  await expect(page.locator("input.inline-player-name-editor")).toHaveCount(0);
  await expect(editor).toHaveCSS("border-top-style", "none");
  await expect(editor).toHaveCSS("background-color", "rgba(0, 0, 0, 0)");
  await editor.press("Escape");

  await page.locator("#gameActionsButton").click();
  await expect(page.locator("#gameSeatsButton")).toBeVisible();
  await page.locator("#gameSeatsButton").click();
  await expect(chooser.locator("[data-seat-name-form]")).toHaveCount(0);
  await expect(chooser.locator("[data-seat-close] [data-icon='close']")).toBeVisible();
  await chooser.getByRole("button", { name: /Восток/ }).dragTo(chooser.getByRole("button", { name: /Юг/ }));
  await expect(chooser.getByRole("button", { name: /Юг/ })).toContainText("Ваша сторона");
});

test("a freed side gets its own name back in the pool", async ({ page }) => {
  await page.goto("/");
  await page.locator("#sidebarNewGameButton").click();
  await page.locator("#startButton").click();
  const chooser = page.locator("#seatChooserModal");
  await chooser.getByRole("button", { name: /Восток/ }).click();

  const summaryNames = () => page.locator("#scoreBody .score-player > span:last-child").allTextContents();
  await page.locator("#scoreBody .score-player").filter({ hasText: "Восток" }).click();
  const editor = page.locator(".inline-player-name-editor");
  await editor.fill("Матвей");
  await editor.press("Enter");
  await expect.poll(async () => (await summaryNames()).sort()).toEqual(["Запад", "Матвей", "Юг"]);

  // Moving to another side: the name follows the player, the old side is named again.
  await page.locator("#gameActionsButton").click();
  await page.locator("#gameSeatsButton").click();
  await chooser.getByRole("button", { name: /^Юг/ }).click();
  await expect(chooser).toBeHidden();
  await expect.poll(async () => (await summaryNames()).sort()).toEqual(["Восток", "Запад", "Матвей"]);
  await expect(page.locator("#poolSheet")).toContainText("Восток");
  await expect(page.locator("#poolSheet")).not.toContainText("Юг");

  // Releasing the side entirely restores its label too.
  await page.locator("#gameActionsButton").click();
  await page.locator("#gameSeatsButton").click();
  await chooser.locator("[data-seat-release]").click();
  await expect.poll(async () => (await summaryNames()).sort()).toEqual(["Восток", "Запад", "Юг"]);
  await expect(page.locator("#poolSheet")).not.toContainText("Матвей");
});

test("registered navigation keeps rules visible and catalog ellipsis flat", async ({ page }) => {
  await page.goto("/");
  await page.evaluate(() => document.body.classList.remove("guest-account"));
  await expect(page.locator("#sidebarRulesButton")).toBeVisible();
  await expect(page.locator("#sidebarRulesButton [data-icon='rules']")).toHaveCSS("mask-image", /svg/);
  await page.locator("#sidebarNewGameButton").click();
  await page.locator("#startButton").click();
  await page.locator("#seatChooserModal [data-seat-spectator]").click();
  const ellipsis = page.locator(".sidebar-game-menu-button");
  await ellipsis.first().hover();
  await expect(ellipsis.first()).toHaveCSS("background-color", "rgba(0, 0, 0, 0)");
  await expect(ellipsis.first()).toHaveCSS("box-shadow", "none");
});
