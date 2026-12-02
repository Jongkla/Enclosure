import { initializeApp, getApps } from 'firebase/app';
import {
  getDatabase,
  ref,
  onValue,
  query,
  limitToLast,
  set,
  update,
} from 'firebase/database';

const firebaseConfig = {
  apiKey: "AIzaSyAGFDRCDJ5bGZDYib-hDaYlqSPl639yppY",
  authDomain: "enclosure-monitor.firebaseapp.com",
  databaseURL: "https://enclosure-monitor-default-rtdb.asia-southeast1.firebasedatabase.app",
  projectId: "enclosure-monitor",
  storageBucket: "enclosure-monitor.firebasestorage.app",
  messagingSenderId: "856771257511",
  appId: "1:856771257511:web:2da0c00f6dc8aa5c116782",
  measurementId: "G-RBF6G27P2V"
};

export const isFirebaseConfigured = Boolean(
  firebaseConfig.databaseURL && firebaseConfig.apiKey
);

/** @type {import('firebase/app').FirebaseApp | null} */
let app = null;

/** @type {import('firebase/database').Database | null} */
let database = null;

if (isFirebaseConfigured) {
  app = getApps().length ? getApps()[0] : initializeApp(firebaseConfig);
  database = getDatabase(app);
}

export {
  app,
  database,
  firebaseConfig,
  ref,
  onValue,
  query,
  limitToLast,
  set,
  update,
};
