import type { User } from "firebase/auth";
import {
  collection,
  deleteDoc,
  doc,
  getDocs,
  getDoc,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  type Firestore,
} from "firebase/firestore";
import type { FirebaseOptions } from "firebase/app";
import { configuredFirestore } from "../firebase/firebase-runtime.ts";

export interface UserGameSummary {
  gameId: string;
  gameTitle?: string;
  convention: string;
  players: string[];
  poolTarget: number;
  revision: number;
  updatedAt: number;
  lifecycleStatus?: "active" | "completed";
  completedAt?: number | null;
  participantId?: string;
  seatId?: string;
}

export interface AccountProfile { firstName: string; lastName: string; }
export interface CompletedGameResult { gameId: string; conventionStatsId: string; net: number; won: boolean; lost: boolean; positive: boolean; negative: boolean; zero: boolean; finishedEarly: boolean; completedAt: number; }

export interface UserGameItem extends UserGameSummary {
  lastOpenedAt: number;
  hiddenAt: number;
}

export interface UserPreferences {
  appearanceMode: "light" | "dark";
  themeColor: string;
  buttonTextColor: string;
  sidebarButtonColor: string;
  sidebarButtonTextColor: string;
  sidebarTextColor: string;
  sidebarColor: string;
  backgroundColor: string;
  tableColor: string;
  clothColor: string;
  fieldTextColor: string;
  clothOpacity: number;
  textBackdropColor: string;
  textBackdropOpacity: number;
  textBackdropShadow: boolean;
  lineColor: string;
}

export interface SavedConvention {
  id: string;
  name: string;
  config: Record<string, unknown>;
  updatedAt: number;
}

export class UserGameRepository {
  private readonly db: Firestore;

  constructor(options: { config: FirebaseOptions; emulator?: boolean }) {
    this.db = configuredFirestore(options);
  }

  async updateProfile(user: User): Promise<void> {
    await setDoc(doc(this.db, "users", user.uid), {
      uid: user.uid,
      email: user.email || null,
      displayName: user.displayName || null,
      photoURL: user.photoURL || null,
      emailVerified: user.emailVerified,
      updatedAt: serverTimestamp(),
    }, { merge: true });
  }

  async loadAccountProfile(user: User): Promise<AccountProfile> {
    const snapshot = await getDoc(doc(this.db, "users", user.uid));
    const value = snapshot.data() || {};
    const fallback = (user.displayName || user.email?.split("@")[0] || "").trim().split(/\s+/);
    return { firstName: String(value.firstName || fallback[0] || ""), lastName: String(value.lastName || fallback.slice(1).join(" ") || "") };
  }

  async saveAccountProfile(user: User, profile: AccountProfile): Promise<void> {
    await setDoc(doc(this.db, "users", user.uid), { firstName: profile.firstName.trim(), lastName: profile.lastName.trim(), updatedAt: serverTimestamp() }, { merge: true });
  }

  async saveCompletedResult(user: User, result: CompletedGameResult): Promise<void> {
    await setDoc(doc(this.db, "users", user.uid, "results", result.gameId), result);
  }

  async listCompletedResults(user: User): Promise<CompletedGameResult[]> {
    const snapshot = await getDocs(collection(this.db, "users", user.uid, "results"));
    return snapshot.docs.map((entry) => entry.data() as CompletedGameResult);
  }

  async rememberGame(user: User, game: UserGameSummary, options: { unhide?: boolean } = {}): Promise<void> {
    const value: Record<string, unknown> = {
      gameId: game.gameId,
      convention: game.convention,
      players: game.players.slice(0, 5),
      poolTarget: game.poolTarget,
      revision: Math.max(0, Math.trunc(game.revision || 0)),
      gameUpdatedAt: Number(game.updatedAt || Date.now()),
      lastOpenedAt: serverTimestamp(),
      lifecycleStatus: game.lifecycleStatus === "completed" ? "completed" : "active",
      completedAt: game.lifecycleStatus === "completed" ? Number(game.completedAt || 0) || null : null,
    };
    if (game.gameTitle?.trim()) value.gameTitle = game.gameTitle.trim();
    if (game.participantId) value.participantId = game.participantId;
    if (game.seatId) value.seatId = game.seatId;
    if (options.unhide) value.hiddenAt = null;
    await setDoc(doc(this.db, "users", user.uid, "games", game.gameId), value, { merge: true });
  }

