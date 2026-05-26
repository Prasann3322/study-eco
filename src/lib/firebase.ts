import { initializeApp } from 'firebase/app';
import { getAuth } from 'firebase/auth';
import { initializeFirestore, doc, getDocFromServer, enableNetwork, disableNetwork } from 'firebase/firestore';
import firebaseConfig from '../../firebase-applet-config.json';

const app = initializeApp(firebaseConfig);

export const db = initializeFirestore(app, {
  experimentalForceLongPolling: true,
}, firebaseConfig.firestoreDatabaseId);
export const auth = getAuth(app);

// Connectivity Monitoring
let isOfflineReported = false;
export async function forceReconnect() {
  try {
    await disableNetwork(db);
    await enableNetwork(db);
    console.log("Firestore: Forced network reconnection attempt.");
  } catch (e) {
    console.error("Firestore: Reconnection attempt failed.", e);
  }
}

// CRITICAL CONSTRAINT: Test connection to Firestore on boot
async function testConnection() {
  try {
    console.log("Testing Firestore connectivity...");
    // Try to get a non-existent document from a test collection
    await getDocFromServer(doc(db, 'test', 'connection'));
    console.log("Firestore connection test: Success (reached server)");
  } catch (error: any) {
    const errorMsg = error?.message || String(error);
    const errorCode = error?.code;
    if (errorMsg.includes('the client is offline') || errorCode === 'unavailable' || errorMsg.includes('Could not reach Cloud Firestore') || errorMsg.includes('failed to connect')) {
      if (!isOfflineReported) {
        console.warn("Firestore connectivity warning: Client is operating in offline/cached mode. Long-polling reconnection attempts are ongoing.");
        isOfflineReported = true;
        setTimeout(() => { isOfflineReported = false; testConnection(); }, 15000);
      }
    } else if (errorCode === 'permission-denied') {
      console.log("Firestore connection test: Success (reached server, permission denied as expected)");
    } else {
      console.warn("Firestore connection test encountered an unexpected message:", error);
    }
  }
}

testConnection();

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  }
}

export function handleFirebaseError(error: any, operationType: OperationType, path: string | null) {
  const isStorage = error?.code?.startsWith('storage/');
  const errInfo: any = {
    error: error instanceof Error ? error.message : String(error),
    code: error?.code,
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo: auth.currentUser?.providerData?.map(provider => ({
        providerId: provider.providerId,
        email: provider.email,
      })) || []
    },
    operationType,
    path,
    service: isStorage ? 'storage' : 'firestore'
  }
  console.error(`${isStorage ? 'Storage' : 'Firestore'} Error: `, JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

// Keep handleFirestoreError for backward compatibility but map it to the new one
export const handleFirestoreError = handleFirebaseError;

export default app;
