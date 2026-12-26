import { expect, test, type Locator, type Page } from "@playwright/test";
import { openCleanApp, recordManual, snapshot, startGame, openGameAction } from "./audit/ui-driver";

const DESKTOP_HEIGHT = 1080;

test("local development loads the current assets without a service worker cache", async ({ page }) => {
  await page.goto("/?asset-check=165");
  await expect(page.locator('link[rel="stylesheet"]')).toHaveAttribute("href", /\/styles\.css\?v=173$/);
  await expect(page.locator('script[type="module"][src*="app.js"]')).toHaveAttribute("src", /\/app\.js\?.*v=173$/);
  const radii = await page.locator("#appSidebar").evaluate((sidebar) => ({
    sidebar: getComputedStyle(sidebar).borderRadius,
    card: getComputedStyle(document.documentElement).getPropertyValue("--ui-radius-card").trim()
  }));
  expect(radii.sidebar).toBe(radii.card);
  await expect.poll(() => page.evaluate(async () => ({
    controlled: Boolean(navigator.serviceWorker.controller),
    registrations: (await navigator.serviceWorker.getRegistrations()).length,
    preferenceCaches: (await caches.keys()).filter((key) => key.startsWith("preference-pwa-")).length,
  }))).toEqual({ controlled: false, registrations: 0, preferenceCaches: 0 });
});

async function expectCloseAligned(close: Locator, panel: Locator, tolerance = 2) {
  const [closeBox, panelGeometry] = await Promise.all([
    close.boundingBox(),
    panel.evaluate((node) => {
      const element = node as HTMLElement;
      const rect = element.getBoundingClientRect();
      const header = element.querySelector<HTMLElement>(":scope > .modal-head");
      const headerRect = header?.getBoundingClientRect() ?? rect;
      return {
        panelTop: rect.top,
        panelRight: rect.right,
        headerTop: headerRect.top,
        headerRight: headerRect.right,
        expectedEdge: Number.parseFloat(getComputedStyle(element).getPropertyValue("--modal-edge")),
      };
    })
  ]);
  expect(closeBox).not.toBeNull();
  const rightInset = panelGeometry.panelRight - closeBox!.x - closeBox!.width;
  const topInset = closeBox!.y - panelGeometry.panelTop;
  expect(Math.abs(rightInset - topInset), JSON.stringify({ closeBox, panelGeometry, rightInset, topInset })).toBeLessThanOrEqual(tolerance);
  expect(Math.abs(rightInset - panelGeometry.expectedEdge), JSON.stringify({ closeBox, panelGeometry, rightInset, topInset })).toBeLessThanOrEqual(tolerance);
}

async function expectFooterAligned(footer: Locator, panel: Locator, tolerance = 2) {
  const [footerBox, panelBox, expectedEdge] = await Promise.all([
    footer.boundingBox(),
    panel.boundingBox(),
    panel.evaluate((node) => Number.parseFloat(getComputedStyle(node).getPropertyValue("--modal-edge"))),
  ]);
  expect(footerBox).not.toBeNull();
  expect(panelBox).not.toBeNull();
  const rightInset = panelBox!.x + panelBox!.width - footerBox!.x - footerBox!.width;
  const bottomInset = panelBox!.y + panelBox!.height - footerBox!.y - footerBox!.height;
  expect(Math.abs(rightInset - bottomInset), JSON.stringify({ footerBox, panelBox, rightInset, bottomInset })).toBeLessThanOrEqual(tolerance);
  expect(Math.abs(rightInset - expectedEdge), JSON.stringify({ footerBox, panelBox, rightInset, bottomInset, expectedEdge })).toBeLessThanOrEqual(tolerance);
}

async function setRange(page: Page, id: string, value: number) {
  await page.locator(`#${id}`).evaluate((node, nextValue) => {
    const input = node as HTMLInputElement;
    input.value = String(nextValue);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  }, value);
}

async function clickHeaderAction(page: Page, selector: string) {
  const replacements: Record<string, string> = {
    "#resetButton": "#gameResetButton",
    "#newGameButton": "#sidebarNewGameButton",
    "#conventionButton": "#gameConventionButton",
  };
  const target = replacements[selector] || selector;
  if (target.startsWith("#game") || target.startsWith("#floating")) {
    await openGameAction(page, target);
    return;
  }
  if (target === "#sidebarNewGameButton" && await page.locator("#mobileSidebarButton").isVisible()) {
    await page.locator("#mobileSidebarButton").click();
  }
  await page.locator(target).click();
}

test("new-party form keeps the requested order and content height", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 1080 });
  await openCleanApp(page);
  await page.locator("#sidebarNewGameButton").click();
  await expect(page.locator("#newGameModal")).toHaveClass(/open/);

  const geometry = await page.locator("#newGameModal .control-panel").evaluate((panel) => {
    const ids = ["convention", "poolTarget", "poolClosingMode", "playerCount"];
    const players = [...document.querySelectorAll<HTMLElement>("#playersSetup label")];
    const score = document.getElementById("scoreCountingMode")!;
    return {
      panelHeight: panel.getBoundingClientRect().height,
      scrollHeight: (panel as HTMLElement).scrollHeight,
      y: [...ids.map((id) => document.getElementById(id)!.getBoundingClientRect().y), ...players.map((node) => node.getBoundingClientRect().y), score.getBoundingClientRect().y],
      poolHeight: document.getElementById("poolTarget")!.getBoundingClientRect().height,
      playerColumns: new Set(players.map((node) => Math.round(node.getBoundingClientRect().x))).size,
    };
  });

  expect(geometry.y).toEqual([...geometry.y].sort((a, b) => a - b));
  expect(geometry.poolHeight).toBeLessThanOrEqual(46);
  expect(geometry.playerColumns).toBe(1);
  expect(geometry.panelHeight).toBeLessThan(1048);
  expect(geometry.scrollHeight).toBeLessThanOrEqual(Math.ceil(geometry.panelHeight) + 1);
});

test("sidebar game ellipsis is a bare icon affordance", async ({ page }) => {
  await openCleanApp(page);
  await page.locator("#sidebarNewGameButton").click();
  await page.locator("#startButton").click();
  const trigger = page.locator(".sidebar-game-menu-button");
  await expect(trigger).toBeVisible();
  const chrome = await trigger.evaluate((node) => {
    const style = getComputedStyle(node);
    return {
      background: style.backgroundColor,
      border: style.borderTopWidth,
      radius: style.borderRadius,
      shadow: style.boxShadow,
    };
  });
  expect(chrome).toEqual({
    background: "rgba(0, 0, 0, 0)",
    border: "0px",
    radius: "0px",
    shadow: "none",
  });
});
test("desktop modal close buttons align with the scrollable content edge", async ({ page }) => {
  await page.setViewportSize({ width: 1920, height: DESKTOP_HEIGHT });
  await openCleanApp(page);

  await page.locator("#sidebarNewGameButton").click();
  await expectCloseAligned(page.locator("#closeNewGameButton"), page.locator("#newGameModal .control-panel"));
  await expectFooterAligned(page.locator("#newGameModal .new-game-actions"), page.locator("#newGameModal .control-panel"));
  await page.locator("#closeNewGameButton").click();

  await page.locator("#sidebarProfileButton").click();
  await expectCloseAligned(page.locator("#closeAccountButton"), page.locator("#accountModal .modal-panel"));
  await page.locator("#closeAccountButton").click();

  await page.locator("#sidebarSettingsButton").click();
  await expect(page.locator("#settingsPage")).toBeVisible();
  await page.goBack();

  await page.locator("#sidebarRulesButton").click();
  await expectCloseAligned(page.locator("#closeRulesButton"), page.locator(".rules-panel"));
  await page.locator("#closeRulesButton").click();

  await startGame(page);
  await openGameAction(page, "#gameConventionButton");
  await expectCloseAligned(page.locator("#closeConventionButton"), page.locator(".convention-settings-panel"));
  await page.locator("#closeConventionButton").click();

  await openGameAction(page, "#floatingRecordButton");
  await expectCloseAligned(page.locator("#closeRecordButton"), page.locator("#recordModal .modal-panel"));
  await expectFooterAligned(page.locator("#recordModal .wizard-action-buttons"), page.locator("#recordModal .modal-panel"));
});

test("mobile modal close and footer actions use the same edge inset", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await openCleanApp(page);
  await page.locator("#mobileSidebarButton").click();
  await page.locator("#sidebarNewGameButton").click();
  await expectCloseAligned(page.locator("#closeNewGameButton"), page.locator("#newGameModal .control-panel"));
  await expectFooterAligned(page.locator("#newGameModal .new-game-actions"), page.locator("#newGameModal .control-panel"));
  await page.locator("#closeNewGameButton").click();

  await startGame(page);
  await openGameAction(page, "#floatingRecordButton");
  await expectCloseAligned(page.locator("#closeRecordButton"), page.locator("#recordModal .modal-panel"));
  await page.locator("#typeChoices button").first().click();
  await expectFooterAligned(page.locator("#recordModal .wizard-action-buttons"), page.locator("#recordModal .modal-panel"));
});

test("mobile record wizard keeps route steps, footer and scrolling consistent", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await openCleanApp(page);
  await startGame(page);
  await openGameAction(page, "#floatingRecordButton");

  const visibleSteps = () => page.locator("#recordModal .steps span:visible").allTextContents();
  await expect.poll(visibleSteps).toEqual(["1"]);

  await page.locator('[data-type="Распасы"]').click();
  await expect.poll(visibleSteps).toEqual(["1", "2"]);
  await expect(page.locator("#stepDot2")).toHaveClass(/active/);

  const tableStyle = await page.locator("#recordModal .round-card").evaluate((node) => {
    const style = getComputedStyle(node);
    const rowStyle = getComputedStyle(node.querySelector<HTMLElement>(".round-row")!);
    return {
      overflow: style.overflow,
      radius: style.borderTopLeftRadius,
      rowRadius: rowStyle.borderTopLeftRadius,
      rowShadow: rowStyle.boxShadow
    };
  });
  expect(tableStyle).toEqual({ overflow: "visible", radius: "0px", rowRadius: "0px", rowShadow: "none" });

  await page.locator("#prevStepButton").click();
  await expect(page.locator("#recordTitle")).toHaveText("Тип записи");
  await expect.poll(visibleSteps).toEqual(["1"]);

  await page.locator('[data-type="Ручной ввод"]').click();
  await expect.poll(visibleSteps).toEqual(["1", "2"]);
  await expect(page.locator("#addButton")).toHaveText("Записать");
  await expect(page.locator("#manualPanel")).toHaveCSS("box-shadow", "none");
  await page.locator("#prevStepButton").click();
  await expect.poll(visibleSteps).toEqual(["1"]);

  await page.locator('[data-type="Взятки"]').click();
  await expect.poll(visibleSteps).toEqual(["1", "2", "3"]);
  await page.locator("#nextStepButton").click();
  await expect(page.locator('#recordModal .wizard-step[data-step="3"]')).toBeHidden();
  for (const player of [0, 1, 2]) {
    await page.locator(`[data-trick-button="${player}"][data-value="0"]`).click();
  }
  await expect(page.locator("#recordValidationMessage")).not.toBeEmpty();

  const footerGeometry = await page.locator("#recordModal .wizard-actions").evaluate((footer) => {
    const message = footer.querySelector<HTMLElement>(".record-validation-message")!.getBoundingClientRect();
    const buttonRow = footer.querySelector<HTMLElement>(".wizard-action-buttons")!;
    const buttons = buttonRow.getBoundingClientRect();
    const panel = footer.closest<HTMLElement>(".modal-panel")!.getBoundingClientRect();
    return {
      messageAboveButtons: message.bottom <= buttons.top,
      messageHeight: message.height,
      buttonsInsidePanel: buttons.bottom <= panel.bottom + 1,
      buttonHeight: buttonRow.querySelector("button")!.getBoundingClientRect().height
    };
  });
  expect(footerGeometry.messageAboveButtons).toBe(true);
  expect(footerGeometry.messageHeight).toBeGreaterThan(30);
  expect(footerGeometry.buttonsInsidePanel).toBe(true);
  expect(footerGeometry.buttonHeight).toBeLessThanOrEqual(52);
});

