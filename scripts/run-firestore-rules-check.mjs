// Starts the Firestore emulator with the portable JDK in .tools/jdk21 and runs
// scripts/verify-firestore-rules.mjs against it, then shuts the emulator down.
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readdirSync } from "node:fs";
import { join, resolve } from "node:path";
import process from "node:process";

const root = process.cwd();
const jdkRoot = resolve(root, ".tools", "jdk21");
const javaHome = findJavaHome(jdkRoot);
if (!javaHome) {
  console.error("JDK 21 не найден в .tools/jdk21. Скачайте переносимый JDK 21 или задайте JAVA_HOME.");
  process.exit(1);
}

const firebaseCli = resolve(root, "node_modules", "firebase-tools", "lib", "bin", "firebase.js");
const localConfigHome = resolve(root, ".tools", "config");
mkdirSync(localConfigHome, { recursive: true });

const env = {
  ...process.env,
  JAVA_HOME: javaHome,
  XDG_CONFIG_HOME: localConfigHome,
  PATH: `${join(javaHome, "bin")}${process.platform === "win32" ? ";" : ":"}${process.env.PATH || ""}`,
};

const result = spawnSync(process.execPath, [
  firebaseCli, "emulators:exec",
  "--only", "firestore",
  "--project", "preferans-score",
  // emulators:exec runs this string through a shell, so quote the node path (it may contain spaces).
  `"${process.execPath}" scripts/verify-firestore-rules.mjs`,
], { cwd: root, env, stdio: "inherit", windowsHide: true });

process.exit(result.status ?? 1);

function findJavaHome(base) {
  const configured = process.env.JAVA_HOME;
  const javaBin = process.platform === "win32" ? "java.exe" : "java";
  if (configured && existsSync(join(configured, "bin", javaBin))) return configured;
  if (!existsSync(base)) return null;
  if (existsSync(join(base, "bin", javaBin))) return base;
  const nested = readdirSync(base, { withFileTypes: true }).filter((entry) => entry.isDirectory());
  for (const entry of nested) {
    const candidate = join(base, entry.name);
    if (existsSync(join(candidate, "bin", javaBin))) return candidate;
  }
  return null;
}
