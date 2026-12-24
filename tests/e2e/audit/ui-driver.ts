import { expect, type Page } from "@playwright/test";
import type { ActualSnapshot, ContractRecord } from "./audit-types";

export async function openCleanApp(page: Page) {
  await page.goto("/?no-remote=1");
  await page.evaluate(() => {
    Object.keys(localStorage)
      .filter((key) => key.startsWith("preferans.autosave."))
      .forEach((key) => localStorage.removeItem(key));
  });
  await page.reload();
  await expect(page.locator("#homeView")).toBeVisible();
}

export async function startGame(page: Page, convention = "Сочи", playerCount = 3) {
  if (!(await page.locator("#newGameModal").evaluate((node) => node.classList.contains("open")))) {
    if (await page.locator("#mobileSidebarButton").isVisible()) await page.locator("#mobileSidebarButton").click();
    await page.locator("#sidebarNewGameButton").click();
  }
  await expect(page.locator("#newGameModal")).toHaveClass(/open/);
  await page.locator("#convention").selectOption(convention);
  await page.locator("#playerCount").selectOption(String(playerCount));
  const names = ["Анна", "Борис", "Вера", "Глеб", "Дина"];
  for (let index = 0; index < playerCount; index += 1) {
    await page.locator(`[data-player-name="${index}"]`).fill(names[index]);
  }
  await page.locator("#startButton").click();
  await expect(page.locator("body")).toHaveClass(/game-started/);
  const seatChooser = page.locator("#seatChooserModal");
  if (await seatChooser.isVisible()) await seatChooser.locator("[data-seat-spectator]").click();
}

export async function openGameAction(page: Page, selector: string) {
  const menu = page.locator("#gameActionsMenu");
  if (await menu.isHidden()) await page.locator("#gameActionsButton").click();
  const action = page.locator(selector);
  await expect(action).toBeVisible();
  await action.click();
}

export async function clickHeaderAction(page: Page, selector: string) {
  const replacements: Record<string, string> = {
    "#undoButton": "#gameUndoButton",
    "#redoButton": "#gameRedoButton",
    "#resetButton": "#gameResetButton",
    "#saveButton": "#gameSaveButton",
    "#reportButton": "#gameReportButton",
    "#conventionButton": "#gameConventionButton",
    "#newGameButton": "#sidebarNewGameButton",
  };
  const target = replacements[selector] || selector;
  if (target === "#sidebarNewGameButton" && await page.locator("#mobileSidebarButton").isVisible()) {
    await page.locator("#mobileSidebarButton").click();
  }
  if (target.startsWith("#game") || target.startsWith("#floating")) {
    await openGameAction(page, target);
    return;
  }
  const action = page.locator(target);
  await expect(action).toBeVisible();
  await action.click();
}

async function openRecord(page: Page, type: string) {
  await openGameAction(page, "#floatingRecordButton");
  await expect(page.locator("#recordModal")).toHaveClass(/open/);
  await page.locator(`[data-type="${type}"]`).click();
}

async function setTricks(page: Page, tricks: number[]) {
  for (let index = 0; index < tricks.length; index += 1) {
    const button = page.locator(`[data-trick-button="${index}"][data-value="${tricks[index]}"]`);
    if (await button.isEnabled()) await button.click();
  }
}

export async function recordContract(page: Page, record: ContractRecord) {
  await openRecord(page, "Взятки");
  await page.locator(`[data-declarer="${record.declarer}"]`).click();
  await page.locator(`[data-contract="${record.contract}"]`).click();
  await page.locator("#nextStepButton").click();
  for (let index = 0; index < record.roles.length; index += 1) {
    if (index === record.declarer || record.roles[index] === "Играет") continue;
    const role = page.locator(`[data-role-button="${index}"][data-role="${record.roles[index]}"]`);
    if (await role.count()) await role.click();
  }
  await setTricks(page, record.tricks);
  await page.locator("#addButton").click();
  await expect(page.locator("#recordModal")).not.toHaveClass(/open/);
}

export async function recordMisere(page: Page, declarer: number, tricks: number[]) {
  await openRecord(page, "Мизер");
  await page.locator(`[data-declarer="${declarer}"]`).click();
  await page.locator("#nextStepButton").click();
  await page.locator("#nextStepButton").click();
  const declarerTricks = Number(tricks[declarer] || 0);
  if (declarerTricks === 0) {
    await page.locator("#roundRows .misere-played-button").click();
  } else {
    await page.locator(`[data-trick-button="${declarer}"][data-value="${declarerTricks}"]`).click();
  }
  await page.locator("#addButton").click();
}

export async function recordRaspass(page: Page, tricks: number[], restingIndex = -1) {
  await openRecord(page, "Распасы");
  if (restingIndex >= 0) await page.locator(`[data-role-button="${restingIndex}"][data-role="Отдыхает"]`).click();
  await setTricks(page, tricks);
  await page.locator("#addButton").click();
}

export async function recordManual(page: Page, player: number, area: "Гора" | "Пуля" | "Висты", amount: number, target = 1) {
  await openRecord(page, "Ручной ввод");
  await page.locator("#manualPlayer").selectOption(String(player));
  await page.locator("#manualArea").selectOption(area);
  if (area === "Висты") await page.locator("#manualTarget").selectOption(String(target));
  await page.locator("#manualAmount").fill(String(amount));
  await expect(page.locator("#addButton")).toBeEnabled();
  await page.locator("#addButton").click();
  await expect(page.locator("#recordModal")).not.toHaveClass(/open/);
}

export async function snapshot(page: Page): Promise<ActualSnapshot> {
  return page.evaluate(() => {
    const gameId = new URLSearchParams(location.search).get("game");
    const key = gameId
      ? `preferans.autosave.v1.shared.${gameId}`
      : "preferans.autosave.v1";
    const parsed = JSON.parse(localStorage.getItem(key) || "{}");
    return parsed.state;
  });
}
