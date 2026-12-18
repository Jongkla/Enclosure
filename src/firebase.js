import { initializeApp, getApps } from 'firebase/app';
import { getAnalytics, isSupported as isAnalyticsSupported } from 'firebase/analytics';
import {
  getDatabase,
  ref,
  onValue,
  query,
  limitToLast,
  set,
  update,
  push,
  serverTimestamp,
} from 'firebase/database';

const env = import.meta.env ?? {};

const firebaseConfig = {
  apiKey: env.VITE_FIREBASE_API_KEY || "AIzaSyAGFDRCDJ5bGZDYib-hDaYlqSPl639yppY",
  authDomain: env.VITE_FIREBASE_AUTH_DOMAIN || "enclosure-monitor.firebaseapp.com",
  databaseURL:
    env.VITE_FIREBASE_DATABASE_URL ||
    "https://enclosure-monitor-default-rtdb.asia-southeast1.firebasedatabase.app",
  projectId: env.VITE_FIREBASE_PROJECT_ID || "enclosure-monitor",
  storageBucket: env.VITE_FIREBASE_STORAGE_BUCKET || "enclosure-monitor.firebasestorage.app",
  messagingSenderId: env.VITE_FIREBASE_MESSAGING_SENDER_ID || "856771257511",
  appId: env.VITE_FIREBASE_APP_ID || "1:856771257511:web:2da0c00f6dc8aa5c116782",
  measurementId: env.VITE_FIREBASE_MEASUREMENT_ID || "G-RBF6G27P2V",
};

export const isFirebaseConfigured = Boolean(
  firebaseConfig.databaseURL && firebaseConfig.apiKey
);

/** @type {import('firebase/app').FirebaseApp | null} */
let app = null;

/** @type {import('firebase/database').Database | null} */
let database = null;

/** @type {import('firebase/analytics').Analytics | null} */
let analytics = null;

if (isFirebaseConfigured) {
  app = getApps().length ? getApps()[0] : initializeApp(firebaseConfig);
  database = getDatabase(app);

  if (typeof window !== 'undefined' && firebaseConfig.measurementId) {
    isAnalyticsSupported()
      .then((supported) => {
        if (supported && app) {
          analytics = getAnalytics(app);
        }
      })
      .catch(() => {
        // Ignore Analytics initialization failures in restricted/sandboxed browser contexts
      });
  }
}

export {
  app,
  analytics,
  database,
  firebaseConfig,
  ref,
  onValue,
  query,
  limitToLast,
  set,
  update,
  push,
  serverTimestamp,
};
