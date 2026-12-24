import { describe, expect, it } from "vitest";
import { GAME_SCHEMA_VERSION, createGameEvent, hashValue, type GameEvent, type GameSnapshotEnvelope } from "../../src/domain/game-event";
import type { GameState } from "../../src/domain/game-state";
import { SyncCoordinator, type RemoteGameRepository, type SyncStatus } from "../../src/sync/sync-coordinator";

const baseState = (): GameState => ({ convention: "Сочи", poolTarget: 20, players: ["A", "B", "C"], pool: [0, 0, 0], mountain: [0, 0, 0], whists: [[0, 0, 0], [0, 0, 0], [0, 0, 0]], history: [], scoreLog: null, gameId: "abcdefghijklmnop" });

class FakeRepository implements RemoteGameRepository {
  watchers: Array<(snapshot: GameSnapshotEnvelope) => void> = [];
  events: GameEvent[] = [];
  constructor(public snapshot: GameSnapshotEnvelope) {}
  async load() { return structuredClone(this.snapshot); }
  watch(_gameId: string, onValue: (snapshot: GameSnapshotEnvelope) => void) { this.watchers.push(onValue); return () => {}; }
  async commit(event: GameEvent, state: GameState) {
    const duplicate = this.events.some((item) => item.eventId === event.eventId);
    if (duplicate) return { snapshot: structuredClone(this.snapshot), duplicate: true };
    if (event.baseRevision !== this.snapshot.revision) throw new Error(`revision conflict ${event.baseRevision}/${this.snapshot.revision}`);
    const stateHash = await hashValue(state);
    // Firestore transactions retry when the document changes during commit.
    // Recheck after the async work so the fake has the same atomicity guarantee.
    if (event.baseRevision !== this.snapshot.revision) throw new Error(`revision conflict ${event.baseRevision}/${this.snapshot.revision}`);
    this.events.push(structuredClone(event));
    this.snapshot = { schemaVersion: GAME_SCHEMA_VERSION, gameId: event.gameId, revision: event.revision, state: structuredClone(state), stateHash, updatedAt: Date.now(), lifecycleStatus: state.lifecycleStatus === "completed" ? "completed" : "active", completedAt: state.lifecycleStatus === "completed" ? Number(state.completedAt || Date.now()) : null };
    this.watchers.forEach((watcher) => watcher(structuredClone(this.snapshot)));
    return { snapshot: structuredClone(this.snapshot), duplicate: false };
  }
}

