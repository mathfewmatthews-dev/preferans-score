import { expect, test } from "@playwright/test";
import { openCleanApp } from "./audit/ui-driver";

test("custom convention is created only by explicit save", async ({ page }) => {
  await openCleanApp(page);
  await page.locator("#sidebarNewGameButton").click();
  const setupSelect = page.locator("#convention");
  const initialOptions = await setupSelect.locator("option").count();

  await setupSelect.selectOption("__custom__");
  await expect(page.locator("#conventionModal")).toHaveClass(/open/);
  await page.locator("#cancelConventionButton").click();
  await expect(page.locator("#conventionModal")).not.toHaveClass(/open/);
  await expect(setupSelect.locator("option")).toHaveCount(initialOptions);

  await setupSelect.selectOption("__custom__");
  await page.locator('[data-convention-setting="gamePenaltyMultiplier"]').fill("1.5");
  await page.locator("#closeConventionButton").click();
  await expect(page.locator("#appConfirmModal")).toHaveClass(/open/);
  await page.locator("#cancelAppConfirmButton").click();
  await expect(page.locator("#conventionModal")).toHaveClass(/open/);
  await page.locator("#cancelConventionButton").click();
  await expect(page.locator("#conventionModal")).not.toHaveClass(/open/);
  await expect(setupSelect.locator("option")).toHaveCount(initialOptions);

  await setupSelect.selectOption("__custom__");
  await page.locator("#conventionName").fill("Домашняя");
  await page.locator("#saveConventionButton").click();
  await expect(page.locator("#conventionModal")).not.toHaveClass(/open/);
  await expect(setupSelect.locator("option")).toHaveCount(initialOptions + 1);
  await expect(setupSelect).toHaveValue("Домашняя");
});

for (const viewport of [
  { name: "desktop", width: 1440, height: 900 },
  { name: "mobile", width: 390, height: 844 },
]) {
  test(`convention actions stay at the modal bottom on ${viewport.name}`, async ({ page }) => {
    await page.setViewportSize({ width: viewport.width, height: viewport.height });
    await openCleanApp(page);
    if (await page.locator("#mobileSidebarButton").isVisible()) await page.locator("#mobileSidebarButton").click();
    await page.locator("#sidebarNewGameButton").click();
    await page.locator("#convention").selectOption("__custom__");

    const modal = page.locator("#conventionModal");
    await expect(modal).toHaveClass(/open/);
    const before = await modal.evaluate((node) => {
      const panel = node.querySelector<HTMLElement>(".convention-settings-panel")!;
      const body = node.querySelector<HTMLElement>(".convention-panel-body")!;
      const footer = node.querySelector<HTMLElement>(".convention-actions")!;
      const panelBox = panel.getBoundingClientRect();
      const footerBox = footer.getBoundingClientRect();
      return {
        footerIsOutsideBody: footer.parentElement === panel && !body.contains(footer),
        footerBottomInset: Math.round(panelBox.bottom - footerBox.bottom),
        footerTop: footerBox.top,
      };
    });

    await modal.locator(".convention-panel-body").evaluate((node) => { node.scrollTop = node.scrollHeight; });
    const afterTop = await modal.locator(".convention-actions").evaluate((node) => node.getBoundingClientRect().top);
    expect(before.footerIsOutsideBody).toBe(true);
    expect(before.footerBottomInset).toBeLessThanOrEqual(1);
    expect(Math.round(afterTop)).toBe(Math.round(before.footerTop));
  });
}
