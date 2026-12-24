import { expect, test } from "@playwright/test";
import { openCleanApp, openGameAction, startGame } from "./audit/ui-driver";

test("rules explain the game to a beginner and show classic card examples", async ({ page }, testInfo) => {
  await page.setViewportSize({ width: 1440, height: 1000 });
  await openCleanApp(page);
  await page.locator("#sidebarRulesButton").click();

  const rules = page.locator("#rulesModal");
  await expect(rules).toHaveClass(/open/);
  await expect(rules.getByRole("heading", { name: "Преферанс за минуту" })).toBeVisible();
  await expect(rules.getByRole("heading", { name: "Как проходит сдача" })).toBeVisible();
  await expect(rules.getByRole("heading", { name: "Примеры решений" })).toBeVisible();
  await expect(rules.getByRole("heading", { name: "Словарь" })).toBeVisible();
  await expect(rules.locator("#rules-glossary").getByText("Ремиз", { exact: true })).toBeVisible();
  await expect(rules.locator("#rules-glossary").getByText("Полвиста", { exact: true })).toBeVisible();
  await expect(rules.getByText("Вист стоя (втёмную)", { exact: true })).toBeVisible();
  await expect(rules.getByText("Вист лёжа (всветлую)", { exact: true })).toBeVisible();
  await expect(rules.getByText("Сталинград", { exact: true }).first()).toBeVisible();
  await expect(rules.locator("#rules-trick-game").getByText("Сталинград", { exact: true })).toBeVisible();
  await expect(rules.locator("#rules-trick-game").getByText("Уход без трёх", { exact: true })).toBeVisible();
  await expect(rules.locator("#rules-glossary").getByText("Вист стоя", { exact: true })).toBeVisible();
  await expect(rules.locator("#rules-glossary").getByText("Вист лёжа", { exact: true })).toBeVisible();

  const examples = rules.locator(".rules-playing-card");
  expect(await examples.count()).toBeGreaterThanOrEqual(12);
  await expect(examples.first().locator(".classic-card-art")).toHaveAttribute("src", /cards\/classic\/(spade|heart|diamond|club)-(7|8|9|10|j|q|k|a)\.png/);

  await expect(rules.locator('[aria-label="Все восемь карт пик от семёрки до туза"] .rules-playing-card')).toHaveCount(8);
  await expect(rules.locator('[aria-label^="Полная рука для контракта шесть"] .rules-playing-card')).toHaveCount(10);
  await expect(rules.locator('[aria-label="Полная рука сыгранного мизера"] .rules-playing-card')).toHaveCount(10);
  await expect(rules.locator('[aria-label="Полная рука для распасов из десяти младших карт"] .rules-playing-card')).toHaveCount(10);
  await expect(rules.locator(".rules-result").filter({ hasText: "Итог десяти ходов: 0 взяток у играющего — мизер сыгран." })).toBeVisible();
  await expect(rules.locator(".rules-result").filter({ hasText: "Пример результата распаса: 0–4–6." })).toBeVisible();

  const rulesTypography = await rules.locator("#rules-trick-game").evaluate((node) => {
    const paragraphs = [...node.querySelectorAll<HTMLElement>("p")];
    const styles = paragraphs.map((paragraph) => getComputedStyle(paragraph));
    const boxes = paragraphs.map((paragraph) => paragraph.getBoundingClientRect());
    return {
      colors: [...new Set(styles.map((style) => style.color))],
      appTextColor: getComputedStyle(document.body).color,
      fontSizes: [...new Set(styles.map((style) => style.fontSize))],
      gaps: boxes.slice(1).map((box, index) => box.top - boxes[index].bottom),
    };
  });
  expect(rulesTypography.colors).toEqual([rulesTypography.appTextColor]);
  expect(rulesTypography.fontSizes).toEqual(["16px"]);
  expect(Math.min(...rulesTypography.gaps)).toBeGreaterThanOrEqual(15);
  await rules.locator("#rules-trick-game").screenshot({ path: testInfo.outputPath("rules-trick-game.png") });

  await rules.locator('.rules-nav a[href="#rules-examples"]').click();
  const stickyGeometry = await rules.evaluate((node) => {
    const nav = node.querySelector<HTMLElement>(".rules-nav")!.getBoundingClientRect();
    const target = node.querySelector<HTMLElement>("#rules-examples")!.getBoundingClientRect();
    return { navBottom: nav.bottom, targetTop: target.top, navBackground: getComputedStyle(node.querySelector(".rules-nav")!).backgroundColor };
  });
  expect(stickyGeometry.targetTop).toBeGreaterThanOrEqual(stickyGeometry.navBottom - 1);
  expect(stickyGeometry.navBackground).not.toBe("rgba(0, 0, 0, 0)");

  await rules.locator(".rules-content").screenshot({ path: testInfo.outputPath("rules-desktop.png") });
  await rules.locator(".rules-example").first().screenshot({ path: testInfo.outputPath("rules-card-example.png") });
});

