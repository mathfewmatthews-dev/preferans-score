import type { FirebaseOptions } from "firebase/app";
import type { Auth } from "firebase/auth";
import {
  doc,
  getDoc,
  onSnapshot,
  runTransaction,
  serverTimestamp,
  type Firestore,
} from "firebase/firestore";
import { GAME_SCHEMA_VERSION, hashValue, type GameEvent, type GameSnapshotEnvelope } from "../domain/game-event.ts";
import type { GameState } from "../domain/game-state.ts";
import { assertValidGameState, cloneGameState } from "../domain/game-state.ts";
import type { CommitResult, RemoteGameRepository } from "../sync/sync-coordinator.ts";
import { configuredAuth, configuredFirestore } from "../firebase/firebase-runtime.ts";

export class RevisionConflictError extends Error {
  constructor(readonly expected: number, readonly actual: number) {
    super(`Конфликт ревизии: ожидалась ${expected}, в Firestore находится ${actual}.`);
    this.name = "RevisionConflictError";
  }
}

export interface FirestoreRepositoryOptions {
  config: FirebaseOptions;
  emulator?: boolean;
  normalizeLegacyState(value: unknown): GameState;
}

export class FirestoreGameRepository implements RemoteGameRepository {
  private readonly db: Firestore;
  private readonly auth: Auth;

  constructor(private readonly options: FirestoreRepositoryOptions) {
    this.db = configuredFirestore(options);
    this.auth = configuredAuth(options);
  }

  async load(gameId: string): Promise<GameSnapshotEnvelope | null> {
    const snapshot = await getDoc(doc(this.db, "games", gameId));
    if (!snapshot.exists()) return null;
    return this.parseSnapshot(gameId, snapshot.data());
  }

  watch(gameId: string, onValue: (snapshot: GameSnapshotEnvelope) => void, onError: (error: unknown) => void): () => void {
    return onSnapshot(doc(this.db, "games", gameId), (snapshot) => {
      if (!snapshot.exists()) return;
      void this.parseSnapshot(gameId, snapshot.data()).then(onValue).catch(onError);
    }, onError);
  }

  async commit(event: GameEvent, state: GameState): Promise<CommitResult> {
    assertValidGameState(state);
    const actorUid = this.auth.currentUser?.uid;
    if (!actorUid) throw new Error("Firebase Auth ещё не подготовлен для синхронизации.");
    const gameRef = doc(this.db, "games", event.gameId);
    const eventRef = doc(this.db, "games", event.gameId, "events", event.eventId);
    const backupRef = doc(this.db, "games", event.gameId, "backups", "legacy-v1");
    return runTransaction(this.db, async (transaction) => {
      const [gameSnapshot, existingEvent] = await Promise.all([transaction.get(gameRef), transaction.get(eventRef)]);
      const data = gameSnapshot.exists() ? gameSnapshot.data() : null;
      const storedSchemaVersion = Number(data?.schemaVersion || 0);
      const actualRevision = storedSchemaVersion >= 2 ? Number(data?.revision || 0) : 0;
      if (data?.lifecycleStatus === "completed") throw new Error("Завершённая партия доступна только для просмотра.");
      if (existingEvent.exists()) {
        const current = data ? await this.parseSnapshot(event.gameId, data) : null;
        if (!current) throw new Error("Повтор события найден без снимка партии.");
        return { snapshot: current, duplicate: true };
      }
      if (actualRevision !== event.baseRevision) throw new RevisionConflictError(event.baseRevision, actualRevision);
      if (data && storedSchemaVersion < 2) {
        transaction.set(backupRef, { schemaVersion: 1, sourceJson: JSON.stringify(data), migratedAt: serverTimestamp() });
      }
      const stateHash = await hashValue(state);
      transaction.set(eventRef, {
        schemaVersion: GAME_SCHEMA_VERSION,
        eventId: event.eventId,
        gameId: event.gameId,
        baseRevision: event.baseRevision,
        revision: event.revision,
        beforeHash: event.beforeHash,
        afterHash: event.afterHash,
        eventJson: JSON.stringify(event),
        actorUid,
        createdAt: serverTimestamp(),
      });
      transaction.set(gameRef, {
        schemaVersion: GAME_SCHEMA_VERSION,
        gameId: event.gameId,
        revision: event.revision,
        stateJson: JSON.stringify(state),
        stateHash,
        updatedAt: serverTimestamp(),
        clientUpdatedAt: event.clientCreatedAt,
        accessVersion: 1,
        accessMode: "link-edit",
        createdByUid: typeof data?.createdByUid === "string" ? data.createdByUid : actorUid,
        lifecycleStatus: state.lifecycleStatus === "completed" ? "completed" : "active",
        completedAt: state.lifecycleStatus === "completed" ? Number(state.completedAt || event.clientCreatedAt) : null,
      });
      return {
        duplicate: false,
        snapshot: {
          schemaVersion: GAME_SCHEMA_VERSION,
          gameId: event.gameId,
          revision: event.revision,
          state: cloneGameState(state),
          stateHash,
          updatedAt: event.clientCreatedAt,
          lifecycleStatus: state.lifecycleStatus === "completed" ? "completed" : "active",
          completedAt: state.lifecycleStatus === "completed" ? Number(state.completedAt || event.clientCreatedAt) : null,
        },
      };
    });
  }

  private async parseSnapshot(gameId: string, data: Record<string, unknown>): Promise<GameSnapshotEnvelope> {
    if (Number(data.schemaVersion || 0) >= 2 && typeof data.stateJson === "string") {
      const state = JSON.parse(data.stateJson) as GameState;
      state.lifecycleStatus = data.lifecycleStatus === "completed" || state.lifecycleStatus === "completed" ? "completed" : "active";
      state.completedAt = state.lifecycleStatus === "completed" ? Number(data.completedAt || state.completedAt || 0) || null : null;
      assertValidGameState(state);
      return {
        schemaVersion: GAME_SCHEMA_VERSION,
        gameId,
        revision: Number(data.revision || 0),
        state,
        stateHash: String(data.stateHash || await hashValue(state)),
        updatedAt: timestampMillis(data.updatedAt) || Number(data.clientUpdatedAt || Date.now()),
        lifecycleStatus: state.lifecycleStatus,
        completedAt: state.completedAt,
      };
    }
    let legacy: unknown = data.state;
    if (typeof data.stateJson === "string") legacy = JSON.parse(data.stateJson);
    const state = this.options.normalizeLegacyState(legacy);
    state.lifecycleStatus = state.lifecycleStatus === "completed" ? "completed" : "active";
    state.completedAt = state.lifecycleStatus === "completed" ? Number(state.completedAt || 0) || null : null;
    assertValidGameState(state);
    return {
      schemaVersion: GAME_SCHEMA_VERSION,
      gameId,
      revision: 0,
      state,
      stateHash: await hashValue(state),
      updatedAt: timestampMillis(data.updatedAt) || Number(data.clientUpdatedAt || 0),
      lifecycleStatus: state.lifecycleStatus,
      completedAt: state.completedAt,
    };
  }
}

function timestampMillis(value: unknown): number {
  if (value && typeof value === "object" && "toMillis" in value && typeof value.toMillis === "function") return Number(value.toMillis());
  return 0;
}
