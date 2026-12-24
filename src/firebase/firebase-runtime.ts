import { getApps, initializeApp, type FirebaseApp, type FirebaseOptions } from "firebase/app";
import { connectAuthEmulator, getAuth, type Auth } from "firebase/auth";
import { connectFirestoreEmulator, getFirestore, type Firestore } from "firebase/firestore";

export interface FirebaseRuntimeOptions {
  config: FirebaseOptions;
  emulator?: boolean;
}

let authEmulatorConnected = false;
let firestoreEmulatorConnected = false;

export function configuredFirebaseApp(options: FirebaseRuntimeOptions): FirebaseApp {
  const appName = options.emulator ? "preferans-emulator" : "[DEFAULT]";
  const existing = getApps().find((app) => app.name === appName);
  return existing || (options.emulator
    ? initializeApp(options.config, appName)
    : initializeApp(options.config));
}

export function configuredAuth(options: FirebaseRuntimeOptions): Auth {
  const auth = getAuth(configuredFirebaseApp(options));
  if (options.emulator && !authEmulatorConnected) {
    connectAuthEmulator(auth, "http://127.0.0.1:9099", { disableWarnings: true });
    authEmulatorConnected = true;
  }
  return auth;
}

export function configuredFirestore(options: FirebaseRuntimeOptions): Firestore {
  const db = getFirestore(configuredFirebaseApp(options));
  if (options.emulator && !firestoreEmulatorConnected) {
    connectFirestoreEmulator(db, "127.0.0.1", 8080);
    firestoreEmulatorConnected = true;
  }
  return db;
}