test("rules use one mobile column without horizontal scrolling or clipped cards", async ({ page }, testInfo) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await openCleanApp(page);
  if (await page.locator("#mobileSidebarButton").isVisible()) await page.locator("#mobileSidebarButton").click();
  await page.locator("#sidebarRulesButton").click();

  const rules = page.locator("#rulesModal");
  await expect(rules).toHaveClass(/open/);
  const mobileLayout = await rules.evaluate((node) => {
    const panel = node.querySelector<HTMLElement>(".rules-panel")!;
    const content = node.querySelector<HTMLElement>(".rules-content")!;
    const contentRect = content.getBoundingClientRect();
    const grids = [...content.querySelectorAll<HTMLElement>(".rules-goal-grid, .rules-comparison-grid, .rules-score-grid, .rules-trick-examples, .rules-played-example, .rules-trick-count, .rules-example")];
    const cards = [...content.querySelectorAll<HTMLElement>(".rules-playing-card")];
    return {
      panelFits: panel.scrollWidth <= panel.clientWidth + 1,
      contentFits: content.scrollWidth <= content.clientWidth + 1,
      gridsAreSingleColumn: grids.every((grid) => getComputedStyle(grid).gridTemplateColumns.split(" ").length === 1),
      cardsFit: cards.every((card) => {
        const rect = card.getBoundingClientRect();
        return rect.left >= contentRect.left - 1 && rect.right <= contentRect.right + 1;
      }),
    };
  });
  expect(mobileLayout).toEqual({ panelFits: true, contentFits: true, gridsAreSingleColumn: true, cardsFit: true });
  await rules.locator('.rules-nav a[href="#rules-examples"]').click();
  await rules.locator(".rules-panel").screenshot({ path: testInfo.outputPath("rules-mobile.png") });
  await rules.locator(".rules-example").first().scrollIntoViewIfNeeded();
  await rules.locator(".rules-example").first().screenshot({ path: testInfo.outputPath("rules-card-example-mobile.png") });
});

test("scrollable modal areas use the modal surface behind the scrollbar", async ({ page }, testInfo) => {
  await page.setViewportSize({ width: 1000, height: 760 });
  await openCleanApp(page);
  await page.locator("#sidebarRulesButton").click();

  for (const theme of ["light", "dark"] as const) {
    await page.evaluate((nextTheme) => {
      document.documentElement.dataset.theme = nextTheme;
    }, theme);
    const colors = await page.locator("#rulesModal").evaluate((node) => {
      const panel = node.querySelector<HTMLElement>(".rules-panel")!;
      const content = node.querySelector<HTMLElement>(".rules-content")!;
      return {
        panel: getComputedStyle(panel).backgroundColor,
        track: getComputedStyle(content, "::-webkit-scrollbar-track").backgroundColor,
        corner: getComputedStyle(content, "::-webkit-scrollbar-corner").backgroundColor,
      };
    });

    expect(colors.track).toBe(colors.panel);
    expect(colors.corner).toBe(colors.panel);
    await page.locator(".rules-panel").screenshot({ path: testInfo.outputPath(`rules-scrollbar-${theme}.png`) });
  }
});

