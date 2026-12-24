import { spawn, spawnSync } from "node:child_process";
import { existsSync, readdirSync, rmSync } from "node:fs";
import { join, resolve } from "node:path";
import { tmpdir } from "node:os";
import process from "node:process";

const root = process.cwd();
const javaHome = findJavaHome(resolve(root, ".tools", "jdk21"));
if (!javaHome) throw new Error("JDK 21 не найден в .tools/jdk21.");
const appPort = Number(process.env.PREFERANS_AUTH_APP_PORT || 4174);
const appUrl = `http://127.0.0.1:${appPort}`;

const env = {
  ...process.env,
  JAVA_HOME: javaHome,
  PATH: `${join(javaHome, "bin")};${process.env.PATH || ""}`,
  XDG_CONFIG_HOME: resolve(root, ".tools", "config"),
  PLAYWRIGHT_EXTERNAL_SERVER: "1",
  PREFERANS_AUTH_EMULATOR: "1",
  PREFERANS_E2E_BASE_URL: appUrl,
};
const children = [];
rmSync(join(tmpdir(), "hub-preferans-score.json"), { force: true });
const emulatorsAlreadyRunning = await canConnect("http://127.0.0.1:9099/")
  && await canConnect("http://127.0.0.1:8080/");
if (!emulatorsAlreadyRunning) {
  start(resolve(root, "node_modules/firebase-tools/lib/bin/firebase.js"), ["emulators:start", "--project", "preferans-score", "--only", "auth,firestore"], env);
}
start(resolve(root, "node_modules/vite/bin/vite.js"), ["--configLoader", "runner", "--host", "127.0.0.1", "--port", String(appPort), "--strictPort"], env);

let exitCode = 1;
try {
  await Promise.all([
    waitFor("http://127.0.0.1:9099/"),
    waitFor("http://127.0.0.1:8080/"),
    waitFor(`${appUrl}/`),
  ]);
  exitCode = await run(resolve(root, "node_modules/@playwright/test/cli.js"), ["test", "tests/e2e/auth-emulator.spec.ts", ...process.argv.slice(2)], env);
} finally {
  children.forEach(stopChildTree);
}
process.exit(exitCode);

function start(script, args, childEnv) {
  const child = spawn(process.execPath, [script, ...args], { cwd: root, env: childEnv, stdio: "inherit", windowsHide: true });
  children.push(child);
  return child;
}

function run(script, args, childEnv) {
  return new Promise((resolveExit, reject) => {
    const child = start(script, args, childEnv);
    const timeout = setTimeout(() => {
      console.error("Auth E2E превысил 300 секунд и был остановлен.");
      child.kill("SIGKILL");
      resolveExit(1);
    }, 300_000);
    child.on("error", reject);
    child.on("exit", (code) => {
      globalThis.clearTimeout(timeout);
      resolveExit(code ?? 1);
    });
  });
}

function stopChildTree(child) {
  if (!child.pid || child.exitCode !== null) return;
  if (process.platform === "win32") {
    spawnSync("taskkill", ["/PID", String(child.pid), "/T", "/F"], { windowsHide: true, stdio: "ignore" });
    return;
  }
  child.kill("SIGTERM");
}

async function waitFor(url) {
  // On a cold Windows start the Firestore JAR and Firebase CLI metadata check
  // can take well over a minute. Do not report a false startup failure while
  // the owned emulator process is still booting.
  const deadline = Date.now() + 180_000;
  while (Date.now() < deadline) {
    try { if ((await fetch(url)).ok) return; } catch {}
    await new Promise((resolveWait) => setTimeout(resolveWait, 250));
  }
  throw new Error(`Не запустился ${url}`);
}

async function canConnect(url) {
  try {
    const response = await fetch(url);
    return response.ok;
  } catch {
    return false;
  }
}

function findJavaHome(base) {
  if (process.env.JAVA_HOME && existsSync(join(process.env.JAVA_HOME, "bin", "java.exe"))) return process.env.JAVA_HOME;
  if (!existsSync(base)) return null;
  if (existsSync(join(base, "bin", "java.exe"))) return base;
  return readdirSync(base, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => join(base, entry.name))
    .find((candidate) => existsSync(join(candidate, "bin", "java.exe"))) || null;
}
