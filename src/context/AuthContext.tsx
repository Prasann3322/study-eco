import React, { createContext, useContext, useState, useEffect, useRef } from 'react';
import { onAuthStateChanged, updateProfile, User } from 'firebase/auth';
import { doc, getDoc, setDoc, serverTimestamp, onSnapshot } from 'firebase/firestore';
import { auth, db, handleFirebaseError, OperationType } from '../lib/firebase';
import { isAdminUser } from '../lib/admin';
import { signOutStudyEco } from '../lib/sign-out';
import {
  getPendingAuthIntent,
  clearPendingAuthIntent,
  sanitizeRoomId,
  setGoogleRoomPromptRequired,
} from '../lib/auth-intent';
import { createNewUserRoomNotification } from '../lib/admin-notifications';

export type GoogleSetupStep = 'role_and_room' | 'room_only' | null;
export type GoogleSetupReason = 'no-account' | 'signup' | null;

interface GoogleOnboardingParams {
  role: 'admin' | 'user';
  roomId: string;
  displayName: string;
}

interface GoogleOnboardingResult {
  ok: boolean;
  error?: string;
  suggestions?: string[];
}

interface AuthContextType {
  user: User | null;
  roomId: string | null;
  userRole: 'admin' | 'user' | null;
  adminRoomId: string | null;
  isAdmin: boolean;
  isSuperAdmin: boolean;
  isCurrentRoomAdmin: (roomId: string | null) => boolean;
  loading: boolean;
  needsGoogleSetup: GoogleSetupStep;
  googleSetupReason: GoogleSetupReason;
  googleSetupRole: 'admin' | 'user' | null;
  googleSetupDisplayName: string | null;
  completeGoogleOnboarding: (params: GoogleOnboardingParams) => Promise<GoogleOnboardingResult>;
  completeGoogleRoomEntry: (roomId: string) => Promise<GoogleOnboardingResult>;
  impersonatedUser: { uid: string; displayName: string; email: string; photoURL: string } | null;
  impersonate: (userData: { uid: string; displayName: string; email: string; photoURL: string } | null) => void;
  setRoomId: (id: string | null) => void;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

const buildRoomSuggestions = (baseRoomId: string, displayName: string): string[] => {
  const namePart = displayName.trim().toLowerCase().replace(/[^a-z0-9]/g, '');
  const sug1 = namePart ? `${baseRoomId}-by-${namePart}` : `${baseRoomId}-${Math.floor(100 + Math.random() * 900)}`;
  const sug2 = namePart ? `${namePart}-${baseRoomId}` : `${baseRoomId}-studio`;
  const sug3 = namePart ? `${namePart}-room` : `${baseRoomId}-room-${Math.floor(10 + Math.random() * 90)}`;
  return [sug1, sug2, sug3];
};

const isGoogleAccount = (firebaseUser: User): boolean =>
  firebaseUser.providerData?.some((p) => p.providerId === 'google.com') ?? false;

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [user, setUser] = useState<User | null>(null);
  const [roomId, setRoomId] = useState<string | null>(null);
  const [userRole, setUserRole] = useState<'admin' | 'user' | null>(null);
  const [adminRoomId, setAdminRoomId] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [needsGoogleSetup, setNeedsGoogleSetup] = useState<GoogleSetupStep>(null);
  const [googleSetupReason, setGoogleSetupReason] = useState<GoogleSetupReason>(null);
  const [googleSetupRole, setGoogleSetupRole] = useState<'admin' | 'user' | null>(null);
  const [googleSetupDisplayName, setGoogleSetupDisplayName] = useState<string | null>(null);
  const [impersonatedUser, setImpersonatedUser] = useState<{ uid: string; displayName: string; email: string; photoURL: string } | null>(null);
  const unsubscribeProfileRef = useRef<(() => void) | null>(null);

  const isAdmin = isAdminUser(user?.email) || userRole === 'admin';
  const isSuperAdmin = isAdminUser(user?.email);