test("navigation and modal actions use the committed icon set", async ({ page }) => {
  await openCleanApp(page);

  const manifest = await page.evaluate(async () => {
    const response = await fetch("/icons/ui/manifest.json");
    return response.json();
  }) as Record<string, { path: string; source: string }>;
  expect(manifest.rules.source).toBe("lets-icons:book-open-light");
  expect(manifest.share.source).toBe("lucide:share-2");
  expect(manifest.install.source).toBe("lets-icons:arhive-import-light");
  expect(manifest.panel.source).toBe("figma:curtain_right_expand_left:180445:15197");
  expect(manifest.swap.source).toBe("lets-icons:refresh-2-light");

  const sidebarToggle = page.locator(".sidebar-brand-toggle-hit");
  const toggleBefore = await sidebarToggle.evaluate((node) => {
    const rect = node.getBoundingClientRect();
    return { x: rect.x, y: rect.y, width: rect.width, height: rect.height };
  });
  await sidebarToggle.hover();
  const toggleAfter = await sidebarToggle.evaluate((node) => {
    const rect = node.getBoundingClientRect();
    return { x: rect.x, y: rect.y, width: rect.width, height: rect.height, background: getComputedStyle(node).backgroundColor };
  });
  expect({ x: toggleAfter.x, y: toggleAfter.y, width: toggleAfter.width, height: toggleAfter.height }).toEqual(toggleBefore);
  expect(toggleAfter.background).not.toBe("rgba(0, 0, 0, 0)");

  await expect(page.locator("#sidebarRulesButton [data-icon='rules']")).toHaveCount(1);
  await expect(page.locator("#undoButton [data-icon='undo']")).toHaveCount(1);
  await expect(page.locator("#redoButton [data-icon='redo']")).toHaveCount(1);

  const closeIcons = page.locator([
    "#closeNewGameButton [data-icon='close']",
    "#closePaletteButton [data-icon='close']",
    "#closeConventionButton [data-icon='close']",
    "#closeRecordButton [data-icon='close']",
    "#closeAccountButton [data-icon='close']",
    "#closeRulesButton [data-icon='close']",
  ].join(","));
  await expect(closeIcons).toHaveCount(6);
});