  async listGames(user: User): Promise<UserGameItem[]> {
    const snapshot = await getDocs(query(collection(this.db, "users", user.uid, "games"), orderBy("lastOpenedAt", "desc")));
    return snapshot.docs.map((entry) => {
      const value = entry.data();
      return {
        gameId: String(value.gameId || entry.id),
        gameTitle: typeof value.gameTitle === "string" && value.gameTitle.trim() ? value.gameTitle.trim() : undefined,
        convention: String(value.convention || "Преферанс"),
        players: Array.isArray(value.players) ? value.players.map(String) : [],
        poolTarget: Number(value.poolTarget || 0),
        revision: Number(value.revision || 0),
        updatedAt: Number(value.gameUpdatedAt || 0),
        lastOpenedAt: timestampMillis(value.lastOpenedAt),
        lifecycleStatus: value.lifecycleStatus === "completed" ? "completed" as const : "active" as const,
        completedAt: Number(value.completedAt || 0) || null,
        hiddenAt: timestampMillis(value.hiddenAt),
      };
    }).filter((game) => !game.hiddenAt);
  }

  async hideGame(user: User, gameId: string): Promise<void> {
    await setDoc(doc(this.db, "users", user.uid, "games", gameId), { hiddenAt: serverTimestamp() }, { merge: true });
  }

  async unhideGame(user: User, gameId: string): Promise<void> {
    await setDoc(doc(this.db, "users", user.uid, "games", gameId), { hiddenAt: null, lastOpenedAt: serverTimestamp() }, { merge: true });
  }

  async loadPreferences(user: User): Promise<UserPreferences | null> {
    const snapshot = await getDocs(collection(this.db, "users", user.uid, "preferences"));
    const entry = snapshot.docs.find((item) => item.id === "interface");
    return entry ? entry.data() as UserPreferences : null;
  }

  async savePreferences(user: User, preferences: UserPreferences): Promise<void> {
    await setDoc(doc(this.db, "users", user.uid, "preferences", "interface"), {
      ...preferences,
      updatedAt: serverTimestamp(),
    });
  }

  async listConventions(user: User): Promise<SavedConvention[]> {
    const snapshot = await getDocs(collection(this.db, "users", user.uid, "conventions"));
    return snapshot.docs.map((entry) => {
      const value = entry.data();
      return {
        id: entry.id,
        name: String(value.name || "Своя конвенция"),
        config: value.config && typeof value.config === "object" ? value.config as Record<string, unknown> : {},
        updatedAt: timestampMillis(value.updatedAt),
      };
    }).sort((left, right) => left.name.localeCompare(right.name, "ru"));
  }

  async saveConvention(user: User, convention: SavedConvention): Promise<void> {
    await setDoc(doc(this.db, "users", user.uid, "conventions", convention.id), {
      id: convention.id,
      name: convention.name,
      config: convention.config,
      updatedAt: serverTimestamp(),
    });
  }

  async forgetGame(user: User, gameId: string): Promise<void> {
    await deleteDoc(doc(this.db, "users", user.uid, "games", gameId));
  }

  async deleteUserIndex(user: User): Promise<void> {
    const games = await getDocs(collection(this.db, "users", user.uid, "games"));
    const preferences = await getDocs(collection(this.db, "users", user.uid, "preferences"));
    const conventions = await getDocs(collection(this.db, "users", user.uid, "conventions"));
    const results = await getDocs(collection(this.db, "users", user.uid, "results"));
    await Promise.all([...games.docs, ...preferences.docs, ...conventions.docs, ...results.docs].map((entry) => deleteDoc(entry.ref)));
    await deleteDoc(doc(this.db, "users", user.uid));
  }
}

function timestampMillis(value: unknown): number {
  if (value && typeof value === "object" && "toMillis" in value && typeof value.toMillis === "function") {
    return Number(value.toMillis());
  }
  return Number(value || 0);
}
