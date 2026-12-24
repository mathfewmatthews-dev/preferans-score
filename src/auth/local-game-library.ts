import type { UserGameSummary } from "./user-game-repository.ts";

export interface BrowserStorageLike {
  readonly length: number;
  key(index: number): string | null;
  getItem(key: string): string | null;
}

export interface LocalGameDiscoveryOptions {
  sharedPrefix: string;
  primaryKeys: string[];
}

export function discoverLocalGameSummaries(storage: BrowserStorageLike, options: LocalGameDiscoveryOptions): UserGameSummary[] {
  const games = new Map<string, UserGameSummary>();
  for (let index = 0; index < storage.length; index += 1) {
    const key = storage.key(index);
    if (!key || (!key.startsWith(options.sharedPrefix) && !options.primaryKeys.includes(key))) continue;
    const summary = parseLocalGameSummary(storage.getItem(key));
    if (summary) games.set(summary.gameId, summary);
  }
  return [...games.values()];
}

export function parseLocalGameSummary(raw: string | null): UserGameSummary | null {
  try {
    const parsed = JSON.parse(raw || "null") as Record<string, unknown> | null;
    const savedState = parsed?.state as Record<string, unknown> | undefined;
    const gameId = normalizeGameId(parsed?.gameId || savedState?.gameId);
    if (!gameId || !savedState) return null;
    return {
      gameId,
      convention: String(savedState.convention || "Преферанс"),
      players: Array.isArray(savedState.players) ? savedState.players.map(String) : [],
      poolTarget: Number(savedState.poolTarget || 0),
      revision: Number(parsed?.revision || 0),
      updatedAt: Number(parsed?.savedAt || savedState.remoteUpdatedAt || 0),
    };
  } catch {
    return null;
  }
}

function normalizeGameId(value: unknown): string | null {
  const id = String(value || "").trim();
  return /^[A-Za-z0-9_-]{16,64}$/.test(id) ? id : null;
}