test("mobile browser Back consumes wizard steps, modals and menu before leaving", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await openCleanApp(page);
  const appUrl = page.url();
  const browserBack = async () => {
    await page.evaluate(() => window.history.back());
  };

  await page.locator("#mobileSidebarButton").click();
  await expect(page.locator("#mobileSidebarButton")).toHaveAttribute("aria-expanded", "true");
  await browserBack();
  await expect(page.locator("#mobileSidebarButton")).toHaveAttribute("aria-expanded", "false");
  expect(page.url()).toBe(appUrl);

  await page.locator("#mobileSidebarButton").click();
  await page.locator("#sidebarSettingsButton").click();
  await expect(page.locator("#settingsPage")).toBeVisible();
  await browserBack();
  await expect(page.locator("#settingsPage")).toBeHidden();
  expect(page.url()).toBe(appUrl);

  await startGame(page);
  const gameUrl = page.url();
  await openGameAction(page, "#floatingRecordButton");
  await page.locator('[data-type="Взятки"]').click();
  await expect(page.locator("#recordTitle")).toHaveText("Кто играет");

  await browserBack();
  await expect(page.locator("#recordModal")).toHaveClass(/open/);
  await expect(page.locator("#recordTitle")).toHaveText("Тип записи");
  await expect(page.locator("#recordModal .steps span:visible")).toHaveCount(1);

  await browserBack();
  await expect(page.locator("#recordModal")).not.toHaveClass(/open/);
  expect(page.url()).toBe(gameUrl);

  await browserBack();
  await expect.poll(() => page.url()).toBe("about:blank");
});

test("mobile browser Back closes a record modal after unwinding every route step", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await openCleanApp(page);
  await startGame(page);
  const localGameUrl = page.url();
  expect(localGameUrl).toMatch(/\/game\/\?game=[A-Za-z0-9_-]{16,64}$/);
  const browserBack = async () => {
    await page.evaluate(() => window.history.back());
  };

  await openGameAction(page, "#floatingRecordButton");
  await expect(page.locator("#recordTitle")).toHaveText("Тип записи");
  await browserBack();
  await expect(page.locator("#recordModal")).not.toHaveClass(/open/);

  await openGameAction(page, "#floatingRecordButton");
  await page.locator('[data-type="Взятки"]').click();
  await page.locator("#nextStepButton").click();
  await expect(page.locator("#recordTitle")).toHaveText("Висты и взятки");

  await browserBack();
  await expect(page.locator("#recordTitle")).toHaveText("Кто играет");
  await browserBack();
  await expect(page.locator("#recordTitle")).toHaveText("Тип записи");
  await browserBack();
  await expect(page.locator("#recordModal")).not.toHaveClass(/open/);

  await openGameAction(page, "#floatingRecordButton");
  await page.locator('[data-type="Мизер"]').click();
  await page.locator("#nextStepButton").click();
  await page.locator("#misereCardsPanel").evaluate((panel) => {
    [...panel.querySelectorAll("[data-misere-card]")].slice(0, 10).forEach((card) => card.click());
  });
  await page.locator("#nextStepButton").click();
  await expect(page.locator("#recordTitle")).toHaveText("Взятки в мизере");

  for (const title of ["Карты мизера", "Кто играет", "Тип записи"]) {
    await browserBack();
    await expect(page.locator("#recordTitle")).toHaveText(title);
    await expect(page.locator("#recordModal")).toHaveClass(/open/);
  }
  await browserBack();
  await expect(page.locator("#recordModal")).not.toHaveClass(/open/);

  await openGameAction(page, "#floatingRecordButton");
  await expect(page.locator("#recordTitle")).toHaveText("Тип записи");
  await page.evaluate(() => {
    window.history.back();
    window.history.back();
  });
  await expect(page.locator("#recordModal")).not.toHaveClass(/open/);
  await expect.poll(() => page.url()).toBe(localGameUrl);
});

test("opacity ranges use the full track at 0, 50 and 100 percent", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await openCleanApp(page);
  await page.locator("#mobileSidebarButton").click();
  await page.locator("#sidebarSettingsButton").click();

  for (const id of ["clothOpacity", "textBackdropOpacity"]) {
    for (const value of [0, 50, 100]) {
      await setRange(page, id, value);
      const geometry = await page.locator(`#${id}`).evaluate((node) => {
        const input = node as HTMLInputElement;
        const style = getComputedStyle(input);
        const width = input.getBoundingClientRect().width;
        return {
          backgroundSize: style.backgroundSize,
          paddingLeft: style.paddingLeft,
          paddingRight: style.paddingRight,
          progress: input.style.getPropertyValue("--range-progress"),
          width
        };
      });

      expect(geometry.paddingLeft).toBe("0px");
      expect(geometry.paddingRight).toBe("0px");
      expect(geometry.progress).toBe(`${value}%`);
      expect(geometry.backgroundSize).toContain("22px");
      expect(geometry.backgroundSize).toContain("6px");
      expect(geometry.width).toBeGreaterThan(22);
    }
  }
});

for (const width of [3440, 1920]) {
  test(`possible-game cards fill the wide sidebar at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: DESKTOP_HEIGHT });
    await openCleanApp(page);
    await startGame(page);
    await expect(page.locator(".possible-game-section-title").first()).toHaveText("Висты");
    await expect(page.locator(".possible-game-section-title").first()).toHaveCSS("text-transform", "none");

    const geometry = await page.locator("#possibleGamesList").evaluate((node) => {
      const list = node as HTMLElement;
      const cards = [...list.querySelectorAll<HTMLElement>(".possible-game-card")];
      return {
        clientWidth: list.clientWidth,
        scrollWidth: list.scrollWidth,
        widths: cards.map((card) => card.getBoundingClientRect().width)
      };
    });

    expect(geometry.widths).toHaveLength(3);
    expect(Math.max(...geometry.widths) - Math.min(...geometry.widths)).toBeLessThanOrEqual(2);
    expect(geometry.scrollWidth).toBeLessThanOrEqual(geometry.clientWidth + 1);
  });
}

for (const width of [1919, 1440]) {
  test(`possible-game cards scroll horizontally below 1920px at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: DESKTOP_HEIGHT });
    await openCleanApp(page);
    await startGame(page);

    const geometry = await page.locator("#possibleGamesList").evaluate((node) => {
      const list = node as HTMLElement;
      const cards = [...list.querySelectorAll<HTMLElement>(".possible-game-card")];
      list.scrollLeft = list.scrollWidth;
      return {
        clientWidth: list.clientWidth,
        scrollLeft: list.scrollLeft,
        scrollWidth: list.scrollWidth,
        widths: cards.map((card) => card.getBoundingClientRect().width)
      };
    });

    expect(geometry.widths.every((cardWidth) => Math.abs(cardWidth - 300) <= 1)).toBe(true);
    expect(geometry.scrollWidth).toBeGreaterThan(geometry.clientWidth);
    expect(geometry.scrollLeft).toBeGreaterThan(0);
  });
}

test("the table shrinks before the sidebar and the 1180px layout stays stacked", async ({ page }) => {
  const sizes: Record<number, { pool: number; sidebar: number }> = {};
  for (const width of [3440, 1920]) {
    await page.setViewportSize({ width, height: DESKTOP_HEIGHT });
    await openCleanApp(page);
    await startGame(page);
    sizes[width] = await page.locator(".score-area").evaluate((node) => {
      const pool = node.querySelector<HTMLElement>(".pool-card")!;
      const sidebar = node.querySelector<HTMLElement>(".data-row")!;
      return {
        pool: pool.getBoundingClientRect().width,
        sidebar: sidebar.getBoundingClientRect().width
      };
    });
  }

  expect(sizes[3440].pool - sizes[1920].pool).toBeGreaterThan(
    sizes[3440].sidebar - sizes[1920].sidebar
  );

  await page.setViewportSize({ width: 1180, height: DESKTOP_HEIGHT });
  await openCleanApp(page);
  await startGame(page);
  const stacked = await page.locator(".score-area").evaluate((node) => {
    const pool = node.querySelector<HTMLElement>(".pool-card")!.getBoundingClientRect();
    const sidebar = node.querySelector<HTMLElement>(".data-row")!.getBoundingClientRect();
    return { sameLeft: Math.abs(pool.left - sidebar.left), sidebarBelow: sidebar.top >= pool.bottom };
  });
  expect(stacked.sameLeft).toBeLessThanOrEqual(2);
  expect(stacked.sidebarBelow).toBe(true);
});

test("pre-game settings never overlap the sheet between 1181 and 1324px", async ({ page }) => {
  for (const width of [1181, 1200, 1280, 1323, 1324]) {
    await page.setViewportSize({ width, height: DESKTOP_HEIGHT });
    await page.goto("/");
    const geometry = await page.evaluate(() => {
      const sheet = document.querySelector<HTMLElement>(".pool-card")!.getBoundingClientRect();
      const settings = document.querySelector<HTMLElement>("#setupPanel")!.getBoundingClientRect();
      const horizontalOverlap = sheet.left < settings.right && sheet.right > settings.left;
      const verticalOverlap = sheet.top < settings.bottom && sheet.bottom > settings.top;
      return {
        overlap: horizontalOverlap && verticalOverlap,
        horizontalOverflow: document.documentElement.scrollWidth - window.innerWidth
      };
    });

    expect(geometry.overlap, `${width}px`).toBe(false);
    expect(geometry.horizontalOverflow, `${width}px`).toBeLessThanOrEqual(1);
  }
});

