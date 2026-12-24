// Negative/positive checks for firestore.rules, run against the Firestore emulator.
//
// Usage (JDK 21 in .tools/jdk21, emulator on 127.0.0.1:8080):
//   node scripts/run-firestore-rules-check.mjs
// or directly, if an emulator is already running:
//   FIRESTORE_EMULATOR_HOST=127.0.0.1:8080 node scripts/verify-firestore-rules.mjs
//
// The admin SDK bypasses rules and seeds fixtures; the web SDK acts as an
// unauthenticated client and must be allowed/denied exactly as the rules intend.
import { initializeApp as initAdmin, deleteApp as deleteAdmin } from "firebase-admin/app";
import { getFirestore as getAdminFs, Timestamp } from "firebase-admin/firestore";
import { initializeApp as initClient, deleteApp as deleteClient } from "firebase/app";
import { connectFirestoreEmulator, deleteDoc, doc, getFirestore as getClientFs, setDoc, serverTimestamp } from "firebase/firestore";

const PROJECT = "preferans-score";
const HOST = process.env.FIRESTORE_EMULATOR_HOST || "127.0.0.1:8080";
process.env.FIRESTORE_EMULATOR_HOST = HOST;
const [emulatorHost, emulatorPort] = HOST.split(":");

const gameState = (gameId) => ({ convention: "Сочи", poolTarget: 20, players: ["A", "B", "C"], pool: [0, 0, 0], mountain: [0, 0, 0], whists: [[0, 0, 0], [0, 0, 0], [0, 0, 0]], history: [], scoreLog: null, gameId });
const HASH = "a".repeat(64);
// validGameId requires 16-64 chars from [A-Za-z0-9_-]; keep a stable 20-char id.
const id = (prefix) => `${prefix}${Math.random().toString(36).slice(2)}${"0".repeat(20)}`.slice(0, 20);

const results = [];
function record(ok, label) { results.push({ ok, label }); console.log(`${ok ? "PASS" : "FAIL"}  ${label}`); }
async function expectDeny(label, fn) {
  try { await fn(); record(false, `${label} — expected DENY but write was allowed`); }
  catch (error) { record(error?.code === "permission-denied", error?.code === "permission-denied" ? label : `${label} — unexpected error: ${error?.code || error?.message}`); }
}
async function expectAllow(label, fn) {
  try { await fn(); record(true, label); }
  catch (error) { record(false, `${label} — expected ALLOW but got: ${error?.code || error?.message}`); }
}

const adminApp = initAdmin({ projectId: PROJECT }, `admin-${Date.now()}`);
const adminDb = getAdminFs(adminApp);
const clientApp = initClient({ apiKey: "fake-api-key", projectId: PROJECT }, `client-${Date.now()}`);
const clientDb = getClientFs(clientApp);
connectFirestoreEmulator(clientDb, emulatorHost, Number(emulatorPort));

try {
  // Fixtures seeded with the admin SDK (rules bypassed).
  const v3Id = id("v3");
  await adminDb.doc(`games/${v3Id}`).set({
    schemaVersion: 3, gameId: v3Id, revision: 1, stateJson: JSON.stringify(gameState(v3Id)), stateHash: HASH,
    updatedAt: Timestamp.now(), clientUpdatedAt: Date.now(), accessVersion: 1, accessMode: "link-edit",
    createdByUid: "owner-uid", lifecycleStatus: "active", completedAt: null,
  });
  const legacyId = id("lg");
  await adminDb.doc(`games/${legacyId}`).set({ stateJson: JSON.stringify(gameState(legacyId)), clientUpdatedAt: Date.now() });
  const legacyId2 = id("lg2");
  await adminDb.doc(`games/${legacyId2}`).set({ stateJson: JSON.stringify(gameState(legacyId2)), clientUpdatedAt: Date.now() });

  // W3.1: an unauthenticated client must not downgrade/overwrite a v3 game with a legacy payload.
  await expectDeny("W3.1 unauth legacy overwrite of a v3 game is denied", () =>
    setDoc(doc(clientDb, "games", v3Id), { stateJson: JSON.stringify(gameState(v3Id)) }));

  // W3.2: a real game (no testOnly) cannot be deleted by anyone.
  await expectDeny("W3.2 unauth delete of a real v3 game is denied", () =>
    deleteDoc(doc(clientDb, "games", v3Id)));

  // Legacy hardening: a legacy write cannot smuggle in testOnly to enable later deletion.
  await expectDeny("legacy write injecting testOnly is denied", () =>
    setDoc(doc(clientDb, "games", legacyId2), { stateJson: JSON.stringify(gameState(legacyId2)), testOnly: true }));

  // Genuine legacy->legacy updates still work (backward compatibility preserved).
  await expectAllow("legacy -> legacy update is allowed", () =>
    setDoc(doc(clientDb, "games", legacyId), { stateJson: JSON.stringify({ ...gameState(legacyId), poolTarget: 30 }) }));

  // Test-fixture lifecycle (used by firebase.spec.ts cleanup) still works end to end.
  const testId = id("t2");
  await expectAllow("create a disposable v2 test doc is allowed", () =>
    setDoc(doc(clientDb, "games", testId), {
      schemaVersion: 2, gameId: testId, revision: 1, stateJson: JSON.stringify(gameState(testId)), stateHash: HASH,
      updatedAt: serverTimestamp(), clientUpdatedAt: Date.now(), testOnly: true, expiresAt: Date.now() + 3_600_000,
    }));
  await expectAllow("delete a disposable test doc is allowed", () =>
    deleteDoc(doc(clientDb, "games", testId)));
} finally {
  await deleteClient(clientApp).catch(() => undefined);
  await deleteAdmin(adminApp).catch(() => undefined);
}

const failed = results.filter((item) => !item.ok);
console.log(`\n${results.length - failed.length}/${results.length} checks passed.`);
process.exit(failed.length ? 1 : 0);
