import { expect, test, type Page } from "@playwright/test";

const colors = [
  ["headerColor", "--header-bg"],
  ["headerButtonColor", "--header-button-bg"],
  ["headerButtonTextColor", "--header-button-text"],
  ["headerTextColor", "--header-text"],
  ["themeColor", "--accent"],
  ["buttonTextColor", "--button-text"],
  ["backgroundColor", "--bg"],
  ["tableColor", "--table-bg"],
  ["clothColor", "--cloth-color"],
  ["fieldTextColor", "--field-text-color"],
  ["textBackdropColor", "--sheet-text-backdrop"],
  ["lineColor", "--line"]
] as const;

async function setInputValue(page: Page, id: string, value: string) {
  await page.locator(`#${id}`).evaluate((node, nextValue) => {
    const input = node as HTMLInputElement;
    input.value = String(nextValue);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  }, value);
}

async function cssVariable(page: Page, name: string) {
  return page.evaluate((property) =>
    getComputedStyle(document.documentElement).getPropertyValue(property).trim(), name);
}

test.beforeEach(async ({ page }) => {
  await page.goto("/");
  if (await page.locator("#mobileSidebarButton").isVisible()) {
    await page.locator("#mobileSidebarButton").click();
  }
  await page.locator("#sidebarSettingsButton").click();
  await expect(page.locator("#settingsPage")).toBeVisible();
});