test("saved interface colors are applied before app bootstrap", async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem("preferans.profile.interface.v1", JSON.stringify({
      appearanceMode: "light",
      themeColor: "#0f172a",
      buttonTextColor: "#fef3c7",
      sidebarColor: "#7c3aed",
      sidebarTextColor: "#f8fafc",
      sidebarButtonColor: "#fbbf24",
      sidebarButtonTextColor: "#18202a",
      backgroundColor: "#f1f5f9"
    }));
  });

  let resumeApp!: () => void;
  const appBlocked = new Promise<void>((resolve) => {
    resumeApp = resolve;
  });
  await page.route("**/app.js*", async (route) => {
    await appBlocked;
    await route.continue();
  });

  await page.goto("/", { waitUntil: "commit" });
  await page.locator("#appSidebar").waitFor({ state: "visible" });
  await page.waitForFunction(() => [...document.styleSheets].some((sheet) => sheet.href?.includes("styles.css")));

  const firstPaint = await page.evaluate(() => {
    const sidebar = document.querySelector<HTMLElement>("#appSidebar")!;
    const navigation = document.querySelector<HTMLElement>("#sidebarNewGameButton")!;
    const primary = document.querySelector<HTMLElement>("#homeNewGameButton")!;
    return {
      sidebar: getComputedStyle(sidebar).backgroundColor,
      sidebarText: getComputedStyle(sidebar).color,
      navigationText: getComputedStyle(navigation).color,
      primary: getComputedStyle(primary).backgroundColor,
      primaryText: getComputedStyle(primary).color,
      canvas: getComputedStyle(document.body).backgroundColor,
      meta: document.querySelector<HTMLMetaElement>('meta[name="theme-color"]')?.content
    };
  });

  expect(firstPaint).toEqual({
    sidebar: "rgb(124, 58, 237)",
    sidebarText: "rgb(248, 250, 252)",
    navigationText: "rgb(248, 250, 252)",
    primary: "rgb(15, 23, 42)",
    primaryText: "rgb(254, 243, 199)",
    canvas: "rgb(241, 245, 249)",
    meta: "#7c3aed"
  });

  resumeApp();
  await page.waitForLoadState("domcontentloaded");
});

test("home card shows all suits with soft layered shadows", async ({ page }) => {
  await page.goto("/?no-remote=1");
  await expect(page.locator(".home-suit")).toHaveCount(4);
  const visual = await page.locator(".home-card").evaluate((node) => {
    const style = getComputedStyle(node);
    return {
      shadow: style.boxShadow,
      suits: [...node.querySelectorAll(".home-suit")].map((item) => item.textContent)
    };
  });
  expect(visual.suits).toEqual(["♠", "♥", "♦", "♣"]);
  expect(visual.shadow).toContain("24px");
  expect(visual.shadow).not.toContain("0px 7px 0px");
});

for (const viewport of [
  { name: "mobile", width: 390, height: 844 },
  { name: "desktop", width: 1920, height: 1080 }
]) {
  test(`convention settings remain interactive during a game on ${viewport.name}`, async ({ page }) => {
    const nativeDialogs: string[] = [];
    page.on("dialog", async (dialog) => {
      nativeDialogs.push(dialog.message());
      await dialog.dismiss();
    });
    await page.setViewportSize({ width: viewport.width, height: viewport.height });
    await openCleanApp(page);
    await startGame(page);
    await clickHeaderAction(page, "#conventionButton");
    await expect(page.locator("#conventionModal")).toHaveClass(/open/);

    await page.locator("#conventionModalSelect").selectOption({ label: "Питер" });
    await expect(page.locator("#conventionModalSelect")).toHaveValue("Питер");
    await expect(page.locator('[data-convention-setting="poolUnit"]')).toHaveValue("20");

    const toggle = page.locator('[data-convention-setting="underThreeLoss"]');
    const initialToggle = await toggle.isChecked();
    await toggle.setChecked(!initialToggle);
    await expect(toggle).toBeChecked({ checked: !initialToggle });

    const progression = page.locator('[data-convention-setting="raspassProgression"]');
    await progression.scrollIntoViewIfNeeded();
    await progression.selectOption("cycle-6-7-8");
    await expect(progression).toHaveValue("cycle-6-7-8");

    await page.locator("#saveConventionButton").click();
    await expect(page.locator("#appConfirmModal")).toHaveClass(/open/);
    await expect(page.locator("#appConfirmModal .confirm-brand")).toHaveText("Пуля преферанса");
    await expect(page.locator("#appConfirmTitle")).toHaveText("Изменение конвенции");
    await expect(page.locator("#appConfirmMessage")).toContainText("Итоговый счёт партии будет пересчитан");
    await expect(page.locator("#appConfirmMessage")).toContainText("останутся как записаны");

    await page.keyboard.press("Escape");
    await expect(page.locator("#appConfirmModal")).not.toHaveClass(/open/);
    await expect(page.locator("#conventionModal")).toHaveClass(/open/);
    await expect(page.locator("#saveConventionButton")).toBeFocused();

    await page.locator("#saveConventionButton").click();
    await page.locator("#appConfirmModal").click({ position: { x: 4, y: 4 } });
    await expect(page.locator("#appConfirmModal")).not.toHaveClass(/open/);
    await expect(page.locator("#conventionModal")).toHaveClass(/open/);

    await page.locator("#saveConventionButton").click();
    await page.locator("#confirmAppConfirmButton").click();
    await expect(page.locator("#conventionModal")).not.toHaveClass(/open/);
    expect(nativeDialogs).toEqual([]);

    await page.reload();
    await clickHeaderAction(page, "#conventionButton");
    await expect(page.locator("#conventionModalSelect")).toBeEnabled();
    await expect(page.locator("#conventionModalSelect")).toHaveValue(/Своя конвенция/);
    await expect(page.locator('[data-convention-setting="underThreeLoss"]')).toBeChecked({ checked: !initialToggle });
    await expect(page.locator('[data-convention-setting="raspassProgression"]')).toHaveValue("cycle-6-7-8");
  });
}

for (const viewport of [
  { name: "mobile", width: 390, height: 844 },
  { name: "desktop", width: 1920, height: 1080 }
]) {
  test(`clear and new-game warnings use the branded dialog on ${viewport.name}`, async ({ page }) => {
    const nativeDialogs: string[] = [];
    page.on("dialog", async (dialog) => {
      nativeDialogs.push(dialog.message());
      await dialog.dismiss();
    });
    await page.setViewportSize({ width: viewport.width, height: viewport.height });
    await openCleanApp(page);
    await startGame(page);
    await recordManual(page, 0, "Гора", 1);
    await expect(page.locator("#historyList li")).toHaveCount(1);

    await clickHeaderAction(page, "#resetButton");
    await expect(page.locator("#appConfirmTitle")).toHaveText("Очистить партию?");
    await expect(page.locator("#appConfirmModal .confirm-brand")).toHaveText("Пуля преферанса");
    await expect(page.locator("#appConfirmModal .app-confirm-panel")).toHaveClass(/is-danger/);
    await page.locator("#cancelAppConfirmButton").click();
    await expect(page.locator("#gameActionsButton")).toBeFocused();
    await expect(page.locator("#historyList li")).toHaveCount(1);

    await clickHeaderAction(page, "#resetButton");
    await page.locator("#confirmAppConfirmButton").click();
    await expect(page.locator("body")).toHaveClass(/game-started/);
    await expect(page.locator("#historyList li")).toHaveCount(0);

    await clickHeaderAction(page, "#newGameButton");
    await expect(page.locator("#appConfirmTitle")).toHaveText("Начать ещё одну партию?");
    await expect(page.locator("#appConfirmModal .app-confirm-panel")).not.toHaveClass(/is-danger/);
    const insets = await page.locator("#appConfirmModal .app-confirm-panel").evaluate((node) => {
      const panel = (node as HTMLElement).getBoundingClientRect();
      const brand = node.querySelector<HTMLElement>(".confirm-brand")!.getBoundingClientRect();
      const actions = node.querySelector<HTMLElement>(".confirm-actions")!.getBoundingClientRect();
      return {
        left: brand.left - panel.left,
        right: panel.right - actions.right,
        bottom: panel.bottom - actions.bottom
      };
    });
    expect(Math.abs(insets.left - insets.right)).toBeLessThanOrEqual(1);
    expect(Math.abs(insets.left - insets.bottom)).toBeLessThanOrEqual(1);
    await page.keyboard.press("Escape");
    await expect(page.locator("body")).toHaveClass(/game-started/);

    await clickHeaderAction(page, "#newGameButton");
    await page.locator("#confirmAppConfirmButton").click();
    await expect(page.locator("#newGameModal")).toHaveClass(/open/);
    await page.locator("#cancelNewGameButton").click();
    await expect(page.locator("body")).toHaveClass(/game-started/);
    await page.reload();
    await expect(page.locator("body")).toHaveClass(/game-started/);
    await expect(page.locator("#historyList li")).toHaveCount(0);
    expect(nativeDialogs).toEqual([]);
  });
}

