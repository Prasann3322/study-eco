import React, { useEffect, useState } from 'react';
import { Capacitor } from '@capacitor/core';
import { useSearchParams } from 'react-router-dom';
import {
  signInWithEmailAndPassword,
  createUserWithEmailAndPassword,
  updateProfile,
  GoogleAuthProvider,
  signInWithPopup,
  signInWithCredential,
  signOut,
  sendPasswordResetEmail,
} from 'firebase/auth';
import { doc, getDoc, setDoc, serverTimestamp } from 'firebase/firestore';
import { motion, AnimatePresence } from 'motion/react';
import { signOutStudyEco } from '../../lib/sign-out';
import {
  Eye,
  EyeOff,
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  Loader2,
  CheckCircle2,
} from 'lucide-react';
import { auth, db } from '../../lib/firebase';
import { ADMIN_EMAILS } from '../../lib/admin';
import {
  setPendingAuthIntent,
  clearPendingAuthIntent,
  sanitizeRoomId,
  setGoogleRoomPromptRequired,
} from '../../lib/auth-intent';
import { useAuth } from '../../context/AuthContext';

function GoogleMark() {
  return (
    <svg className="w-[18px] h-[18px] shrink-0" viewBox="0 0 24 24" aria-hidden="true">
      <path
        fill="#4285F4"
        d="M23.49 12.27c0-.79-.07-1.54-.19-2.27H12v4.51h6.47c-.29 1.48-1.14 2.73-2.4 3.58v3h3.86c2.26-2.09 3.56-5.17 3.56-8.82z"
      />
      <path
        fill="#34A853"
        d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.86-3c-1.08.72-2.45 1.16-4.07 1.16-3.13 0-5.78-2.11-6.73-4.96H1.29v3.09C3.26 21.3 7.31 24 12 24z"
      />
      <path
        fill="#FBBC05"
        d="M5.27 14.29c-.25-.72-.38-1.49-.38-2.29s.14-1.57.38-2.29V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.98-3.09z"
      />
      <path
        fill="#EA4335"
        d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.98 3.09c.95-2.85 3.6-4.96 6.73-4.96z"
      />
    </svg>
  );
}

function BrandMark() {
  return (
    <div className="inline-flex items-center gap-2.5 select-none">
      <svg
        className="w-6 h-6 text-[var(--accent)]"
        viewBox="0 0 24 24"
        fill="none"
        aria-hidden="true"
      >
        <path
          d="M19 5C11.5 5 5.5 9.6 5.5 17.5V19H7C14.9 19 19 13 19 5Z"
          stroke="currentColor"
          strokeWidth="1.9"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <path
          d="M6 18L14 10"
          stroke="currentColor"
          strokeWidth="1.9"
          strokeLinecap="round"
        />
      </svg>
      <span className="text-[16px] font-semibold tracking-tight text-[var(--header-primary)]">
        Study Eco
      </span>
    </div>
  );
}

function formatAuthError(err: any): string {
  const code = err?.code || '';
  if (code === 'auth/invalid-credential' || code === 'auth/wrong-password' || code === 'auth/user-not-found') {
    return 'Incorrect email or password.';
  }
  if (code === 'auth/invalid-email') {
    return 'Please enter a valid email address.';
  }
  if (code === 'auth/weak-password') {
    return 'Password should be at least 6 characters.';
  }
  if (code === 'auth/too-many-requests') {
    return 'Too many attempts. Please wait a moment and try again.';
  }
  if (code === 'auth/popup-blocked') {
    return 'Popup was blocked by your browser. Please allow popups and try again.';
  }
  if (code === 'auth/network-request-failed') {
    return 'Network error. Please check your connection.';
  }
  if (code === 'auth/missing-email') {
    return 'Please enter your email address.';
  }
  if (code === 'auth/operation-not-allowed') {
    return 'Google sign-in is not enabled yet in Firebase Authentication.';
  }
  return err?.message || 'Something went wrong. Please try again.';
}