test("miser uses the same classic cards for selecting and crossing out", async ({ page }, testInfo) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await openCleanApp(page);
  await startGame(page);
  await openGameAction(page, "#floatingRecordButton");
  await page.locator('[data-type="Мизер"]').click();

  const selection = page.locator("#misereCardsPanel");
  const cards = selection.locator("[data-misere-card]");
  await expect(cards).toHaveCount(32);
  await expect(cards.first()).toHaveClass(/classic-playing-card/);
  await expect(cards.first().locator(".classic-card-art")).toHaveAttribute("src", /cards\/classic\/spade-a\.png/);
  await expect(cards.first().locator(".classic-card-art")).toHaveCSS("object-fit", "contain");
  const cardGeometry = await cards.first().evaluate((node) => {
    const box = node.getBoundingClientRect();
    return { width: box.width, height: box.height };
  });
  expect(cardGeometry.width).toBeGreaterThanOrEqual(28);
  expect(cardGeometry.height).toBeGreaterThan(39);
  const mobileFit = await page.locator("#misereCardsPanel").evaluate((panel) => {
    const panelRect = panel.getBoundingClientRect();
    const hand = [...panel.querySelectorAll<HTMLElement>("[data-misere-card]")];
    return {
      scrollFits: panel.scrollWidth <= panel.clientWidth + 1,
      cardsFit: hand.every((card) => {
        const rect = card.getBoundingClientRect();
        return rect.left >= panelRect.left - 1 && rect.right <= panelRect.right + 1;
      })
    };
  });
  expect(mobileFit).toEqual({ scrollFits: true, cardsFit: true });
  await expect(page.locator("#misereCardsCounter")).toHaveText("0 из 10 · можно пропустить");
  const mobileAlignment = await page.locator("#recordModal .modal-panel").evaluate((panel) => {
    const cardPanel = panel.querySelector<HTMLElement>("#misereCardsPanel")!.getBoundingClientRect();
    const playerChoices = panel.querySelector<HTMLElement>("#declarerButtons")!.getBoundingClientRect();
    const back = panel.querySelector<HTMLElement>("#prevStepButton")!.getBoundingClientRect();
    const next = panel.querySelector<HTMLElement>("#nextStepButton")!.getBoundingClientRect();
    const heading = panel.querySelector<HTMLElement>(".misere-cards-head h4")!.getBoundingClientRect();
    const counter = panel.querySelector<HTMLElement>("#misereCardsCounter")!.getBoundingClientRect();
    return {
      cardLeft: cardPanel.left,
      cardRight: cardPanel.right,
      choicesLeft: playerChoices.left,
      choicesRight: playerChoices.right,
      actionsLeft: back.left,
      actionsRight: next.right,
      counterLeftDelta: Math.abs(counter.left - heading.left),
      counterGap: counter.top - heading.bottom,
    };
  });
  expect(Math.abs(mobileAlignment.cardLeft - mobileAlignment.actionsLeft), JSON.stringify(mobileAlignment)).toBeLessThanOrEqual(1);
  expect(Math.abs(mobileAlignment.cardRight - mobileAlignment.actionsRight)).toBeLessThanOrEqual(1);
  expect(Math.abs(mobileAlignment.choicesLeft - mobileAlignment.actionsLeft)).toBeLessThanOrEqual(1);
  expect(Math.abs(mobileAlignment.choicesRight - mobileAlignment.actionsRight)).toBeLessThanOrEqual(1);
  expect(mobileAlignment.counterLeftDelta).toBeLessThanOrEqual(1);
  expect(mobileAlignment.counterGap).toBeGreaterThanOrEqual(6);
  for (let index = 0; index < 10; index += 1) await cards.nth(index).click({ force: true });
  await expect(page.locator("#misereCardsCounter")).toHaveText("10 из 10");
  await expect(page.locator("#misereCardsCounter")).toHaveClass(/is-complete/);
  await expect(cards.nth(9)).toHaveClass(/active/);
  await expect(cards.nth(10)).toHaveAttribute("aria-disabled", "true");
  await expect(cards.nth(10)).toHaveCSS("opacity", "0.28");
  await expect(cards.nth(9).locator(".classic-card-state")).toHaveCSS("display", "none");
  await cards.nth(10).click({ force: true });
  await expect(page.locator("#misereCardsCounter")).toHaveText("10 из 10");
  await expect(cards.nth(10)).not.toHaveClass(/active/);
  await expect(page.locator("#recordValidationMessage")).toContainText("ровно 10 карт");
  const selectionStepGeometry = await page.evaluate(() => {
    const modal = document.querySelector<HTMLElement>("#recordModal .modal-panel")!.getBoundingClientRect();
    const relative = (selector: string) => {
      const rect = document.querySelector<HTMLElement>(selector)!.getBoundingClientRect();
      return { left: Math.round(rect.left - modal.left), top: Math.round(rect.top - modal.top), width: Math.round(rect.width), height: Math.round(rect.height) };
    };
    const rowGaps = (selector: string) => {
      const cards = [...document.querySelectorAll<HTMLElement>(selector)].map((card) => card.getBoundingClientRect());
      return [8, 16, 24].map((index) => Math.round((cards[index].top - cards[index - 8].bottom) * 100) / 100);
    };
    return {
      header: relative("#recordModal .modal-head"),
      title: ((rect) => ({ left: rect.left, top: rect.top, height: rect.height }))(relative("#recordTitle")),
      steps: relative("#recordModal .steps"),
      player: relative("#declarerField"),
      cards: relative("#misereCardsPanel"),
      gridPadding: getComputedStyle(document.querySelector<HTMLElement>("#misereCardsPanel")!).padding,
      cardGap: getComputedStyle(document.querySelector<HTMLElement>("#misereCardsPanel .misere-card-buttons")!).gap,
      rowGaps: rowGaps("#misereCardsPanel [data-misere-card]"),
      scrollLeft: document.querySelector<HTMLElement>("#recordModal .modal-panel")!.scrollLeft,
    };
  });
  await page.locator("#recordModal .modal-panel").screenshot({ path: testInfo.outputPath("misere-select-mobile.png") });

  await page.locator("#nextStepButton").click();
  const review = page.locator("#misereReviewCards");
  await expect(review).toBeVisible();
  await expect(review.locator("[data-misere-review-card]")).toHaveCount(32);
  const selectedCard = review.locator("[data-misere-review-card].active");
  await expect(selectedCard).toHaveCount(10);
  await expect(review.locator("[data-misere-review-card]:disabled")).toHaveCount(22);
  await expect(page.locator("#misereReviewPlayers .misere-review-player-name.active")).toHaveCount(1);
  await expect(selectedCard.first()).toHaveClass(/classic-playing-card/);
  const reviewStepGeometry = await page.evaluate(() => {
    const modal = document.querySelector<HTMLElement>("#recordModal .modal-panel")!.getBoundingClientRect();
    const relative = (selector: string) => {
      const rect = document.querySelector<HTMLElement>(selector)!.getBoundingClientRect();
      return { left: Math.round(rect.left - modal.left), top: Math.round(rect.top - modal.top), width: Math.round(rect.width), height: Math.round(rect.height) };
    };
    const rowGaps = (selector: string) => {
      const cards = [...document.querySelectorAll<HTMLElement>(selector)].map((card) => card.getBoundingClientRect());
      return [8, 16, 24].map((index) => Math.round((cards[index].top - cards[index - 8].bottom) * 100) / 100);
    };
    return {
      header: relative("#recordModal .modal-head"),
      title: ((rect) => ({ left: rect.left, top: rect.top, height: rect.height }))(relative("#recordTitle")),
      steps: relative("#recordModal .steps"),
      player: relative("#recordModal .misere-review-player"),
      cards: relative("#misereReviewPanel"),
      gridPadding: getComputedStyle(document.querySelector<HTMLElement>("#misereReviewPanel")!).padding,
      cardGap: getComputedStyle(document.querySelector<HTMLElement>("#misereReviewCards")!).gap,
      rowGaps: rowGaps("#misereReviewCards [data-misere-review-card]"),
      scrollLeft: document.querySelector<HTMLElement>("#recordModal .modal-panel")!.scrollLeft,
    };
  });
  expect(reviewStepGeometry, JSON.stringify({ selectionStepGeometry, reviewStepGeometry })).toEqual(selectionStepGeometry);
  await selectedCard.first().click({ force: true });
  await expect(selectedCard.first()).toHaveClass(/crossed/);
  await expect(selectedCard.first()).toHaveAttribute("aria-pressed", "true");
  await expect.poll(() => page.locator("#recordModal .modal-panel").evaluate((node) => node.scrollLeft)).toBe(0);
  await page.locator("#recordModal .modal-panel").screenshot({ path: testInfo.outputPath("misere-review-mobile.png") });

  await page.locator("#nextStepButton").click();
  await expect(page.locator("#recordTitle")).toHaveText("Взятки в мизере");
  await expect(page.locator("#roundRows .round-row:visible")).toHaveCount(1);
  await expect(page.locator("#roundRows [data-picker]")).toHaveCount(1);
  await expect(page.locator("#roundRows [data-trick-button]")).toHaveCount(11);
  await expect(page.locator("#roundRows .misere-played-button")).toHaveText("Сыграл");
  await expect(page.locator("#recordValidationMessage")).toContainText("Нажмите «Сыграл»");
  await page.locator('[data-trick-button="0"][data-value="2"]').click();
  await expect(page.locator('[data-trick-button="0"][data-value="2"]')).toHaveClass(/active/);
  await expect(page.locator("#recordValidationMessage")).toBeEmpty();
  await page.locator("#roundRows .misere-played-button").click();
  await expect(page.locator("#roundRows .misere-played-button")).toHaveClass(/active/);
  await expect(page.locator('[data-tricks="0"]')).toHaveValue("0");

  const hasPageOverflow = await page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth + 1);
  expect(hasPageOverflow).toBe(false);
});

