import { expect, test, type Page } from "@playwright/test";

const emulatorProject = "preferans-score";

test("email authentication uses separate sign-in, registration, and reset screens", async ({ page }) => {
  test.skip(!process.env.PREFERANS_AUTH_EMULATOR, "Run through npm run test:e2e:auth");
  await page.goto("/?emulator=1");
  await openAccount(page);

  await expect(page.locator("#accountTitle")).toHaveText("Вход");
  await expect(page.locator("#googleSignInButton")).toBeVisible();
  const googleWidth = await page.locator("#googleSignInButton").evaluate((button) => ({
    button: button.getBoundingClientRect().width,
    form: button.parentElement!.getBoundingClientRect().width
  }));
  expect(Math.abs(googleWidth.button - googleWidth.form)).toBeLessThanOrEqual(1);
  const googleBranding = await page.locator("#googleSignInButton").evaluate((button) => {
    const group = button.querySelector<HTMLElement>(".gsi-material-button-content-wrapper")!;
    const icon = button.querySelector<HTMLElement>(".gsi-material-button-icon")!;
    const contents = button.querySelector<HTMLElement>(".gsi-material-button-contents")!;
    const buttonRect = button.getBoundingClientRect();
    const groupRect = group.getBoundingClientRect();
    const style = getComputedStyle(button);
    const textStyle = getComputedStyle(contents);
    return {
      centerOffset: Math.abs((buttonRect.left + buttonRect.width / 2) - (groupRect.left + groupRect.width / 2)),
      iconWidth: icon.getBoundingClientRect().width,
      iconGap: Number.parseFloat(getComputedStyle(icon).marginRight),
      background: style.backgroundColor,
      border: style.borderColor,
      color: style.color,
      fontSize: textStyle.fontSize,
      fontWeight: textStyle.fontWeight,
      lineHeight: textStyle.lineHeight
    };
  });
  expect(googleBranding.centerOffset).toBeLessThan(0.1);
  expect(googleBranding).toMatchObject({
    iconWidth: 20,
    iconGap: 10,
    background: "rgb(255, 255, 255)",
    border: "rgb(116, 119, 117)",
    color: "rgb(31, 31, 31)",
    fontSize: "14px",
    fontWeight: "500",
    lineHeight: "20px"
  });
  await expect(page.locator("#passwordResetButton")).toHaveCSS("cursor", "pointer");

  await page.locator("#emailRegisterButton").click();
  await expect(page.locator("#accountTitle")).toHaveText("Создать аккаунт");
  await expect(page.locator("#emailSignInButton")).toHaveText("Создать аккаунт");
  await expect(page.locator("#googleSignInButton")).toBeHidden();
  await page.locator("#emailRegisterButton").click();

  await page.locator("#passwordResetButton").click();
  await expect(page.locator("#accountTitle")).toHaveText("Сброс пароля");
  await expect(page.locator("#accountPasswordField")).toBeHidden();
  await expect(page.locator("#emailSignInButton")).toHaveText("Отправить ссылку");
  await expect(page.locator("#emailRegisterButton")).toHaveText("Назад ко входу");
  await page.locator("#emailRegisterButton").click();
  await expect(page.locator("#accountTitle")).toHaveText("Вход");
});

test("email registration sends verification and enables the account automatically", async ({ page, request }) => {
  test.skip(!process.env.PREFERANS_AUTH_EMULATOR, "Run through npm run test:e2e:auth");
  const email = `verify-${Date.now()}@example.test`;
  const login = email.split("@")[0];
  await page.goto("/?emulator=1");
  await openAccount(page);
  await page.locator("#emailRegisterButton").click();
  await page.locator("#accountEmail").fill(email);
  await page.locator("#accountPassword").fill("Local-test-password-2026");
  await page.locator("#emailSignInButton").click();

  await expect(page.locator("#accountTitle")).toHaveText("Подтвердите email");
  await expect(page.locator("#accountVerificationView")).toBeVisible();
  await expect(page.locator("#verificationEmail")).toHaveText(email);
  await expect(page.locator("#refreshVerificationButton")).toHaveCount(0);
  await expect(page.locator("#sidebarProfileName")).toHaveText(login);

  const codesResponse = await request.get(`http://127.0.0.1:9099/emulator/v1/projects/${emulatorProject}/oobCodes`);
  const codes = await codesResponse.json();
  const verification = codes.oobCodes.find((code: { email?: string; requestType?: string }) =>
    code.email === email && code.requestType === "VERIFY_EMAIL"
  );
  expect(verification?.oobLink).toBeTruthy();
  await request.get(verification.oobLink);
  await page.evaluate(() => window.dispatchEvent(new Event("focus")));

  await expect(page.locator("#accountModal")).not.toHaveClass(/open/);
  await page.locator("#sidebarProfileButton").click();
  await expect(page.locator("#profileMenu")).toBeVisible();
  await expect(page.locator("#accountModal")).not.toHaveClass(/open/);
  await page.locator("#profileAccountButton").click();
  await expect(page.locator("#accountUserView")).toBeVisible();
  await page.locator("#signOutButton").click();
  await expect(page.locator(".app-toast-warning", { hasText: "Вы вышли из аккаунта" })).toBeVisible();
  await openAccount(page);
  await page.locator("#accountEmail").fill(email);
  await page.locator("#accountPassword").fill("Local-test-password-2026");
  await page.locator("#emailSignInButton").click();
  await expect(page.locator("#accountModal")).not.toHaveClass(/open/);
});

