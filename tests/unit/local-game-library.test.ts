import { describe, expect, it } from "vitest";
import { discoverLocalGameSummaries, parseLocalGameSummary } from "../../src/auth/local-game-library.ts";

class MemoryStorage {
  constructor(private readonly values: Record<string, string>) {}
  get length() { return Object.keys(this.values).length; }
  key(index: number) { return Object.keys(this.values)[index] || null; }
  getItem(key: string) { return this.values[key] || null; }
}

describe("local account game discovery", () => {
  it("reads versioned saves without changing their game state", () => {
    const raw = JSON.stringify({
      format: "preferans-local-v2",
      gameId: "abcdefghijklmnop",
      revision: 7,
      savedAt: 123,
      state: { gameId: "abcdefghijklmnop", convention: "Сочи", players: ["A", "B", "C"], poolTarget: 20 },
    });
    expect(parseLocalGameSummary(raw)).toEqual({
      gameId: "abcdefghijklmnop",
      convention: "Сочи",
      players: ["A", "B", "C"],
      poolTarget: 20,
      revision: 7,
      updatedAt: 123,
    });
  });

  it("deduplicates known saves and ignores unrelated storage", () => {
    const game = JSON.stringify({ state: { gameId: "abcdefghijklmnop", convention: "Питер", players: ["A", "B", "C"], poolTarget: 30 } });
    const storage = new MemoryStorage({
      "preferans.autosave.v1.shared.abcdefghijklmnop": game,
      "preferans.autosave.primary.v1": game,
      "another-app": game,
    });
    expect(discoverLocalGameSummaries(storage, {
      sharedPrefix: "preferans.autosave.v1.shared.",
      primaryKeys: ["preferans.autosave.primary.v1"],
    })).toHaveLength(1);
  });

  it("rejects malformed and short game identifiers", () => {
    expect(parseLocalGameSummary("not-json")).toBeNull();
    expect(parseLocalGameSummary(JSON.stringify({ state: { gameId: "short" } }))).toBeNull();
  });
});
