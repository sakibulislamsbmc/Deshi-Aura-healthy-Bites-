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

export interface PartnerCloudSessionResult {
  connected: boolean;
  providerBlocked: boolean;
  errorCode: string;
  errorMessage: string;
}

export async function ensurePartnerCloudSession(): Promise<PartnerCloudSessionResult> {
  if (auth.currentUser) {
    return { connected: true, providerBlocked: false, errorCode: '', errorMessage: '' };
  }
  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    return {
      connected: false,
      providerBlocked: false,
      errorCode: 'offline',
      errorMessage: 'Device is offline. Please connect to the internet to sign in to the central database.',
    };
  }
  try {
    await signInAnonymously(auth);
    return { connected: true, providerBlocked: false, errorCode: '', errorMessage: '' };
  } catch (err) {
    const code = (err as { code?: string })?.code || 'auth/unknown';
    const message = err instanceof Error ? err.message : String(err);
    const providerBlocked =
      code === 'auth/operation-not-allowed' ||
      code === 'auth/admin-restricted-operation';
    return {
      connected: false,
      providerBlocked,
      errorCode: code,
      errorMessage: message,
    };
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
export const FIREBASE_AUTH_PROVIDERS_URL = `https://console.firebase.google.com/project/${firebaseConfig.projectId}/authentication/providers`;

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
  if (
    code === 'auth/operation-not-allowed' ||
    code === 'auth/admin-restricted-operation' ||
    error.message.includes('CLOUD_AUTH_PROVIDER_DISABLED')
  ) {
    return 'Central database sync requires Anonymous Sign-In to be enabled in Firebase Console (Authentication → Sign-in method → Anonymous → Enable). Entry was NOT saved.';
  }
  if (error.message.includes('CLOUD_SESSION_REQUIRED')) {
    return 'Not connected to the central database. Please check your internet connection or ask the Super Admin to enable Anonymous Sign-In in Firebase Console. Entry was NOT saved.';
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
        return 'Permission denied by central database rules. Entry was NOT saved. Please verify connection and rules.';
      }
      return parsed.error;
    }
  } catch {
    // Plain error message
  }
  return error.message || fallback;
}
