import React, { useState, useEffect } from 'react';
import { db } from '../../lib/firebase';
import { collection, query, getDocs, where } from 'firebase/firestore';
import { format, subDays } from 'date-fns';
import { ArrowRight } from 'lucide-react';
import { Link } from 'react-router-dom';
import {
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
  AreaChart,
  Area,
} from 'recharts';
import { useAuth } from '../../context/AuthContext';
import { ADMIN_EMAILS } from '../../lib/admin';

export default function AdminDashboard() {
  const [stats, setStats] = useState({
    totalUsers: 0,
    todayTasks: 0,
    totalMessages: 0,
    activeToday: 0,
  });
  const [recentUsers, setRecentUsers] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [chartData, setChartData] = useState<
    Array<{ dateKey: string; name: string; fullDate: string; users: number; tasks: number }>
  >([]);
  const [chartMetric, setChartMetric] = useState<'users' | 'tasks'>('users');
  const { roomId, adminRoomId } = useAuth();
  const activeRoomId = roomId || adminRoomId;

  useEffect(() => {
    let cancelled = false;

    const fetchStats = async () => {
      if (!activeRoomId) {
        setLoading(false);
        return;
      }
      setLoading(true);
      try {
        let allRoomUsers: any[] = [];

        if (activeRoomId === 'global') {
          const allSnap = await getDocs(collection(db, 'users'));
          allRoomUsers = allSnap.docs
            .map(doc => ({ id: doc.id, ...(doc.data() as any) }))
            .filter((u: any) => !u.roomId || u.roomId === 'global');
        } else {
          const usersSnap = await getDocs(query(collection(db, 'users'), where('roomId', '==', activeRoomId)));
          allRoomUsers = usersSnap.docs.map(doc => ({ id: doc.id, ...(doc.data() as any) }));
        }

        const regularUsers = allRoomUsers.filter(u => !ADMIN_EMAILS.includes((u.email || '').toLowerCase()) && u.role !== 'admin');
        const regularUserIdSet = new Set(regularUsers.map(u => u.id));

        const sortedRoomUsers = [...regularUsers].sort((a, b) => {
          const aTime = a.lastSeen?.toDate ? a.lastSeen.toDate().getTime() : (a.lastSeen ? new Date(a.lastSeen).getTime() : 0);
          const bTime = b.lastSeen?.toDate ? b.lastSeen.toDate().getTime() : (b.lastSeen ? new Date(b.lastSeen).getTime() : 0);
          return bTime - aTime;
        });
        const recentUsersList = sortedRoomUsers.slice(0, 5);

        let totalMessages = 0;
        try {
          const channelsSnap = await getDocs(collection(db, 'rooms', activeRoomId, 'channels'));
          for (const channelDoc of channelsSnap.docs) {
            try {
              const messagesSnap = await getDocs(collection(db, 'rooms', activeRoomId, 'channels', channelDoc.id, 'messages'));
              totalMessages += messagesSnap.size;
            } catch (msgErr) {
              console.warn(`[AdminDashboard] Unable to read messages for rooms/${activeRoomId}/channels/${channelDoc.id}:`, msgErr);
            }
          }
        } catch (chErr) {
          console.warn(`[AdminDashboard] Unable to read channels for rooms/${activeRoomId}:`, chErr);
        }

        // Exact last 7 local calendar dates (oldest -> today)
        const last7Days = Array.from({ length: 7 }, (_, idx) => {
          const dateObj = subDays(new Date(), 6 - idx);
          return {
            dateKey: format(dateObj, 'yyyy-MM-dd'),
            name: format(dateObj, 'EEE'),
            fullDate: format(dateObj, 'EEE, MMM d'),
          };
        });
        const last7DateKeys = last7Days.map(d => d.dateKey);
        const todayStr = last7DateKeys[last7DateKeys.length - 1];

        const dailyBuckets = new Map<string, { userIds: Set<string>; tasks: number }>();
        last7Days.forEach(d => {
          dailyBuckets.set(d.dateKey, { userIds: new Set<string>(), tasks: 0 });
        });

        let todayTasks = 0;

        try {
          // Single-field `in` query fetches strictly the real records from the last 7 days
          const statsQuery = query(
            collection(db, 'rooms', activeRoomId, 'globalDailyStats'),
            where('date', 'in', last7DateKeys)
          );
          const statsSnap = await getDocs(statsQuery);

          statsSnap.docs.forEach(docSnap => {
            const data = docSnap.data();
            const userId = typeof data.userId === 'string' ? data.userId : '';
            const rawDate = typeof data.date === 'string' ? data.date.slice(0, 10) : '';

            if (!regularUserIdSet.has(userId)) return;
            const bucket = dailyBuckets.get(rawDate);
            if (!bucket) return;

            const realTasksCompleted =
              typeof data.tasksCompleted === 'number' && Number.isFinite(data.tasksCompleted)
                ? Math.max(0, Math.round(data.tasksCompleted))
                : 0;

            // Count each user once per date only if they logged real activity that day
            const hasActivity =
              realTasksCompleted > 0 ||
              (typeof data.studyHours === 'number' && data.studyHours > 0) ||
              (typeof data.flashcardsRevision === 'number' && data.flashcardsRevision > 0) ||
              (typeof data.practiceQuestions === 'number' && data.practiceQuestions > 0) ||
              (typeof data.dailyPointScore === 'number' && data.dailyPointScore > 0);

            if (hasActivity) {
              bucket.userIds.add(userId);
            }
            bucket.tasks += realTasksCompleted;

            if (rawDate === todayStr) {
              todayTasks += realTasksCompleted;
            }
          });
        } catch (statsErr) {
          console.warn(`[AdminDashboard] Unable to read globalDailyStats for rooms/${activeRoomId}:`, statsErr);
        }

        const orderedChartData = last7Days.map(d => {
          const bucket = dailyBuckets.get(d.dateKey)!;
          return {
            dateKey: d.dateKey,
            name: d.name,
            fullDate: d.fullDate,
            users: bucket.userIds.size,
            tasks: bucket.tasks,
          };
        });

        if (!cancelled) {
          setChartData(orderedChartData);
          setStats({
            totalUsers: regularUsers.length,
            todayTasks,
            totalMessages,
            activeToday: regularUsers.filter(user => {
              const lastSeen = user.lastSeen?.toDate ? user.lastSeen.toDate() : (user.lastSeen ? new Date(user.lastSeen) : null);
              return lastSeen && new Date().getTime() - lastSeen.getTime() < 24 * 60 * 60 * 1000;
            }).length,
          });
          setRecentUsers(recentUsersList);
        }
      } catch (err) {
        console.error('Error fetching admin stats:', err);
      } finally {
        if (!cancelled) {
          setLoading(false);
        }
      }
    };

    fetchStats();
    return () => {
      cancelled = true;
    };
  }, [activeRoomId]);

  const activeRate = stats.totalUsers > 0 ? Math.round((stats.activeToday / stats.totalUsers) * 100) : 0;

  return (
    <div className="px-5 py-8 md:px-10 md:py-10 space-y-10 overflow-x-hidden">
      <header className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 pb-6 border-b border-[var(--border-subtle)]">
        <div className="space-y-1">
          <h2 className="text-2xl md:text-3xl font-semibold text-[var(--header-primary)] tracking-tight">Overview</h2>
          <p className="text-sm text-[var(--text-muted)]">Track room participation, activity, and daily tasks.</p>
        </div>
        <span className="text-xs font-mono text-[var(--text-muted)]">
          Room <strong className="text-[var(--header-primary)] font-medium">{roomId || 'N/A'}</strong>
        </span>
      </header>

      {/* Open Hairline Stats Row */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-8 pb-8 border-b border-[var(--border-subtle)]">
        <StatBlock label="Total members" value={loading ? '—' : stats.totalUsers.toString()} note="Non-admin accounts" />
        <StatBlock label="Active today" value={loading ? '—' : stats.activeToday.toString()} note={`${activeRate}% of room`} accent />
        <StatBlock label="Messages sent" value={loading ? '—' : stats.totalMessages.toLocaleString()} note="Across channels" />
        <StatBlock label="Tasks completed" value={loading ? '—' : stats.todayTasks.toLocaleString()} note="Today" />
      </div>

      {/* Main Split */}
      <div className="grid grid-cols-1 lg:grid-cols-[1.6fr_1fr] gap-10">
        {/* Activity Chart */}
        <section className="space-y-5">
          <div className="flex items-center justify-between gap-4">
            <div>
              <h3 className="text-base font-semibold text-[var(--header-primary)]">Weekly activity</h3>
              <p className="text-xs text-[var(--text-muted)] mt-0.5">Real records from the last 7 days</p>
            </div>
            <div className="flex items-center gap-1 rounded-full bg-[var(--bg-secondary)] border border-[var(--border-subtle)] p-0.5">
              {([
                { key: 'users' as const, label: 'Users' },
                { key: 'tasks' as const, label: 'Tasks' },
              ]).map(tab => (
                <button
                  key={tab.key}
                  type="button"
                  onClick={() => setChartMetric(tab.key)}
                  className={`px-3 py-1 rounded-full text-xs font-medium transition-colors cursor-pointer ${
                    chartMetric === tab.key
                      ? 'bg-[var(--accent-soft)] text-[var(--accent)]'
                      : 'text-[var(--text-muted)] hover:text-[var(--header-primary)]'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>
          </div>
          <div className="bg-[var(--bg-secondary)] p-5 md:p-6 rounded-2xl border border-[var(--border-subtle)]">
            <div className="h-64 md:h-72 w-full min-h-0">
              {loading ? (
                <div className="h-full flex items-center justify-center text-xs text-[var(--text-muted)]">
                  Loading real activity...
                </div>
              ) : (
                <ResponsiveContainer width="100%" height="100%" minWidth={0}>
                  <AreaChart data={chartData}>
                    <defs>
                      <linearGradient id="ecoActivityFill" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="5%" stopColor="var(--accent)" stopOpacity={0.18} />
                        <stop offset="95%" stopColor="var(--accent)" stopOpacity={0} />
                      </linearGradient>
                    </defs>
                    <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="var(--border-subtle)" />
                    <XAxis dataKey="name" stroke="var(--text-muted)" fontSize={12} tickLine={false} axisLine={false} />
                    <YAxis
                      stroke="var(--text-muted)"
                      fontSize={12}
                      tickLine={false}
                      axisLine={false}
                      allowDecimals={false}
                      domain={[0, (dataMax: number) => Math.max(dataMax, 1)]}
                    />
                    <Tooltip
                      content={({ active, payload }) => {
                        if (!active || !payload || payload.length === 0) return null;
                        const point = payload[0].payload as {
                          fullDate: string;
                          users: number;
                          tasks: number;
                        };
                        return (
                          <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-floating)] px-3.5 py-2.5 text-xs space-y-1 shadow-lg">
                            <p className="font-semibold text-[var(--header-primary)]">{point.fullDate}</p>
                            <p className="text-[var(--text-muted)]">
                              Active users:{' '}
                              <span className="font-mono font-medium text-[var(--accent)]">
                                {point.users}
                              </span>
                            </p>
                            <p className="text-[var(--text-muted)]">
                              Tasks completed:{' '}
                              <span className="font-mono font-medium text-[var(--header-primary)]">
                                {point.tasks}
                              </span>
                            </p>
                          </div>
                        );
                      }}
                    />
                    <Area
                      type="monotone"
                      dataKey={chartMetric}
                      stroke="var(--accent)"
                      fillOpacity={1}
                      fill="url(#ecoActivityFill)"
                      strokeWidth={2}
                      dot={{ r: 3, fill: 'var(--accent)', strokeWidth: 0 }}
                      activeDot={{ r: 5, fill: 'var(--accent)', strokeWidth: 0 }}
                    />
                  </AreaChart>
                </ResponsiveContainer>
              )}
            </div>
            {!loading && chartData.every(d => d.users === 0 && d.tasks === 0) && (
              <p className="text-center text-xs text-[var(--text-muted)] mt-2">
                No recorded member activity in the last 7 days.
              </p>
            )}
          </div>
        </section>

        {/* Recent Logins */}
        <section className="space-y-4">
          <div className="flex items-center justify-between">
            <h3 className="text-base font-semibold text-[var(--header-primary)]">Recent activity</h3>
            <Link to="/admin/users" className="text-xs font-medium text-[var(--accent)] hover:opacity-80 transition-opacity flex items-center gap-1">
              View all <ArrowRight className="w-3.5 h-3.5" />
            </Link>
          </div>

          <div className="divide-y divide-[var(--border-subtle)] border-t border-b border-[var(--border-subtle)]">
            {recentUsers.length === 0 ? (
              <p className="py-10 text-center text-sm text-[var(--text-muted)]">No recent activity yet.</p>
            ) : (
              recentUsers.map((u) => (
                <Link
                  key={u.id}
                  to={`/admin/user/${u.id}`}
                  className="flex items-center gap-3.5 py-3.5 hover:bg-[var(--header-primary)]/[0.025] transition-colors group"
                >
                  {u.photoURL ? (
                    <img src={u.photoURL} alt={u.displayName} className="w-9 h-9 rounded-full object-cover border border-[var(--border-subtle)] shrink-0" />
                  ) : (
                    <div className="w-9 h-9 rounded-full bg-[var(--accent-soft)] text-[var(--accent)] text-xs font-semibold flex items-center justify-center shrink-0">
                      {(u.displayName || 'U')[0].toUpperCase()}
                    </div>
                  )}
                  <div className="flex-1 min-w-0">
                    <div className="text-sm font-medium text-[var(--header-primary)] truncate">{u.displayName}</div>
                    <div className="text-xs text-[var(--text-muted)] truncate">{u.email}</div>
                  </div>
                  <ArrowRight className="w-4 h-4 text-[var(--text-muted)] opacity-0 group-hover:opacity-100 transition-opacity shrink-0" />
                </Link>
              ))
            )}
          </div>
        </section>
      </div>
    </div>
  );
}

function StatBlock({ label, value, note, accent = false }: { label: string; value: string; note: string; accent?: boolean }) {
  return (
    <div className="space-y-1.5">
      <p className="text-xs text-[var(--text-muted)]">{label}</p>
      <p className={`text-3xl md:text-4xl font-semibold font-mono tabular-nums tracking-tight ${accent ? 'text-[var(--accent)]' : 'text-[var(--header-primary)]'}`}>
        {value}
      </p>
      <p className="text-xs text-[var(--text-muted)]/80">{note}</p>
    </div>
  );
}
