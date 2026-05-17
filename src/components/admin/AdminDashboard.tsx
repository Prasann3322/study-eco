import React, { useState, useEffect } from 'react';
import { db } from '../../lib/firebase';
import { collection, query, getDocs, limit, orderBy } from 'firebase/firestore';
import { 
  Users, 
  CheckCircle2, 
  MessageCircle, 
  TrendingUp,
  ArrowRight,
  User as UserIcon
} from 'lucide-react';
import { motion } from 'motion/react';
import { Link } from 'react-router-dom';
import { 
  LineChart, 
  Line, 
  XAxis, 
  YAxis, 
  CartesianGrid, 
  Tooltip, 
  ResponsiveContainer,
  AreaChart,
  Area
} from 'recharts';

export default function AdminDashboard() {
  const [stats, setStats] = useState({
    totalUsers: 0,
    totalTasks: 0,
    totalMessages: 0,
    activeToday: 0
  });
  const [recentUsers, setRecentUsers] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [chartData, setChartData] = useState<any[]>([]);

  useEffect(() => {
    // ... same useEffect content ...
    const fetchStats = async () => {
      try {
        const usersSnap = await getDocs(collection(db, 'users'));
        const recentSnap = await getDocs(query(collection(db, 'users'), orderBy('lastSeen', 'desc'), limit(5)));
        
        // Fetch all channels to count messages
        const channelsSnap = await getDocs(collection(db, 'channels'));
        let totalMessages = 0;
        
        // This is a bit heavy but okay for an admin panel with limited channels
        for (const channelDoc of channelsSnap.docs) {
          const messagesSnap = await getDocs(collection(db, 'channels', channelDoc.id, 'messages'));
          totalMessages += messagesSnap.size;
        }

        // Fetch globalDailyStats to get task completion and chart data
        const statsSnap = await getDocs(collection(db, 'globalDailyStats'));
        let totalTasks = 0;
        const dailyDataMap = new Map();

        statsSnap.docs.forEach(doc => {
          const data = doc.data();
          totalTasks += data.scoreBreakdown?.tasks || 0;
          
          if (data.date) {
            const dateObj = new Date(data.date);
            const dayName = dateObj.toLocaleDateString('en-US', { weekday: 'short' });
            const current = dailyDataMap.get(dayName) || { users: 0, tasks: 0 };
            current.users += 1;
            current.tasks += data.scoreBreakdown?.tasks || 0;
            dailyDataMap.set(dayName, current);
          }
        });

        // Prepare chart data for the last 7 days
        const days = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
        const today = new Date().getDay();
        const orderedChartData = [];
        for (let i = 6; i >= 0; i--) {
          const dayIdx = (today - i + 7) % 7;
          const dayName = days[dayIdx];
          const data = dailyDataMap.get(dayName) || { users: 0, tasks: 0 };
          orderedChartData.push({ name: dayName, ...data });
        }
        setChartData(orderedChartData);

        setStats({
          totalUsers: usersSnap.size,
          totalTasks: totalTasks,
          totalMessages: totalMessages,
          activeToday: usersSnap.docs.filter(doc => {
            const lastSeen = doc.data().lastSeen?.toDate();
            return lastSeen && new Date().getTime() - lastSeen.getTime() < 24 * 60 * 60 * 1000;
          }).length
        });

        setRecentUsers(recentSnap.docs.map(doc => ({ id: doc.id, ...doc.data() })));
      } catch (err) {
        console.error('Error fetching admin stats:', err);
      } finally {
        setLoading(false);
      }
    };

    fetchStats();
  }, []);

  return (
    <div className="p-4 md:p-8 overflow-x-hidden">
      <header className="mb-6 md:mb-10">
        <h2 className="text-2xl md:text-3xl font-bold text-[var(--header-primary)] mb-1 md:mb-2">System Overview</h2>
        <p className="text-xs md:text-sm text-[var(--text-muted)]">Track your application's growth and user engagement.</p>
      </header>

      {/* Stats Grid */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 md:gap-6 mb-8 md:mb-10">
        <StatCard 
          icon={<Users className="w-5 h-5 md:w-6 md:h-6 text-[#5865F2]" />}
          label="Total Users"
          value={stats.totalUsers.toString()}
          trend={stats.totalUsers > 0 ? `+${stats.totalUsers}%` : '0%'}
        />
        <StatCard 
          icon={<CheckCircle2 className="w-5 h-5 md:w-6 md:h-6 text-[#23A559]" />}
          label="Active Today"
          value={stats.activeToday.toString()}
          trend={stats.totalUsers > 0 ? `${Math.round((stats.activeToday / stats.totalUsers) * 100)}%` : '0%'}
        />
        <StatCard 
          icon={<MessageCircle className="w-5 h-5 md:w-6 md:h-6 text-[#ED4245]" />}
          label="Messages Sent"
          value={stats.totalMessages.toLocaleString()}
          trend="Live"
        />
        <StatCard 
          icon={<TrendingUp className="w-5 h-5 md:w-6 md:h-6 text-[#D97706]" />}
          label="Daily Tasks"
          value={stats.totalTasks.toLocaleString()}
          trend="Total"
        />
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 md:gap-8">
        {/* Chart Column */}
        <div className="lg:col-span-2 space-y-6 md:space-y-8">
          <div className="bg-[var(--bg-secondary)] p-4 md:p-6 rounded-2xl border border-[var(--border-subtle)] shadow-xl overflow-hidden">
            <h3 className="text-base md:text-lg font-bold text-[var(--header-primary)] mb-4 md:mb-6">User Activity</h3>
            <div className="h-64 md:h-80 w-full min-h-0">
              <ResponsiveContainer width="100%" height="100%" minWidth={0}>
                <AreaChart data={chartData}>
                  <defs>
                    <linearGradient id="colorUsers" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor="#5865F2" stopOpacity={0.3}/>
                      <stop offset="95%" stopColor="#5865F2" stopOpacity={0}/>
                    </linearGradient>
                  </defs>
                  <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="var(--border-subtle)" />
                  <XAxis dataKey="name" stroke="var(--text-muted)" fontSize={12} tickLine={false} axisLine={false} />
                  <YAxis stroke="var(--text-muted)" fontSize={12} tickLine={false} axisLine={false} />
                  <Tooltip 
                    contentStyle={{ backgroundColor: 'var(--bg-tertiary)', borderColor: 'var(--border-subtle)', color: 'var(--text-normal)' }}
                    itemStyle={{ color: '#5865F2' }}
                  />
                  <Area type="monotone" dataKey="users" stroke="#5865F2" fillOpacity={1} fill="url(#colorUsers)" strokeWidth={3} />
                </AreaChart>
              </ResponsiveContainer>
            </div>
          </div>
        </div>

        {/* Sidebar Column: Recent Users */}
        <div className="space-y-6 md:space-y-8">
          <div className="bg-[var(--bg-secondary)] p-4 md:p-6 rounded-2xl border border-[var(--border-subtle)] shadow-xl">
            <div className="flex items-center justify-between mb-4 md:mb-6">
              <h3 className="text-base md:text-lg font-bold text-[var(--header-primary)]">Recent Logins</h3>
              <Link to="/admin/users" className="text-[#5865F2] text-xs md:text-sm font-medium hover:underline flex items-center gap-1">
                View All <ArrowRight className="w-3 h-3 md:w-4 md:h-4" />
              </Link>
            </div>

            <div className="space-y-3 md:space-y-4">
              {recentUsers.map((u, i) => (
                <div key={u.id} className="flex items-center gap-2 md:gap-3 p-2 md:p-3 rounded-xl hover:bg-[var(--bg-modifier-hover)] transition-colors group">
                  <img src={u.photoURL} className="w-8 h-8 md:w-10 md:h-10 rounded-full object-cover" />
                  <div className="flex-1 min-w-0">
                    <div className="text-xs md:text-sm font-bold text-[var(--text-normal)] truncate">{u.displayName}</div>
                    <div className="text-[10px] md:text-xs text-[var(--text-muted)] truncate">{u.email}</div>
                  </div>
                  <Link to={`/admin/user/${u.id}`} className="opacity-0 lg:group-hover:opacity-100 p-1.5 md:p-2 bg-[#5865F2]/10 text-[#5865F2] rounded-lg transition-all shrink-0">
                    <UserIcon className="w-3 h-3 md:w-4 md:h-4" />
                  </Link>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

function StatCard({ icon, label, value, trend }: { icon: React.ReactNode, label: string, value: string, trend: string }) {
  return (
    <div className="bg-[var(--bg-secondary)] p-4 md:p-6 rounded-2xl border border-[var(--border-subtle)] shadow-xl lg:hover:translate-y-[-4px] transition-all group">
      <div className="flex items-center justify-between mb-3 md:mb-4">
        <div className="p-2 md:p-3 bg-[var(--bg-modifier-hover)] rounded-xl lg:group-hover:bg-[var(--bg-modifier-selected)] transition-colors">
          {icon}
        </div>
        <span className={`text-[8px] md:text-[10px] font-bold px-1.5 md:px-2 py-0.5 md:py-1 rounded-full ${trend.startsWith('+') ? 'bg-[#23A559]/20 text-[#23A559]' : 'bg-[#ED4245]/20 text-[#ED4245]'}`}>
          {trend}
        </span>
      </div>
      <div className="text-xl md:text-2xl font-black text-[var(--header-primary)] mb-1">{value}</div>
      <div className="text-[10px] md:text-xs font-bold text-[var(--text-muted)] uppercase tracking-wider">{label}</div>
    </div>
  );
}