test("miser card selection fills the desktop workspace without clipping player names", async ({ page }, testInfo) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await openCleanApp(page);
  await startGame(page, "Сочи", 4);
  await openGameAction(page, "#floatingRecordButton");
  await page.locator('[data-type="Мизер"]').click();

  const panel = page.locator("#misereCardsPanel");
  const cards = panel.locator("[data-misere-card]");
  const geometry = await page.evaluate(() => {
    const panel = document.querySelector("#misereCardsPanel").getBoundingClientRect();
    const rowCards = [...document.querySelectorAll("#misereCardsPanel [data-misere-card]")].slice(0, 8);
    const playerButtons = [...document.querySelectorAll("#declarerButtons button")];
    const first = rowCards[0].getBoundingClientRect();
    const last = rowCards.at(-1).getBoundingClientRect();
    return {
      cardWidth: first.width,
      leftInset: first.left - panel.left,
      rightInset: panel.right - last.right,
      playersFit: playerButtons.every((button) => button.scrollWidth <= button.clientWidth + 1),
    };
  });
  await expect(cards).toHaveCount(32);
  expect(geometry.cardWidth).toBeGreaterThanOrEqual(70);
  expect(geometry.leftInset).toBeLessThan(30);
  expect(geometry.rightInset).toBeLessThan(30);
  expect(geometry.playersFit).toBe(true);

  for (let index = 0; index < 10; index += 1) await cards.nth(index).click();
  const selectedLine = await cards.first().evaluate((node) => {
    const line = getComputedStyle(node, "::after");
    return { width: line.borderTopWidth, style: line.borderTopStyle };
  });
  expect(selectedLine).toEqual({ width: "3px", style: "solid" });
  const selectionMetrics = await page.evaluate(() => {
    const player = document.querySelector("#declarerButtons button.active")!;
    const panel = document.querySelector("#misereCardsPanel")!;
    const cardsGrid = document.querySelector("#misereCardsPanel .misere-card-buttons")!;
    const playerTitle = document.querySelector("#declarerField > span")!.getBoundingClientRect();
    const cardsTitle = document.querySelector("#misereCardsPanel h4")!.getBoundingClientRect();
    const playerStyle = getComputedStyle(player);
    return {
      playerHeight: player.getBoundingClientRect().height,
      playerFontSize: playerStyle.fontSize,
      playerWeight: playerStyle.fontWeight,
      panelPadding: getComputedStyle(panel).padding,
      cardGap: getComputedStyle(cardsGrid).gap,
      titleOffset: Math.round(cardsTitle.top - playerTitle.top),
    };
  });
  await page.evaluate(() => { document.documentElement.dataset.theme = "dark"; });
  const darkSelectedLine = await cards.first().evaluate((node) => getComputedStyle(node, "::after").borderTopColor);
  expect(darkSelectedLine).toBe("rgb(105, 177, 255)");
  await page.locator("#nextStepButton").click();
  const reviewGeometry = await page.evaluate(() => {
    const player = document.querySelector(".misere-review-player-name.active")!.getBoundingClientRect();
    const playerNode = document.querySelector(".misere-review-player-name.active")!;
    const playerTitle = document.querySelector(".misere-review-player h4")!.getBoundingClientRect();
    const cardsPanel = document.querySelector("#misereReviewPanel")!.getBoundingClientRect();
    const cardsTitle = document.querySelector("#misereReviewPanel h4")!.getBoundingClientRect();
    const cardsGrid = document.querySelector("#misereReviewCards")!;
    const playerStyle = getComputedStyle(playerNode);
    return {
      playerLeft: player.left,
      cardsLeft: cardsPanel.left,
      titleOffset: Math.round(cardsTitle.top - playerTitle.top),
      playerHeight: player.height,
      playerFontSize: playerStyle.fontSize,
      playerWeight: playerStyle.fontWeight,
      panelPadding: getComputedStyle(document.querySelector("#misereReviewPanel")!).padding,
      cardGap: getComputedStyle(cardsGrid).gap,
    };
  });
  expect(reviewGeometry.playerLeft).toBeLessThan(reviewGeometry.cardsLeft);
  expect({
    playerHeight: reviewGeometry.playerHeight,
    playerFontSize: reviewGeometry.playerFontSize,
    playerWeight: reviewGeometry.playerWeight,
    panelPadding: reviewGeometry.panelPadding,
    cardGap: reviewGeometry.cardGap,
    titleOffset: reviewGeometry.titleOffset,
  }).toEqual(selectionMetrics);
  await page.locator("#recordModal .modal-panel").screenshot({ path: testInfo.outputPath("misere-select-desktop.png") });
});