describe("SyncCoordinator", () => {
  it("keeps a conflicting local event pending instead of overwriting remote state", async () => {
    const state = baseState();
    const snapshot: GameSnapshotEnvelope = { schemaVersion: GAME_SCHEMA_VERSION, gameId: "abcdefghijklmnop", revision: 0, state, stateHash: await hashValue(state), updatedAt: 0, lifecycleStatus: "active", completedAt: null };
    const repository = new FakeRepository(snapshot);
    const statuses: SyncStatus[] = [];
    const first = coordinator("one", repository, snapshot, statuses);
    const second = coordinator("two", repository, snapshot, statuses);
    first.start(); second.start();
    const firstState = baseState(); firstState.mountain[0] = 2;
    const secondState = baseState(); secondState.mountain[0] = 4;
    await Promise.all([
      first.stage({ type: "manual-adjustment", payload: {} }, state, firstState),
      second.stage({ type: "manual-adjustment", payload: {} }, state, secondState),
    ]);
    await eventually();
    expect([2, 4]).toContain(repository.snapshot.state.mountain[0]);
    expect(first.pendingEvents().length + second.pendingEvents().length).toBe(1);
    expect(statuses).toContain("conflict");
  });

  it("does not let a stale accumulated local edit overwrite a remote change to the same field", async () => {
    // Two edits were made locally (offline) against rev0/rev1; the remote meanwhile advanced
    // rev0 -> rev1 changing the SAME pool field. acceptRemote() rebases only the first pending
    // event, so the second one reaches flush()'s rebase branch — the path that used to compare
    // the snapshot against itself and silently overwrite fresh data.
    const gameId = "abcdefghijklmnop";
    const state0 = baseState();
    const localSnapshot: GameSnapshotEnvelope = { schemaVersion: GAME_SCHEMA_VERSION, gameId, revision: 0, state: state0, stateHash: await hashValue(state0), updatedAt: 0, lifecycleStatus: "active", completedAt: null };

    const afterE0 = baseState(); afterE0.mountain[0] = 7;               // non-conflicting key
    const e0 = await createGameEvent({ gameId, baseRevision: 0, clientId: "local", command: { type: "manual-adjustment", payload: {} }, before: state0, after: afterE0 });
    const afterE1 = structuredClone(afterE0); afterE1.pool[0] = 2;      // stale local change to pool
    const e1 = await createGameEvent({ gameId, baseRevision: 1, clientId: "local", command: { type: "manual-adjustment", payload: {} }, before: afterE0, after: afterE1 });

    const remoteState = baseState(); remoteState.pool[0] = 9;          // remote already set pool to 9
    const repository = new FakeRepository({ schemaVersion: GAME_SCHEMA_VERSION, gameId, revision: 1, state: remoteState, stateHash: await hashValue(remoteState), updatedAt: 1, lifecycleStatus: "active", completedAt: null });

    const statuses: SyncStatus[] = [];
    const client = new SyncCoordinator({ gameId, clientId: "local", repository, initialSnapshot: localSnapshot, pendingEvents: [e0, e1], onRemoteState() {}, onPendingChange() {}, onStatus(status) { statuses.push(status); } });

    // In production the watcher-driven rebase runs outside flush(); here we call flush() twice to
    // advance past the reentrancy guard and drain the queue up to the conflicting second event.
    await client.flush(); await eventually();
    await client.flush(); await eventually();

    expect(repository.snapshot.state.pool[0]).toBe(9);      // remote value preserved, not clobbered by stale 2
    expect(repository.snapshot.state.mountain[0]).toBe(7);  // non-conflicting first edit still merged
    expect(client.pendingEvents()).toHaveLength(1);         // stale edit kept for the user to resolve
    expect(statuses).toContain("conflict");
  });

  it("rebases a non-conflicting accumulated edit through flush instead of rejecting it", async () => {
    const gameId = "abcdefghijklmnop";
    const state0 = baseState();
    const localSnapshot: GameSnapshotEnvelope = { schemaVersion: GAME_SCHEMA_VERSION, gameId, revision: 0, state: state0, stateHash: await hashValue(state0), updatedAt: 0, lifecycleStatus: "active", completedAt: null };

    const afterE0 = baseState(); afterE0.mountain[0] = 7;
    const e0 = await createGameEvent({ gameId, baseRevision: 0, clientId: "local", command: { type: "manual-adjustment", payload: {} }, before: state0, after: afterE0 });
    const afterE1 = structuredClone(afterE0); afterE1.poolTarget = 25; // different field from the remote change
    const e1 = await createGameEvent({ gameId, baseRevision: 1, clientId: "local", command: { type: "manual-adjustment", payload: {} }, before: afterE0, after: afterE1 });

    const remoteState = baseState(); remoteState.pool[0] = 9;
    const repository = new FakeRepository({ schemaVersion: GAME_SCHEMA_VERSION, gameId, revision: 1, state: remoteState, stateHash: await hashValue(remoteState), updatedAt: 1, lifecycleStatus: "active", completedAt: null });

    const statuses: SyncStatus[] = [];
    const client = new SyncCoordinator({ gameId, clientId: "local", repository, initialSnapshot: localSnapshot, pendingEvents: [e0, e1], onRemoteState() {}, onPendingChange() {}, onStatus(status) { statuses.push(status); } });

    await client.flush(); await eventually();
    await client.flush(); await eventually();

    expect(repository.snapshot.state.pool[0]).toBe(9);
    expect(repository.snapshot.state.mountain[0]).toBe(7);
    expect(repository.snapshot.state.poolTarget).toBe(25); // rebased and committed onto the remote
    expect(client.pendingEvents()).toHaveLength(0);
    expect(statuses).toContain("synced");
  });

  it("treats a retried event idempotently", async () => {
    const state = baseState();
    const snapshot: GameSnapshotEnvelope = { schemaVersion: GAME_SCHEMA_VERSION, gameId: "abcdefghijklmnop", revision: 0, state, stateHash: await hashValue(state), updatedAt: 0, lifecycleStatus: "active", completedAt: null };
    const repository = new FakeRepository(snapshot);
    const client = coordinator("one", repository, snapshot, []);
    client.start();
    const after = baseState(); after.pool[0] = 2;
    await client.stage({ type: "record-added", payload: {} }, state, after);
    await eventually();
    expect(repository.events).toHaveLength(1);
    expect(client.pendingEvents()).toHaveLength(0);
  });

  it("refuses to stage changes after the remote snapshot is completed", async () => {
    const state = baseState();
    state.lifecycleStatus = "completed";
    state.completedAt = 123;
    const snapshot: GameSnapshotEnvelope = {
      schemaVersion: GAME_SCHEMA_VERSION,
      gameId: "abcdefghijklmnop",
      revision: 4,
      state,
      stateHash: await hashValue(state),
      updatedAt: 123,
      lifecycleStatus: "completed",
      completedAt: 123,
    };
    const repository = new FakeRepository(snapshot);
    const client = coordinator("one", repository, snapshot, []);
    const after = structuredClone(state);
    after.mountain[0] = 1;

    await expect(client.stage({ type: "manual-adjustment", payload: {} }, state, after))
      .rejects.toThrow("только для просмотра");
    expect(repository.events).toHaveLength(0);
  });
});

function coordinator(clientId: string, repository: RemoteGameRepository, snapshot: GameSnapshotEnvelope, statuses: SyncStatus[]) {
  return new SyncCoordinator({ gameId: snapshot.gameId, clientId, repository, initialSnapshot: snapshot, onRemoteState() {}, onPendingChange() {}, onStatus(status) { statuses.push(status); } });
}

const eventually = () => new Promise((resolve) => setTimeout(resolve, 20));