test("all appearance settings update the live UI and reset", async ({ page }, testInfo) => {
  const preview = page.locator(".table-settings-preview");
  await expect(preview).toBeVisible();
  await expect(page.locator('#lightModeButton [data-icon="themeLight"]')).toBeVisible();
  await expect(page.locator('#darkModeButton [data-icon="themeDark"]')).toBeVisible();
  await expect(page.locator("#lightModeButton .theme-segment-icon")).toHaveCSS("width", "18px");
  await expect(page.locator("#darkModeButton .theme-segment-icon")).toHaveCSS("width", "18px");
  await expect(page.locator(".table-settings-preview-sheet")).toBeVisible();
  await expect(page.locator("#tableSettingsPreviewSheet .sector-name")).toHaveCount(4);
  await expect(page.locator("#tableSettingsPreviewSheet .whist-grid-box")).toHaveCount(3);

  await page.screenshot({ path: testInfo.outputPath("settings-desktop.png"), fullPage: true });

  const inactiveThemeGeometry = await page.locator("#darkModeButton").evaluate((node) => {
    const rect = node.getBoundingClientRect();
    const style = getComputedStyle(node);
    return { x: rect.x, y: rect.y, width: rect.width, height: rect.height, background: style.backgroundColor, shadow: style.boxShadow, transform: style.transform };
  });
  await page.locator("#darkModeButton").hover();
  const hoveredThemeGeometry = await page.locator("#darkModeButton").evaluate((node) => {
    const rect = node.getBoundingClientRect();
    const style = getComputedStyle(node);
    return { x: rect.x, y: rect.y, width: rect.width, height: rect.height, background: style.backgroundColor, shadow: style.boxShadow, transform: style.transform };
  });
  expect(hoveredThemeGeometry).toEqual(inactiveThemeGeometry);

  await page.locator("#darkModeButton").click();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  await expect(page.locator("#darkModeButton")).toHaveAttribute("aria-pressed", "true");
  await expect(page.locator(".theme-segment")).toHaveCSS("outline-style", "none");
  const darkThumbGeometry = await page.locator(".theme-segment").evaluate((node) => {
    const thumb = getComputedStyle(node, "::before");
    return {
      boxSizing: thumb.boxSizing,
      cssLeft: thumb.left,
      cssRight: thumb.right,
      rightInset: Number.parseFloat(thumb.right),
      topInset: Number.parseFloat(thumb.top),
    };
  });
  expect(darkThumbGeometry.boxSizing).toBe("border-box");
  expect(darkThumbGeometry.cssRight).toBe("3px");
  expect(Math.abs(darkThumbGeometry.rightInset - darkThumbGeometry.topInset)).toBeLessThan(1);
  await page.locator(".theme-segment").screenshot({ path: testInfo.outputPath("theme-switch-dark.png") });
  await page.locator("#lightModeButton").click();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "light");
  await expect(page.locator("#lightModeButton")).toHaveAttribute("aria-pressed", "true");

  const previewBadgePlacement = await page.evaluate(() => {
    const surface = document.querySelector(".table-settings-preview-surface")!.getBoundingClientRect();
    const sheet = document.querySelector(".table-settings-preview-sheet-wrap")!.getBoundingClientRect();
    const badge = document.querySelector(".table-settings-preview-badge")!.getBoundingClientRect();
    return { insideSurface: badge.top >= surface.top, aboveCloth: badge.bottom < sheet.top };
  });
  expect(previewBadgePlacement).toEqual({ insideSurface: true, aboveCloth: true });

  for (const [id, variable] of colors) {
    await setInputValue(page, id, "#2468ac");
    await expect.poll(() => cssVariable(page, variable)).toBe("#2468ac");
  }

  await expect(page.locator("label[for='textBackdropOpacity'] > span"))
    .toHaveText("Прозрачность заливки текста поля");

  for (const [id, outputId, variable] of [
    ["clothOpacity", "clothOpacityValue", "--cloth-opacity"],
    ["textBackdropOpacity", "textBackdropOpacityValue", "--sheet-text-backdrop-opacity"]
  ] as const) {
    await setInputValue(page, id, "0");
    await expect(page.locator(`#${outputId}`)).toHaveText("0%");
    await expect.poll(() => page.locator(`#${id}`).evaluate((node) =>
      (node as HTMLElement).style.getPropertyValue("--range-progress"))).toBe("0%");

    await setInputValue(page, id, "100");
    await expect(page.locator(`#${outputId}`)).toHaveText("100%");
    await expect.poll(() => page.locator(`#${id}`).evaluate((node) =>
      (node as HTMLElement).style.getPropertyValue("--range-progress"))).toBe("100%");
    await expect.poll(() => cssVariable(page, variable)).toBe("1");

    const geometry = await page.locator(`#${id}`).evaluate((node) => {
      const input = node as HTMLInputElement;
      const style = getComputedStyle(input);
      return {
        value: input.value,
        width: input.getBoundingClientRect().width,
        backgroundSize: style.backgroundSize,
        progress: input.style.getPropertyValue("--range-progress")
      };
    });
    expect(geometry.value).toBe("100");
    expect(geometry.width).toBeGreaterThan(200);
    expect(geometry.backgroundSize).toContain("22px");
    expect(geometry.progress).toBe("100%");
  }

  await page.locator("#textBackdropShadow").check();
  await expect.poll(() => cssVariable(page, "--sheet-text-backdrop-shadow")).not.toBe("none");
  await expect.poll(() => page.locator("#tableSettingsPreviewSheet .sheet-spoke").first().evaluate((node) =>
    getComputedStyle(node).stroke)).toBe("rgb(36, 104, 172)");
  await expect.poll(() => page.locator("#tableSettingsPreviewSheet text").first().evaluate((node) =>
    getComputedStyle(node).fill)).toBe("rgb(36, 104, 172)");
  await expect.poll(() => page.locator(".table-settings-preview-menu").evaluate((node) => ({
    background: getComputedStyle(node).backgroundColor,
    color: getComputedStyle(node).color
  }))).toEqual({ background: "rgb(36, 104, 172)", color: "rgb(36, 104, 172)" });
  await page.screenshot({ path: testInfo.outputPath("settings-desktop-updated.png"), fullPage: true });

  const sheetText = page.locator("#poolSheet .sector-name").first();
  await expect.poll(() => sheetText.evaluate((node) => getComputedStyle(node).fill))
    .toBe("rgb(36, 104, 172)");

  await expect(page.locator("#resetColorSettingsButton")).toBeEnabled();
  await page.locator("#resetColorSettingsButton").click();
  await expect(page.locator("#resetColorSettingsButton")).toBeDisabled();
  await expect(page.locator("#fieldTextColor")).toHaveValue("#18202a");
});