test("miser card details are optional but partial hands cannot be accepted", async ({ page }) => {
  await page.setViewportSize({ width: 720, height: 900 });
  await openCleanApp(page);
  await startGame(page);
  await openGameAction(page, "#floatingRecordButton");
  await page.locator('[data-type="Мизер"]').click();

  const selectionStatusPosition = await page.locator("#misereCardsPanel").evaluate((panel) => {
    const title = panel.querySelector<HTMLElement>(".misere-cards-head h4")!.getBoundingClientRect();
    const status = panel.querySelector<HTMLElement>("#misereCardsCounter")!.getBoundingClientRect();
    return { left: Math.round(status.left - title.left), top: Math.round(status.top - title.top) };
  });
  await page.locator("#nextStepButton").click();
  await expect(page.locator("#misereReviewCards [data-misere-review-card]")).toHaveCount(32);
  await expect(page.locator("#misereReviewCards [data-misere-review-card]:disabled")).toHaveCount(32);
  await expect(page.locator("#misereReviewPanel")).toContainText("Карты игрока не указаны");
  const reviewStatusPosition = await page.locator("#misereReviewPanel").evaluate((panel) => {
    const title = panel.querySelector<HTMLElement>(".misere-review-head h4")!.getBoundingClientRect();
    const status = panel.querySelector<HTMLElement>("#misereReviewHint")!.getBoundingClientRect();
    return { left: Math.round(status.left - title.left), top: Math.round(status.top - title.top) };
  });
  expect(reviewStatusPosition).toEqual(selectionStatusPosition);
  await page.locator("#prevStepButton").click();

  const cards = page.locator("#misereCardsPanel [data-misere-card]");
  for (let index = 0; index < 4; index += 1) await cards.nth(index).click({ force: true });
  await page.locator("#nextStepButton").click();
  await page.locator("#nextStepButton").click();
  await expect(page.locator("#recordValidationMessage")).toContainText("Укажите все 10 карт или очистите выбор");
  await expect(page.locator('.wizard-step[data-step="3"]')).toBeVisible();
});