export default function AuthPage() {
  const {
    user,
    roomId: currentSavedRoomId,
    isSuperAdmin,
    needsGoogleSetup,
    googleSetupReason,
    googleSetupRole,
    googleSetupDisplayName,
    completeGoogleOnboarding,
    completeGoogleRoomEntry,
  } = useAuth();

  const [isLogin, setIsLogin] = useState(true);
  const [signupStep, setSignupStep] = useState<'role' | 'details'>('role');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [displayName, setDisplayName] = useState('');
  const [role, setRole] = useState<'admin' | 'user'>('user');
  const [roomId, setRoomId] = useState('');
  const [roomIdSuggestions, setRoomIdSuggestions] = useState<string[]>([]);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [googleLoading, setGoogleLoading] = useState(false);
  const [searchParams, setSearchParams] = useSearchParams();
  const isForgotPassword = searchParams.get('forgot') === '1';
  const setIsForgotPassword = (open: boolean) => {
    setSearchParams(prev => {
      const next = new URLSearchParams(prev);
      if (open) next.set('forgot', '1');
      else next.delete('forgot');
      return next;
    }, { replace: !open });
  };
  const [resetSentTo, setResetSentTo] = useState<string | null>(null);
  const [resetCooldown, setResetCooldown] = useState(0);
  useEffect(() => { if (!isForgotPassword) setResetSentTo(null); }, [isForgotPassword]);

  useEffect(() => {
    if (needsGoogleSetup === 'role_and_room') {
      if (googleSetupRole) {
        setRole(googleSetupRole);
      }
      setDisplayName(
        (prev) => googleSetupDisplayName || prev || user?.displayName || user?.email?.split('@')[0] || ''
      );
      if (googleSetupReason === 'no-account') {
        setRoomId('');
      }
      setRoomIdSuggestions([]);
      setError('');
      setGoogleLoading(false);
    } else if (needsGoogleSetup === 'room_only') {
      setRoomId(currentSavedRoomId || '');
      setRoomIdSuggestions([]);
      setError('');
      setGoogleLoading(false);
    }
  }, [
    needsGoogleSetup,
    googleSetupReason,
    googleSetupRole,
    googleSetupDisplayName,
    user?.displayName,
    user?.email,
    currentSavedRoomId,
  ]);

  useEffect(() => {
    if (resetCooldown <= 0) return;
    const timer = window.setInterval(() => {
      setResetCooldown((prev) => (prev <= 1 ? 0 : prev - 1));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [resetCooldown]);

  const isEmailSuperAdmin = ADMIN_EMAILS.includes(email.trim().toLowerCase());

  // Open underline field — no boxy rectangles or stacked borders
  const fieldClass =
    'w-full h-11 bg-transparent text-[var(--header-primary)] placeholder:text-[var(--text-muted)]/60 border-0 border-b border-[var(--border-subtle)] focus:border-[var(--accent)] focus:outline-none rounded-none transition-colors text-[15px] px-0';

  const labelClass =
    'block text-[12px] font-medium text-[var(--text-muted)] mb-1';

  const handleSwitchAccount = async () => {
    setError('');
    setRoomIdSuggestions([]);
    clearPendingAuthIntent();
    setGoogleRoomPromptRequired(false);
    try {
      await signOut(auth);
    } catch (err) {
      setError(formatAuthError(err));
    }
  };

  const handlePasswordReset = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    const targetEmail = email.trim();
    if (!targetEmail) {
      setError('Please enter your email address.');
      return;
    }

    setError('');
    setLoading(true);
    try {
      await sendPasswordResetEmail(auth, targetEmail);
      setResetSentTo(targetEmail);
      setResetCooldown(45);
    } catch (err: any) {
      setError(formatAuthError(err));
    } finally {
      setLoading(false);
    }
  };

  const handleGoogleAuth = async () => {
    setError('');
    setRoomIdSuggestions([]);
    setGoogleLoading(true);

    try {
      setPendingAuthIntent({
        mode: isLogin ? 'google-login' : 'google-signup',
        roomId: '',
        ...(isLogin
          ? {}
          : {
              role,
              displayName: displayName.trim() || undefined,
            }),
      });
      if (Capacitor.isNativePlatform()) {
        const webClientId = import.meta.env.VITE_GOOGLE_WEB_CLIENT_ID?.trim();
        if (!webClientId) throw new Error('Android Google sign-in is not configured.');
        const { SocialLogin } = await import('@capgo/capacitor-social-login');
        await SocialLogin.initialize({ google: { webClientId, mode: 'online', skipAuthOnlyAuthorizationAfterSignIn: true } });
        const { result } = await SocialLogin.login({ provider: 'google', options: {} });
        if (result.responseType !== 'online' || !result.idToken) {
          throw new Error('Google did not return an ID token. Please try again.');
        }
        await signInWithCredential(auth, GoogleAuthProvider.credential(result.idToken));
      } else {
        const provider = new GoogleAuthProvider();
        provider.setCustomParameters({ prompt: 'select_account' });
        await signInWithPopup(auth, provider);
      }
    } catch (err: any) {
      clearPendingAuthIntent();
      setGoogleRoomPromptRequired(false);
      if (err?.code === 'auth/popup-closed-by-user' || err?.code === 'auth/cancelled-popup-request') {
        setGoogleLoading(false);
        return;
      }
      setError(formatAuthError(err));
      setGoogleLoading(false);
    }
  };

  const handleGoogleRoomSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setLoading(true);

    const res = await completeGoogleRoomEntry(roomId);
    if (!res.ok) {
      setError(res.error || 'Could not enter room.');
    }
    setLoading(false);
  };

  const handleGoogleOnboardingSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setRoomIdSuggestions([]);
    setLoading(true);

    const res = await completeGoogleOnboarding({
      role,
      roomId,
      displayName,
    });
    if (!res.ok) {
      setError(res.error || 'Could not complete setup.');
      if (res.suggestions && res.suggestions.length > 0) {
        setRoomIdSuggestions(res.suggestions);
      }
    }
    setLoading(false);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setError('');

    const normalizedEmail = email.trim().toLowerCase();
    const isSuperAdminEmail = ADMIN_EMAILS.includes(normalizedEmail);
    const cleanRoomId = sanitizeRoomId(roomId);

    if (!cleanRoomId && (!isLogin || !isSuperAdminEmail)) {
      setError('Room ID is required.');
      setLoading(false);
      return;
    }

    try {
      const roomRef = cleanRoomId ? doc(db, 'rooms', cleanRoomId) : null;
      const roomSnap = roomRef ? await getDoc(roomRef) : null;

      if (isLogin) {
        setPendingAuthIntent({
          mode: 'login',
          roomId: cleanRoomId,
        });

        const { user: signedInUser } = await signInWithEmailAndPassword(auth, email.trim(), password);
        const userRef = doc(db, 'users', signedInUser.uid);
        const userSnap = await getDoc(userRef);

        const isUserSuperAdmin = ADMIN_EMAILS.includes((signedInUser.email || '').toLowerCase());

        if (!userSnap.exists() && !isUserSuperAdmin) {
          clearPendingAuthIntent();
          await signOutStudyEco();
          setError('Your account does not exist or was removed. Please create a new account.');
          setLoading(false);
          return;
        }

        const userRole = userSnap.exists() ? (userSnap.data().role || 'user') : (isUserSuperAdmin ? 'admin' : 'user');

        if (cleanRoomId && userRole !== 'admin' && !isUserSuperAdmin && (!roomSnap || !roomSnap.exists())) {
          clearPendingAuthIntent();
          await auth.signOut();
          setError(`Room ID "${cleanRoomId}" does not exist.`);
          setLoading(false);
          return;
        }

        if (cleanRoomId && (userRole === 'admin' || isUserSuperAdmin) && roomRef && !roomSnap?.exists()) {
          await setDoc(roomRef, {
            id: cleanRoomId,
            ownerId: signedInUser.uid,
            createdAt: serverTimestamp(),
          });
        }

        if (cleanRoomId) {
          const patch: Record<string, any> = { roomId: cleanRoomId };
          if (userRole === 'admin' && !isUserSuperAdmin && roomRef && !roomSnap?.exists()) {
            patch.adminRoomId = cleanRoomId;
          }
          await setDoc(userRef, patch, { merge: true });
        }

        clearPendingAuthIntent();
      } else {
        if (!cleanRoomId) {
          setError('Room ID is required.');
          setLoading(false);
          return;
        }

        if (role === 'admin') {
          if (cleanRoomId === 'global' && !isSuperAdminEmail) {
            setError('"global" is reserved. Please choose another Room ID.');
            setLoading(false);
            return;
          }
          if (roomSnap?.exists()) {
            const namePart = displayName.trim().toLowerCase().replace(/[^a-z0-9]/g, '');
            const sug1 = namePart ? `${cleanRoomId}-by-${namePart}` : `${cleanRoomId}-${Math.floor(100 + Math.random() * 900)}`;
            const sug2 = namePart ? `${namePart}-${cleanRoomId}` : `${cleanRoomId}-studio`;
            const sug3 = namePart ? `${namePart}-room` : `${cleanRoomId}-room-${Math.floor(10 + Math.random() * 90)}`;
            setRoomIdSuggestions([sug1, sug2, sug3]);
            setError(`"${cleanRoomId}" is already taken. Try one of the options below.`);
            setLoading(false);
            return;
          }
        } else {
          if (!roomSnap?.exists()) {
            setError(`Room ID "${cleanRoomId}" does not exist.`);
            setLoading(false);
            return;
          }
        }

        const cleanDisplayName = displayName.trim() || normalizedEmail.split('@')[0] || 'Student';
        setPendingAuthIntent({
          mode: 'signup',
          roomId: cleanRoomId,
          role,
          displayName: cleanDisplayName,
        });

        let createdUser;
        try {
          const signUpRes = await createUserWithEmailAndPassword(auth, email.trim(), password);
          createdUser = signUpRes.user;
        } catch (signUpErr: any) {
          if (signUpErr.code === 'auth/email-already-in-use') {
            try {
              const signInRes = await signInWithEmailAndPassword(auth, email.trim(), password);
              const existingUserRef = doc(db, 'users', signInRes.user.uid);
              const existingUserSnap = await getDoc(existingUserRef);

              if (!existingUserSnap.exists()) {
                createdUser = signInRes.user;
              } else {
                clearPendingAuthIntent();
                await auth.signOut();
                throw new Error('This email is already registered. Please sign in instead.');
              }
            } catch (signInErr: any) {
              clearPendingAuthIntent();
              if (signInErr.message?.includes('already registered')) {
                throw signInErr;
              }
              throw new Error('This email is already registered. Please sign in with your password.');
            }
          } else {
            clearPendingAuthIntent();
            throw signUpErr;
          }
        }

        try {
          await updateProfile(createdUser, {
            displayName: cleanDisplayName,
            photoURL: `https://api.dicebear.com/7.x/avataaars/svg?seed=${createdUser.uid}`,
          });
        } catch (profileErr) {
          console.warn('[AuthPage] Profile metadata update warning:', profileErr);
        }
      }
    } catch (err: any) {
      clearPendingAuthIntent();
      setError(formatAuthError(err));
    } finally {
      setLoading(false);
    }
  };

  const AccountHeader = () => {
    if (!user) return null;
    return (
      <div className="flex items-center justify-between gap-3 mb-8 pb-5 border-b border-[var(--border-subtle)]">
        <div className="flex items-center gap-3 min-w-0">
          <div className="w-9 h-9 rounded-full overflow-hidden bg-[var(--bg-tertiary)] shrink-0">
            {user.photoURL ? (
              <img
                src={user.photoURL}
                alt={user.displayName || 'Google account'}
                referrerPolicy="no-referrer"
                className="w-full h-full object-cover"
              />
            ) : (
              <div className="w-full h-full flex items-center justify-center text-xs font-semibold text-[var(--header-primary)]">
                {(user.displayName || user.email || 'U')[0].toUpperCase()}
              </div>
            )}
          </div>
          <div className="min-w-0">
            <p className="text-[14px] font-medium text-[var(--header-primary)] truncate">
              {user.displayName || user.email?.split('@')[0] || 'Google Account'}
            </p>
            <p className="text-[12px] text-[var(--text-muted)] truncate">
              {user.email}
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={handleSwitchAccount}
          className="text-xs font-medium text-[var(--text-muted)] hover:text-[var(--header-primary)] transition-colors underline underline-offset-4 whitespace-nowrap shrink-0 cursor-pointer"
        >
          Switch
        </button>
      </div>
    );
  };

  const RoleUnderlinePicker = ({ idPrefix }: { idPrefix: string }) => (
    <div>
      <span className={labelClass}>Continue as</span>
      <div className="flex items-center gap-6 mt-2 border-b border-[var(--border-subtle)]">
        {(['user', 'admin'] as const).map((option) => {
          const active = role === option;
          return (
            <button
              key={option}
              type="button"
              onClick={() => {
                setRole(option);
                setRoomIdSuggestions([]);
                setError('');
              }}
              className={`relative pb-2.5 text-[14px] font-medium transition-colors whitespace-nowrap cursor-pointer ${
                active
                  ? 'text-[var(--header-primary)]'
                  : 'text-[var(--text-muted)] hover:text-[var(--text-normal)]'
              }`}
            >
              {option === 'user' ? 'User' : 'Admin'}
              {active && (
                <motion.span
                  layoutId={`${idPrefix}-role-underline`}
                  transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
                  className="absolute left-0 right-0 -bottom-[1px] h-[2px] bg-[var(--accent)]"
                />
              )}
            </button>
          );
        })}
      </div>
      <p className="text-[12px] text-[var(--text-muted)] mt-2.5">
        {role === 'admin'
          ? 'Create a new study room and manage its settings.'
          : 'Join an existing room using your Room ID.'}
      </p>
    </div>
  );

  const ErrorLine = () =>
    error ? (
      <div role="alert" className="flex items-start gap-2 text-[13px] leading-snug text-[#F23F43] pt-1">
        <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
        <span>{error}</span>
      </div>
    ) : null;

  const SuggestionsLine = () =>
    roomIdSuggestions.length > 0 ? (
      <div className="pt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-[12px] text-[var(--text-muted)]">
        <span>Try:</span>
        {roomIdSuggestions.map((sug) => (
          <button
            key={sug}
            type="button"
            onClick={() => {
              setRoomId(sug);
              setRoomIdSuggestions([]);
              setError('');
            }}
            className="font-mono text-[var(--accent)] hover:underline underline-offset-4 cursor-pointer"
          >
            {sug}
          </button>
        ))}
      </div>
    ) : null;

  return (
    <div className="min-h-screen w-full bg-[var(--bg-primary)] text-[var(--text-normal)] grid grid-cols-1 lg:grid-cols-[1.1fr_1fr] relative overflow-x-hidden">
      {/* Left Column: Full-Height Desktop Editorial Panel */}
      <aside className="hidden lg:flex flex-col justify-between p-12 xl:p-16 relative overflow-hidden">
        {/* Subtle ambient glow + quiet concentric focus-dial motif */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -bottom-40 -left-32 w-[560px] h-[560px] rounded-full blur-[120px] opacity-[0.14]"
          style={{ background: 'var(--accent)' }}
        />
        <svg
          aria-hidden="true"
          viewBox="0 0 600 600"
          fill="none"
          className="pointer-events-none absolute right-[-140px] top-1/2 -translate-y-1/2 w-[580px] h-[580px] text-[var(--accent)] opacity-[0.07]"
        >
          <circle cx="300" cy="300" r="280" stroke="currentColor" strokeWidth="1" />
          <circle cx="300" cy="300" r="215" stroke="currentColor" strokeWidth="1" strokeDasharray="6 10" />
          <circle cx="300" cy="300" r="148" stroke="currentColor" strokeWidth="1.25" />
          <circle cx="300" cy="300" r="82" stroke="currentColor" strokeWidth="1" opacity="0.7" />
          <path d="M300 20 V64" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
          <path d="M580 300 H536" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
          <path d="M300 580 V536" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
        </svg>

        <div className="relative z-10">
          <BrandMark />
        </div>

        <div className="relative z-10 max-w-[460px] space-y-6 my-auto">
          <h2
            className="text-[clamp(2.25rem,3.4vw,3.35rem)] font-semibold tracking-tight text-[var(--header-primary)] leading-[1.08]"
            style={{ textWrap: 'balance' }}
          >
            Focus deeper, together.
          </h2>
          <p className="text-[16px] leading-[1.65] text-[var(--text-muted)] max-w-[40ch]">
            A quiet workspace with shared study rooms, a live focus timer, daily targets, and instant room chat.
          </p>
        </div>

        <div className="relative z-10 pt-6 border-t border-[var(--border-subtle)]/60 flex items-center gap-8 text-[13px] text-[var(--text-muted)]">
          <span>Focus timer</span>
          <span>Shared rooms</span>
          <span>Daily score</span>
        </div>
      </aside>

      {/* Right Column: Auth Form */}
      <div className="min-h-screen flex flex-col justify-between px-6 py-8 sm:px-10 lg:px-16 xl:px-24 lg:border-l lg:border-[var(--border-subtle)]/50 bg-[var(--bg-secondary)]/30">
        {/* Mobile-only Brand Header */}
        <header className="lg:hidden w-full max-w-[400px] mx-auto">
          <BrandMark />
        </header>

        <main className="flex-1 flex items-center justify-center py-10 lg:py-16">
          <div className="w-full max-w-[400px]">
            <AnimatePresence mode="wait">
              {needsGoogleSetup === 'room_only' ? (
                <motion.div
                  key="google-room-only"
                  initial={{ opacity: 0, y: 10 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -8 }}
                  transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
                >
                  <div className="mb-8">
                    <h1 className="text-[30px] font-semibold tracking-tight text-[var(--header-primary)] leading-tight">
                      Enter your room
                    </h1>
                    <p className="text-[14px] text-[var(--text-muted)] mt-2">
                      Which study room would you like to open?
                    </p>
                  </div>

                  <AccountHeader />

                  <form onSubmit={handleGoogleRoomSubmit} className="space-y-6">
                    <div>
                      <label htmlFor="google-login-room-id" className={labelClass}>
                        Room ID {isSuperAdmin ? '(optional)' : ''}
                      </label>
                      <input
                        id="google-login-room-id"
                        type="text"
                        value={roomId}
                        onChange={(e) => {
                          setRoomId(e.target.value.toLowerCase().replace(/[^a-z0-9_-]/g, ''));
                          setError('');
                        }}
                        placeholder={isSuperAdmin ? 'Default room' : 'e.g. neet-2026'}
                        className={`${fieldClass} font-mono text-[14px]`}
                        autoFocus
                        required={!isSuperAdmin}
                      />
                    </div>

                    <ErrorLine />

                    <button
                      type="submit"
                      disabled={loading}
                      className="w-full h-12 rounded-full bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-[var(--accent-text-on)] font-semibold text-[14px] flex items-center justify-center gap-2 transition-transform active:scale-[0.99] disabled:opacity-60 cursor-pointer"
                    >
                      {loading ? (
                        <Loader2 className="w-4 h-4 animate-spin" />
                      ) : (
                        <>
                          <span>Continue</span>
                          <ArrowRight className="w-4 h-4" />
                        </>
                      )}
                    </button>
                  </form>
                </motion.div>
              ) : needsGoogleSetup === 'role_and_room' ? (
                <motion.div
                  key="google-role-and-room"
                  initial={{ opacity: 0, y: 10 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -8 }}
                  transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
                >
                  <div className="mb-8">
                    <h1 className="text-[30px] font-semibold tracking-tight text-[var(--header-primary)] leading-tight">
                      {googleSetupReason === 'no-account' ? 'No account found' : 'Set up your account'}
                    </h1>
                    <p className="text-[14px] text-[var(--text-muted)] mt-2">
                      {googleSetupReason === 'no-account'
                        ? "We couldn't find an account for this Google email. Choose your role and room details to sign up."
                        : 'Pick your role and enter your room details.'}
                    </p>
                  </div>

                  <AccountHeader />

                  <form onSubmit={handleGoogleOnboardingSubmit} className="space-y-6">
                    <RoleUnderlinePicker idPrefix="google" />

                    <div>
                      <label htmlFor="google-display-name" className={labelClass}>
                        Display name
                      </label>
                      <input
                        id="google-display-name"
                        type="text"
                        value={displayName}
                        onChange={(e) => setDisplayName(e.target.value)}
                        placeholder="Your name"
                        className={fieldClass}
                        required
                      />
                    </div>

                    <div>
                      <label htmlFor="google-setup-room-id" className={labelClass}>
                        {role === 'admin' ? 'New Room ID' : 'Room ID'}
                      </label>
                      <input
                        id="google-setup-room-id"
                        type="text"
                        value={roomId}
                        onChange={(e) => {
                          setRoomId(e.target.value.toLowerCase().replace(/[^a-z0-9_-]/g, ''));
                          setRoomIdSuggestions([]);
                          setError('');
                        }}
                        placeholder={role === 'admin' ? 'e.g. physics-batch-a' : 'Enter Room ID to join'}
                        className={`${fieldClass} font-mono text-[14px]`}
                        required
                      />
                      <SuggestionsLine />
                    </div>

                    <ErrorLine />

                    <button
                      type="submit"
                      disabled={loading}
                      className="w-full h-12 rounded-full bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-[var(--accent-text-on)] font-semibold text-[14px] flex items-center justify-center gap-2 transition-transform active:scale-[0.99] disabled:opacity-60 cursor-pointer"
                    >
                      {loading ? (
                        <Loader2 className="w-4 h-4 animate-spin" />
                      ) : (
                        <>
                          <span>{role === 'admin' ? 'Create room' : 'Join room'}</span>
                          <ArrowRight className="w-4 h-4" />
                        </>
                      )}
                    </button>
                  </form>
                </motion.div>
              ) : isForgotPassword ? (
                <motion.div
                  key="auth-forgot-password"
                  initial={{ opacity: 0, y: 10 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -8 }}
                  transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
                >
                  <button
                    type="button"
                    onClick={() => {
                      setIsForgotPassword(false);
                      setResetSentTo(null);
                      setError('');
                    }}
                    className="inline-flex items-center gap-2 min-h-11 px-3 rounded-full border border-[var(--border-subtle)] text-sm font-medium text-[var(--header-primary)] hover:bg-[var(--bg-secondary)] mb-6 cursor-pointer"
                  >
                    <ArrowLeft className="w-3.5 h-3.5" />
                    <span>Back to sign in</span>
                  </button>

                  {resetSentTo ? (
                    <div className="space-y-6">
                      <div className="w-11 h-11 rounded-full bg-[var(--accent-soft)] text-[var(--accent)] flex items-center justify-center">
                        <CheckCircle2 className="w-5 h-5" />
                      </div>
                      <div className="space-y-2">
                        <h1 className="text-[28px] font-semibold tracking-tight text-[var(--header-primary)] leading-tight">
                          Check your email
                        </h1>
                        <p className="text-[14px] text-[var(--text-muted)] leading-relaxed">
                          If an account exists for{' '}
                          <span className="text-[var(--header-primary)] font-medium">{resetSentTo}</span>,
                          we sent a password reset link. Open it to create a new password, and check your spam folder if you don&apos;t see it.
                        </p>
                      </div>

                      <ErrorLine />

                      <div className="space-y-3 pt-1">
                        <button
                          type="button"
                          onClick={() => {
                            setIsForgotPassword(false);
                            setResetSentTo(null);
                            setError('');
                          }}
                          className="w-full h-12 rounded-full bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-[var(--accent-text-on)] font-semibold text-[14px] flex items-center justify-center gap-2 transition-transform active:scale-[0.99] cursor-pointer"
                        >
                          <span>Return to sign in</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => handlePasswordReset()}
                          disabled={loading || resetCooldown > 0}
                          className="w-full h-11 rounded-full bg-[var(--header-primary)]/[0.05] hover:bg-[var(--header-primary)]/[0.09] text-[var(--text-normal)] text-[13px] font-medium flex items-center justify-center transition-colors disabled:opacity-50 cursor-pointer"
                        >
                          {loading
                            ? 'Sending...'
                            : resetCooldown > 0
                              ? `Resend link in ${resetCooldown}s`
                              : 'Resend reset link'}
                        </button>
                      </div>
                    </div>
                  ) : (
                    <>
                      <div className="mb-8">
                        <h1 className="text-[30px] font-semibold tracking-tight text-[var(--header-primary)] leading-tight">
                          Reset password
                        </h1>
                        <p className="text-[14px] text-[var(--text-muted)] mt-2 leading-relaxed">
                          Enter your account email and we&apos;ll send you a link to set a new password.
                        </p>
                      </div>

                      <form onSubmit={handlePasswordReset} className="space-y-6">
                        <div>
                          <label htmlFor="reset-email" className={labelClass}>
                            Email
                          </label>
                          <input
                            id="reset-email"
                            type="email"
                            value={email}
                            onChange={(e) => {
                              setEmail(e.target.value);
                              setError('');
                            }}
                            placeholder="you@example.com"
                            className={fieldClass}
                            autoComplete="email"
                            required
                          />
                        </div>

                        <ErrorLine />

                        <button
                          type="submit"
                          disabled={loading}
                          className="w-full h-12 rounded-full bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-[var(--accent-text-on)] font-semibold text-[14px] flex items-center justify-center gap-2 transition-transform active:scale-[0.99] disabled:opacity-60 cursor-pointer"
                        >
                          {loading ? (
                            <Loader2 className="w-4 h-4 animate-spin" />
                          ) : (
                            <>
                              <span>Send reset link</span>
                              <ArrowRight className="w-4 h-4" />
                            </>
                          )}
                        </button>
                      </form>

                      <p className="mt-6 text-[12px] text-[var(--text-muted)] leading-relaxed">
                        Signed up with Google? Go back and choose <span className="text-[var(--header-primary)] font-medium">Continue with Google</span> instead.
                      </p>
                    </>
                  )}
                </motion.div>
              ) : (
                <motion.div
                  key={isLogin ? 'auth-login' : 'auth-signup'}
                  initial={{ opacity: 0, y: 10 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -8 }}
                  transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
                >
                  {/* Heading */}
                  <div className="mb-7">
                    <h1 className="text-[30px] sm:text-[32px] font-semibold tracking-tight text-[var(--header-primary)] leading-[1.15]">
                      {isLogin ? 'Welcome back' : 'Create account'}
                    </h1>
                    <p className="text-[14px] text-[var(--text-muted)] mt-2">
                      {isLogin
                        ? 'Sign in to jump back into your study room.'
                        : 'Start studying with your room in seconds.'}
                    </p>
                  </div>

                  {/* Minimal Underline Tabs */}
                  <div className="flex items-center gap-6 border-b border-[var(--border-subtle)] mb-7">
                    {[
                      { label: 'Sign in', value: true },
                      { label: 'Sign up', value: false },
                    ].map((tab) => {
                      const active = isLogin === tab.value;
                      return (
                        <button
                          key={tab.label}
                          type="button"
                          onClick={() => {
                            setIsLogin(tab.value);
                            setIsForgotPassword(false);
                            setResetSentTo(null);
                            setSignupStep('role');
                            setRoomIdSuggestions([]);
                            setError('');
                          }}
                          className={`relative pb-3 text-[14px] font-medium transition-colors whitespace-nowrap cursor-pointer ${
                            active
                              ? 'text-[var(--header-primary)]'
                              : 'text-[var(--text-muted)] hover:text-[var(--text-normal)]'
                          }`}
                        >
                          {tab.label}
                          {active && (
                            <motion.span
                              layoutId="auth-mode-underline"
                              transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
                              className="absolute left-0 right-0 -bottom-[1px] h-[2px] bg-[var(--accent)]"
                            />
                          )}
                        </button>
                      );
                    })}
                  </div>

                  {!isLogin && signupStep === 'role' ? (
                    <motion.div
                      key="signup-step-role"
                      initial={{ opacity: 0, y: 8 }}
                      animate={{ opacity: 1, y: 0 }}
                      exit={{ opacity: 0, y: -6 }}
                      transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
                    >
                      <p className="text-[14px] font-medium text-[var(--header-primary)]">
                        How are you joining?
                      </p>
                      <p className="text-[13px] text-[var(--text-muted)] mt-1.5 mb-7 leading-relaxed">
                        Join an existing room as a user, or create and manage one as an admin.
                      </p>

                      <div className="grid grid-cols-2 gap-3">
                        {([
                          { value: 'user' as const, title: 'User' },
                          { value: 'admin' as const, title: 'Admin' },
                        ]).map((option) => (
                          <button
                            key={option.value}
                            type="button"
                            onClick={() => {
                              setRole(option.value);
                              setRoomId('');
                              setRoomIdSuggestions([]);
                              setError('');
                              setSignupStep('details');
                            }}
                            className="group h-12 px-5 rounded-full bg-[var(--header-primary)]/[0.06] hover:bg-[var(--accent)] text-[var(--header-primary)] hover:text-[var(--accent-text-on)] text-[14px] font-medium flex items-center justify-center gap-2 transition-all active:scale-[0.98] cursor-pointer"
                          >
                            <span>{option.title}</span>
                            <ArrowRight className="w-3.5 h-3.5 opacity-60 group-hover:opacity-100 group-hover:translate-x-0.5 transition-all" />
                          </button>
                        ))}
                      </div>
                    </motion.div>
                  ) : (
                    <motion.div
                      key={isLogin ? 'login-form' : 'signup-step-details'}
                      initial={{ opacity: 0, y: 8 }}
                      animate={{ opacity: 1, y: 0 }}
                      transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
                    >
                      {!isLogin && (
                        <div className="flex items-center justify-between gap-3 mb-6">
                          <button
                            type="button"
                            onClick={() => {
                              setSignupStep('role');
                              setRoomIdSuggestions([]);
                              setError('');
                            }}
                            className="inline-flex items-center gap-1.5 text-[13px] font-medium text-[var(--text-muted)] hover:text-[var(--header-primary)] transition-colors cursor-pointer"
                          >
                            <ArrowLeft className="w-3.5 h-3.5" />
                            <span>Back</span>
                          </button>
                          <span className="text-[12px] text-[var(--text-muted)]">
                            Signing up as{' '}
                            <span className="text-[var(--header-primary)] font-medium">
                              {role === 'admin' ? 'Admin' : 'User'}
                            </span>
                          </span>
                        </div>
                      )}

                      <form onSubmit={handleSubmit} className="space-y-5">
                        {!isLogin && (
                          <div>
                            <label htmlFor="auth-display-name" className={labelClass}>
                              Display name
                            </label>
                            <input
                              id="auth-display-name"
                              type="text"
                              value={displayName}
                              onChange={(e) => setDisplayName(e.target.value)}
                              placeholder="Your name"
                              className={fieldClass}
                              required
                            />
                          </div>
                        )}

                        <div>
                          <label htmlFor="auth-room-id" className={labelClass}>
                            {!isLogin && role === 'admin' ? 'New Room ID' : 'Room ID'}
                            {isLogin && isEmailSuperAdmin ? ' (optional)' : ''}
                          </label>
                          <input
                            id="auth-room-id"
                            type="text"
                            value={roomId}
                            onChange={(e) => {
                              setRoomId(e.target.value.toLowerCase().replace(/[^a-z0-9_-]/g, ''));
                              setRoomIdSuggestions([]);
                              setError('');
                            }}
                            placeholder={
                              isLogin
                                ? isEmailSuperAdmin
                                  ? 'Optional'
                                  : 'e.g. neet-2026'
                                : role === 'admin'
                                  ? 'e.g. physics-batch-a'
                                  : 'Enter Room ID to join'
                            }
                            className={`${fieldClass} font-mono text-[14px]`}
                            required={!(isLogin && isEmailSuperAdmin)}
                          />
                          <SuggestionsLine />
                        </div>

                        <div>
                          <label htmlFor="auth-email" className={labelClass}>
                            Email
                          </label>
                          <input
                            id="auth-email"
                            type="email"
                            value={email}
                            onChange={(e) => setEmail(e.target.value)}
                            placeholder="you@example.com"
                            className={fieldClass}
                            autoComplete="email"
                            required
                          />
                        </div>

                        <div>
                          <div className="flex items-center justify-between gap-3 mb-1">
                            <label htmlFor="auth-password" className="block text-[12px] font-medium text-[var(--text-muted)]">
                              Password
                            </label>
                            {isLogin && (
                              <button
                                type="button"
                                onClick={() => {
                                  setError('');
                                  setResetSentTo(null);
                                  setIsForgotPassword(true);
                                }}
                                className="text-[12px] font-medium text-[var(--accent)] hover:underline underline-offset-4 cursor-pointer"
                              >
                                Forgot password?
                              </button>
                            )}
                          </div>
                          <div className="relative">
                            <input
                              id="auth-password"
                              type={showPassword ? 'text' : 'password'}
                              value={password}
                              onChange={(e) => setPassword(e.target.value)}
                              placeholder="••••••••"
                              className={`${fieldClass} pr-9`}
                              autoComplete={isLogin ? 'current-password' : 'new-password'}
                              required
                            />
                            <button
                              type="button"
                              onClick={() => setShowPassword((prev) => !prev)}
                              className="absolute right-0 top-1/2 -translate-y-1/2 p-1.5 text-[var(--text-muted)] hover:text-[var(--header-primary)] transition-colors cursor-pointer"
                              aria-label={showPassword ? 'Hide password' : 'Show password'}
                            >
                              {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                            </button>
                          </div>
                        </div>

                        <ErrorLine />

                        <button
                          type="submit"
                          disabled={loading || googleLoading}
                          className="w-full h-12 rounded-full bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-[var(--accent-text-on)] font-semibold text-[14px] flex items-center justify-center gap-2 transition-transform active:scale-[0.99] disabled:opacity-60 mt-3 cursor-pointer"
                        >
                          {loading ? (
                            <Loader2 className="w-4 h-4 animate-spin" />
                          ) : (
                            <span>{isLogin ? 'Sign in' : 'Create account'}</span>
                          )}
                        </button>
                      </form>

                      {/* Quiet Google Sign-In below primary form */}
                      <div className="mt-7 pt-6 border-t border-[var(--border-subtle)]/50">
                        <button
                          type="button"
                          onClick={handleGoogleAuth}
                          disabled={googleLoading || loading}
                          className="w-full h-11 rounded-full bg-[var(--header-primary)]/[0.05] hover:bg-[var(--header-primary)]/[0.09] text-[var(--text-normal)] text-[14px] font-medium flex items-center justify-center gap-2.5 transition-colors active:scale-[0.99] disabled:opacity-60 cursor-pointer"
                        >
                          {googleLoading ? (
                            <Loader2 className="w-4 h-4 animate-spin text-[var(--text-muted)]" />
                          ) : (
                            <>
                              <GoogleMark />
                              <span>Continue with Google</span>
                            </>
                          )}
                        </button>
                      </div>
                    </motion.div>
                  )}
                </motion.div>
              )}
            </AnimatePresence>
          </div>
        </main>

        {/* Mobile-only quiet footer */}
        <footer className="lg:hidden w-full max-w-[400px] mx-auto text-center">
          <p className="text-[12px] text-[var(--text-muted)]/70">
            Focus timer · Shared rooms · Daily score
          </p>
        </footer>
      </div>
    </div>
  );
}
