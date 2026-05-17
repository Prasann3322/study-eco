import React, { useState, useEffect } from 'react';
import { useParams, Link } from 'react-router-dom';
import { db } from '../../lib/firebase';
import { doc, getDoc, collection, getDocs, orderBy, query, limit } from 'firebase/firestore';
import { 
  ArrowLeft, 
  Mail, 
  Calendar, 
  MapPin, 
  Activity,
  CheckCircle2,
  Clock,
  MessageSquare,
  AlertCircle
} from 'lucide-react';
import { format } from 'date-fns';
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

export default function UserDetail() {
  const { userId } = useParams();
  const [userProfile, setUserProfile] = useState<any>(null);
  const [todos, setTodos] = useState<any[]>([]);
  const [dailyStats, setDailyStats] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const fetchUserData = async () => {
      if (!userId) return;
      try {
        const userSnap = await getDoc(doc(db, 'users', userId));
        if (userSnap.exists()) {
          setUserProfile({ id: userSnap.id, ...userSnap.data() });
        }

        // Fetch Todos
        const todosSnap = await getDocs(query(collection(db, 'users', userId, 'todos'), orderBy('createdAt', 'desc')));
        setTodos(todosSnap.docs.map(doc => ({ id: doc.id, ...doc.data() })));

        // Fetch Daily Stats for the trend chart
        const statsSnap = await getDocs(query(
          collection(db, 'users', userId, 'dailyStats'),
          orderBy('date', 'desc'),
          limit(7)
        ));
        
        const statsData = statsSnap.docs.map(doc => {
          const data = doc.data();
          return {
            day: new Date(data.date).toLocaleDateString('en-US', { weekday: 'short' }),
            count: data.scoreBreakdown?.tasks || 0,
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
    <div className="p-8 animate-pulse text-[#949BA4]">Loading performance data...</div>
  );

  if (!userProfile) return (
    <div className="p-8 text-[#F23F42]">User not found.</div>
  );

  const completedCount = todos.filter(t => t.completed).length;
  const pendingCount = todos.length - completedCount;
  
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
    <div className="p-8">
      <Link to="/admin/users" className="inline-flex items-center gap-2 text-[#949BA4] hover:text-white mb-8 transition-colors text-sm font-medium">
        <ArrowLeft className="w-4 h-4" /> Back to User List
      </Link>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-8">
        {/* Profile Info */}
        <div className="lg:col-span-1 space-y-8">
          <div className="bg-[#1A1D1F] p-8 rounded-2xl border border-white/5 shadow-xl relative overflow-hidden">
            <div className="absolute top-0 left-0 w-full h-24 bg-[#5865F2]/10" />
            <div className="relative z-10 flex flex-col items-center">
              <img src={userProfile.photoURL} className="w-24 h-24 rounded-full border-4 border-[#1A1D1F] object-cover shadow-2xl mb-4" />
              <h3 className="text-xl font-bold text-white mb-1">{userProfile.displayName}</h3>
              <p className="text-sm text-[#949BA4] mb-6">{userProfile.email}</p>
              
              <div className="w-full space-y-4 pt-6 border-t border-white/5">
                <InfoRow icon={<Clock className="w-4 h-4" />} label="Last Active" value={userProfile.lastSeen ? format(userProfile.lastSeen.toDate(), 'MMM d, HH:mm') : 'N/A'} />
                <InfoRow icon={<Mail className="w-4 h-4" />} label="Verification" value={userProfile.emailVerified ? 'Verified' : 'Unverified'} />
                <InfoRow icon={<Activity className="w-4 h-4" />} label="Status" value={userProfile.status || 'Offline'} />
              </div>
            </div>
          </div>

          <div className="bg-[#1A1D1F] p-8 rounded-2xl border border-white/5 shadow-xl">
            <h4 className="font-bold text-white mb-6 uppercase text-xs tracking-widest text-[#949BA4]">Today's Performance</h4>
            <div className="grid grid-cols-2 gap-4">
              <div className="p-4 bg-white/5 rounded-xl border border-white/5">
                <div className="text-2xl font-black text-[#23A559] mb-1">{completedCount}</div>
                <div className="text-[10px] font-bold text-[#949BA4] uppercase tracking-wider">Completed</div>
              </div>
              <div className="p-4 bg-white/5 rounded-xl border border-white/5">
                <div className="text-2xl font-black text-[#FEE75C] mb-1">{pendingCount}</div>
                <div className="text-[10px) font-bold text-[#949BA4] uppercase tracking-wider">Pending</div>
              </div>
            </div>
          </div>
        </div>

        {/* performance stats */}
        <div className="lg:col-span-2 space-y-8">
          <div className="bg-[#1A1D1F] p-8 rounded-2xl border border-white/5 shadow-xl">
            <h4 className="font-bold text-white mb-8">Productivity Trend (Last 7 Sessions)</h4>
            <div className="h-64 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={chartData}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#2E3338" vertical={false} />
                  <XAxis dataKey="day" stroke="#949BA4" axisLine={false} tickLine={false} fontSize={12} />
                  <YAxis stroke="#949BA4" axisLine={false} tickLine={false} fontSize={12} />
                  <Tooltip 
                    cursor={{ fill: '#ffffff05' }}
                    contentStyle={{ backgroundColor: '#1A1D1F', borderColor: '#2E3338', color: '#fff' }}
                  />
                  <Bar dataKey="score" radius={[4, 4, 0, 0]} name="Score">
                    {chartData.map((entry, index) => (
                      <Cell key={`cell-${index}`} fill={index === chartData.length - 1 ? '#5865F2' : '#2E3338'} />
                    ))}
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            </div>
          </div>

          <div className="bg-[#1A1D1F] rounded-2xl border border-white/5 shadow-xl overflow-hidden">
            <div className="p-6 border-b border-white/5 flex items-center justify-between">
              <h4 className="font-bold text-white">Full Task History</h4>
              <span className="px-2 py-1 bg-[#5865F2]/10 text-[#5865F2] text-[10px] font-black rounded uppercase">
                {todos.length} TOTAL
              </span>
            </div>
            <div className="max-h-96 overflow-y-auto custom-scrollbar">
              {todos.map((todo) => (
                <div key={todo.id} className="p-4 border-b border-white/5 flex items-center gap-4 hover:bg-white/[0.02] transition-colors group">
                  <div className={`p-2 rounded-lg ${todo.completed ? 'bg-[#23A559]/10 text-[#23A559]' : 'bg-white/5 text-[#949BA4]'}`}>
                    {todo.completed ? <CheckCircle2 className="w-4 h-4" /> : <Clock className="w-4 h-4" />}
                  </div>
                  <div className="flex-1 min-w-0">
                    <div className={`text-sm ${todo.completed ? 'text-[#949BA4] line-through' : 'text-white'}`}>
                      {todo.text}
                    </div>
                    <div className="text-[10px] text-[#949BA4] flex items-center gap-2 mt-1">
                      {todo.createdAt ? format(todo.createdAt.toDate(), 'MMM d, yyyy HH:mm') : 'N/A'}
                    </div>
                  </div>
                </div>
              ))}
              {todos.length === 0 && (
                <div className="p-12 text-center text-[#949BA4] italic text-sm">
                  No tasks recorded for this user.
                </div>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

function InfoRow({ icon, label, value }: { icon: React.ReactNode, label: string, value: string }) {
  return (
    <div className="flex items-center justify-between text-sm">
      <div className="flex items-center gap-3 text-[#949BA4]">
        {icon}
        <span>{label}</span>
      </div>
      <span className="font-bold text-white">{value}</span>
    </div>
  );
}
