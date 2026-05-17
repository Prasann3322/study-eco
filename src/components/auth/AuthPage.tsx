import React, { useState } from 'react';
import { 
  signInWithEmailAndPassword, 
  createUserWithEmailAndPassword, 
  updateProfile 
} from 'firebase/auth';
import { auth } from '../../lib/firebase';
import { motion } from 'motion/react';
import { LogIn, UserPlus, Mail, Lock, User as UserIcon } from 'lucide-react';

export default function AuthPage() {
  const [isLogin, setIsLogin] = useState(true);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setError('');

    try {
      if (isLogin) {
        await signInWithEmailAndPassword(auth, email, password);
      } else {
        const { user } = await createUserWithEmailAndPassword(auth, email, password);
        await updateProfile(user, {
          displayName: displayName,
          photoURL: `https://api.dicebear.com/7.x/avataaars/svg?seed=${user.uid}`
        });
      }
    } catch (err: any) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-[var(--bg-tertiary)] flex items-center justify-center p-4">
      <motion.div 
        initial={{ opacity: 0, y: 20 }}
        animate={{ opacity: 1, y: 0 }}
        className="w-full max-w-[480px] bg-[var(--bg-primary)] p-8 rounded-lg shadow-[0_8px_32px_rgba(0,0,0,0.4)] border border-[var(--border-subtle)]"
      >
        <div className="text-center mb-8">
          <h1 className="text-2xl font-bold text-[var(--header-primary)] mb-2 tracking-tight">
            {isLogin ? 'Welcome back!' : 'Create an account'}
          </h1>
          <p className="text-[var(--text-muted)] text-sm">
            {isLogin ? "We're so excited to see you again!" : "Join our community today!"}
          </p>
        </div>

        <form onSubmit={handleSubmit} className="space-y-5">
          {!isLogin && (
            <div>
              <label className="block text-[11px] font-bold text-[var(--text-muted)] uppercase mb-2 tracking-wider">Display Name</label>
              <div className="relative">
                <div className="absolute left-3 top-1/2 -translate-y-1/2 text-[var(--text-muted)]">
                  <UserIcon className="w-5 h-5" />
                </div>
                <input 
                  type="text" 
                  value={displayName}
                  onChange={(e) => setDisplayName(e.target.value)}
                  className="w-full bg-[var(--bg-secondary)] text-[var(--text-normal)] p-2.5 pl-10 rounded outline-none focus:ring-1 focus:ring-[#5865F2] transition-all border border-[var(--border-subtle)]"
                  required
                />
              </div>
            </div>
          )}

          <div>
            <label className="block text-[11px] font-bold text-[var(--text-muted)] uppercase mb-2 tracking-wider">Email</label>
            <div className="relative">
              <div className="absolute left-3 top-1/2 -translate-y-1/2 text-[var(--text-muted)]">
                <Mail className="w-5 h-5" />
              </div>
              <input 
                type="email" 
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className="w-full bg-[var(--bg-secondary)] text-[var(--text-normal)] p-2.5 pl-10 rounded outline-none focus:ring-1 focus:ring-[#5865F2] transition-all border border-[var(--border-subtle)]"
                required
              />
            </div>
          </div>

          <div>
            <label className="block text-[11px] font-bold text-[var(--text-muted)] uppercase mb-2 tracking-wider">Password</label>
            <div className="relative">
              <div className="absolute left-3 top-1/2 -translate-y-1/2 text-[var(--text-muted)]">
                <Lock className="w-5 h-5" />
              </div>
              <input 
                type="password" 
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className="w-full bg-[var(--bg-secondary)] text-[var(--text-normal)] p-2.5 pl-10 rounded outline-none focus:ring-1 focus:ring-[#5865F2] transition-all border border-[var(--border-subtle)]"
                required
              />
            </div>
          </div>

          {error && <p className="text-[#FA777C] text-[13px] bg-[#FA777C]/10 p-2 rounded border border-[#FA777C]/20">{error}</p>}

          <button 
            type="submit" 
            disabled={loading}
            className="w-full bg-[#5865F2] text-white p-3 rounded font-bold hover:bg-[#4752C4] transition-all flex items-center justify-center gap-2 disabled:opacity-50 active:scale-[0.98]"
          >
            {loading ? (
              <span className="w-5 h-5 border-2 border-white/30 border-t-white rounded-full animate-spin" />
            ) : (
              isLogin ? <><LogIn className="w-5 h-5" /> Log In</> : <><UserPlus className="w-5 h-5" /> Sign Up</>
            )}
          </button>
        </form>

        <button 
          onClick={() => setIsLogin(!isLogin)}
          className="mt-4 text-[#00A8FC] text-sm hover:underline w-full text-center transition-colors"
        >
          {isLogin ? 'Need an account? Register' : 'Already have an account?'}
        </button>
      </motion.div>
    </div>
  );
}