test("password reset keeps only email and creates a reset link", async ({ page, request }) => {
  test.skip(!process.env.PREFERANS_AUTH_EMULATOR, "Run through npm run test:e2e:auth");
  const email = `reset-${Date.now()}@example.test`;
  await page.goto("/?emulator=1");
  await openAccount(page);
  await page.locator("#emailRegisterButton").click();
  await page.locator("#accountEmail").fill(email);
  await page.locator("#accountPassword").fill("Local-test-password-2026");
  await page.locator("#emailSignInButton").click();
  await page.locator("#verificationSignOutButton").click();

  await openAccount(page);
  await page.locator("#passwordResetButton").click();
  await expect(page.locator("#accountPasswordField")).toBeHidden();
  await page.locator("#accountEmail").fill(email);
  await page.locator("#emailSignInButton").click();
  await expect(page.locator("#accountMessage")).toContainText("Ссылка для сброса пароля отправлена");

  const codesResponse = await request.get(`http://127.0.0.1:9099/emulator/v1/projects/${emulatorProject}/oobCodes`);
  const codes = await codesResponse.json();
  expect(codes.oobCodes.some((code: { email?: string; requestType?: string }) =>
    code.email === email && code.requestType === "PASSWORD_RESET"
  )).toBe(true);
});

test("email account survives sign-out and keeps its game catalog", async ({ page, request }) => {
  test.skip(!process.env.PREFERANS_AUTH_EMULATOR, "Run through npm run test:e2e:auth");
  test.setTimeout(90_000);
  const email = `local-${Date.now()}@example.test`;
  const password = "Local-test-password-2026";
  const syncErrors: string[] = [];
  page.on("console", (message) => {
    if (/permission.denied|index update failed|remote sync failed/i.test(message.text())) syncErrors.push(message.text());
  });

  await page.goto("/?emulator=1");
  console.log("[auth-e2e] application opened");
  await openAccount(page);
  console.log("[auth-e2e] account dialog opened");
  await page.locator("#accountEmail").fill(email);
  await page.locator("#accountPassword").fill(password);
  await page.locator("#emailRegisterButton").click();
  await expect(page.locator("#accountTitle")).toHaveText("Создать аккаунт");
  await page.locator("#emailSignInButton").click();
  await expect(page.locator("#accountVerificationView")).toBeVisible();
  await expect(page.locator("#accountDisplayName")).toHaveText(email.split("@")[0]);
  console.log("[auth-e2e] email account created");
  await expect(page.locator("#emailVerificationNotice")).toBeVisible();

  const codesResponse = await request.get(`http://127.0.0.1:9099/emulator/v1/projects/${emulatorProject}/oobCodes`);
  expect(codesResponse.ok()).toBeTruthy();
  const codes = await codesResponse.json();
  const verification = codes.oobCodes.find((code: { email?: string; requestType?: string }) =>
    code.email === email && code.requestType === "VERIFY_EMAIL"
  );
  expect(verification?.oobLink).toBeTruthy();
  const verificationResponse = await request.get(verification.oobLink);
  expect(verificationResponse.ok()).toBeTruthy();
  console.log("[auth-e2e] email verified");

  await page.evaluate(() => window.dispatchEvent(new Event("focus")));
  await expect(page.locator("#accountModal")).not.toHaveClass(/open/);
  await openAccount(page);
  await expect(page.locator("#accountUserView")).toBeVisible();
  await page.locator("#accountGamesTab").click();
  await expect(page.locator("#myGamesSection")).toBeVisible();
  console.log("[auth-e2e] durable account enabled");
  await page.locator("#closeAccountButton").click();
  console.log("[auth-e2e] account page closed");

  await page.locator("#sidebarNewGameButton").click();
  console.log("[auth-e2e] new game dialog opened");
  await expect(page.locator("#newGameModal")).toHaveClass(/open/);
  await page.locator("#startButton").click();
  console.log("[auth-e2e] game start clicked");
  await expect(page.locator("body")).toHaveClass(/game-started/);
  await chooseSeatIfVisible(page);
  console.log("[auth-e2e] seat chosen");
  const gameId = new URL(page.url()).searchParams.get("game");
  expect(gameId).toMatch(/^[A-Za-z0-9_-]{16,64}$/);
  await expect(page.locator(`[data-sidebar-game-item="${gameId}"]`)).toBeVisible();
  await page.locator(`[data-toggle-game-menu="${gameId}"]`).click();
  await page.locator(`#sidebarGameOverlayMenu [data-rename-game="${gameId}"]`).click();
  await page.locator("#renameGameInput").fill("Вечерняя партия");
  await page.locator("#renameGameForm button[type=submit]").click();
  await expect(page.locator(`[data-sidebar-game-item="${gameId}"] .sidebar-game-title`)).toHaveText("Вечерняя партия");
  const gameDocumentUrl = `http://127.0.0.1:8080/v1/projects/${emulatorProject}/databases/(default)/documents/games/${gameId}`;
  await expect.poll(async () => (await request.get(gameDocumentUrl)).status(), { timeout: 15_000 }).toBe(200);
  await openAccount(page);
  await page.locator("#accountGamesTab").click();
  await expect(page.locator("#myGamesList .my-game-item")).toHaveCount(1);
  console.log("[auth-e2e] game added to account catalog");

  const firstGameId = gameId;
  await page.locator("#closeAccountButton").click();
  await page.locator("#sidebarNewGameButton").click();
  await expect(page.locator("#newGameModal")).toHaveClass(/open/);
  await page.locator("#startButton").click();
  await chooseSeatIfVisible(page);
  const secondGameId = new URL(page.url()).searchParams.get("game");
  expect(secondGameId).not.toBe(firstGameId);
  await expect.poll(async () => (await request.get(`http://127.0.0.1:8080/v1/projects/${emulatorProject}/databases/(default)/documents/games/${secondGameId}`)).status(), { timeout: 15_000 }).toBe(200);
  await openAccount(page);
  await expect(page.locator("#accountUserView")).toBeVisible();
  await page.locator("#accountGamesTab").click();
  await expect(page.locator("#myGamesList .my-game-item")).toHaveCount(2);
  console.log("[auth-e2e] second game kept the account and both catalog entries");

  await page.locator("#closeAccountButton").click();
  await page.locator(`[data-open-sidebar-game="${firstGameId}"]`).click();
  await expect(page).toHaveURL(new RegExp(`game=${firstGameId}`));
  await expect(page.locator(`[data-sidebar-game-item="${firstGameId}"]`)).toHaveClass(/is-active/);
  await page.locator(`[data-open-sidebar-game="${secondGameId}"]`).click();
  await expect(page).toHaveURL(new RegExp(`game=${secondGameId}`));
  await expect(page.locator(`[data-sidebar-game-item="${secondGameId}"]`)).toHaveClass(/is-active/);
  console.log("[auth-e2e] switching games kept URL and active state consistent");
  await openAccount(page);
  await page.locator("#accountOverviewTab").click();
  await page.locator("#signOutButton").click();
  await expect(page.locator("#accountPage")).toBeHidden();
  const signedOutNotice = page.locator(".app-toast-warning", { hasText: "Вы вышли из аккаунта" });
  await expect(signedOutNotice).toBeVisible();
  await expect(page.locator(".app-toast-error", { hasText: "Вы вышли из аккаунта" })).toHaveCount(0);
  await openAccount(page);
  await expect(page.locator("#accountGuestView")).toBeVisible();
  await page.locator("#accountEmail").fill(email);
  await page.locator("#accountPassword").fill(password);
  await page.locator("#emailSignInButton").click();
  await expect(page.locator("#accountModal")).not.toHaveClass(/open/);
  await expect(page.locator("#accountPage")).toBeHidden();
  await expect(page.locator("#gameWorkspace")).toBeVisible();
  await expect(page).toHaveURL(new RegExp(`game=${secondGameId}`));
  await openAccount(page);
  await expect(page.locator("#accountUserView")).toBeVisible();
  await page.locator("#accountGamesTab").click();
  await expect(page.locator("#myGamesList .my-game-item")).toHaveCount(2);
  console.log("[auth-e2e] sign-out and sign-in preserved catalog");
  await page.locator("#closeAccountButton").click();
  await page.locator(`[data-toggle-game-menu="${firstGameId}"]`).click();
  await page.locator(`#sidebarGameOverlayMenu [data-hide-game="${firstGameId}"]`).click();
  await expect(page.locator("#appConfirmTitle")).toHaveText("Скрыть партию?");
  await page.locator("#confirmAppConfirmButton").click();
  await expect(page.locator(`[data-sidebar-game-item="${firstGameId}"]`)).toHaveCount(0);
  await openAccount(page);
  await page.locator("#accountGamesTab").click();
  await expect(page.locator("#myGamesList .my-game-item")).toHaveCount(1);
  console.log("[auth-e2e] hiding removed only the catalog entry");

  await page.locator("#accountOverviewTab").click();
  await page.locator("#signOutButton").click();
  await page.evaluate(() => {
    localStorage.clear();
    sessionStorage.clear();
  });
  await page.goto("/?emulator=1");
  await expect(page.locator("#homeView")).toBeVisible();
  await openAccount(page);
  await page.locator("#accountEmail").fill(email);
  await page.locator("#accountPassword").fill(password);
  await page.locator("#emailSignInButton").click();
  await expect(page.locator("#accountModal")).not.toHaveClass(/open/);
  await expect(page.locator("#accountPage")).toBeHidden();
  await expect(page.locator("#homeView")).toBeVisible();
  console.log("[auth-e2e] sign-in from an empty app returned to the home view");
  expect(syncErrors).toEqual([]);
});