test("metadata and social preview describe the public app", async ({ page, request }) => {
  await page.goto("/");
  await expect(page).toHaveTitle("Пуля преферанса — счётчик игры");

  const metadata = await page.evaluate(() => {
    const meta = (selector: string) => document.querySelector<HTMLMetaElement>(selector)?.content;
    return {
      description: meta('meta[name="description"]'),
      canonical: document.querySelector<HTMLLinkElement>('link[rel="canonical"]')?.href,
      ogType: meta('meta[property="og:type"]'),
      ogSiteName: meta('meta[property="og:site_name"]'),
      ogLocale: meta('meta[property="og:locale"]'),
      ogTitle: meta('meta[property="og:title"]'),
      ogUrl: meta('meta[property="og:url"]'),
      ogImage: meta('meta[property="og:image"]'),
      twitterImage: meta('meta[name="twitter:image"]'),
      ogImageType: meta('meta[property="og:image:type"]'),
      ogImageWidth: meta('meta[property="og:image:width"]'),
      ogImageHeight: meta('meta[property="og:image:height"]'),
      twitterCard: meta('meta[name="twitter:card"]'),
      twitterTitle: meta('meta[name="twitter:title"]')
    };
  });

  expect(metadata).toEqual({
    description: "Счётчик преферанса для онлайн-записи и игры по конвенциям Сочи, Питер, Ростов и собственным настройкам.",
    canonical: "https://preferans-score.online/",
    ogType: "website",
    ogSiteName: "Пуля преферанса",
    ogLocale: "ru_RU",
    ogTitle: "Пуля преферанса",
    ogUrl: "https://preferans-score.online/",
    ogImage: "https://preferans-score.online/social-preview.png?v=2",
    twitterImage: "https://preferans-score.online/social-preview.png?v=2",
    ogImageType: "image/png",
    ogImageWidth: "1200",
    ogImageHeight: "630",
    twitterCard: "summary_large_image",
    twitterTitle: "Пуля преферанса"
  });

  const imageResponse = await request.get("/social-preview.png?v=2");
  expect(imageResponse.ok()).toBe(true);
  expect(imageResponse.headers()["content-type"]).toContain("image/png");
  const image = await imageResponse.body();
  expect(image.readUInt32BE(16)).toBe(1200);
  expect(image.readUInt32BE(20)).toBe(630);

  const manifestResponse = await request.get("/manifest.webmanifest");
  expect(manifestResponse.ok()).toBe(true);
  const manifest = await manifestResponse.json();
  expect(manifest.id).toBe("./");
  expect(manifest.start_url).toBe(".");
  expect(manifest.launch_handler).toEqual({ client_mode: "navigate-new" });

  const requestedUrls: string[] = [];
  page.on("request", (request) => requestedUrls.push(request.url()));
  await page.goto("/game/?game=ABCDEFGHIJKLMNOP");
  await page.waitForLoadState("networkidle");
  const gameMetadata = await page.evaluate(() => ({
    manifest: document.querySelector<HTMLLinkElement>('link[rel="manifest"]')?.getAttribute("href")
  }));
  expect(gameMetadata.manifest).toBe("/manifest.webmanifest");
  expect(requestedUrls.some((url) => url.includes("/game/manifest.webmanifest"))).toBe(false);
  expect(requestedUrls.some((url) => url.includes("/game/sw.js"))).toBe(false);
});

test("shared games use their own preview page and return to the synchronized app", async ({ page, context, request }) => {
  const gameId = "ABCDEFGHIJKLMNOP";
  const landingResponse = await request.get(`/game/?game=${gameId}`);
  expect(landingResponse.ok()).toBe(true);
  const landingHtml = await landingResponse.text();
  expect(landingHtml).toContain('<meta property="og:title" content="Подключиться к общей партии">');
  const previewUrl = "https://preferans-score.online/game-preview.png?v=2";
  for (const html of [landingHtml, await (await request.get("/game.html")).text()]) {
    expect(html).toContain(`<meta property="og:image" content="${previewUrl}">`);
    expect(html).toContain(`<meta name="twitter:image" content="${previewUrl}">`);
  }
  expect(landingHtml).not.toContain("social-preview.png");

  const imageResponse = await request.get("/game-preview.png?v=2");
  expect(imageResponse.ok()).toBe(true);
  expect(imageResponse.headers()["content-type"]).toContain("image/png");
  const image = await imageResponse.body();
  expect(image.readUInt32BE(16)).toBe(1200);
  expect(image.readUInt32BE(20)).toBe(630);

  await page.goto(`/game/?game=${gameId}`);
  await expect(page).toHaveURL(new RegExp(`[?&]game=${gameId}(?:$|[&#])`));
  expect(new URL(page.url()).pathname).toContain("/game/");

  await openCleanApp(page);
  await startGame(page);
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await openGameAction(page, "#floatingShareButton");
  await expect.poll(() => page.evaluate(() => navigator.clipboard.readText())).toMatch(/\/game\/\?game=[A-Za-z0-9_-]{16,64}$/);
});

test("opening the main address in a new tab keeps a shared game isolated", async ({ page, context }) => {
  await page.route("https://www.gstatic.com/firebasejs/**", (route) => route.abort());
  await openCleanApp(page);
  await startGame(page);
  await expect(page).toHaveURL(/\/game\/\?game=[A-Za-z0-9_-]{16,64}$/);
  await expect(page.locator(".score-table-card")).toContainText("Анна");

  const sharedGameId = "SHAREDGAME123456";
  await page.evaluate((gameId) => {
    const localKey = Object.keys(localStorage).find((item) => item.startsWith("preferans.autosave.v1.shared."));
    const local = JSON.parse((localKey && localStorage.getItem(localKey)) || "{}");
    const shared = structuredClone(local);
    shared.state.gameId = gameId;
    shared.state.players = ["Общий 1", "Общий 2", "Общий 3"];
    localStorage.setItem(`preferans.autosave.v1.shared.${gameId}`, JSON.stringify(shared));
  }, sharedGameId);

  await page.goto(`/?game=${sharedGameId}`);
  await expect(page.locator("body")).toHaveClass(/game-started/);
  await expect(page.locator(".score-table-card")).toContainText("Общий 1");
  await expect(page).toHaveURL(new RegExp(`/game/\\?game=${sharedGameId}(?:$|[&#])`));

  const mainPage = await context.newPage();
  await mainPage.goto("/");
  await expect(mainPage.locator("body")).not.toHaveClass(/game-started/);
  await expect(mainPage).not.toHaveURL(/[?&]game=/);

  await expect(page).toHaveURL(new RegExp(`[?&]game=${sharedGameId}(?:$|[&#])`));
  await expect(page.locator(".score-table-card")).toContainText("Общий 1");
});

test("two games stay open under different URLs at the same time", async ({ page, context }) => {
  await context.route("https://www.gstatic.com/firebasejs/**", (route) => route.abort());
  await openCleanApp(page);
  await startGame(page);
  await recordManual(page, 0, "Гора", 1);
  const firstGameUrl = page.url();
  const firstGameId = new URL(firstGameUrl).searchParams.get("game");

  const secondPage = await context.newPage();
  await secondPage.goto("/");
  await expect(secondPage.locator("body")).not.toHaveClass(/game-started/);
  await startGame(secondPage, "Сочи", 3);
  await recordManual(secondPage, 0, "Гора", 2);
  const secondGameUrl = secondPage.url();
  const secondGameId = new URL(secondGameUrl).searchParams.get("game");

  expect(firstGameId).toMatch(/^[A-Za-z0-9_-]{16,64}$/);
  expect(secondGameId).toMatch(/^[A-Za-z0-9_-]{16,64}$/);
  expect(secondGameId).not.toBe(firstGameId);
  await expect(page).toHaveURL(firstGameUrl);
  await expect(secondPage).toHaveURL(secondGameUrl);

  await page.close();
  await secondPage.close();
  const reopenedFirst = await context.newPage();
  const reopenedSecond = await context.newPage();
  await Promise.all([reopenedFirst.goto(firstGameUrl), reopenedSecond.goto(secondGameUrl)]);
  await expect(reopenedFirst.locator("body")).toHaveClass(/game-started/);
  await expect(reopenedSecond.locator("body")).toHaveClass(/game-started/);
  expect((await snapshot(reopenedFirst)).gameId).toBe(firstGameId);
  expect((await snapshot(reopenedFirst)).mountain[0]).toBe(1);
  expect((await snapshot(reopenedSecond)).gameId).toBe(secondGameId);
  expect((await snapshot(reopenedSecond)).mountain[0]).toBe(2);
});

test("a newer shared autosave survives an older Firestore snapshot after reload", async ({ page }) => {
  const firebasePattern = "https://www.gstatic.com/firebasejs/**";
  await page.route(firebasePattern, (route) => route.abort());
  await openCleanApp(page);
  await startGame(page);
  await recordManual(page, 0, "Гора", 5);
  const gameUrl = page.url();
  const gameId = new URL(gameUrl).searchParams.get("game");
  expect(gameId).toBeTruthy();

  await page.unroute(firebasePattern);
  await page.addInitScript(() => {
      (window as any).__PREFERANS_DISABLE_REMOTE__ = false;
      if (!(window as any).firebase) {
        const gameId = new URL(location.href).searchParams.get("game");
        const local = JSON.parse(localStorage.getItem("preferans.autosave.v1.shared." + gameId));
        const remote = structuredClone(local.state);
        remote.mountain[0] = 0;
        remote.history = [];
        remote.remoteUpdatedAt = Math.max(1, Number(local.state.remoteUpdatedAt) - 10000);
        (window as any).__remoteWrites = [];
        let remoteState = remote;
        const ref = {
          get: async () => ({ exists: true, data: () => ({ stateJson: JSON.stringify(remoteState) }) }),
          set: async (value) => {
            (window as any).__remoteWrites.push(value);
            remoteState = JSON.parse(value.stateJson);
          },
          onSnapshot: (next) => {
            setTimeout(() => next({ exists: true, data: () => ({ stateJson: JSON.stringify(remoteState) }) }), 0);
            return () => {};
          }
        };
        const db = { settings() {}, collection: () => ({ doc: () => ref }) };
        const firestore = () => db;
        firestore.FieldValue = { serverTimestamp: () => Date.now() };
        (window as any).firebase = {
          apps: [],
          initializeApp() { this.apps.push({}); },
          firestore
        };
      }
  });

  const fakeRemoteUrl = new URL(gameUrl);
  fakeRemoteUrl.searchParams.set("remote", "1");
  await page.goto(fakeRemoteUrl.toString());
  await expect.poll(async () => (await snapshot(page)).mountain[0]).toBe(5);
  await expect.poll(() => page.evaluate(() => (window as any).__remoteWrites?.length || 0)).toBeGreaterThan(0);
  const uploadedMountain = await page.evaluate(() => {
    const writes = (window as any).__remoteWrites;
    return JSON.parse(writes.at(-1).stateJson).mountain[0];
  });
  expect(uploadedMountain).toBe(5);
});

