import React, { useState, useEffect } from 'react';
import { useParams, Link, useNavigate } from 'react-router-dom';
import { db } from '../../lib/firebase';
import { doc, getDoc, collection, getDocs, orderBy, query, limit, deleteDoc } from 'firebase/firestore';
import { 
  ArrowLeft, 
  Mail, 
  Calendar, 
  MapPin, 
  Activity,
  CheckCircle2,
  Clock,
  MessageSquare,
  AlertCircle,
  Trash2
} from 'lucide-react';
import { format, isToday, startOfDay } from 'date-fns';
import { 
  BarChart, 
  Bar, 
  XAxis, 
  YAxis, 
  CartesianGrid, 
  Tooltip, 
  ResponsiveContainer,
  Cell
} from 'recharts';
import { useAuth } from '../../context/AuthContext';
import { motion, AnimatePresence } from 'motion/react';

export default function UserDetail() {
  const { userId } = useParams();
  const navigate = useNavigate();
  const [userProfile, setUserProfile] = useState<any>(null);
  const [todos, setTodos] = useState<any[]>([]);
  const [dailyStats, setDailyStats] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const { roomId, isSuperAdmin } = useAuth();

  // Dialog and notification states matching other admin views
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

  const executeDeleteUser = async () => {
    setConfirmDeleteOpen(false);
    try {
      // 1. Purge nested user collections
      const subcolNames = ['todos', 'dailyStats', 'lastRead', 'mentions'];
      for (const sub of subcolNames) {
        try {
          const tempSnap = await getDocs(collection(db, 'users', userId!, sub));
          await Promise.all(tempSnap.docs.map(d => deleteDoc(d.ref)));
        } catch (e) {
          // Ignore gracefully
        }
      }

      // 2. Fetch all rooms and clear their todos & progress stats
      const roomsSnap = await getDocs(collection(db, 'rooms'));
      const activeRoomsList = roomsSnap.docs.map(d => d.id);
      
      for (const rid of activeRoomsList) {
        try {
          const roomTodos = await getDocs(collection(db, 'rooms', rid, 'users', userId!, 'todos'));
          await Promise.all(roomTodos.docs.map(d => deleteDoc(d.ref)));

          const roomStats = await getDocs(collection(db, 'rooms', rid, 'users', userId!, 'dailyStats'));
          await Promise.all(roomStats.docs.map(d => deleteDoc(d.ref)));
        } catch (e) {
          // Ignore
        }
      }

      // 3. Purge main user document
      await deleteDoc(doc(db, 'users', userId!));

      // 4. Delete user from Firebase Auth via server API
      try {
        await fetch('/api/admin/delete-user', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ uid: userId })
        });
      } catch (apiErr) {
        console.error("Failed to delete user from Auth database:", apiErr);
      }

      showToast("Success: User and all associated datasets purged from core.", "success");
      
      // Delay navigation to let the success toast register
      setTimeout(() => navigate('/admin/users'), 1500);
    } catch (err: any) {
      console.error("Error deleting user profile:", err);
      const errMsg = err.code === 'permission-denied'
        ? "Access Refused: You do not have permission to delete this user profile."
        : (err.message || 'Operation failed.');
      showToast(errMsg, "error");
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
            // Not in the same room, unauthorized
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

        // Fetch Todos
        let todosSnap;
        if (userRoomId) {
          todosSnap = await getDocs(query(collection(db, 'rooms', userRoomId, 'users', userId, 'todos'), orderBy('createdAt', 'desc')));
        } else {
          todosSnap = await getDocs(query(collection(db, 'users', userId, 'todos'), orderBy('createdAt', 'desc')));
        }
        setTodos(todosSnap.docs.map(doc => ({ id: doc.id, ...doc.data() })));

        // Fetch Daily Stats for the trend chart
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
            date: data.date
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
  }, [userId]);

  if (loading) return (
    <div className="p-8 animate-pulse text-[var(--text-muted)]">Loading performance data...</div>
  );

  if (!userProfile) return (
    <div className="p-8 text-[#ED4245]">User not found.</div>
  );

  // Filtering logic for today's performance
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
    { day: 'Mon', count: 0 },
    { day: 'Tue', count: 0 },
    { day: 'Wed', count: 0 },
    { day: 'Thu', count: 0 },
    { day: 'Fri', count: 0 },
    { day: 'Sat', count: 0 },
    { day: 'Sun', count: 0 },
  ];

  return (
    <div className="p-4 md:p-8">
      <Link to="/admin/users" className="inline-flex items-center gap-2 text-[var(--text-muted)] hover:text-[var(--header-primary)] mb-6 md:mb-8 transition-colors text-xs md:text-sm font-semibold">
        <ArrowLeft className="w-4 h-4" /> Back to User List
      </Link>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 md:gap-8">
        {/* Profile Info */}
        <div className="lg:col-span-1 space-y-6 md:space-y-8">
          <div className="bg-[var(--bg-secondary)] p-6 md:p-8 rounded-2xl border border-[var(--border-subtle)] shadow-xl relative overflow-hidden">
            <div className="absolute top-0 left-0 w-full h-24 bg-[#5865F2]/10" />
            <div className="relative z-10 flex flex-col items-center">
              <img src={userProfile.photoURL} className="w-20 h-20 md:w-24 md:h-24 rounded-full border-4 border-[var(--bg-secondary)] object-cover shadow-2xl mb-4" />
              <h3 className="text-lg md:text-xl font-bold text-[var(--header-primary)] mb-1 text-center">{userProfile.displayName}</h3>
              <p className="text-xs md:text-sm text-[var(--text-muted)] mb-6 text-center truncate w-full">{userProfile.email}</p>
              
              <div className="w-full space-y-4 pt-6 border-t border-[var(--border-subtle)]">
                <InfoRow icon={<Clock className="w-4 h-4" />} label="Last Active" value={userProfile.lastSeen ? format(userProfile.lastSeen.toDate(), 'MMM d, HH:mm') : 'N/A'} />
                <InfoRow icon={<Mail className="w-4 h-4" />} label="Verification" value={userProfile.emailVerified ? 'Verified' : 'Unverified'} />
                <InfoRow icon={<Activity className="w-4 h-4" />} label="Status" value={userProfile.status || 'Offline'} />
              </div>

              <div className="w-full pt-6 border-t border-[var(--border-subtle)] mt-4">
                <button
                  onClick={() => setConfirmDeleteOpen(true)}
                  className="w-full bg-[#ED4245]/10 hover:bg-[#ED4245] text-[#ED4245] hover:text-white py-2.5 rounded-xl text-[10px] md:text-xs font-black uppercase tracking-wider transition-all flex items-center justify-center gap-2 border border-[#ED4245]/20"
                >
                  <Trash2 className="w-4 h-4" /> Delete User from Room
                </button>
              </div>
            </div>
          </div>

          <div className="bg-[var(--bg-secondary)] p-6 md:p-8 rounded-2xl border border-[var(--border-subtle)] shadow-xl">
            <h4 className="font-bold text-[var(--header-primary)] mb-6 uppercase text-xs tracking-widest">Today's Performance</h4>
            <div className="grid grid-cols-2 gap-4">
              <div className="p-4 bg-[var(--bg-modifier-hover)] rounded-xl border border-[var(--border-subtle)]">
                <div className="text-2xl font-black text-[#23A559] mb-1">{completedCount}</div>
                <div className="text-[10px] font-bold text-[var(--text-muted)] uppercase tracking-wider">Completed</div>
              </div>
              <div className="p-4 bg-[var(--bg-modifier-hover)] rounded-xl border border-[var(--border-subtle)]">
                <div className="text-2xl font-black text-[#D97706] mb-1">{pendingCount}</div>
                <div className="text-[10px] font-bold text-[var(--text-muted)] uppercase tracking-wider">Pending</div>
              </div>
            </div>
          </div>
        </div>

        {/* performance stats */}
        <div className="lg:col-span-2 space-y-6 md:space-y-8">
          <div className="bg-[var(--bg-secondary)] p-6 md:p-8 rounded-2xl border border-[var(--border-subtle)] shadow-xl">
            <h4 className="font-bold text-[var(--header-primary)] mb-8">Productivity Trend (Last 7 Sessions)</h4>
            <div className="h-64 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={chartData}>
                  <CartesianGrid strokeDasharray="3 3" stroke="var(--border-subtle)" vertical={false} />
                  <XAxis dataKey="day" stroke="var(--text-muted)" axisLine={false} tickLine={false} fontSize={12} />
                  <YAxis stroke="var(--text-muted)" axisLine={false} tickLine={false} fontSize={12} />
                  <Tooltip 
                    cursor={{ fill: 'var(--bg-modifier-hover)' }}
                    contentStyle={{ backgroundColor: 'var(--bg-tertiary)', borderColor: 'var(--border-subtle)', color: 'var(--text-normal)' }}
                  />
                  <Bar dataKey="score" radius={[4, 4, 0, 0]} name="Score">
                    {chartData.map((entry, index) => (
                      <Cell key={`cell-${index}`} fill={index === chartData.length - 1 ? '#5865F2' : '#5865F260'} />
                    ))}
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            </div>
          </div>

          <div className="bg-[var(--bg-secondary)] rounded-2xl border border-[var(--border-subtle)] shadow-xl overflow-hidden">
            <div className="p-6 border-b border-[var(--border-subtle)] flex items-center justify-between">
              <h4 className="font-bold text-[var(--header-primary)]">Full Task History</h4>
              <span className="px-2 py-1 bg-[#5865F2]/10 text-[#5865F2] text-[10px] font-black rounded uppercase">
                {todos.length} TOTAL
              </span>
            </div>
            <div className="max-h-96 overflow-y-auto custom-scrollbar">
              {todos.map((todo) => (
                <div key={todo.id} className="p-4 border-b border-[var(--border-subtle)] flex items-center gap-4 hover:bg-[var(--bg-modifier-hover)] transition-colors group">
                  <div className={`p-2 rounded-lg ${todo.completed ? 'bg-[#23A559]/10 text-[#23A559]' : 'bg-[var(--bg-modifier-hover)] text-[var(--text-muted)]'}`}>
                    {todo.completed ? <CheckCircle2 className="w-4 h-4" /> : <Clock className="w-4 h-4" />}
                  </div>
                  <div className="flex-1 min-w-0">
                    <div className={`text-sm ${todo.completed ? 'text-[var(--text-muted)] line-through' : 'text-[var(--text-normal)]'}`}>
                      {todo.text}
                    </div>
                    <div className="text-[10px] text-[var(--text-muted)] flex items-center gap-2 mt-1">
                      {todo.createdAt ? format(todo.createdAt.toDate(), 'MMM d, yyyy HH:mm') : 'N/A'}
                    </div>
                  </div>
                </div>
              ))}
              {todos.length === 0 && (
                <div className="p-12 text-center text-[var(--text-muted)] italic text-sm">
                  No tasks recorded for this user.
                </div>
              )}
            </div>
          </div>
        </div>
      </div>

      {/* Toast Notification */}
      <AnimatePresence>
        {toast && (
          <motion.div
            initial={{ opacity: 0, y: -20 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -20 }}
            className={`fixed top-4 right-4 z-[999] flex items-center gap-2 px-4 py-3 rounded-xl shadow-2xl border text-xs font-bold uppercase tracking-wider ${
              toast.type === 'success' 
                ? 'bg-[#23A559]/20 text-[#23A559] border-[#23A559]/40 bg-zinc-950' 
                : 'bg-[#ED4245]/20 text-[#ED4245] border-[#ED4245]/40 bg-zinc-950'
            }`}
          >
            <div className={`w-2 h-2 rounded-full ${toast.type === 'success' ? 'bg-[#23A559]' : 'bg-[#ED4245]'}`} />
            {toast.message}
          </motion.div>
        )}
      </AnimatePresence>

      {/* Delete User Modal */}
      <AnimatePresence>
        {confirmDeleteOpen && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-xs p-4 text-left">
            <motion.div
              initial={{ scale: 0.95, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              exit={{ scale: 0.95, opacity: 0 }}
              className="bg-[var(--bg-secondary)] border border-[var(--border-subtle)] rounded-2xl max-w-md w-full p-6 shadow-2xl"
            >
              <div className="flex items-center gap-3 text-[#ED4245] mb-4">
                <Trash2 className="w-6 h-6" />
                <h3 className="text-lg font-bold uppercase tracking-wide">Purge User Profile</h3>
              </div>
              <p className="text-sm text-[var(--text-normal)] mb-6 leading-relaxed">
                Are you absolutely sure you want to <span className="text-[#ED4245] font-black underline">PERMANENTLY</span> delete <strong className="text-[var(--header-primary)]">"{userProfile?.displayName}"</strong>? This will wipe their profile document and all data across all channels/rooms from the database entirely.
              </p>
              <div className="flex items-center justify-end gap-3 font-semibold">
                <button
                  type="button"
                  onClick={() => setConfirmDeleteOpen(false)}
                  className="px-4 py-2 text-xs bg-[var(--bg-tertiary)] border border-[var(--border-subtle)] text-[var(--text-muted)] hover:text-[var(--header-primary)] hover:border-[var(--text-normal)] rounded-xl transition-all uppercase tracking-wider"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={executeDeleteUser}
                  className="px-4 py-2 text-xs bg-[#ED4245] text-white hover:bg-[#c93235] rounded-xl transition-all uppercase tracking-wider"
                >
                  Confirm Delete
                </button>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>
    </div>
  );
}

function InfoRow({ icon, label, value }: { icon: React.ReactNode, label: string, value: string }) {
  return (
    <div className="flex items-center justify-between text-sm">
      <div className="flex items-center gap-3 text-[var(--text-muted)]">
        {icon}
        <span>{label}</span>
      </div>
      <span className="font-bold text-[var(--header-primary)]">{value}</span>
    </div>
  );
}
