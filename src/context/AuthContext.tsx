import React, { createContext, useContext, useState, useEffect } from 'react';
import { onAuthStateChanged, User } from 'firebase/auth';
import { doc, getDoc, setDoc, serverTimestamp } from 'firebase/firestore';
import { auth, db, handleFirebaseError, OperationType } from '../lib/firebase';
import { isAdminUser } from '../lib/admin';

interface AuthContextType {
  user: User | null;
  isAdmin: boolean;
  loading: boolean;
  impersonatedUser: { uid: string; displayName: string; email: string; photoURL: string } | null;
  impersonate: (userData: { uid: string; displayName: string; email: string; photoURL: string } | null) => void;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(true);
  const [impersonatedUser, setImpersonatedUser] = useState<{ uid: string; displayName: string; email: string; photoURL: string } | null>(null);
  const isAdmin = isAdminUser(user?.email);

  useEffect(() => {
    const unsubscribeAuth = onAuthStateChanged(auth, async (firebaseUser) => {
      if (firebaseUser) {
        const userRef = doc(db, 'users', firebaseUser.uid);
        try {
          const userSnap = await getDoc(userRef);
          if (!userSnap.exists()) {
            await setDoc(userRef, {
              uid: firebaseUser.uid,
              displayName: firebaseUser.displayName || firebaseUser.email?.split('@')[0] || 'Unknown User',
              email: firebaseUser.email,
              photoURL: firebaseUser.photoURL || `https://api.dicebear.com/7.x/avataaars/svg?seed=${firebaseUser.uid}`,
              status: 'online',
              lastSeen: serverTimestamp()
            });
          } else {
            await setDoc(userRef, { 
              status: 'online', 
              lastSeen: serverTimestamp() 
            }, { merge: true });
          }
        } catch (error) {
          handleFirebaseError(error, OperationType.WRITE, `users/${firebaseUser.uid}`);
        }
        setUser(firebaseUser);
      } else {
        setUser(null);
        setImpersonatedUser(null);
      }
      setLoading(false);
    });

    return () => unsubscribeAuth();
  }, []);

  const impersonate = (userData: { uid: string; displayName: string; email: string; photoURL: string } | null) => {
    if (!isAdmin && userData !== null) return;
    setImpersonatedUser(userData);
  };

  return (
    <AuthContext.Provider value={{ user, isAdmin, loading, impersonatedUser, impersonate }}>
      {children}
    </AuthContext.Provider>
  );
};

export const useAuth = () => {
  const context = useContext(AuthContext);
  if (context === undefined) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return context;
};