async function openAccount(page: Page) {
  const chooser = page.locator("#seatChooserModal");
  if (await chooser.isVisible()) await chooser.locator("[data-seat-close]").click();
  if (await page.locator("#mobileSidebarButton").isVisible()) {
    await page.locator("#mobileSidebarButton").click();
  }
  await page.locator("#sidebarProfileButton").click();
  if (await page.locator("#accountModal").evaluate((node) => node.classList.contains("open"))) return;
  await expect(page.locator("#profileMenu")).toBeVisible();
  await page.locator("#profileAccountButton").click();
  await expect(page.locator("#accountPage")).toBeVisible();
}

async function chooseSeatIfVisible(page: Page) {
  const chooser = page.locator("#seatChooserModal");
  try {
    await expect(chooser).toBeVisible({ timeout: 3000 });
  } catch {
    return;
  }
  await chooser.locator("[data-seat-id]:not([disabled])").first().click();
  await expect(chooser).toBeHidden();
}

test("Google account signs in from the anonymous guest", async ({ page }) => {
  test.skip(!process.env.PREFERANS_AUTH_EMULATOR, "Run through npm run test:e2e:auth");
  test.setTimeout(60_000);
  await page.goto("/?emulator=1");
  await openAccount(page);

  await page.locator("#googleSignInButton").click();
  await expect(page.locator("#accountModal")).not.toHaveClass(/open/);
  await openAccount(page);
  await expect(page.locator("#accountUserView")).toBeVisible();
  await expect(page.locator("#accountDisplayName")).toContainText("Локальный игрок");
  await expect(page.locator("#emailVerificationNotice")).toBeHidden();
  await page.locator("#accountGamesTab").click();
  await expect(page.locator("#myGamesSection")).toBeVisible();

  await page.locator("#closeAccountButton").click();
  if (await page.locator("#mobileSidebarButton").isVisible()) {
    await page.locator("#mobileSidebarButton").click();
  }
  await page.locator("#sidebarNewGameButton").click();
  await expect(page.locator("#newGameModal")).toHaveClass(/open/);
  await page.locator("#startButton").click();
  await expect(page.locator("body")).toHaveClass(/game-started/);
  await chooseSeatIfVisible(page);
  expect(new URL(page.url()).searchParams.get("emulator")).toBe("1");
  await openAccount(page);
  await expect(page.locator("#accountUserView")).toBeVisible();
});
