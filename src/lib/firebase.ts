import { initializeApp } from 'firebase/app';
import {
  browserLocalPersistence,
  getAuth,
  GoogleAuthProvider,
  setPersistence,
  signInAnonymously,
} from 'firebase/auth';
import {
  doc,
  getDocFromServer,
  getFirestore,
  initializeFirestore,
  persistentLocalCache,
  persistentMultipleTabManager,
  waitForPendingWrites,
  type Firestore,
} from 'firebase/firestore';
import firebaseConfig from '../../firebase-applet-config.json';
import { type FirestoreErrorInfo, OperationType } from '@/src/types';

const app = initializeApp(firebaseConfig);

function createOfflineReadyFirestore(): Firestore {
  try {
    return initializeFirestore(
      app,
      {
        localCache: persistentLocalCache({
          tabManager: persistentMultipleTabManager(),
        }),
      },
      firebaseConfig.firestoreDatabaseId,
    );
  } catch {
    // Fallback for environments where multi-tab IndexedDB persistence is restricted
    return getFirestore(app, firebaseConfig.firestoreDatabaseId);
  }
}

// CRITICAL: Pass explicit firestoreDatabaseId for Enterprise Edition database
export const db = createOfflineReadyFirestore();
export const auth = getAuth(app);
setPersistence(auth, browserLocalPersistence).catch(() => {});

export const googleProvider = new GoogleAuthProvider();
googleProvider.setCustomParameters({ prompt: 'select_account' });

export async function ensurePartnerCloudSession(): Promise<{
  connected: boolean;
  providerBlocked: boolean;
}> {
  if (auth.currentUser) {
    return { connected: true, providerBlocked: false };
  }
  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    return { connected: false, providerBlocked: false };
  }
  try {
    await signInAnonymously(auth);
    return { connected: true, providerBlocked: false };
  } catch (err) {
    const code = (err as { code?: string })?.code || '';
    const providerBlocked =
      code === 'auth/operation-not-allowed' ||
      code === 'auth/admin-restricted-operation';
    return { connected: false, providerBlocked };
  }
}

export async function flushPendingOfflineWrites(): Promise<void> {
  if (typeof navigator !== 'undefined' && !navigator.onLine) return;
  try {
    await waitForPendingWrites(db);
  } catch {
    // Ignore transient network errors; Firestore retries automatically
  }
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null,
): never {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo:
        auth.currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

export async function testConnection(): Promise<boolean> {
  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    return false;
  }
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
    return true;
  } catch (error) {
    if (error instanceof Error && error.message.toLowerCase().includes('the client is offline')) {
      return false;
    }
    // Permission denied confirms Firestore is reachable and rules are active
    return true;
  }
}

export const FIREBASE_PROJECT_ID = firebaseConfig.projectId;
export const FIREBASE_AUTH_SETTINGS_URL = `https://console.firebase.google.com/project/${firebaseConfig.projectId}/authentication/settings`;

export function isUnauthorizedDomainError(error: unknown): boolean {
  if (!error) return false;
  const code = (error as { code?: string })?.code || '';
  const msg = error instanceof Error ? error.message : String(error);
  return code === 'auth/unauthorized-domain' || msg.includes('auth/unauthorized-domain');
}

export function extractFriendlyErrorMessage(error: unknown, fallback: string): string {
  if (!(error instanceof Error)) return fallback;
  const code = (error as { code?: string })?.code || '';
  if (code === 'auth/unauthorized-domain' || error.message.includes('auth/unauthorized-domain')) {
    return 'auth/unauthorized-domain';
  }
  if (code === 'auth/popup-blocked' || error.message.includes('auth/popup-blocked')) {
    return 'Browser blocked the Google sign-in popup. Please allow popups for this site and try again.';
  }
  if (code === 'auth/network-request-failed' || error.message.includes('auth/network-request-failed')) {
    return 'Network error while connecting to Google Sign-In. Please check your internet connection and retry.';
  }
  try {
    const parsed = JSON.parse(error.message) as Partial<FirestoreErrorInfo>;
    if (parsed?.error) {
      if (parsed.error.includes('Quota exceeded')) {
        return `Firestore quota exceeded for today. Quota resets at midnight Pacific time. (${parsed.error})`;
      }
      if (parsed.error.toLowerCase().includes('permission')) {
        return 'Permission denied. Please verify you are signed in with an authorized account.';
      }
      return parsed.error;
    }
  } catch {
    // Plain error message
  }
  return error.message || fallback;
}