  const isCurrentRoomAdmin = (checkRoomId: string | null): boolean => {
    if (isSuperAdmin) return true;
    if (!checkRoomId) return false;
    return userRole === 'admin' && (adminRoomId === checkRoomId || (adminRoomId === null && roomId === checkRoomId));
  };

  const attachProfileListener = (firebaseUser: User) => {
    if (unsubscribeProfileRef.current) {
      unsubscribeProfileRef.current();
      unsubscribeProfileRef.current = null;
    }

    const userRef = doc(db, 'users', firebaseUser.uid);
    unsubscribeProfileRef.current = onSnapshot(userRef, (userDoc) => {
      if (userDoc.exists()) {
        const uData = userDoc.data();
        const isP = (firebaseUser.email || '').toLowerCase() === 'prasannsatyasoni@gmail.com';
        const activeRoomId = uData.roomId ? sanitizeRoomId(uData.roomId) : null;
        const activeRole = isP || isAdminUser(firebaseUser.email) ? 'admin' : (uData.role || null);
        const activeAdminRoomId = uData.adminRoomId !== undefined
          ? uData.adminRoomId
          : (activeRole === 'admin' && activeRoomId ? activeRoomId : null);

        if (activeRoomId) {
          setRoomId((prev) => (prev === activeRoomId ? prev : activeRoomId));
        }

        if (activeRole) {
          setUserRole((prev) => (prev === activeRole ? prev : activeRole));
        }

        if (activeRoomId || uData.adminRoomId !== undefined) {
          setAdminRoomId((prev) => (prev === activeAdminRoomId ? prev : activeAdminRoomId));
        }
      } else {
        const isSuperCheck = isAdminUser(firebaseUser.email);
        const isP = (firebaseUser.email || '').toLowerCase() === 'prasannsatyasoni@gmail.com';
        if (!isSuperCheck && !isP) {
          signOutStudyEco().catch(console.error);
        }
      }
    }, (error) => {
      console.warn('[AuthContext] Profile snapshot warning:', error);
    });
  };

