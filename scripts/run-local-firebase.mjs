import { spawn, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readdirSync, rmSync } from "node:fs";
import http from "node:http";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import process from "node:process";

const root = process.cwd();
const smokeMode = process.argv.includes("--smoke");
const jdkRoot = resolve(root, ".tools", "jdk21");
const javaHome = findJavaHome(jdkRoot);
if (!javaHome) {
  console.error("JDK 21 не найден в .tools/jdk21. Скачайте переносимый JDK 21 или задайте JAVA_HOME.");
  process.exit(1);
}

const firebaseCli = resolve(root, "node_modules", "firebase-tools", "lib", "bin", "firebase.js");
const viteCli = resolve(root, "node_modules", "vite", "bin", "vite.js");
const localConfigHome = resolve(root, ".tools", "config");
mkdirSync(localConfigHome, { recursive: true });
const env = {
  ...process.env,
  JAVA_HOME: javaHome,
  XDG_CONFIG_HOME: localConfigHome,
  PATH: `${join(javaHome, "bin")};${process.env.PATH || ""}`,
};

removeStaleEmulatorLocator();

const existingVite = await canConnect("http://127.0.0.1:5173/");

const firebase = spawn(process.execPath, [firebaseCli, "emulators:start", "--project", "preferans-score", "--only", "auth,firestore"], {
  cwd: root,
  env,
  stdio: "inherit",
  windowsHide: true,
});
const vite = existingVite ? null : spawn(process.execPath, [viteCli, "--host", "0.0.0.0", "--port", "5173", "--strictPort"], {
  cwd: root,
  env,
  stdio: "inherit",
  windowsHide: true,
});

void Promise.all([
  waitForHttp("http://127.0.0.1:5173/?emulator=1"),
  waitForHttp("http://127.0.0.1:4000/"),
  waitForHttp("http://127.0.0.1:9099/"),
  waitForHttp("http://127.0.0.1:8080/"),
]).then(() => {
  console.log("\nЛокальная проверка регистрации готова:");
  console.log("  Приложение: http://127.0.0.1:5173/?emulator=1");
  console.log("  Firebase UI: http://127.0.0.1:4000/\n");
  if (smokeMode) setTimeout(() => stop(0), 250);
}).catch((error) => {
  console.error(`\nЛокальный стенд не запустился: ${error.message}`);
  stop(1);
});

let stopping = false;
function stop(code = 0) {
  if (stopping) return;
  stopping = true;
  stopChildTree(firebase);
  if (vite) stopChildTree(vite);
  setTimeout(() => process.exit(code), 250).unref();
}

function stopChildTree(child) {
  if (!child.pid || child.exitCode !== null) return;
  if (process.platform === "win32") {
    spawnSync("taskkill", ["/PID", String(child.pid), "/T", "/F"], { windowsHide: true, stdio: "ignore" });
    return;
  }
  child.kill("SIGTERM");
}

firebase.on("error", (error) => { console.error(error); stop(1); });
vite?.on("error", (error) => { console.error(error); stop(1); });
firebase.on("exit", (code) => stop(code || 0));
vite?.on("exit", (code) => stop(code || 0));
process.on("SIGINT", () => stop(0));
process.on("SIGTERM", () => stop(0));

function findJavaHome(base) {
  const configured = process.env.JAVA_HOME;
  if (configured && existsSync(join(configured, "bin", "java.exe"))) return configured;
  if (!existsSync(base)) return null;
  if (existsSync(join(base, "bin", "java.exe"))) return base;
  return readdirSync(base, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => join(base, entry.name))
    .find((candidate) => existsSync(join(candidate, "bin", "java.exe"))) || null;
}

function removeStaleEmulatorLocator() {
  rmSync(join(tmpdir(), "hub-preferans-score.json"), { force: true });
}

async function waitForHttp(url, timeoutMs = 180_000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (await canConnect(url)) return;
    await new Promise((resolvePromise) => setTimeout(resolvePromise, 250));
  }
  throw new Error(`${url} не отвечает в течение ${timeoutMs / 1000} секунд`);
}

function canConnect(url) {
  return new Promise((resolvePromise) => {
    const request = http.get(url, { timeout: 1_500 }, (response) => {
      response.resume();
      resolvePromise(Boolean(response.statusCode && response.statusCode < 500));
    });
    request.on("timeout", () => request.destroy());
    request.on("error", () => resolvePromise(false));
  });
}
