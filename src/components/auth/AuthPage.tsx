import React, { useState } from 'react';
import { 
  signInWithEmailAndPassword, 
  createUserWithEmailAndPassword, 
  updateProfile 
} from 'firebase/auth';
import { auth, db } from '../../lib/firebase';
import { doc, getDoc, setDoc, serverTimestamp } from 'firebase/firestore';
import { motion } from 'motion/react';
import { LogIn, UserPlus, Mail, Lock, User as UserIcon } from 'lucide-react';
import { ADMIN_EMAILS } from '../../lib/admin';

export default function AuthPage() {
  const [isLogin, setIsLogin] = useState(true);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [role, setRole] = useState<'admin' | 'user'>('user');
  const [roomId, setRoomId] = useState('');
  const [roomIdSuggestions, setRoomIdSuggestions] = useState<string[]>([]);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setError('');

    const isSuperAdminEmail = ADMIN_EMAILS.includes(email.trim().toLowerCase());
    const cleanRoomId = roomId.trim().toLowerCase().replace(/[^a-z0-9_-]/g, '');

    if (!cleanRoomId && (!isLogin || !isSuperAdminEmail)) {
      setError('Room ID is required.');
      setLoading(false);
      return;
    }

    try {
      const roomRef = cleanRoomId ? doc(db, 'rooms', cleanRoomId) : null;
      const roomSnap = roomRef ? await getDoc(roomRef) : null;

      if (isLogin) {
        const { user } = await signInWithEmailAndPassword(auth, email, password);
        const userRef = doc(db, 'users', user.uid);
        const userSnap = await getDoc(userRef);
        
        const isUserSuperAdmin = ADMIN_EMAILS.includes(user.email || '');

        if (!userSnap.exists() && !isUserSuperAdmin) {
          await auth.signOut();
          setError("Your account has been deleted by an administrator or does not exist. Please register (Sign Up) to use this application again.");
          setLoading(false);
          return;
        }

        let userRole = 'user';
        if (userSnap.exists()) {
          userRole = userSnap.data().role || 'user';
        }

        if (userRole !== 'admin' && !isUserSuperAdmin && (!roomSnap || !roomSnap.exists())) {
          setError(`Room ID "${cleanRoomId}" does not exist. Please check with your workspace administrator.`);
          setLoading(false);
          return;
        }

        if (userRole === 'admin' && roomRef && !roomSnap?.exists()) {
          await setDoc(roomRef, {
            id: cleanRoomId,
            ownerId: user.uid,
            createdAt: serverTimestamp()
          });
        }

        if (cleanRoomId) {
          await setDoc(userRef, {
            roomId: cleanRoomId
          }, { merge: true });
        } else if (isUserSuperAdmin) {
          const existingRoom = userSnap.exists() ? userSnap.data().roomId : null;
          if (!existingRoom) {
            await setDoc(userRef, {
              roomId: 'global'
            }, { merge: true });
          }
        }
      } else {
        localStorage.setItem('isRegistering', 'true');
        if (role === 'admin') {
          if (roomSnap.exists()) {
            const namePart = displayName.trim().toLowerCase().replace(/[^a-z0-9]/g, '');
            const sug1 = namePart ? `${cleanRoomId}-by-${namePart}` : `${cleanRoomId}-${Math.floor(100 + Math.random() * 900)}`;
            const sug2 = namePart ? `${namePart}-${cleanRoomId}` : `${cleanRoomId}-studio`;
            const sug3 = namePart ? `${namePart}-room` : `${cleanRoomId}-room-${Math.floor(10 + Math.random() * 90)}`;
            setRoomIdSuggestions([sug1, sug2, sug3]);
            setError(`Room ID "${cleanRoomId}" is already taken. Please create the room with a different Room ID. Here are some suggestions related to your name that are not taken:`);
            localStorage.removeItem('isRegistering');
            setLoading(false);
            return;
          }
        } else {
          if (!roomSnap.exists()) {
            setError(`Room ID "${cleanRoomId}" does not exist. Please verify with your workspace administrator.`);
            localStorage.removeItem('isRegistering');
            setLoading(false);
            return;
          }
        }

        let user;
        try {
          const signUpRes = await createUserWithEmailAndPassword(auth, email, password);
          user = signUpRes.user;
        } catch (signUpErr: any) {
          if (signUpErr.code === 'auth/email-already-in-use') {
            try {
              // Verify the user's password and check if they are a deleted account with leftover Auth entries
              const signInRes = await signInWithEmailAndPassword(auth, email, password);
              const userRef = doc(db, 'users', signInRes.user.uid);
              const userSnap = await getDoc(userRef);

              if (!userSnap.exists()) {
                // If their Firestore profile does not exist, they have been deleted.
                // Delete their orphaned Firebase Auth record so they can register completely fresh with a new UID!
                await signInRes.user.delete();
                
                // Now sign them up cleanly — this creates a brand new auth account with a brand-new, clean UID!
                const freshSignUpRes = await createUserWithEmailAndPassword(auth, email, password);
                user = freshSignUpRes.user;
              } else {
                // The profile is active and exists, so we don't allow duplicate registrations.
                throw new Error('This email address is already in use. If it belongs to you, please log in via the "ALREADY REGISTERED? LOG IN" link at the bottom or supply the correct password.');
              }
            } catch (signInErr: any) {
              if (signInErr.message && signInErr.message.includes('already in use')) {
                throw signInErr;
              }
              throw new Error('This email address is already in use. If it belongs to you, please log in via the "ALREADY REGISTERED? LOG IN" link at the bottom or supply the correct password.');
            }
          } else {
            throw signUpErr;
          }
        }

        await updateProfile(user, {
          displayName: displayName,
          photoURL: `https://api.dicebear.com/7.x/avataaars/svg?seed=${user.uid}`
        });

        if (role === 'admin') {
          await setDoc(roomRef, {
            id: cleanRoomId,
            ownerId: user.uid,
            createdAt: serverTimestamp()
          });
        }

        await setDoc(doc(db, 'users', user.uid), {
          uid: user.uid,
          displayName: displayName,
          email: email,
          photoURL: `https://api.dicebear.com/7.x/avataaars/svg?seed=${user.uid}`,
          status: 'online',
          lastSeen: serverTimestamp(),
          role: role,
          roomId: cleanRoomId,
          adminRoomId: role === 'admin' ? cleanRoomId : null
        });
        localStorage.removeItem('isRegistering');
      }
    } catch (err: any) {
      setError(err.message);
      localStorage.removeItem('isRegistering');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#0F1115] bg-radial-gradient relative overflow-y-auto custom-scrollbar-hidden">
      {/* Decorative Blur Spheres */}
      <div className="absolute top-[-10%] left-[-10%] w-[350px] h-[350px] bg-[#5865F2]/20 rounded-full blur-[100px] pointer-events-none" />
      <div className="absolute bottom-[-10%] right-[-10%] w-[350px] h-[350px] bg-[#23A559]/15 rounded-full blur-[100px] pointer-events-none" />

      <div className="min-h-screen w-full flex items-center justify-center p-4">
        <motion.div 
          initial={{ opacity: 0, y: 30 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ type: "spring", duration: 0.8 }}
          className="w-full max-w-[460px] bg-[#1E2024]/90 backdrop-blur-md p-6 md:p-10 rounded-2xl shadow-[0_20px_50px_rgba(0,0,0,0.6)] border border-[#2F3136] relative z-10 my-auto"
        >
        <div className="text-center mb-8">
          <div className="inline-flex items-center justify-center w-12 h-12 rounded-xl bg-[#5865F2]/10 border border-[#5865F2]/30 mb-4 shadow-[0_0_15px_rgba(88,101,242,0.2)]">
            <LogIn className="w-6 h-6 text-[#5865F2]" />
          </div>
          <h1 className="text-2xl md:text-3xl font-black text-white mb-2 tracking-tight uppercase">
            {isLogin ? 'Welcome back' : 'Get started'}
          </h1>
          <p className="text-[#949BA4] text-xs md:text-sm font-medium">
            {isLogin ? "We are so excited to see you again!" : "Join the modern study workspace!"}
          </p>
        </div>

        <form onSubmit={handleSubmit} className="space-y-6">
          {!isLogin ? (
            <div className="space-y-4 animate-in fade-in duration-300">
              {/* Dual-Role Registration Layout (Admin vs. User) */}
              <div>
                <label className="block text-[10px] font-black text-[#949BA4] uppercase mb-2 tracking-widest">Workspace Option</label>
                <div className="grid grid-cols-2 gap-2 bg-[#111214] p-1 rounded-xl border border-[#2F3136]">
                  <button
                    type="button"
                    onClick={() => { setRole('user'); setRoomIdSuggestions([]); setError(''); }}
                    className={`py-2 px-3 rounded-lg font-bold text-xs transition-all text-center ${role === 'user' ? 'bg-[#5865F2] text-white shadow-md' : 'text-[#949BA4] hover:text-white hover:bg-[#2F3136]/30'}`}
                  >
                    Join Room (User)
                  </button>
                  <button
                    type="button"
                    onClick={() => { setRole('admin'); setRoomIdSuggestions([]); setError(''); }}
                    className={`py-2 px-3 rounded-lg font-bold text-xs transition-all text-center ${role === 'admin' ? 'bg-[#5865F2] text-white shadow-md' : 'text-[#949BA4] hover:text-white hover:bg-[#2F3136]/30'}`}
                  >
                    Create Room (Admin)
                  </button>
                </div>
              </div>

              <div>
                <label className="block text-[10px] font-black text-[#949BA4] uppercase mb-2 tracking-widest">Display Name</label>
                <div className="relative">
                  <div className="absolute left-3.5 top-1/2 -translate-y-1/2 text-[#949BA4]">
                    <UserIcon className="w-4 h-4" />
                  </div>
                  <input 
                    type="text" 
                    value={displayName}
                    onChange={(e) => setDisplayName(e.target.value)}
                    placeholder="John Doe"
                    className="w-full bg-[#111214] text-white p-3 pl-11 rounded-xl outline-none focus:border-[#5865F2] transition-colors border border-[#2F3136] text-sm"
                    required
                  />
                </div>
              </div>

              {/* Room ID configuration for sign up */}
              <div>
                <label className="block text-[10px] font-black text-[#949BA4] uppercase mb-2 tracking-widest">
                  {role === 'admin' ? 'Desired Room ID' : 'Target Room ID'}
                </label>
                <input 
                  type="text" 
                  value={roomId}
                  onChange={(e) => {
                    setRoomId(e.target.value.toLowerCase().replace(/[^a-z0-9_-]/g, ''));
                    setRoomIdSuggestions([]);
                    setError('');
                  }}
                  placeholder={role === 'admin' ? "e.g. math-class-2" : "Enter Room ID to join"}
                  className="w-full bg-[#111214] text-white p-3 rounded-xl outline-none focus:border-[#5865F2] transition-colors border border-[#2F3136] font-mono text-xs tracking-wider"
                  required
                />
                {roomIdSuggestions.length > 0 && (
                  <div className="mt-2 p-3 bg-amber-500/10 border border-amber-500/20 rounded-xl text-xs text-white">
                    <span className="font-extrabold text-amber-500 block mb-1.5 uppercase tracking-wider text-[10px]">Room Suggestions:</span>
                    <div className="flex flex-wrap gap-2 mt-1">
                      {roomIdSuggestions.map((sug) => (
                        <button
                          key={sug}
                          type="button"
                          onClick={() => { setRoomId(sug); setRoomIdSuggestions([]); setError(''); }}
                          className="bg-[#111214] px-2.5 py-1 rounded-lg hover:bg-[#5865F2] hover:text-white transition-colors border border-[#2F3136] font-mono text-[10px]"
                        >
                          {sug}
                        </button>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            </div>
          ) : (
            <div className="space-y-4 animate-in fade-in duration-300">
              {/* Room ID configuration for login */}
              <div>
                <label className="block text-[10px] font-black text-[#949BA4] uppercase mb-2 tracking-widest">
                  Target Room ID {ADMIN_EMAILS.includes(email.trim().toLowerCase()) ? '(Optional)' : ''}
                </label>
                <input 
                  type="text" 
                  value={roomId}
                  onChange={(e) => {
                    setRoomId(e.target.value.toLowerCase().replace(/[^a-z0-9_-]/g, ''));
                    setRoomIdSuggestions([]);
                    setError('');
                  }}
                  placeholder={ADMIN_EMAILS.includes(email.trim().toLowerCase()) ? "Optional for Super Admin" : "Enter your Room ID"}
                  className="w-full bg-[#111214] text-white p-3 rounded-xl outline-none focus:border-[#5865F2] transition-colors border border-[#2F3136] font-mono text-xs tracking-wider"
                  required={!ADMIN_EMAILS.includes(email.trim().toLowerCase())}
                />
              </div>
            </div>
          )}

          <div>
            <label className="block text-[10px] font-black text-[#949BA4] uppercase mb-2 tracking-widest">Email Address</label>
            <div className="relative">
              <div className="absolute left-3.5 top-1/2 -translate-y-1/2 text-[#949BA4]">
                <Mail className="w-4 h-4" />
              </div>
              <input 
                type="email" 
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="you@example.com"
                className="w-full bg-[#111214] text-white p-3 pl-11 rounded-xl outline-none focus:border-[#5865F2] transition-colors border border-[#2F3136] text-sm"
                required
              />
            </div>
          </div>

          <div>
            <label className="block text-[10px] font-black text-[#949BA4] uppercase mb-2 tracking-widest">Password</label>
            <div className="relative">
              <div className="absolute left-3.5 top-1/2 -translate-y-1/2 text-[#949BA4]">
                <Lock className="w-4 h-4" />
              </div>
              <input 
                type="password" 
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="••••••••"
                className="w-full bg-[#111214] text-white p-3 pl-11 rounded-xl outline-none focus:border-[#5865F2] transition-colors border border-[#2F3136] text-sm"
                required
              />
            </div>
          </div>

          {error && (
            <div className="text-[#FA777C] text-xs bg-[#FA777C]/10 p-3 rounded-xl border border-[#FA777C]/20 font-bold flex items-center gap-2">
              <span className="w-1.5 h-1.5 rounded-full bg-[#FA777C] animate-ping shrink-0" />
              {error}
            </div>
          )}

          <button 
            type="submit" 
            disabled={loading}
            className="w-full bg-[#5865F2] hover:bg-[#4752C4] text-white p-3.5 rounded-xl font-bold transition-all flex items-center justify-center gap-2 disabled:opacity-50 active:scale-[0.98] mt-8 text-sm hover:shadow-lg hover:shadow-[#5865F2]/20"
          >
            {loading ? (
              <span className="w-5 h-5 border-2 border-white/30 border-t-white rounded-full animate-spin" />
            ) : (
              isLogin ? <><LogIn className="w-4 h-4" /> Sign In</> : <><UserPlus className="w-4 h-4" /> Register Profile</>
            )}
          </button>
        </form>

        <div className="mt-6 border-t border-[#2F3136]/50 pt-5 text-center">
          <button 
            onClick={() => {
              setIsLogin(!isLogin);
              setRoomIdSuggestions([]);
              setError('');
            }}
            className="text-[#5865F2] hover:text-[#4752C4] text-xs font-black uppercase tracking-widest transition-colors hover:underline"
          >
            {isLogin ? 'Need an account? Sign Up' : 'Already registered? Log In'}
          </button>
        </div>
      </motion.div>
    </div>
  </div>
  );
}
