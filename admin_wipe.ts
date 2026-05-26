import { initializeApp, getApps } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';

async function main() {
  console.log('Initializing Firebase Admin SDK...');
  
  const app = initializeApp({
    projectId: 'gen-lang-client-0502159130'
  });
  
  // Connect to the specific database ID
  const db = getFirestore(app, 'ai-studio-c2b228a4-a0c6-4b53-9286-86f3da79fd2d');

  console.log('Successfully connected to Firestore database via Admin SDK!');

  async function deleteCollection(collectionRef: any) {
    const snapshot = await collectionRef.get();
    console.log(`Found ${snapshot.size} documents in collection: ${collectionRef.path}`);
    
    for (const doc of snapshot.docs) {
      // Recursively delete subcollections
      const subcollections = await doc.ref.listCollections();
      for (const subcol of subcollections) {
        await deleteCollection(subcol);
      }
      
      // Delete document
      console.log(`Deleting doc: ${doc.ref.path}`);
      await doc.ref.delete();
    }
  }

  // List all top-level collections
  console.log('Fetching top-level collections...');
  const collections = await db.listCollections();
  console.log(`Found ${collections.length} top-level collections.`);

  for (const col of collections) {
    console.log(`Starting recursive cleanup of collection: ${col.id}`);
    await deleteCollection(col);
  }

  console.log('\n=======================================');
  console.log('--- ALL FIRESTORE DATA WIPED SUCCESSFULLY ---');
  console.log('=======================================');
  process.exit(0);
}

main().catch(err => {
  console.error('CRITICAL: Error during admin wipe:', err);
  process.exit(1);
});
