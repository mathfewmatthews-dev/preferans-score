import { chromium } from "@playwright/test";
import { mkdir } from "node:fs/promises";
import { fileURLToPath, pathToFileURL } from "node:url";
import path from "node:path";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const source = path.join(root, "cards", "Classic cards.svg");
const output = path.join(root, "cards", "classic");
const suits = ["diamond", "heart", "spade", "club"];
const sourceRanks = ["A", "2", "3", "4", "5", "6", "7", "8", "9", "10", "J", "Q", "K"];
const preferansRanks = new Set(["7", "8", "9", "10", "J", "Q", "K", "A"]);

await mkdir(output, { recursive: true });
const browser = await chromium.launch({ headless: true });
const page = await browser.newPage({ viewport: { width: 3200, height: 1680 }, deviceScaleFactor: 2 });
await page.goto(pathToFileURL(source).href, { waitUntil: "load" });
for (let suitIndex = 0; suitIndex < suits.length; suitIndex += 1) {
  for (let rankIndex = 0; rankIndex < sourceRanks.length; rankIndex += 1) {
    const rank = sourceRanks[rankIndex];
    if (!preferansRanks.has(rank)) continue;
    await page.screenshot({
      path: path.join(output, `${suits[suitIndex]}-${rank.toLowerCase()}.png`),
      clip: { x: 40 + rankIndex * 243, y: 40 + suitIndex * 328, width: 203, height: 288 },
      omitBackground: true,
    });
  }
}
await browser.close();