test("the main address archives legacy primary and polluted autosaves without opening a game", async ({ page }) => {
  await page.route("https://www.gstatic.com/firebasejs/**", (route) => route.abort());
  await openCleanApp(page);
  await startGame(page);

  const saved = await page.evaluate(() => {
    const key = Object.keys(localStorage).find((item) => item.startsWith("preferans.autosave.v1.shared."));
    const primary = key ? localStorage.getItem(key) : null;
    const primaryId = JSON.parse(primary || "{}").state?.gameId;
    localStorage.setItem("preferans.autosave.v1", primary);
    localStorage.setItem("preferans.autosave.primary.v1", primary);
    localStorage.setItem("preferans.autosave.primaryGameId.v1", primaryId);
    return { primary, primaryId };
  });
  expect(saved.primary).toBeTruthy();
  expect(saved.primaryId).toBeTruthy();

  const sharedGameId = "CONTAMINATED1234";
  await page.evaluate(({ sharedGameId }) => {
    const polluted = JSON.parse(localStorage.getItem("preferans.autosave.v1") || "{}");
    polluted.state.gameId = sharedGameId;
    polluted.state.players = ["Общий 1", "Общий 2", "Общий 3"];
    localStorage.setItem("preferans.autosave.v1", JSON.stringify(polluted));
  }, { sharedGameId });

  await page.goto("/");
  await expect(page).not.toHaveURL(/[?&]game=/);
  await expect(page.locator("body")).not.toHaveClass(/game-started/);
  const repaired = await page.evaluate((gameId) => ({
    main: localStorage.getItem("preferans.autosave.v1"),
    shared: localStorage.getItem(`preferans.autosave.v1.shared.${gameId}`),
    archivedPrimary: localStorage.getItem(`preferans.autosave.v1.shared.${localStorage.getItem("preferans.autosave.primaryGameId.v1")}`),
    backup: localStorage.getItem("preferans.autosave.primary.v1"),
    primaryId: localStorage.getItem("preferans.autosave.primaryGameId.v1")
  }), sharedGameId);
  expect(repaired.main).toBeNull();
  expect(repaired.backup).toBeNull();
  expect(repaired.primaryId).toBeNull();
  expect(repaired.shared).toContain("Общий 1");
  const archivedOriginal = await page.evaluate((gameId) => localStorage.getItem(`preferans.autosave.v1.shared.${gameId}`), saved.primaryId);
  expect(archivedOriginal).toContain("Анна");
});

test("the main address rejects a legacy shared game marked as the primary autosave", async ({ page }) => {
  const sharedGameId = "MARKEDSHARED1234";
  await page.goto("/");
  await page.evaluate((gameId) => {
    localStorage.setItem("preferans.autosave.primaryGameId.v1", gameId);
    localStorage.setItem("preferans.autosave.lastSharedGameId.v1", gameId);
    localStorage.removeItem("preferans.autosave.primary.v1");
    localStorage.setItem("preferans.autosave.v1", JSON.stringify({
      started: true,
      state: {
        gameId,
        players: ["Общий 1", "Общий 2", "Общий 3"],
        pool: [0, 0, 0],
        mountain: [0, 0, 0],
        whists: [[0, 0, 0], [0, 0, 0], [0, 0, 0]]
      }
    }));
  }, sharedGameId);

  await page.goto("/");
  await expect(page).not.toHaveURL(/[?&]game=/);
  await expect(page.locator("body")).not.toHaveClass(/game-started/);
  const repaired = await page.evaluate((gameId) => ({
    main: localStorage.getItem("preferans.autosave.v1"),
    shared: localStorage.getItem(`preferans.autosave.v1.shared.${gameId}`),
    primaryId: localStorage.getItem("preferans.autosave.primaryGameId.v1")
  }), sharedGameId);
  expect(repaired.main).toBeNull();
  expect(repaired.shared).toContain("Общий 1");
  expect(repaired.primaryId).toBeNull();
});

test("the main address rejects a shared game even when its primary backup is also polluted", async ({ page }) => {
  await openCleanApp(page);
  await startGame(page);

  const sharedGameId = await page.evaluate(() => {
    const key = Object.keys(localStorage).find((item) => item.startsWith("preferans.autosave.v1.shared."));
    const raw = key ? localStorage.getItem(key) : null;
    const gameId = JSON.parse(raw || "{}").state?.gameId;
    localStorage.setItem("preferans.autosave.v1", raw);
    localStorage.setItem("preferans.autosave.primary.v1", raw);
    localStorage.setItem("preferans.autosave.primaryGameId.v1", gameId);
    localStorage.setItem("preferans.autosave.lastSharedGameId.v1", gameId);
    return gameId;
  });
  expect(sharedGameId).toMatch(/^[A-Za-z0-9_-]{16,64}$/);

  await page.goto("/");
  await expect(page).not.toHaveURL(/[?&]game=/);
  await expect(page.locator("body")).not.toHaveClass(/game-started/);
  const repaired = await page.evaluate((gameId) => ({
    main: localStorage.getItem("preferans.autosave.v1"),
    backup: localStorage.getItem("preferans.autosave.primary.v1"),
    shared: localStorage.getItem(`preferans.autosave.v1.shared.${gameId}`),
    primaryId: localStorage.getItem("preferans.autosave.primaryGameId.v1")
  }), sharedGameId);
  expect(repaired.main).toBeNull();
  expect(repaired.backup).toBeNull();
  expect(repaired.shared).toContain(sharedGameId);
  expect(repaired.primaryId).toBeNull();
});

test("legacy shared autosave no longer makes the main address reopen that game", async ({ page }) => {
  const sharedGameId = "LEGACYSHARED1234";
  await page.goto("/");
  await page.evaluate((gameId) => {
    localStorage.removeItem("preferans.autosave.primaryGameId.v1");
    localStorage.setItem("preferans.autosave.v1", JSON.stringify({
      started: true,
      state: {
        gameId,
        players: ["Гость 1", "Гость 2", "Гость 3"],
        pool: [0, 0, 0],
        mountain: [0, 0, 0],
        whists: [[0, 0, 0], [0, 0, 0], [0, 0, 0]]
      }
    }));
  }, sharedGameId);

  await page.goto("/");
  await expect(page.locator("body")).not.toHaveClass(/game-started/);
  const migrated = await page.evaluate((gameId) => ({
    main: localStorage.getItem("preferans.autosave.v1"),
    shared: localStorage.getItem(`preferans.autosave.v1.shared.${gameId}`)
  }), sharedGameId);
  expect(migrated.main).toBeNull();
  expect(migrated.shared).toContain("Гость 1");
});

test("empty history reaches the table bottom and remains usable after a record", async ({ page }) => {
  await page.setViewportSize({ width: 1920, height: DESKTOP_HEIGHT });
  await openCleanApp(page);
  await startGame(page);

  const bottoms = async () => page.evaluate(() => ({
    history: document.querySelector<HTMLElement>(".history-card")!.getBoundingClientRect().bottom,
    pool: document.querySelector<HTMLElement>(".pool-card")!.getBoundingClientRect().bottom
  }));

  await expect.poll(async () => {
    const empty = await bottoms();
    return Math.abs(empty.history - empty.pool);
  }).toBeLessThanOrEqual(2);

  await recordManual(page, 0, "Гора", 1);
  await expect(page.locator("#historyList li")).toHaveCount(1);
  const populated = await bottoms();
  expect(populated.history).toBeGreaterThanOrEqual(populated.pool - 2);
});

test("mobile sidebar opens without covering the application permanently", async ({ page }) => {
  await page.setViewportSize({ width: 816, height: DESKTOP_HEIGHT });
  await openCleanApp(page);
  await expect(page.locator("#mobileSidebarButton")).toBeVisible();
  await expect(page.locator("#appSidebar")).not.toBeInViewport();
  await page.locator("#mobileSidebarButton").click();
  await expect(page.locator("#appSidebar")).toBeInViewport();
  await expect(page.locator("#mobileSidebarButton")).toHaveAttribute("aria-expanded", "true");
});

for (const width of [1461, 1501]) {
  test(`desktop sidebar stays visible at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: DESKTOP_HEIGHT });
    await openCleanApp(page);
    await expect(page.locator("#mobileSidebarButton")).toBeHidden();
    await expect(page.locator("#appSidebar")).toBeInViewport();
    await expect(page.locator(".app-header")).toBeHidden();
  });
}

test("sidebar navigation uses a quiet hover", async ({ page }) => {
  await page.setViewportSize({ width: 816, height: 900 });
  await page.goto("/");
  await page.locator("#mobileSidebarButton").click();
  for (const selector of ["#sidebarNewGameButton", "#sidebarSettingsButton", "#sidebarProfileButton"]) {
    const item = page.locator(selector);
    const before = await item.evaluate((node) => getComputedStyle(node).backgroundColor);
    await item.hover();
    const after = await item.evaluate((node) => ({ background: getComputedStyle(node).backgroundColor, transform: getComputedStyle(node).transform, shadow: getComputedStyle(node).boxShadow }));
    expect(after.background).not.toBe(before);
    expect(after.transform, selector).toBe("none");
    expect(after.shadow, selector).toBe("none");
  }
});

test("sidebar game hover never changes row geometry", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await openCleanApp(page);
  await startGame(page);

  const row = page.locator(".sidebar-game-item");
  await expect(row).toHaveCount(1);
  const open = row.locator(".sidebar-game-open");
  const backgroundBefore = await row.evaluate((node) => getComputedStyle(node).backgroundColor);
  const before = await Promise.all([row.boundingBox(), open.boundingBox()]);
  await row.hover();
  await page.waitForTimeout(200);
  const backgroundAfter = await row.evaluate((node) => getComputedStyle(node).backgroundColor);
  const after = await Promise.all([row.boundingBox(), open.boundingBox()]);
  expect(backgroundAfter).not.toBe(backgroundBefore);
  expect(backgroundAfter).toBe("rgb(226, 229, 232)");
  expect(after).toEqual(before);
  await expect(row).toHaveCSS("transform", "none");
  await expect(open).toHaveCSS("transform", "none");
  await expect(row).toHaveCSS("box-shadow", "none");

  await page.evaluate(() => { document.documentElement.dataset.theme = "dark"; });
  await row.hover();
  await page.waitForTimeout(200);
  await expect(row).toHaveCSS("background-color", "rgb(61, 70, 82)");
});

test("all game actions live in the table menu", async ({ page }) => {
  await page.setViewportSize({ width: 816, height: DESKTOP_HEIGHT });
  await openCleanApp(page);
  await startGame(page);
  await expect(page.locator("#gameActionsButton")).toBeVisible();
  await expect(page.locator("#gameActionsMenu")).toBeHidden();
  await expect(page.locator("#floatingRecordButton")).toBeHidden();
  await page.locator("#gameActionsButton").click();
  await expect(page.locator("#gameActionsMenu")).toBeVisible();
  await expect(page.locator("#floatingRecordButton")).toBeVisible();
  await expect(page.locator("#floatingShareButton")).toBeVisible();
  const geometry = await page.evaluate(() => {
    const card = document.querySelector<HTMLElement>(".pool-card")!.getBoundingClientRect();
    const toggle = document.querySelector<HTMLElement>("#gameActionsButton")!.getBoundingClientRect();
    const menu = document.querySelector<HTMLElement>("#gameActionsMenu")!.getBoundingClientRect();
    return { card, toggle, menu };
  });
  expect(geometry.toggle.right).toBeLessThanOrEqual(geometry.card.right + 1);
  expect(geometry.toggle.bottom).toBeLessThanOrEqual(geometry.card.bottom + 1);
  expect(geometry.menu.right).toBeLessThanOrEqual(geometry.card.right + 1);
  await page.locator(".score-area").click({ position: { x: 2, y: 2 } });
  await expect(page.locator("#gameActionsMenu")).toBeHidden();
});

for (const width of [1180, 816, 721]) {
  test(`stacked game scrolls at the viewport edge with symmetric gutters at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 700 });
    await openCleanApp(page);
    await startGame(page);

    const geometry = await page.evaluate(() => {
      const root = document.documentElement;
      const pool = document.querySelector<HTMLElement>(".pool-card")!.getBoundingClientRect();
      const main = document.querySelector<HTMLElement>(".app-main")!.getBoundingClientRect();
      const bodyStyle = getComputedStyle(document.body);
      return {
        clientHeight: root.clientHeight,
        clientWidth: root.clientWidth,
        leftGutter: pool.left - main.left,
        overflowY: bodyStyle.overflowY,
        rightGutter: main.right - pool.right,
        scrollHeight: root.scrollHeight
      };
    });

    expect(geometry.scrollHeight).toBeGreaterThan(geometry.clientHeight);
    expect(geometry.overflowY).toBe("auto");
    expect(Math.abs(geometry.leftGutter - geometry.rightGutter)).toBeLessThanOrEqual(2);

    await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
    await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(0);
  });
}

