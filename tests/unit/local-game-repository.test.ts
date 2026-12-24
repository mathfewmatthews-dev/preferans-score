import { describe, expect, it } from "vitest";
import { LocalGameRepository, createLocalEnvelope, type StorageLike } from "../../src/persistence/local-game-repository";
import { GAME_SCHEMA_VERSION, hashValue, type GameSnapshotEnvelope } from "../../src/domain/game-event";
import type { GameState } from "../../src/domain/game-state";

class MemoryStorage implements StorageLike {
  values = new Map<string, string>();
  getItem(key: string) { return this.values.get(key) || null; }
  setItem(key: string, value: string) { this.values.set(key, value); }
  removeItem(key: string) { this.values.delete(key); }
}

// Rejects writes once the stored bytes would exceed `budget`, mimicking a full quota.
class QuotaStorage extends MemoryStorage {
  budget: number;
  constructor(budget: number) { super(); this.budget = budget; }
  override setItem(key: string, value: string) {
    let used = 0;
    for (const [k, v] of this.values) if (k !== key) used += k.length + v.length;
    if (used + key.length + value.length > this.budget) {
      const error = new Error("quota exceeded");
      error.name = "QuotaExceededError";
      throw error;
    }
    super.setItem(key, value);
  }
}

const gameState = (): GameState => ({ convention: "Сочи", poolTarget: 20, players: ["A", "B", "C"], pool: [0, 0, 0], mountain: [0, 0, 0], whists: [[0, 0, 0], [0, 0, 0], [0, 0, 0]], history: [], scoreLog: null, gameId: "abcdefghijklmnop" });

describe("LocalGameRepository", () => {
  it("migrates a legacy autosave without deleting it", async () => {
    const storage = new MemoryStorage();
    storage.setItem("game", JSON.stringify({ started: true, state: gameState() }));
    const loaded = await new LocalGameRepository(storage).load("game", "abcdefghijklmnop");
    expect(loaded?.migratedFromV1).toBe(true);
    expect(loaded?.envelope.revision).toBe(0);
    expect(storage.getItem("game")).not.toBeNull();
  });

  it("keeps bounded revisions separately from the current save", async () => {
    const storage = new MemoryStorage();
    const repository = new LocalGameRepository(storage, 2);
    const state = gameState();
    const snapshot: GameSnapshotEnvelope = { schemaVersion: GAME_SCHEMA_VERSION, gameId: "abcdefghijklmnop", revision: 0, state, stateHash: await hashValue(state), updatedAt: 0, lifecycleStatus: "active", completedAt: null };
    repository.save("game", await createLocalEnvelope(snapshot));
    snapshot.revision = 1; repository.save("game", await createLocalEnvelope(snapshot));
    snapshot.revision = 2; repository.save("game", await createLocalEnvelope(snapshot));
    snapshot.revision = 3; repository.save("game", await createLocalEnvelope(snapshot));
    expect(repository.backups("game")).toHaveLength(2);
    expect(JSON.parse(storage.getItem("game") || "{}").revision).toBe(3);
  });

  it("drops old backups so the newest game state survives a full quota", async () => {
    const storage = new QuotaStorage(Number.MAX_SAFE_INTEGER);
    const repository = new LocalGameRepository(storage, 50);
    const state = gameState();
    const snapshot: GameSnapshotEnvelope = { schemaVersion: GAME_SCHEMA_VERSION, gameId: "abcdefghijklmnop", revision: 0, state, stateHash: await hashValue(state), updatedAt: 0, lifecycleStatus: "active", completedAt: null };
    for (let revision = 0; revision <= 5; revision += 1) { snapshot.revision = revision; repository.save("game", await createLocalEnvelope(snapshot)); }
    expect(repository.backups("game").length).toBeGreaterThan(0);

    // Tighten storage so only the live game (plus a little) fits, then write a new revision.
    snapshot.revision = 6;
    const envelope = await createLocalEnvelope(snapshot);
    storage.budget = JSON.stringify(envelope).length + "game".length + 120;
    expect(() => repository.save("game", envelope)).not.toThrow();
    expect(JSON.parse(storage.getItem("game") || "{}").revision).toBe(6);
    expect(repository.backups("game").length).toBeLessThan(6);
  });

  it("throws when even the newest state cannot fit so the caller can warn", async () => {
    const storage = new QuotaStorage(10);
    const repository = new LocalGameRepository(storage, 50);
    const state = gameState();
    const snapshot: GameSnapshotEnvelope = { schemaVersion: GAME_SCHEMA_VERSION, gameId: "abcdefghijklmnop", revision: 0, state, stateHash: await hashValue(state), updatedAt: 0, lifecycleStatus: "active", completedAt: null };
    const envelope = await createLocalEnvelope(snapshot);
    expect(() => repository.save("game", envelope)).toThrow(/quota/i);
    expect(storage.getItem("game")).toBeNull();
  });
});
