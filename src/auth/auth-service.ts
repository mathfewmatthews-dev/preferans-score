import type { FirebaseOptions } from "firebase/app";
import {
  EmailAuthProvider,
  GoogleAuthProvider,
  browserLocalPersistence,
  createUserWithEmailAndPassword,
  deleteUser,
  linkWithCredential,
  onAuthStateChanged,
  reload,
  sendEmailVerification,
  sendPasswordResetEmail,
  setPersistence,
  signInWithCredential,
  signInWithEmailAndPassword,
  signInWithPopup,
  signOut,
  type Auth,
  type User,
  type UserCredential,
  updateProfile,
} from "firebase/auth";
import { configuredAuth } from "../firebase/firebase-runtime.ts";

export interface SignInResult {
  user: User;
  previousAnonymousUid: string | null;
  linked: boolean;
  verificationSent?: boolean;
  verificationError?: string;
}

export class AuthService {
  private readonly auth: Auth;
  private readonly emulator: boolean;
  private unsubscribe: (() => void) | null = null;

  constructor(config: FirebaseOptions, options: { emulator?: boolean } = {}) {
    this.emulator = options.emulator === true;
    this.auth = configuredAuth({ config, emulator: options.emulator });
    this.auth.languageCode = "ru";
  }

  async start(onUser: (user: User | null) => void): Promise<User | null> {
    try {
      await setPersistence(this.auth, browserLocalPersistence);
    } catch (error) {
      throw withAuthStage("persistence", this.auth, error);
    }
    this.unsubscribe?.();
    return new Promise<User | null>((resolve, reject) => {
      let initialStateReceived = false;
      this.unsubscribe = onAuthStateChanged(this.auth, (user) => {
        onUser(user);
        if (!initialStateReceived) {
          initialStateReceived = true;
          resolve(user);
        }
      }, (error) => reject(withAuthStage("observer", this.auth, error)));
    });
  }

  stop(): void {
    this.unsubscribe?.();
    this.unsubscribe = null;
  }

  currentUser(): User | null {
    return this.auth.currentUser;
  }

  async signInWithGoogle(): Promise<SignInResult> {
    const previous = this.auth.currentUser;
    const previousAnonymousUid = previous?.isAnonymous ? previous.uid : null;
    if (this.emulator) {
      const credential = GoogleAuthProvider.credential(emulatorGoogleIdToken());
      const result = await signInWithCredential(this.auth, credential);
      return { user: result.user, previousAnonymousUid, linked: false };
    }
    const provider = new GoogleAuthProvider();
    provider.setCustomParameters({ prompt: "select_account" });
    const result = await signInWithPopup(this.auth, provider);
    return { user: result.user, previousAnonymousUid, linked: false };
  }

  async registerWithEmail(email: string, password: string): Promise<SignInResult> {
    const previous = this.auth.currentUser;
    const previousAnonymousUid = previous?.isAnonymous ? previous.uid : null;
    let result: UserCredential;
    if (previous?.isAnonymous) {
      result = await linkWithCredential(previous, EmailAuthProvider.credential(email, password));
    } else {
      result = await createUserWithEmailAndPassword(this.auth, email, password);
    }
    const emailLogin = email.split("@")[0]?.trim() || "Игрок";
    await updateProfile(result.user, { displayName: emailLogin });
    let verificationSent = false;
    let verificationError = "";
    try {
      await sendEmailVerification(result.user, verificationSettings());
      verificationSent = true;
    } catch (error) {
      verificationError = String((error as { message?: string })?.message || error || "Не удалось отправить письмо.");
    }
    return { user: result.user, previousAnonymousUid, linked: Boolean(previousAnonymousUid), verificationSent, verificationError };
  }

  async signInWithEmail(email: string, password: string): Promise<SignInResult> {
    const previous = this.auth.currentUser;
    const previousAnonymousUid = previous?.isAnonymous ? previous.uid : null;
    const result = await signInWithEmailAndPassword(this.auth, email, password);
    return { user: result.user, previousAnonymousUid, linked: false };
  }

  async resendVerification(): Promise<User> {
    const user = this.auth.currentUser;
    if (!user || user.isAnonymous) throw new Error("Пользователь не зарегистрирован.");
    await sendEmailVerification(user, verificationSettings());
    return user;
  }

  async refreshUser(): Promise<User> {
    const user = this.auth.currentUser;
    if (!user || user.isAnonymous) throw new Error("Пользователь не зарегистрирован.");
    await reload(user);
    const refreshed = this.auth.currentUser || user;
    await refreshed.getIdToken(true);
    return refreshed;
  }

  async resetPassword(email: string): Promise<void> {
    await sendPasswordResetEmail(this.auth, email, verificationSettings());
  }

  async signOutAccount(): Promise<void> {
    await signOut(this.auth);
  }

  async updateCurrentProfile(firstName: string, lastName: string): Promise<User> {
    const user = this.auth.currentUser;
    if (!user || user.isAnonymous) throw new Error("Пользователь не зарегистрирован.");
    await updateProfile(user, { displayName: [firstName.trim(), lastName.trim()].filter(Boolean).join(" ") });
    await reload(user);
    return this.auth.currentUser || user;
  }

  async deleteCurrentAccount(): Promise<void> {
    const user = this.auth.currentUser;
    if (!user || user.isAnonymous) return;
    await deleteUser(user);
  }
}

function emulatorGoogleIdToken(): string {
  const encode = (value: object) => btoa(String.fromCharCode(...new TextEncoder().encode(JSON.stringify(value))))
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/g, "");
  const now = Math.floor(Date.now() / 1000);
  const header = encode({ alg: "none", typ: "JWT" });
  const payload = encode({
    iss: "https://accounts.google.com",
    aud: "preferans-score",
    sub: "preferans-local-google-user",
    email: "local-google@preferans.test",
    email_verified: true,
    name: "Локальный игрок",
    iat: now,
    exp: now + 3600,
  });
  return `${header}.${payload}.`;
}

export function isDurableAccount(user: User | null | undefined): user is User {
  if (!user || user.isAnonymous) return false;
  return user.emailVerified || user.providerData.some((provider) => provider.providerId === GoogleAuthProvider.PROVIDER_ID);
}

function verificationSettings() {
  const url = new URL("./", window.location.href);
  url.search = "";
  url.hash = "";
  return { url: url.href, handleCodeInApp: false };
}

function withAuthStage(stage: string, auth: Auth, error: unknown): Error {
  const message = String((error as { message?: string })?.message || error || "неизвестная ошибка");
  const host = auth.emulatorConfig?.host || "production";
  return new Error(`${stage}@${host}: ${message}`, { cause: error });
}