test("table image can be loaded and removed locally", async ({ page }) => {
  await page.locator("#tableImageInput").setInputFiles("icons/pwa-192.png");
  await expect(page.locator("#tableImagePreview")).toBeVisible();
  await expect.poll(() => cssVariable(page, "--table-image")).not.toBe("none");
  await page.locator("#removeTableImageButton").click();
  await expect(page.locator("#tableImagePreview")).toBeHidden();
  await expect.poll(() => cssVariable(page, "--table-image")).toBe("none");
});

test("mobile color palette supports every color setting and labels wrap", async ({ page }, testInfo) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.reload();
  await page.locator("#mobileSidebarButton").click();
  await page.locator("#sidebarSettingsButton").click();
  await setInputValue(page, "headerColor", "#111827");
  await setInputValue(page, "headerButtonColor", "#f59e0b");
  await setInputValue(page, "headerButtonTextColor", "#172033");
  await page.locator("label.color-field:has(#fieldTextColor)").click();
  await expect(page.locator("#mobileColorPalette")).not.toHaveAttribute("hidden", "");
  await expect(page.locator("#paletteTargetLabel")).toHaveText("Цвет текста поля");

  const swatchColors = await page.locator("#paletteSwatches .palette-swatch").evaluateAll((swatches) =>
    swatches.map((swatch) => ({
      expected: (swatch as HTMLElement).dataset.color,
      actual: getComputedStyle(swatch).backgroundColor
    })));
  expect(new Set(swatchColors.map(({ actual }) => actual)).size).toBeGreaterThan(10);
  for (const { expected, actual } of swatchColors) {
    const channels = expected!.slice(1).match(/.{2}/g)!.map((channel) => Number.parseInt(channel, 16));
    expect(actual).toBe(`rgb(${channels.join(", ")})`);
  }

  await page.locator("#closePaletteButton").click();
  const label = page.locator("label[for='textBackdropOpacity'] > span");
  await expect(label).toHaveText("Прозрачность заливки текста поля");
  await page.goBack();
  await page.locator("#mobileSidebarButton").click();
  await expect(page.locator("#appSidebar")).toBeVisible();
  await expect.poll(() => page.locator("#appSidebar").evaluate((node) => getComputedStyle(node).backgroundColor))
    .toBe("rgb(17, 24, 39)");
  await expect.poll(() => page.locator("#mobileSidebarButton").evaluate((node) => getComputedStyle(node).backgroundColor))
    .toBe("rgba(0, 0, 0, 0)");
  await expect.poll(() => page.locator("#mobileSidebarButton").evaluate((node) => getComputedStyle(node).color))
    .toBe("rgba(0, 0, 0, 0.85)");
  const noOverflow = await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);
  expect(noOverflow).toBe(true);
  await page.screenshot({ path: testInfo.outputPath("settings-mobile.png"), fullPage: true });
});

test("selecting the active settings page from the mobile profile menu closes navigation", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(page.locator("#settingsPage")).toBeVisible();

  await page.locator("#mobileSidebarButton").click();
  await expect(page.locator("#mobileSidebarButton")).toHaveAttribute("aria-expanded", "true");
  await page.locator("#profileMenu").evaluate((menu) => { (menu as HTMLElement).hidden = false; });
  await page.locator("#sidebarProfileButton").evaluate((button) => button.setAttribute("aria-expanded", "true"));
  await page.locator("#profileSettingsButton").click();

  await expect(page.locator("#settingsPage")).toBeVisible();
  await expect(page.locator("#mobileSidebarButton")).toHaveAttribute("aria-expanded", "false");
  await expect(page.locator("body")).not.toHaveClass(/sidebar-mobile-open/);
  await expect(page.locator("#profileMenu")).toBeHidden();
});