  useEffect(() => {
    const unsubscribeAuth = onAuthStateChanged(auth, async (firebaseUser) => {
      if (unsubscribeProfileRef.current) {
        unsubscribeProfileRef.current();
        unsubscribeProfileRef.current = null;
      }

      setLoading(true);
      if (firebaseUser) {
        const userRef = doc(db, 'users', firebaseUser.uid);
        try {
          const pending = getPendingAuthIntent();
          const userSnap = await getDoc(userRef);
          const userEmail = (firebaseUser.email || '').toLowerCase();
          const isSuper = isAdminUser(firebaseUser.email);
          const isPrasannSoni = userEmail === 'prasannsatyasoni@gmail.com';
          const intendedRoomId = pending?.roomId ? sanitizeRoomId(pending.roomId) : '';
          const isGoogleFlow =
            pending?.mode === 'google-login' ||
            pending?.mode === 'google-signup' ||
            isGoogleAccount(firebaseUser);

          let currentRoomId: string;
          let currentRole: 'admin' | 'user';
          let currentAdminRoomId: string | null;

          if (!userSnap.exists() || !userSnap.data()?.roomId) {
            // New Google user (or mid-onboarding refresh): hold on the role + room setup screen
            if (isGoogleFlow && pending?.mode !== 'signup' && !intendedRoomId) {
              const reason: GoogleSetupReason =
                pending?.mode === 'google-login' ? 'no-account' : 'signup';
              const preselectedRole: 'admin' | 'user' | null =
                isSuper || isPrasannSoni ? 'admin' : (pending?.role || null);
              const preselectedName = pending?.displayName || null;

              clearPendingAuthIntent();
              setGoogleRoomPromptRequired(false);
              setUser(firebaseUser);
              setRoomId(null);
              setUserRole(isSuper || isPrasannSoni ? 'admin' : null);
              setAdminRoomId(null);
              setGoogleSetupReason(reason);
              setGoogleSetupRole(preselectedRole);
              setGoogleSetupDisplayName(preselectedName);
              setNeedsGoogleSetup('role_and_room');
              setLoading(false);
              return;
            }

            // New profile (or previously corrupted partial doc without roomId)
            const isRegistering = pending?.mode === 'signup';
            if (!isRegistering && !isSuper && !isPrasannSoni && !intendedRoomId) {
              // Deleted account attempting to resume session without signing up
              clearPendingAuthIntent();
              setGoogleRoomPromptRequired(false);
              await signOutStudyEco();
              setUser(null);
              setRoomId(null);
              setUserRole(null);
              setAdminRoomId(null);
              setGoogleSetupReason(null);
              setGoogleSetupRole(null);
              setGoogleSetupDisplayName(null);
              setNeedsGoogleSetup(null);
              setImpersonatedUser(null);
              setLoading(false);
              return;
            }

            currentRoomId = intendedRoomId || (isPrasannSoni ? 'neet3322' : 'global');
            if (isSuper || isPrasannSoni) {
              currentRole = 'admin';
            } else if (isRegistering && pending?.role === 'admin') {
              currentRole = 'admin';
            } else {
              currentRole = 'user';
            }
            currentAdminRoomId = currentRole === 'admin' ? currentRoomId : null;

            // Create room doc BEFORE user doc when creating a new room (satisfies firestore.rules ownership check)
            const designatedRoomRef = doc(db, 'rooms', currentRoomId);
            const designatedRoomSnap = await getDoc(designatedRoomRef);
            if (!designatedRoomSnap.exists()) {
              if (currentRole === 'admin' || isSuper || isPrasannSoni) {
                await setDoc(designatedRoomRef, {
                  id: currentRoomId,
                  ownerId: firebaseUser.uid,
                  createdAt: serverTimestamp()
                });
              } else {
                // Non-admin user tried to join a room that doesn't exist — never dump them into 'global'
                clearPendingAuthIntent();
                setGoogleRoomPromptRequired(false);
                await signOutStudyEco();
                setUser(null);
                setRoomId(null);
                setUserRole(null);
                setAdminRoomId(null);
                setNeedsGoogleSetup(null);
                setLoading(false);
                return;
              }
            }

            const existingData = userSnap.exists() ? userSnap.data() : {};
            const resolvedDisplayName =
              pending?.displayName ||
              existingData.displayName ||
              firebaseUser.displayName ||
              firebaseUser.email?.split('@')[0] ||
              'Student';
            const resolvedPhotoURL =
              existingData.photoURL ||
              firebaseUser.photoURL ||
              `https://api.dicebear.com/7.x/avataaars/svg?seed=${firebaseUser.uid}`;

            await setDoc(userRef, {
              ...existingData,
              uid: firebaseUser.uid,
              displayName: resolvedDisplayName,
              email: firebaseUser.email,
              photoURL: resolvedPhotoURL,
              status: 'online',
              lastSeen: serverTimestamp(),
              roomId: currentRoomId,
              role: currentRole,
              adminRoomId: currentAdminRoomId
            });

            if (currentRole === 'user' && designatedRoomSnap.exists()) {
              await createNewUserRoomNotification({
                roomId: currentRoomId,
                userId: firebaseUser.uid,
                displayName: resolvedDisplayName,
                email: firebaseUser.email,
                photoURL: resolvedPhotoURL,
                role: currentRole,
              });
            }

            clearPendingAuthIntent();
            setGoogleRoomPromptRequired(false);
            setNeedsGoogleSetup(null);
          } else {
            const userData = userSnap.data();

            // Strictly honor the explicitly entered room ID on login; otherwise keep existing roomId
            if (intendedRoomId) {
              currentRoomId = intendedRoomId;
            } else if (userData.roomId) {
              currentRoomId = userData.roomId;
            } else {
              currentRoomId = isPrasannSoni ? 'neet3322' : 'global';
            }

            // Preserve existing role — never let a login form default demote an admin
            if (isSuper || isPrasannSoni) {
              currentRole = 'admin';
            } else if (pending?.mode === 'signup' && pending?.role) {
              currentRole = pending.role;
            } else {
              currentRole = userData.role === 'admin' ? 'admin' : 'user';
            }

            // Validate room exists before persisting it
            const roomRef = doc(db, 'rooms', currentRoomId);
            const roomSnap = await getDoc(roomRef);
            if (!roomSnap.exists()) {
              if (currentRole === 'admin' || isSuper || isPrasannSoni) {
                await setDoc(roomRef, {
                  id: currentRoomId,
                  ownerId: firebaseUser.uid,
                  createdAt: serverTimestamp()
                });
                currentAdminRoomId = currentRoomId;
              } else {
                // Keep user's previously valid roomId rather than corrupting it with a bad room
                currentRoomId = userData.roomId || 'global';
                currentAdminRoomId = userData.adminRoomId || null;
              }
            } else {
              if (isPrasannSoni) {
                currentAdminRoomId = currentRoomId;
              } else if (currentRole === 'admin') {
                currentAdminRoomId = userData.adminRoomId || currentRoomId;
              } else {
                currentAdminRoomId = null;
              }
            }

            const isGoogleAuthAttempt =
              pending?.mode === 'google-login' || pending?.mode === 'google-signup';

            const updates: Record<string, any> = {
              email: firebaseUser.email,
              displayName: isGoogleAuthAttempt
                ? (userData.displayName ||
                   pending?.displayName ||
                   firebaseUser.displayName ||
                   firebaseUser.email?.split('@')[0] ||
                   'Student')
                : (pending?.displayName ||
                   userData.displayName ||
                   firebaseUser.displayName ||
                   firebaseUser.email?.split('@')[0] ||
                   'Student'),
              photoURL:
                userData.photoURL ||
                firebaseUser.photoURL ||
                `https://api.dicebear.com/7.x/avataaars/svg?seed=${firebaseUser.uid}`,
              status: 'online',
              lastSeen: serverTimestamp(),
              roomId: currentRoomId,
              role: currentRole,
              adminRoomId: currentAdminRoomId
            };

            await setDoc(userRef, updates, { merge: true });
            clearPendingAuthIntent();
            setGoogleRoomPromptRequired(false);
            setGoogleSetupReason(null);
            setGoogleSetupRole(null);
            setGoogleSetupDisplayName(null);
            setNeedsGoogleSetup(null);
          }

          setRoomId(currentRoomId);
          setUserRole(currentRole);
          setAdminRoomId(currentAdminRoomId);
          setUser(firebaseUser);
          attachProfileListener(firebaseUser);
        } catch (error) {
          clearPendingAuthIntent();
          handleFirebaseError(error, OperationType.WRITE, `users/${firebaseUser.uid}`);
        }
      } else {
        setGoogleRoomPromptRequired(false);
        setUser(null);
        setRoomId(null);
        setUserRole(null);
        setAdminRoomId(null);
        setGoogleSetupReason(null);
        setGoogleSetupRole(null);
        setGoogleSetupDisplayName(null);
        setNeedsGoogleSetup(null);
        setImpersonatedUser(null);
      }
      setLoading(false);
    });

    return () => {
      unsubscribeAuth();
      if (unsubscribeProfileRef.current) {
        unsubscribeProfileRef.current();
        unsubscribeProfileRef.current = null;
      }
    };
  }, []);