test("desktop keeps the outer gutters symmetric and scrolls only the long history", async ({ page }) => {
  await page.setViewportSize({ width: 1920, height: 1080 });
  await openCleanApp(page);
  await startGame(page);

  await recordManual(page, 0, "Гора", 1);
  await expect(page.locator("#historyList li")).toHaveCount(1);
  await page.locator("#historyList").evaluate((list) => {
    const source = list.firstElementChild!;
    for (let index = 2; index <= 7; index += 1) {
      const clone = source.cloneNode(true) as HTMLElement;
      clone.dataset.layoutFixture = String(index);
      list.append(clone);
    }
  });
  await expect(page.locator("#historyList li")).toHaveCount(7);

  const geometry = await page.evaluate(() => {
    const root = document.documentElement;
    const scoreArea = document.querySelector<HTMLElement>(".score-area")!.getBoundingClientRect();
    const main = document.querySelector<HTMLElement>(".app-main")!.getBoundingClientRect();
    const dataRow = document.querySelector<HTMLElement>(".data-row")!;
    const historyCard = document.querySelector<HTMLElement>(".history-card")!;
    const history = document.querySelector<HTMLElement>("#historyList")!;
    const pool = document.querySelector<HTMLElement>(".pool-card")!.getBoundingClientRect();
    const sidebar = document.querySelector<HTMLElement>("#appSidebar")!.getBoundingClientRect();
    history.scrollTop = history.scrollHeight;
    return {
      dataOverflow: getComputedStyle(dataRow).overflowY,
      dataScrollable: dataRow.scrollHeight - dataRow.clientHeight,
      historyBottom: historyCard.getBoundingClientRect().bottom,
      historyOverflow: getComputedStyle(history).overflowY,
      historyScrollTop: history.scrollTop,
      historyScrollable: history.scrollHeight - history.clientHeight,
      leftGutter: scoreArea.left - main.left,
      poolTop: pool.top,
      poolBottom: pool.bottom,
      sidebarTop: sidebar.top,
      sidebarBottom: sidebar.bottom,
      rightGutter: main.right - scoreArea.right
    };
  });

  expect(Math.abs(geometry.leftGutter - geometry.rightGutter)).toBeLessThanOrEqual(2);
  expect(Math.abs(geometry.poolTop - geometry.sidebarTop)).toBeLessThanOrEqual(2);
  expect(Math.abs(geometry.poolBottom - geometry.sidebarBottom)).toBeLessThanOrEqual(2);
  expect(geometry.dataOverflow).toBe("hidden");
  expect(geometry.dataScrollable).toBeLessThanOrEqual(1);
  expect(geometry.historyOverflow).toBe("auto");
  expect(geometry.historyScrollable).toBeGreaterThan(0);
  expect(geometry.historyScrollTop).toBeGreaterThan(0);
  expect(Math.abs(geometry.historyBottom - geometry.poolBottom)).toBeLessThanOrEqual(2);
});

test("possible-game whists show gentleman or greedy declarer-remiz mode", async ({ page }) => {
  await openCleanApp(page);
  await startGame(page, "Сочи");
  const whists = page.locator('[data-record-type="Взятки"] .possible-game-section');
  await expect(whists).toContainText("джентльменский");
  await expect(whists).not.toContainText("жлобский");

  await openCleanApp(page);
  await startGame(page, "Питер");
  await expect(page.locator('[data-record-type="Взятки"] .possible-game-section'))
    .toContainText("жлобский");
});

test("possible-game misere omits the unclear separate-entry chip", async ({ page }) => {
  await openCleanApp(page);
  await startGame(page, "Сочи");
  const misere = page.locator('[data-record-type="Мизер"]');
  await expect(misere).toContainText("можно отметить карты");
  await expect(misere).not.toContainText("отдельная запись");
});

test("active sidebar game uses one button color for its surface and all text", async ({ page }) => {
  await openCleanApp(page);
  await startGame(page, "Сочи");
  await page.evaluate(() => {
    document.documentElement.style.setProperty("--header-button-bg", "#2468ac");
    document.documentElement.style.setProperty("--header-button-text", "#fefefe");
  });

  const active = page.locator(".sidebar-game-item.is-active");
  await expect(active).toHaveCSS("background-color", "rgb(36, 104, 172)");
  await expect(active).toHaveCSS("color", "rgb(254, 254, 254)");
  await expect(active).toHaveCSS("border-radius", "8px");

  for (const selector of [".sidebar-game-title", ".sidebar-game-open small", ".sidebar-game-status"]) {
    const copy = active.locator(selector);
    await expect(copy).toHaveCSS("color", "rgb(254, 254, 254)");
    await expect(copy).toHaveCSS("opacity", "1");
  }

  const menuButton = active.locator(".sidebar-game-menu-button");
  await expect(menuButton).toHaveCSS("opacity", "0");
  const before = await active.boundingBox();
  await active.hover();
  await page.waitForTimeout(180);
  const after = await active.boundingBox();
  await expect(active).toHaveCSS("background-color", "rgb(36, 104, 172)");
  expect(before).not.toBeNull();
  expect(after).not.toBeNull();
  expect(Math.abs(after!.x - before!.x)).toBeLessThanOrEqual(0.1);
  expect(Math.abs(after!.y - before!.y)).toBeLessThanOrEqual(0.1);

  await expect(menuButton).toHaveCSS("opacity", "1");
  const menuBefore = await menuButton.boundingBox();
  await menuButton.hover();
  await page.waitForTimeout(180);
  const menuAfter = await menuButton.boundingBox();
  expect(menuBefore).not.toBeNull();
  expect(menuAfter).not.toBeNull();
  expect(Math.abs(menuAfter!.x - menuBefore!.x)).toBeLessThanOrEqual(0.1);
  expect(Math.abs(menuAfter!.y - menuBefore!.y)).toBeLessThanOrEqual(0.1);
});

test("interface buttons share one radius and never move on hover", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 1000 });
  await openCleanApp(page);
  await startGame(page, "Сочи");
  for (const selector of ["#appSidebar", ".pool-card", "#sidebarProfileButton", "#gameActionsButton"]) {
    await expect(page.locator(selector)).toHaveCSS("border-radius", "8px");
  }
  await openGameAction(page, "#floatingRecordButton");
  await page.locator('[data-type="Мизер"]').click();

  const systemRadii = await page.evaluate(() => {
    const root = getComputedStyle(document.documentElement);
    return {
      card: root.getPropertyValue("--ui-radius-card").trim(),
      control: root.getPropertyValue("--ui-radius-control").trim(),
    };
  });
  expect(systemRadii).toEqual({ card: "8px", control: "8px" });

  const selectors = [
    "#declarerButtons button:first-child",
    "#prevStepButton",
    "#nextStepButton",
    "#closeRecordButton",
  ];

  for (const selector of selectors) {
    const button = page.locator(selector);
    await expect(button).toBeVisible();
    await expect(button).toHaveCSS("border-radius", "8px");
    const before = await button.boundingBox();
    await button.hover();
    await page.waitForTimeout(220);
    const after = await button.boundingBox();
    expect(before).not.toBeNull();
    expect(after).not.toBeNull();
    expect(Math.abs(after!.x - before!.x)).toBeLessThanOrEqual(0.1);
    expect(Math.abs(after!.y - before!.y)).toBeLessThanOrEqual(0.1);
    await page.mouse.move(0, 0);
  }
});

test("closed-player markers are centered in a dedicated zone on every classic side", async ({ page }) => {
  await page.setViewportSize({ width: 1920, height: DESKTOP_HEIGHT });
  await openCleanApp(page);
  await startGame(page, "Сочи", 4);
  for (let player = 0; player < 4; player += 1) await recordManual(page, player, "Пуля", 20);

  const markers = page.locator("#poolSheet .pool-closed-marker");
  await expect(markers).toHaveCount(4);
  const centers = await markers.evaluateAll((nodes) => Object.fromEntries(nodes.map((node) => {
    const marker = node as SVGGraphicsElement;
    const box = marker.getBBox();
    return [marker.getAttribute("data-side"), { x: box.x + box.width / 2, y: box.y + box.height / 2 }];
  })));
  const expected = {
    top: { x: 690, y: 225 },
    right: { x: 775, y: 310 },
    bottom: { x: 690, y: 775 },
    left: { x: 225, y: 690 }
  };
  for (const [side, target] of Object.entries(expected)) {
    expect(Math.abs(centers[side].x - target.x), side).toBeLessThanOrEqual(3);
    expect(Math.abs(centers[side].y - target.y), side).toBeLessThanOrEqual(3);
  }
});

for (const viewport of [
  { width: 432, height: 900 },
  { width: 320, height: 700 }
]) {
  test(`summary table keeps names and headers on one line and scrolls inside at ${viewport.width}px`, async ({ page }) => {
    await page.setViewportSize(viewport);
    await openCleanApp(page);
    await startGame(page, "Сочи", 3, ["Восток", "Matthew", "Константинопольский"]);

    const frame = page.locator(".score-table-card .score-table-scroll");
    await frame.scrollIntoViewIfNeeded();
    const metrics = await frame.evaluate((node) => {
      const cells = [...node.querySelectorAll<HTMLElement>("th, td")];
      const wrapped = cells
        .filter((cell) => {
          const walker = document.createTreeWalker(cell, NodeFilter.SHOW_TEXT);
          for (let text = walker.nextNode(); text; text = walker.nextNode()) {
            if (!text.textContent?.trim()) continue;
            const range = document.createRange();
            range.selectNodeContents(text);
            if (new Set([...range.getClientRects()].map((rect) => Math.round(rect.top))).size > 1) return true;
          }
          return false;
        })
        .map((cell) => cell.textContent?.trim());
      const card = node.closest<HTMLElement>(".score-table-card")!;
      return {
        wrapped,
        frameScrollWidth: node.scrollWidth,
        frameClientWidth: node.clientWidth,
        overflowX: getComputedStyle(node).overflowX,
        cardOverflows: card.scrollWidth > card.clientWidth + 1,
        pageOverflows: document.documentElement.scrollWidth > window.innerWidth + 1
      };
    });

    expect(metrics.wrapped).toEqual([]);
    expect(metrics.overflowX).toBe("auto");
    expect(metrics.cardOverflows).toBe(false);
    expect(metrics.pageOverflows).toBe(false);
    if (viewport.width <= 320) expect(metrics.frameScrollWidth).toBeGreaterThan(metrics.frameClientWidth);
  });
}

