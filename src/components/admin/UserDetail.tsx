import React, { useState, useEffect } from 'react';
import { useParams, Link, useNavigate } from 'react-router-dom';
import { db } from '../../lib/firebase';
import { doc, getDoc, collection, getDocs, orderBy, query, limit, deleteDoc } from 'firebase/firestore';
import { ArrowLeft, CheckCircle2, Clock, Trash2 } from 'lucide-react';
import { format, isToday, startOfDay } from 'date-fns';
import {
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
  Cell,
} from 'recharts';
import { useAuth } from '../../context/AuthContext';
import { ADMIN_EMAILS } from '../../lib/admin';
import { motion, AnimatePresence } from 'motion/react';
import { getApiUrl, fetchWithTimeout } from '../../lib/api';

export default function UserDetail() {
  const { userId } = useParams();
  const navigate = useNavigate();
  const [userProfile, setUserProfile] = useState<any>(null);
  const [todos, setTodos] = useState<any[]>([]);
  const [dailyStats, setDailyStats] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const { roomId, isSuperAdmin } = useAuth();

  const [confirmDeleteOpen, setConfirmDeleteOpen] = useState(false);
  const [toast, setToast] = useState<{ message: string; type: 'success' | 'error' } | null>(null);

  const showToast = (message: string, type: 'success' | 'error') => {
    setToast({ message, type });
  };

  useEffect(() => {
    if (toast) {
      const timer = setTimeout(() => setToast(null), 4000);
      return () => clearTimeout(timer);
    }
  }, [toast]);

  const isTargetSuperAdmin =
    !!userProfile && ADMIN_EMAILS.includes((userProfile.email || '').toLowerCase());
  const canDeleteUser =
    !!userProfile &&
    !isTargetSuperAdmin &&
    (isSuperAdmin || (userProfile.role !== 'admin' && userProfile.roomId === roomId));

  const executeDeleteUser = async () => {
    setConfirmDeleteOpen(false);
    if (!canDeleteUser || !userId) {
      showToast('This account is protected and cannot be removed.', 'error');
      return;
    }
    try {
      const subcolNames = ['todos', 'dailyStats', 'lastRead', 'mentions'];
      for (const sub of subcolNames) {
        try {
          const tempSnap = await getDocs(collection(db, 'users', userId, sub));
          await Promise.all(tempSnap.docs.map(d => deleteDoc(d.ref)));
        } catch (e) {}
      }

      let activeRoomsList: string[] = [];
      if (isSuperAdmin) {
        const roomsSnap = await getDocs(collection(db, 'rooms'));
        activeRoomsList = roomsSnap.docs.map(d => d.id);
      } else if (roomId) {
        activeRoomsList = [roomId];
      }

      for (const rid of activeRoomsList) {
        try {
          const roomTodos = await getDocs(collection(db, 'rooms', rid, 'users', userId, 'todos'));
          await Promise.all(roomTodos.docs.map(d => deleteDoc(d.ref)));

          const roomStats = await getDocs(collection(db, 'rooms', rid, 'users', userId!, 'dailyStats'));
          await Promise.all(roomStats.docs.map(d => deleteDoc(d.ref)));
        } catch (e) {}
      }

      await deleteDoc(doc(db, 'users', userId!));

      try {
        await fetchWithTimeout(getApiUrl('/api/admin/delete-user'), {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ uid: userId }),
        });
      } catch (apiErr) {
        console.error('Failed to delete user from Auth database:', apiErr);
      }

      showToast('User and all associated records removed.', 'success');
      setTimeout(() => navigate('/admin/users'), 1500);
    } catch (err: any) {
      console.error('Error deleting user profile:', err);
      const errMsg = err.code === 'permission-denied'
        ? 'You do not have permission to delete this user profile.'
        : (err.message || 'Operation failed.');
      showToast(errMsg, 'error');
    }
  };

  useEffect(() => {
    const fetchUserData = async () => {
      if (!userId || !roomId) {
        setLoading(false);
        return;
      }
      try {
        const userSnap = await getDoc(doc(db, 'users', userId));
        let userRoomId: string | null = null;
        if (userSnap.exists()) {
          const uData = userSnap.data();
          if (uData.roomId !== roomId && !isSuperAdmin) {
            setUserProfile(null);
            setLoading(false);
            return;
          }
          setUserProfile({ id: userSnap.id, ...uData });
          userRoomId = uData.roomId || null;
        } else {
          setUserProfile(null);
          setLoading(false);
          return;
        }

        let todosSnap;
        if (userRoomId) {
          todosSnap = await getDocs(query(collection(db, 'rooms', userRoomId, 'users', userId, 'todos'), orderBy('createdAt', 'desc')));
        } else {
          todosSnap = await getDocs(query(collection(db, 'users', userId, 'todos'), orderBy('createdAt', 'desc')));
        }
        setTodos(todosSnap.docs.map(doc => ({ id: doc.id, ...doc.data() })));

        let statsSnap;
        if (userRoomId) {
          statsSnap = await getDocs(query(
            collection(db, 'rooms', userRoomId, 'users', userId, 'dailyStats'),
            orderBy('date', 'desc'),
            limit(7)
          ));
        } else {
          statsSnap = await getDocs(query(
            collection(db, 'users', userId, 'dailyStats'),
            orderBy('date', 'desc'),
            limit(7)
          ));
        }

        const statsData = statsSnap.docs.map(doc => {
          const data = doc.data();
          return {
            day: new Date(data.date).toLocaleDateString('en-US', { weekday: 'short' }),
            count: data.tasksCompleted || 0,
            score: data.dailyPointScore || 0,
            date: data.date,
          };
        }).reverse();

        setDailyStats(statsData);
      } catch (err) {
        console.error('Error fetching user data:', err);
      } finally {
        setLoading(false);
      }
    };

    fetchUserData();
  }, [userId, roomId, isSuperAdmin]);

  if (loading) {
    return <div className="p-8 md:p-10 text-sm text-[var(--text-muted)]">Loading member details...</div>;
  }

  if (!userProfile) {
    return <div className="p-8 md:p-10 text-sm text-rose-500">User not found.</div>;
  }

  const activeTodos = todos.filter(t => {
    const createdDate = t.createdAt ? t.createdAt.toDate() : new Date();
    if (t.completed) {
      const completedDate = t.completedAt ? t.completedAt.toDate() : createdDate;
      return isToday(completedDate);
    }
    return true;
  });

  const getEffectiveDueDate = (todo: any) => {
    if (!todo.createdAt || todo.dueDate === 'someday' || !todo.dueDate) return todo.dueDate || 'someday';
    const createdDate = startOfDay(todo.createdAt.toDate());
    const today = startOfDay(new Date());

    if (todo.dueDate === 'tomorrow') return today > createdDate ? 'today' : 'tomorrow';
    if (todo.dueDate === 'today') return today > createdDate ? 'overdue' : 'today';
    return todo.dueDate;
  };

  const todayTodosCount = activeTodos.filter(t => {
    const effective = getEffectiveDueDate(t);
    return effective === 'today' || effective === 'overdue';
  });

  const completedCount = todayTodosCount.filter(t => t.completed).length;
  const pendingCount = todayTodosCount.filter(t => !t.completed).length;

  const chartData = dailyStats.length > 0 ? dailyStats : [
    { day: 'Mon', count: 0, score: 0 },
    { day: 'Tue', count: 0, score: 0 },
    { day: 'Wed', count: 0, score: 0 },
    { day: 'Thu', count: 0, score: 0 },
    { day: 'Fri', count: 0, score: 0 },
    { day: 'Sat', count: 0, score: 0 },
    { day: 'Sun', count: 0, score: 0 },
  ];

  return (
    <div className="px-5 py-8 md:px-10 md:py-10 space-y-8">
      <Link to="/admin/users" className="inline-flex items-center gap-1.5 text-sm text-[var(--text-muted)] hover:text-[var(--header-primary)] transition-colors">
        <ArrowLeft className="w-4 h-4" /> Back to users
      </Link>

      <div className="grid grid-cols-1 lg:grid-cols-[320px_1fr] gap-10">
        {/* Profile Column */}
        <aside className="space-y-8">
          <div className="space-y-6 pb-8 border-b border-[var(--border-subtle)]">
            <div className="flex items-center gap-4">
              {userProfile.photoURL ? (
                <img src={userProfile.photoURL} alt={userProfile.displayName} className="w-16 h-16 rounded-full object-cover border border-[var(--border-subtle)] shrink-0" />
              ) : (
                <div className="w-16 h-16 rounded-full bg-[var(--accent-soft)] text-[var(--accent)] text-xl font-semibold flex items-center justify-center shrink-0">
                  {(userProfile.displayName || 'U')[0].toUpperCase()}
                </div>
              )}
              <div className="min-w-0">
                <h3 className="text-lg font-semibold text-[var(--header-primary)] truncate">{userProfile.displayName}</h3>
                <p className="text-xs text-[var(--text-muted)] truncate">{userProfile.email}</p>
              </div>
            </div>

            <div className="divide-y divide-[var(--border-subtle)] border-t border-b border-[var(--border-subtle)]">
              <InfoRow label="Last active" value={userProfile.lastSeen ? format(userProfile.lastSeen.toDate(), 'MMM d, HH:mm') : 'N/A'} />
              <InfoRow label="Verification" value={userProfile.emailVerified ? 'Verified' : 'Unverified'} />
              <InfoRow label="Status" value={userProfile.status ? userProfile.status.charAt(0).toUpperCase() + userProfile.status.slice(1) : 'Offline'} />
            </div>

            {canDeleteUser ? (
              <button
                onClick={() => setConfirmDeleteOpen(true)}
                className="w-full rounded-full bg-rose-500/10 hover:bg-rose-500 text-rose-500 hover:text-white py-2.5 text-sm font-medium transition-colors flex items-center justify-center gap-2 cursor-pointer"
              >
                <Trash2 className="w-4 h-4" /> Remove user
              </button>
            ) : (
              <p className="text-xs text-center text-[var(--text-muted)] py-1">
                {isTargetSuperAdmin ? 'Super admin account is protected.' : 'Admin account cannot be removed here.'}
              </p>
            )}
          </div>

          <div className="space-y-4">
            <h4 className="text-xs font-medium text-[var(--text-muted)]">Today's summary</h4>
            <div className="grid grid-cols-2 gap-6">
              <div>
                <div className="text-3xl font-semibold font-mono tabular-nums text-[var(--accent)]">{completedCount}</div>
                <div className="text-xs text-[var(--text-muted)] mt-1">Completed</div>
              </div>
              <div>
                <div className="text-3xl font-semibold font-mono tabular-nums text-amber-500">{pendingCount}</div>
                <div className="text-xs text-[var(--text-muted)] mt-1">Pending</div>
              </div>
            </div>
          </div>
        </aside>

        {/* Stats & Task History */}
        <div className="space-y-10 min-w-0">
          <section className="space-y-4">
            <h4 className="text-base font-semibold text-[var(--header-primary)]">Recent scores</h4>
            <div className="bg-[var(--bg-secondary)] p-5 md:p-6 rounded-2xl border border-[var(--border-subtle)]">
              <div className="h-60 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={chartData}>
                    <CartesianGrid strokeDasharray="3 3" stroke="var(--border-subtle)" vertical={false} />
                    <XAxis dataKey="day" stroke="var(--text-muted)" axisLine={false} tickLine={false} fontSize={12} />
                    <YAxis stroke="var(--text-muted)" axisLine={false} tickLine={false} fontSize={12} />
                    <Tooltip
                      cursor={{ fill: 'var(--bg-modifier-hover)' }}
                      contentStyle={{
                        backgroundColor: 'var(--bg-floating)',
                        borderColor: 'var(--border-subtle)',
                        borderRadius: '12px',
                        color: 'var(--header-primary)',
                        fontSize: '12px',
                      }}
                    />
                    <Bar dataKey="score" radius={[6, 6, 0, 0]} name="Score">
                      {chartData.map((entry, index) => (
                        <Cell
                          key={`cell-${index}`}
                          fill={index === chartData.length - 1 ? 'var(--accent)' : 'var(--accent-soft)'}
                        />
                      ))}
                    </Bar>
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>
          </section>

          <section className="space-y-4">
            <div className="flex items-center justify-between">
              <h4 className="text-base font-semibold text-[var(--header-primary)]">Task history</h4>
              <span className="text-xs font-mono tabular-nums text-[var(--text-muted)]">{todos.length} total</span>
            </div>
            <div className="divide-y divide-[var(--border-subtle)] border-t border-b border-[var(--border-subtle)] max-h-96 overflow-y-auto custom-scrollbar">
              {todos.map((todo) => (
                <div key={todo.id} className="py-3.5 flex items-center gap-3.5">
                  <div className={`shrink-0 ${todo.completed ? 'text-[var(--accent)]' : 'text-[var(--text-muted)]'}`}>
                    {todo.completed ? <CheckCircle2 className="w-4 h-4" /> : <Clock className="w-4 h-4" />}
                  </div>
                  <div className="flex-1 min-w-0">
                    <div className={`text-sm truncate ${todo.completed ? 'text-[var(--text-muted)] line-through' : 'text-[var(--header-primary)]'}`}>
                      {todo.text}
                    </div>
                  </div>
                  <div className="text-xs text-[var(--text-muted)] font-mono shrink-0">
                    {todo.createdAt ? format(todo.createdAt.toDate(), 'MMM d') : '—'}
                  </div>
                </div>
              ))}
              {todos.length === 0 && (
                <div className="py-10 text-center text-[var(--text-muted)] text-sm">
                  No tasks recorded for this user.
                </div>
              )}
            </div>
          </section>
        </div>
      </div>

      {/* Toast */}
      <AnimatePresence>
        {toast && (
          <motion.div
            initial={{ opacity: 0, y: -16 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -16 }}
            className={`fixed top-5 right-5 z-[999] flex items-center gap-2 px-4 py-2.5 rounded-full border text-xs font-medium bg-[var(--bg-floating)] ${
              toast.type === 'success'
                ? 'text-[var(--accent)] border-[var(--accent)]/30'
                : 'text-rose-500 border-rose-500/30'
            }`}
          >
            <div className={`w-1.5 h-1.5 rounded-full ${toast.type === 'success' ? 'bg-[var(--accent)]' : 'bg-rose-500'}`} />
            {toast.message}
          </motion.div>
        )}
      </AnimatePresence>

      {/* Delete Modal */}
      <AnimatePresence>
        {confirmDeleteOpen && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-[2px] p-4">
            <motion.div
              initial={{ scale: 0.96, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              exit={{ scale: 0.96, opacity: 0 }}
              className="bg-[var(--bg-floating)] border border-[var(--border-subtle)] rounded-2xl max-w-md w-full p-6 space-y-5"
            >
              <div className="space-y-2">
                <h3 className="text-lg font-semibold text-[var(--header-primary)]">Remove user?</h3>
                <p className="text-sm text-[var(--text-muted)] leading-relaxed">
                  This permanently deletes <strong className="text-[var(--header-primary)]">{userProfile?.displayName}</strong> and all of their data across rooms.
                </p>
              </div>
              <div className="flex items-center justify-end gap-2.5">
                <button
                  type="button"
                  onClick={() => setConfirmDeleteOpen(false)}
                  className="eco-btn-soft px-4 py-2 text-xs"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={executeDeleteUser}
                  className="rounded-full bg-rose-500 hover:bg-rose-600 text-white px-4 py-2 text-xs font-medium transition-colors cursor-pointer"
                >
                  Delete permanently
                </button>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>
    </div>
  );
}

function InfoRow({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-center justify-between py-3 text-sm">
      <span className="text-[var(--text-muted)]">{label}</span>
      <span className="font-medium text-[var(--header-primary)]">{value}</span>
    </div>
  );
}
