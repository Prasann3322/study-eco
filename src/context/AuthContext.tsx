import React, { createContext, useContext, useState, useEffect } from 'react';
import { onAuthStateChanged, User } from 'firebase/auth';
import { doc, getDoc, setDoc, serverTimestamp } from 'firebase/firestore';
import { auth, db, handleFirebaseError, OperationType } from '../lib/firebase';
import { isAdminUser } from '../lib/admin';

interface AuthContextType {
  user: User | null;
  roomId: string | null;
  userRole: 'admin' | 'user' | null;
  isAdmin: boolean;
  isSuperAdmin: boolean;
  loading: boolean;
  impersonatedUser: { uid: string; displayName: string; email: string; photoURL: string } | null;
  impersonate: (userData: { uid: string; displayName: string; email: string; photoURL: string } | null) => void;
  setRoomId: (id: string | null) => void;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [user, setUser] = useState<User | null>(null);
  const [roomId, setRoomId] = useState<string | null>(null);
  const [userRole, setUserRole] = useState<'admin' | 'user' | null>(null);
  const [loading, setLoading] = useState(true);
  const [impersonatedUser, setImpersonatedUser] = useState<{ uid: string; displayName: string; email: string; photoURL: string } | null>(null);
  const isAdmin = isAdminUser(user?.email) || userRole === 'admin';
  const isSuperAdmin = user?.email === 'prasannmac@gmail.com';

  useEffect(() => {
    const unsubscribeAuth = onAuthStateChanged(auth, async (firebaseUser) => {
      setLoading(true);
      if (firebaseUser) {
        const userRef = doc(db, 'users', firebaseUser.uid);
        try {
          const userSnap = await getDoc(userRef);
          let currentRoomId = 'global';
          let currentRole: 'admin' | 'user' = isAdminUser(firebaseUser.email) ? 'admin' : 'user';

          if (!userSnap.exists()) {
            // Check if global room exists, if not create it
            const globalRoomRef = doc(db, 'rooms', 'global');
            const globalRoomSnap = await getDoc(globalRoomRef);
            if (!globalRoomSnap.exists()) {
              await setDoc(globalRoomRef, {
                id: 'global',
                ownerId: firebaseUser.uid,
                createdAt: serverTimestamp()
              });
            }

            await setDoc(userRef, {
              uid: firebaseUser.uid,
              displayName: firebaseUser.displayName || firebaseUser.email?.split('@')[0] || 'Unknown User',
              email: firebaseUser.email,
              photoURL: firebaseUser.photoURL || `https://api.dicebear.com/7.x/avataaars/svg?seed=${firebaseUser.uid}`,
              status: 'online',
              lastSeen: serverTimestamp(),
              roomId: 'global',
              role: currentRole
            });
          } else {
            const userData = userSnap.data();
            currentRoomId = userData.roomId || 'global';
            if (isAdminUser(firebaseUser.email)) {
              currentRole = 'admin';
            } else {
              currentRole = userData.role || 'user';
            }

            // Ensure the room exists
            const roomRef = doc(db, 'rooms', currentRoomId);
            const roomSnap = await getDoc(roomRef);
            if (!roomSnap.exists()) {
              await setDoc(roomRef, {
                id: currentRoomId,
                ownerId: firebaseUser.uid,
                createdAt: serverTimestamp()
              });
            }

            await setDoc(userRef, { 
              status: 'online', 
              lastSeen: serverTimestamp(),
              roomId: currentRoomId,
              role: currentRole
            }, { merge: true });
          }

          setRoomId(currentRoomId);
          setUserRole(currentRole);
        } catch (error) {
          handleFirebaseError(error, OperationType.WRITE, `users/${firebaseUser.uid}`);
        }
        setUser(firebaseUser);
      } else {
        setUser(null);
        setRoomId(null);
        setUserRole(null);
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
    <AuthContext.Provider value={{ user, roomId, userRole, isAdmin, isSuperAdmin, loading, impersonatedUser, impersonate, setRoomId }}>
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