  const completeGoogleOnboarding = async ({
    role,
    roomId: rawRoomId,
    displayName: rawDisplayName,
  }: GoogleOnboardingParams): Promise<GoogleOnboardingResult> => {
    const activeUser = auth.currentUser;
    if (!activeUser) {
      return { ok: false, error: 'Your session expired. Please sign in with Google again.' };
    }

    const cleanRoomId = sanitizeRoomId(rawRoomId);
    const cleanDisplayName =
      rawDisplayName.trim() ||
      activeUser.displayName ||
      activeUser.email?.split('@')[0] ||
      'Student';

    if (!cleanRoomId) {
      return { ok: false, error: 'Room ID is required.' };
    }
    if (!cleanDisplayName) {
      return { ok: false, error: 'Display Name is required.' };
    }

    const userEmail = (activeUser.email || '').toLowerCase();
    const isSuper = isAdminUser(activeUser.email);
    const isPrasannSoni = userEmail === 'prasannsatyasoni@gmail.com';
    const finalRole: 'admin' | 'user' = isSuper || isPrasannSoni ? 'admin' : role;

    try {
      const roomRef = doc(db, 'rooms', cleanRoomId);
      const roomSnap = await getDoc(roomRef);

      if (finalRole === 'admin') {
        if (cleanRoomId === 'global' && !isSuper && !isPrasannSoni) {
          return {
            ok: false,
            error: '"global" is a reserved Room ID. Please choose a different name for your room.',
            suggestions: buildRoomSuggestions('study-room', cleanDisplayName),
          };
        }
        if (roomSnap.exists() && !isSuper && !isPrasannSoni) {
          return {
            ok: false,
            error: `Room ID "${cleanRoomId}" is already taken. Choose another one or pick a suggestion below.`,
            suggestions: buildRoomSuggestions(cleanRoomId, cleanDisplayName),
          };
        }
        if (!roomSnap.exists()) {
          // Create room BEFORE user doc so firestore.rules ownership check succeeds
          await setDoc(roomRef, {
            id: cleanRoomId,
            ownerId: activeUser.uid,
            createdAt: serverTimestamp(),
          });
        }
      } else {
        if (!roomSnap.exists()) {
          return {
            ok: false,
            error: `Room ID "${cleanRoomId}" does not exist. Please check with your workspace administrator.`,
          };
        }
      }

      const finalAdminRoomId = finalRole === 'admin' ? cleanRoomId : null;
      const userRef = doc(db, 'users', activeUser.uid);
      const existingSnap = await getDoc(userRef);
      const existingData = existingSnap.exists() ? existingSnap.data() : {};
      const resolvedPhotoURL =
        existingData.photoURL ||
        activeUser.photoURL ||
        `https://api.dicebear.com/7.x/avataaars/svg?seed=${activeUser.uid}`;

      await setDoc(userRef, {
        ...existingData,
        uid: activeUser.uid,
        displayName: cleanDisplayName,
        email: activeUser.email,
        photoURL: resolvedPhotoURL,
        status: 'online',
        lastSeen: serverTimestamp(),
        roomId: cleanRoomId,
        role: finalRole,
        adminRoomId: finalAdminRoomId,
      });

      if (!existingData.roomId && finalRole === 'user' && roomSnap.exists()) {
        await createNewUserRoomNotification({
          roomId: cleanRoomId,
          userId: activeUser.uid,
          displayName: cleanDisplayName,
          email: activeUser.email,
          photoURL: resolvedPhotoURL,
          role: finalRole,
        });
      }

      try {
        await updateProfile(activeUser, { displayName: cleanDisplayName });
      } catch (profileErr) {
        console.warn('[AuthContext] Google profile metadata update warning:', profileErr);
      }

      clearPendingAuthIntent();
      setGoogleRoomPromptRequired(false);
      setRoomId(cleanRoomId);
      setUserRole(finalRole);
      setAdminRoomId(finalAdminRoomId);
      setGoogleSetupReason(null);
      setGoogleSetupRole(null);
      setGoogleSetupDisplayName(null);
      setNeedsGoogleSetup(null);
      attachProfileListener(activeUser);
      return { ok: true };
    } catch (err: any) {
      console.error('[AuthContext] Google onboarding failed:', err);
      return { ok: false, error: err?.message || 'Unable to finish account setup. Please try again.' };
    }
  };