for (const viewport of [
  { width: 3440, height: 900 },
  { width: 2048, height: 1200 },
  { width: 1920, height: 700 },
  { width: 1440, height: 900 },
  { width: 1180, height: 700 },
  { width: 390, height: 844 }
]) {
  test(`completed pool keeps its add action accessible at ${viewport.width}x${viewport.height}`, async ({ page }) => {
    await page.setViewportSize(viewport);
    await openCleanApp(page);
    await startGame(page, "Сочи", 3);
    for (let player = 0; player < 3; player += 1) await recordManual(page, player, "Пуля", 20);

    const addPool = page.locator("#addPoolButton");
    await expect(addPool).toBeVisible();
    await expect(addPool).toHaveText("Добавить очки в пулю");
    const closedNotice = page.locator(".app-toast-success", { hasText: "Пуля закрыта" });
    await expect(closedNotice).toBeVisible();
    await expect(page.locator(".app-toast-error", { hasText: "Пуля закрыта" })).toHaveCount(0);
    const centerState = await page.locator("#poolSheet").evaluate((svg) => {
      const circle = svg.querySelector<SVGCircleElement>(".center-pool.closed")!;
      const value = svg.querySelector<SVGTextElement>(".center-value")!;
      const label = svg.querySelector<SVGTextElement>(".center-label")!;
      return {
        fill: getComputedStyle(circle).fill,
        label: label.textContent,
        value: value.textContent,
        valueFill: getComputedStyle(value).fill
      };
    });
    expect(centerState.fill).toBe("rgb(73, 168, 79)");
    expect(centerState.value).toBe("20");
    expect(centerState.label).toBe("личная");
    expect(centerState.valueFill).not.toBe(centerState.fill);

    if (viewport.width >= 1181) {
      const geometry = await page.evaluate(() => {
        const button = document.querySelector<HTMLElement>("#addPoolButton")!.getBoundingClientRect();
        const card = document.querySelector<HTMLElement>(".pool-card")!.getBoundingClientRect();
        return { buttonBottom: button.bottom, cardBottom: card.bottom, viewportBottom: window.innerHeight };
      });
      expect(geometry.buttonBottom).toBeLessThanOrEqual(geometry.cardBottom + 1);
      expect(geometry.buttonBottom).toBeLessThanOrEqual(geometry.viewportBottom + 1);
    } else {
      await addPool.scrollIntoViewIfNeeded();
      await expect(addPool).toBeInViewport();
    }

    await addPool.click();
    await expect(page.locator("#addPoolModal")).toHaveClass(/open/);
    await page.locator("#cancelAddPoolButton").click();
  });
}

test("explicit finish makes a closed game read-only and survives reload", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await openCleanApp(page);
  await startGame(page, "Сочи", 3);
  for (let player = 0; player < 3; player += 1) await recordManual(page, player, "Пуля", 20);

  await page.locator("#gameActionsButton").click();
  await expect(page.locator("#finishGameButton")).toBeVisible();
  await page.locator("#finishGameButton").click();
  await expect(page.locator("#appConfirmTitle")).toHaveText("Завершить партию?");
  await page.locator("#confirmAppConfirmButton").click();

  await expect(page.locator("body")).toHaveClass(/game-completed/);
  await expect(page.locator("#floatingRecordButton")).toBeDisabled();
  await expect(page.locator("#gameConventionButton")).toBeDisabled();
  await expect(page.locator("#gameResetButton")).toBeDisabled();
  await expect(page.locator("#historyList")).toContainText("Партия завершена");
  await expect(page.locator(".sidebar-game-item.is-active .sidebar-game-status")).toContainText("Завершена");

  await page.reload();
  await expect(page.locator("body")).toHaveClass(/game-started/);
  await expect(page.locator("body")).toHaveClass(/game-completed/);
  await expect(page.locator("#floatingRecordButton")).toBeDisabled();
  await expect(page.locator("#addPoolButton")).toBeHidden();
  await expect(page.locator("#finishGameButton")).toBeHidden();
});

test("early finish is confirmed, logged, and permanently read-only", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await openCleanApp(page);
  await startGame(page, "Сочи", 3);
  await page.locator("#gameActionsButton").click();
  await expect(page.locator("#finishGameButton")).toHaveText("Завершить досрочно");
  await page.locator("#finishGameButton").click();
  await expect(page.locator("#appConfirmTitle")).toHaveText("Завершить досрочно?");
  await page.locator("#confirmAppConfirmButton").click();
  await expect(page.locator("body")).toHaveClass(/game-completed/);
  const notice = page.locator(".app-toast-info", { hasText: "Партия завершена" });
  await expect(notice).toBeVisible();
  await notice.locator(".app-toast-close").click();
  await expect(notice).toHaveCount(0);
  await expect(page.locator("#historyList")).toContainText("Партия завершена досрочно");
  await page.reload();
  await expect(page.locator("body")).toHaveClass(/game-completed/);
  await expect(page.locator("#floatingRecordButton")).toBeDisabled();
});


test("collapsed sidebar keeps square controls and the real logo", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await openCleanApp(page);
  await startGame(page);
  await page.locator("#sidebarLogoButton").click();
  await expect(page.locator("body")).toHaveClass(/sidebar-collapsed/);
  for (const selector of ["#sidebarLogoButton", "#sidebarNewGameButton", "#sidebarRulesButton", "#sidebarSettingsButton", "#sidebarProfileButton"]) {
    const box = await page.locator(selector).boundingBox();
    expect(box).not.toBeNull();
    expect(Math.abs(box!.width - box!.height)).toBeLessThanOrEqual(1);
  }
  await expect(page.locator("#sidebarLogoButton .brand-logo")).toBeVisible();
  await expect(page.locator(".sidebar-game-item.is-active .sidebar-game-monogram")).toHaveText("20");
  await page.reload();
  await expect(page.locator("body")).toHaveClass(/sidebar-collapsed/);
});

test("collapsed sidebar shows the expand glyph on logo hover and keeps game tiles still", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await openCleanApp(page);
  await startGame(page);
  await page.locator("#sidebarLogoButton").click();
  await expect(page.locator("body")).toHaveClass(/sidebar-collapsed/);

  const toggle = page.locator("#sidebarLogoButton .sidebar-brand-toggle-hit");
  await page.mouse.move(700, 450);
  await expect(toggle).toHaveCSS("opacity", "0");
  await page.locator("#sidebarLogoButton").hover();
  await expect(toggle).toHaveCSS("opacity", "1");
  await expect(page.locator("#sidebarLogoButton .sidebar-brand-toggle-icon")).toBeVisible();
  const overlap = await page.locator("#sidebarLogoButton").evaluate((button) => {
    const logo = button.querySelector(".sidebar-logo")!.getBoundingClientRect();
    const hit = button.querySelector(".sidebar-brand-toggle-hit")!.getBoundingClientRect();
    return Math.abs((logo.x + logo.width / 2) - (hit.x + hit.width / 2)) + Math.abs((logo.y + logo.height / 2) - (hit.y + hit.height / 2));
  });
  expect(overlap).toBeLessThanOrEqual(1);

  const geometry = () => page.locator("#sidebarGamesList").evaluate((list) => {
    const item = list.querySelector(".sidebar-game-item")!.getBoundingClientRect();
    const mono = list.querySelector(".sidebar-game-monogram")!.getBoundingClientRect();
    return { offset: (mono.left + mono.width / 2) - (item.left + item.width / 2), overflow: list.scrollWidth - list.clientWidth };
  });
  const idle = await geometry();
  await page.locator("#sidebarGamesList .sidebar-game-item").first().hover();
  const hovered = await geometry();
  expect(Math.abs(hovered.offset - idle.offset)).toBeLessThanOrEqual(0.5);
  expect(hovered.overflow).toBeLessThanOrEqual(0);
});

test("settings are a cardless page and new-game actions match", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await openCleanApp(page);
  await page.locator("#sidebarSettingsButton").click();
  await expect(page.locator("#settingsPage")).toBeVisible();
  const chrome = await page.locator("#settingsPage .settings-drawer-panel").evaluate((node) => {
    const style = getComputedStyle(node);
    return { position: style.position, radius: style.borderRadius, shadow: style.boxShadow };
  });
  expect(chrome.position).toBe("static");
  expect(chrome.radius).toBe("0px");
  expect(chrome.shadow).toBe("none");
  await page.goBack();
  await page.locator("#sidebarNewGameButton").click();
  const [cancel, start] = await Promise.all([page.locator("#cancelNewGameButton").boundingBox(), page.locator("#startButton").boundingBox()]);
  expect(cancel).not.toBeNull();
  expect(start).not.toBeNull();
  expect(Math.abs(cancel!.width - start!.width)).toBeLessThanOrEqual(1);
  expect(Math.abs(cancel!.height - start!.height)).toBeLessThanOrEqual(1);
  const modalGeometry = await page.locator("#newGameModal").evaluate((modal) => {
    const panel = modal.querySelector(".control-panel")!.getBoundingClientRect();
    const setup = modal.querySelector("#setupPanel")!.getBoundingClientRect();
    const actions = modal.querySelector(".new-game-actions")!.getBoundingClientRect();
    return {
      panelSetupGap: Math.abs(panel.bottom - setup.bottom),
      actionBottomPadding: setup.bottom - actions.bottom,
      panelHeight: panel.height,
      viewportHeight: window.innerHeight
    };
  });
  expect(modalGeometry.panelSetupGap).toBeLessThanOrEqual(2);
  expect(modalGeometry.actionBottomPadding).toBeLessThanOrEqual(32);
  expect(modalGeometry.panelHeight).toBeLessThan(modalGeometry.viewportHeight - 32);
});


