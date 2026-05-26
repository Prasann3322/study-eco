import React, { createContext, useContext, useState, useEffect } from 'react';
import { onAuthStateChanged, User } from 'firebase/auth';
import { doc, getDoc, setDoc, serverTimestamp, onSnapshot } from 'firebase/firestore';
import { auth, db, handleFirebaseError, OperationType } from '../lib/firebase';
import { isAdminUser } from '../lib/admin';

interface AuthContextType {
  user: User | null;
  roomId: string | null;
  userRole: 'admin' | 'user' | null;
  adminRoomId: string | null;
  isAdmin: boolean;
  isSuperAdmin: boolean;
  isCurrentRoomAdmin: (roomId: string | null) => boolean;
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
  const [adminRoomId, setAdminRoomId] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [impersonatedUser, setImpersonatedUser] = useState<{ uid: string; displayName: string; email: string; photoURL: string } | null>(null);
  const isAdmin = isAdminUser(user?.email) || userRole === 'admin';
  const isSuperAdmin = isAdminUser(user?.email);

  const isCurrentRoomAdmin = (checkRoomId: string | null): boolean => {
    if (isSuperAdmin) return true;
    if (!checkRoomId) return false;
    return userRole === 'admin' && (adminRoomId === checkRoomId || (adminRoomId === null && roomId === checkRoomId));
  };

  useEffect(() => {
    let unsubscribeProfile: (() => void) | null = null;

    const unsubscribeAuth = onAuthStateChanged(auth, async (firebaseUser) => {
      if (unsubscribeProfile) {
        unsubscribeProfile();
        unsubscribeProfile = null;
      }

      setLoading(true);
      if (firebaseUser) {
        const userRef = doc(db, 'users', firebaseUser.uid);
        try {
          const userSnap = await getDoc(userRef);
          const isPrasannSoni = firebaseUser.email === 'prasannsatyasoni@gmail.com';
          let currentRoomId = isPrasannSoni ? 'neet3322' : 'global';
          let currentRole: 'admin' | 'user' = isPrasannSoni ? 'admin' : (isAdminUser(firebaseUser.email) ? 'admin' : 'user');
          let currentAdminRoomId: string | null = isPrasannSoni ? 'neet3322' : null;

          if (!userSnap.exists()) {
            const isRegistering = localStorage.getItem('isRegistering') === 'true';
            const isSuper = isAdminUser(firebaseUser.email);

            if (!isRegistering && !isSuper && !isPrasannSoni) {
              // This user's Firestore document is deleted. Log them out entirely.
              await auth.signOut();
              setUser(null);
              setRoomId(null);
              setUserRole(null);
              setAdminRoomId(null);
              setImpersonatedUser(null);
              setLoading(false);
              return;
            }

            // Ensure designated room exists
            const designatedRoomRef = doc(db, 'rooms', currentRoomId);
            const designatedRoomSnap = await getDoc(designatedRoomRef);
            if (!designatedRoomSnap.exists()) {
              await setDoc(designatedRoomRef, {
                id: currentRoomId,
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
              roomId: currentRoomId,
              role: currentRole,
              adminRoomId: currentAdminRoomId
            });
            localStorage.removeItem('isRegistering');
          } else {
            const userData = userSnap.data();
            currentRoomId = isPrasannSoni ? 'neet3322' : (userData.roomId || 'global');
            
            if (isPrasannSoni) {
              currentRole = 'admin';
              currentAdminRoomId = 'neet3322';
            } else {
              if (isAdminUser(firebaseUser.email)) {
                currentRole = 'admin';
              } else {
                currentRole = userData.role || 'user';
              }
              currentAdminRoomId = userData.adminRoomId || (currentRole === 'admin' ? currentRoomId : null);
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
              email: firebaseUser.email,
              displayName: firebaseUser.displayName || userData.displayName || firebaseUser.email?.split('@')[0] || 'Unknown User',
              photoURL: firebaseUser.photoURL || userData.photoURL || `https://api.dicebear.com/7.x/avataaars/svg?seed=${firebaseUser.uid}`,
              status: 'online', 
              lastSeen: serverTimestamp(),
              roomId: currentRoomId,
              role: currentRole,
              adminRoomId: currentAdminRoomId
            }, { merge: true });
          }

          setRoomId(currentRoomId);
          setUserRole(currentRole);
          setAdminRoomId(currentAdminRoomId);

          // Listen reactively to profile updates
          unsubscribeProfile = onSnapshot(userRef, (userDoc) => {
            if (userDoc.exists()) {
              const uData = userDoc.data();
              const isP = firebaseUser.email === 'prasannsatyasoni@gmail.com';
              const activeRoomId = isP ? 'neet3322' : (uData.roomId || 'global');
              const activeRole = isP ? 'admin' : (isAdminUser(firebaseUser.email) ? 'admin' : (uData.role || 'user'));
              const activeAdminRoomId = isP ? 'neet3322' : (uData.adminRoomId || (activeRole === 'admin' ? activeRoomId : null));

              setRoomId((prev) => {
                if (prev === activeRoomId) return prev;
                return activeRoomId;
              });
              
              setUserRole((prev) => {
                if (prev === activeRole) return prev;
                return activeRole;
              });

              setAdminRoomId((prev) => {
                if (prev === activeAdminRoomId) return prev;
                return activeAdminRoomId;
              });
            } else {
              // Profile doc got deleted (e.g. by Admin). Kick them out immediately!
              const isSuper = isAdminUser(firebaseUser.email);
              const isP = firebaseUser.email === 'prasannsatyasoni@gmail.com';
              if (!isSuper && !isP) {
                auth.signOut().catch(console.error);
              }
            }
          }, (error) => {
            handleFirebaseError(error, OperationType.GET, `users/${firebaseUser.uid}`);
          });

        } catch (error) {
          handleFirebaseError(error, OperationType.WRITE, `users/${firebaseUser.uid}`);
        }
        setUser(firebaseUser);
      } else {
        setUser(null);
        setRoomId(null);
        setUserRole(null);
        setAdminRoomId(null);
        setImpersonatedUser(null);
      }
      setLoading(false);
    });

    return () => {
      unsubscribeAuth();
      if (unsubscribeProfile) {
        unsubscribeProfile();
      }
    };
  }, []);

  const impersonate = (userData: { uid: string; displayName: string; email: string; photoURL: string } | null) => {
    if (!isAdmin && userData !== null) return;
    setImpersonatedUser(userData);
  };

  const setRoomIdPersistent = async (id: string | null) => {
    setRoomId(id);
    if (user && id) {
      try {
        await setDoc(doc(db, 'users', user.uid), { roomId: id }, { merge: true });
      } catch (err) {
        console.error("Error persisting room selection:", err);
      }
    }
  };

  return (
    <AuthContext.Provider value={{ user, roomId, userRole, adminRoomId, isAdmin, isSuperAdmin, isCurrentRoomAdmin, loading, impersonatedUser, impersonate, setRoomId: setRoomIdPersistent }}>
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