  const completeGoogleRoomEntry = async (rawRoomId: string): Promise<GoogleOnboardingResult> => {
    const activeUser = auth.currentUser;
    if (!activeUser) {
      return { ok: false, error: 'Your session expired. Please sign in with Google again.' };
    }

    const userEmail = (activeUser.email || '').toLowerCase();
    const isSuper = isAdminUser(activeUser.email);
    const isPrasannSoni = userEmail === 'prasannsatyasoni@gmail.com';
    const cleanRoomId = sanitizeRoomId(rawRoomId);

    if (!cleanRoomId && !isSuper) {
      return { ok: false, error: 'Room ID is required.' };
    }

    try {
      const userRef = doc(db, 'users', activeUser.uid);
      const userSnap = await getDoc(userRef);
      const userData = userSnap.exists() ? userSnap.data() : {};
      const existingRole: 'admin' | 'user' =
        isSuper || isPrasannSoni || userData.role === 'admin' ? 'admin' : 'user';

      const targetRoomId = cleanRoomId || userData.roomId || (isPrasannSoni ? 'neet3322' : 'global');
      const roomRef = doc(db, 'rooms', targetRoomId);
      const roomSnap = await getDoc(roomRef);

      let nextAdminRoomId: string | null =
        existingRole === 'admin' ? (userData.adminRoomId || targetRoomId) : null;

      if (!roomSnap.exists()) {
        if (existingRole === 'admin' || isSuper || isPrasannSoni) {
          await setDoc(roomRef, {
            id: targetRoomId,
            ownerId: activeUser.uid,
            createdAt: serverTimestamp(),
          });
          if (!isSuper) {
            nextAdminRoomId = targetRoomId;
          }
        } else {
          return {
            ok: false,
            error: `Room ID "${targetRoomId}" does not exist. Please check with your workspace administrator.`,
          };
        }
      } else if (isPrasannSoni) {
        nextAdminRoomId = targetRoomId;
      }

      await setDoc(
        userRef,
        {
          roomId: targetRoomId,
          role: existingRole,
          adminRoomId: nextAdminRoomId,
          status: 'online',
          lastSeen: serverTimestamp(),
        },
        { merge: true }
      );

      if (!userData.roomId && existingRole === 'user' && roomSnap.exists()) {
        await createNewUserRoomNotification({
          roomId: targetRoomId,
          userId: activeUser.uid,
          displayName:
            userData.displayName ||
            activeUser.displayName ||
            activeUser.email?.split('@')[0] ||
            'Student',
          email: activeUser.email,
          photoURL:
            userData.photoURL ||
            activeUser.photoURL ||
            `https://api.dicebear.com/7.x/avataaars/svg?seed=${activeUser.uid}`,
          role: existingRole,
        });
      }

      clearPendingAuthIntent();
      setGoogleRoomPromptRequired(false);
      setRoomId(targetRoomId);
      setUserRole(existingRole);
      setAdminRoomId(nextAdminRoomId);
      setNeedsGoogleSetup(null);
      attachProfileListener(activeUser);
      return { ok: true };
    } catch (err: any) {
      console.error('[AuthContext] Google room entry failed:', err);
      return { ok: false, error: err?.message || 'Unable to enter room. Please try again.' };
    }
  };

  const impersonate = (userData: { uid: string; displayName: string; email: string; photoURL: string } | null) => {
    if (!isAdmin && userData !== null) return;
    setImpersonatedUser(userData);
  };

  const setRoomIdPersistent = async (id: string | null) => {
    if (user && id) {
      try {
        await setDoc(doc(db, 'users', user.uid), { roomId: id }, { merge: true });
      } catch (err) {
        console.error("Error persisting room selection:", err);
      }
    }
    setRoomId(id);
  };

  return (
    <AuthContext.Provider
      value={{
        user,
        roomId,
        userRole,
        adminRoomId,
        isAdmin,
        isSuperAdmin,
        isCurrentRoomAdmin,
        loading,
        needsGoogleSetup,
        googleSetupReason,
        googleSetupRole,
        googleSetupDisplayName,
        completeGoogleOnboarding,
        completeGoogleRoomEntry,
        impersonatedUser,
        impersonate,
        setRoomId: setRoomIdPersistent,
      }}
    >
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