test("install navigation row follows the browser install prompt", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await openCleanApp(page);
  const install = page.locator("#installAppButton");
  await expect(install).toBeHidden();
  await page.evaluate(() => {
    const event = new Event("beforeinstallprompt");
    Object.defineProperty(event, "prompt", { value: () => Promise.resolve() });
    Object.defineProperty(event, "userChoice", { value: Promise.resolve({ outcome: "dismissed", platform: "web" }) });
    window.dispatchEvent(event);
  });
  await expect(install).toBeVisible();
  const installMask = await install.locator(".ui-icon").evaluate((node) => getComputedStyle(node).maskImage);
  expect(installMask).not.toBe("none");
  const order = await page.locator(".sidebar-secondary").evaluate((node) =>
    [...node.children].map((child) => (child as HTMLElement).id)
  );
  expect(order).toEqual(["installAppButton", "sidebarSettingsButton", "sidebarRulesButton"]);
  await page.locator("#sidebarLogoButton").click();
  const installCenterOffset = await install.evaluate((node) => {
    const button = node.getBoundingClientRect();
    const icon = node.querySelector(".ui-icon").getBoundingClientRect();
    return {
      x: Math.abs((button.left + button.width / 2) - (icon.left + icon.width / 2)),
      y: Math.abs((button.top + button.height / 2) - (icon.top + icon.height / 2))
    };
  });
  expect(installCenterOffset.x).toBeLessThanOrEqual(1);
  expect(installCenterOffset.y).toBeLessThanOrEqual(1);
  await install.click();
  await expect(install).toBeHidden();
});


test("sidebar brand, navigation icons, empty state, and guest CTA are consistent", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await openCleanApp(page);

  await expect(page.locator("#sidebarLogoButton .sidebar-brand-copy")).toHaveText("Пуля преферанса");
  await expect(page.locator("#sidebarLogoButton .sidebar-brand-copy small")).toHaveCount(0);
  await expect(page.locator("#sidebarGamesEmpty")).toHaveText("У вас нет ни одной игры.");
  await expect(page.locator("#sidebarAvatar")).toBeHidden();
  await expect(page.locator("#sidebarProfileHint")).toBeHidden();
  await expect(page.locator("#sidebarLogoButton .sidebar-brand-toggle-icon")).toBeVisible();
  const panelMask = await page.locator("#sidebarLogoButton .sidebar-brand-toggle-icon").evaluate((node) => getComputedStyle(node).maskImage);
  expect(panelMask).not.toBe("none");
  await page.locator("#sidebarLogoButton").hover();
  await expect(page.locator("#sidebarLogoButton")).toHaveCSS("background-color", "rgba(0, 0, 0, 0)");

  const newGameGap = await page.locator("#sidebarNewGameButton").evaluate((node) => {
    const icon = node.querySelector(".sidebar-nav-icon").getBoundingClientRect();
    const label = node.querySelector(".sidebar-label").getBoundingClientRect();
    return label.left - icon.right;
  });
  expect(newGameGap).toBeLessThanOrEqual(6);
  await expect(page.locator("#sidebarNewGameButton")).toHaveCSS("font-weight", "400");
  await expect(page.locator("#sidebarSettingsButton")).toHaveCSS("font-weight", "400");

  const guestCta = await page.locator("#sidebarProfileButton").evaluate((node) => {
    const style = getComputedStyle(node);
    const root = getComputedStyle(document.documentElement);
    return { background: style.backgroundColor, accent: root.getPropertyValue("--accent").trim() };
  });
  expect(guestCta.background).not.toBe("rgba(0, 0, 0, 0)");
  expect(guestCta.accent).not.toBe("");

  await page.locator("#sidebarLogoButton").click();
  await expect(page.locator("body")).toHaveClass(/sidebar-collapsed/);
  await expect(page.locator("#sidebarLogoButton .sidebar-brand-copy")).toBeHidden();
  const centered = await page.locator("#sidebarLogoButton").evaluate((node) => {
    const button = node.getBoundingClientRect();
    const logo = node.querySelector(".sidebar-logo").getBoundingClientRect();
    return Math.abs((button.left + button.width / 2) - (logo.left + logo.width / 2));
  });
  expect(centered).toBeLessThanOrEqual(1);
  await page.locator("#sidebarLogoButton").click();
  await expect(page.locator("body")).not.toHaveClass(/sidebar-collapsed/);
});

test("direct game route reloads with the current icon and layout assets", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await openCleanApp(page);
  await startGame(page);
  await expect(page).toHaveURL(/\/game\/?\?game=/);

  await page.reload();
  await expect(page.locator("#gameWorkspace")).toBeVisible();
  await page.locator("#gameActionsButton").click();
  expect(await page.locator("#gameActionsMenu .ui-icon").count()).toBeGreaterThanOrEqual(9);
  await expect(page.locator("#gameActionsMenu .ui-icon").first()).not.toHaveCSS("mask-image", "none");
  await expect(page.locator(".sidebar-game-item.is-active .sidebar-game-monogram")).toHaveText("20");

  const alignment = await page.evaluate(() => {
    const sidebar = document.querySelector<HTMLElement>("#appSidebar")!.getBoundingClientRect();
    const pool = document.querySelector<HTMLElement>(".pool-card")!.getBoundingClientRect();
    return { top: Math.abs(sidebar.top - pool.top), bottom: Math.abs(sidebar.bottom - pool.bottom) };
  });
  expect(alignment.top).toBeLessThanOrEqual(2);
  expect(alignment.bottom).toBeLessThanOrEqual(2);
});

test("game rename uses an accessible overlay and survives reload", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await openCleanApp(page);
  await startGame(page);
  await page.locator("[data-toggle-game-menu]").click();
  const overlay = page.locator("#sidebarGameOverlayMenu");
  await expect(overlay).toBeVisible();
  expect(await overlay.evaluate((node) => node.parentElement === document.body)).toBe(true);
  await overlay.locator("[data-rename-game]").click();
  await expect(page.locator("#renameGameModal")).toHaveClass(/open/);
  await page.locator("#renameGameInput").fill("Вечерняя партия");
  await page.locator("#renameGameForm").getByRole("button", { name: "Сохранить" }).click();
  await expect(page.locator(".sidebar-game-item.is-active .sidebar-game-title")).toHaveText("Вечерняя партия");
  await page.reload();
  await expect(page.locator(".sidebar-game-item.is-active .sidebar-game-title")).toHaveText("Вечерняя партия");
});

test("mobile navigation and game information follow the intended hierarchy", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await openCleanApp(page);

  const mobileButton = page.locator("#mobileSidebarButton");
  await expect(mobileButton).toBeVisible();
  await expect(mobileButton.locator(".mobile-sidebar-glyph")).toBeVisible();
  for (const theme of ["light", "dark"] as const) {
    await page.evaluate((value) => { document.documentElement.dataset.theme = value; }, theme);
    const colors = await mobileButton.evaluate((button) => {
      const style = getComputedStyle(button);
      const probe = document.createElement("span");
      probe.style.cssText = "position:absolute;background:var(--ui-surface);color:var(--ui-text)";
      document.body.appendChild(probe);
      const expected = getComputedStyle(probe);
      const result = {
        background: style.backgroundColor,
        color: style.color,
        text: expected.color,
        border: style.borderTopWidth,
        shadow: style.boxShadow,
        width: button.getBoundingClientRect().width,
        height: button.getBoundingClientRect().height
      };
      probe.remove();
      return result;
    });
    expect(colors.background).toBe("rgba(0, 0, 0, 0)");
    const colorChannels = (value: string) => value.match(/[\d.]+/g)?.slice(0, 3).join(",") ?? value;
    expect(colorChannels(colors.color)).toBe(colorChannels(colors.text));
    expect(colors.border).toBe("0px");
    expect(colors.shadow).toBe("none");
    expect(colors.width).toBe(40);
    expect(colors.height).toBe(40);
  }
  await expect(page.locator(".app-main.shell")).toHaveCSS("padding-top", "50px");
  await page.evaluate(() => { document.documentElement.dataset.theme = "light"; });
  await mobileButton.click();
  await expect(mobileButton).toBeHidden();
  await expect(page.locator("#sidebarLogoButton .sidebar-mobile-close-icon")).toBeVisible();
  await page.locator("#sidebarLogoButton").click();
  await expect(mobileButton).toBeVisible();

  await startGame(page);
  const geometry = await page.evaluate(() => {
    const row = document.querySelector<HTMLElement>(".data-row")!;
    const possible = row.querySelector<HTMLElement>(".possible-games-card")!.getBoundingClientRect();
    const score = row.querySelector<HTMLElement>(".score-table-card")!.getBoundingClientRect();
    const history = row.querySelector<HTMLElement>(".history-card")!.getBoundingClientRect();
    const actions = document.querySelector<HTMLElement>(".table-actions")!.getBoundingClientRect();
    return {
      possibleBeforeScore: possible.top < score.top,
      scoreBeforeHistory: score.top < history.top,
      actionRight: window.innerWidth - actions.right,
      actionBottom: window.innerHeight - actions.bottom,
      actionPosition: getComputedStyle(document.querySelector<HTMLElement>(".table-actions")!).position
    };
  });
  expect(geometry.possibleBeforeScore).toBe(true);
  expect(geometry.scoreBeforeHistory).toBe(true);
  expect(geometry.actionPosition).toBe("fixed");
  expect(Math.abs(geometry.actionRight - 12)).toBeLessThanOrEqual(1);
  expect(Math.abs(geometry.actionBottom - 12)).toBeLessThanOrEqual(1);

  await page.locator("#gameActionsButton").click();
  const menuGeometry = await page.evaluate(() => {
    const button = document.querySelector<HTMLElement>("#gameActionsButton")!.getBoundingClientRect();
    const menu = document.querySelector<HTMLElement>("#gameActionsMenu")!.getBoundingClientRect();
    return { gap: button.top - menu.bottom, rightOffset: Math.abs(button.right - menu.right) };
  });
  expect(Math.abs(menuGeometry.gap - 8)).toBeLessThanOrEqual(2);
  expect(menuGeometry.rightOffset).toBeLessThanOrEqual(1);
  await page.locator("#gameActionsButton").click();

  await page.setViewportSize({ width: 1440, height: 900 });
  await expect(page.locator("#sidebarLogoButton .sidebar-mobile-close-icon")).toBeHidden();
  await expect(page.locator("#sidebarLogoButton .sidebar-brand-toggle-icon")).toBeVisible();
  const desktopOrder = await page.evaluate(() => {
    const possible = document.querySelector<HTMLElement>(".possible-games-card")!.getBoundingClientRect();
    const score = document.querySelector<HTMLElement>(".score-table-card")!.getBoundingClientRect();
    const history = document.querySelector<HTMLElement>(".history-card")!.getBoundingClientRect();
    return { possibleBeforeScore: possible.top < score.top, scoreBeforeHistory: score.top < history.top };
  });
  expect(desktopOrder.possibleBeforeScore).toBe(true);
  expect(desktopOrder.scoreBeforeHistory).toBe(true);
});
