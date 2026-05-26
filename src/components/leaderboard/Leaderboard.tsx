import React, { useState, useEffect, useMemo } from 'react';
import { db, auth } from '../../lib/firebase';
import { collection, query, where, onSnapshot, limit, Timestamp, orderBy } from 'firebase/firestore';
import { motion, AnimatePresence } from 'motion/react';
import { useAuth } from '../../context/AuthContext';
import { 
  X,
  Trophy, 
  Medal, 
  Crown, 
  Star, 
  Activity, 
  TrendingUp, 
  Zap,
  ArrowUpRight,
  User as UserIcon,
  Search,
  Timer,
  Gauge,
  Cpu,
  History,
  ShieldCheck
} from 'lucide-react';
import { 
  format, 
  startOfWeek, 
  endOfWeek, 
  startOfMonth, 
  endOfMonth, 
  isToday,
  parse,
  eachDayOfInterval,
  isSameDay
} from 'date-fns';
import { Tooltip } from 'react-tooltip';
import 'react-tooltip/dist/react-tooltip.css';

import { ADMIN_EMAILS } from '../../lib/admin';

interface StatDoc {
  id: string;
  userId: string;
  userDisplayName: string;
  userPhotoURL: string | null;
  dailyPointScore: number;
  flashcardsRevision?: number;
  ankiRevision?: number;
  practiceQuestions?: number;
  studyHours?: number;
  scoreBreakdown: {
    tasks: number;
    flashcards?: number;
    anki?: number;
    questions: number;
    hours: number;
  };
  date: string;
  updatedAt: Timestamp;
}

export default function Leaderboard({ onClose }: { onClose?: () => void }) {
  const { user: authUser, impersonatedUser, roomId } = useAuth();
  const user = impersonatedUser || authUser;
  
  const [allStats, setAllStats] = useState<StatDoc[]>([]);
  const [allUsers, setAllUsers] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [activeTab, setActiveTab] = useState<'daily' | 'weekly' | 'monthly' | 'all-time'>('daily');
  const [hoveredDayIdx, setHoveredDayIdx] = useState<number | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [currentDate, setCurrentDate] = useState(new Date());

  const todayStr = useMemo(() => format(currentDate, 'yyyy-MM-dd'), [currentDate]);

  useEffect(() => {
    // Refresh date every minute to handle day/week/month transitions
    const timer = setInterval(() => {
      const now = new Date();
      if (now.getDate() !== currentDate.getDate()) {
        setCurrentDate(now);
      }
    }, 60000);
    return () => clearInterval(timer);
  }, [currentDate]);

  useEffect(() => {
    if (!roomId) return;

    // Sync Users belonging to the current room
    const usersQ = query(
      collection(db, 'users'),
      where('roomId', '==', roomId),
      limit(500)
    );
    const unsubscribeUsers = onSnapshot(usersQ, (snapshot) => {
      const users = snapshot.docs
        .map(doc => ({
          uid: doc.id,
          ...doc.data()
        }))
        .filter((u: any) => !ADMIN_EMAILS.includes(u.email) && u.role !== 'admin');
      setAllUsers(users);
    }, (err) => {
      console.warn('[Leaderboard] Error subscribing to users list:', err);
    });

    const q = query(
      collection(db, 'rooms', roomId, 'globalDailyStats'),
      orderBy('date', 'desc'),
      limit(1000)
    );

    const unsubscribeStats = onSnapshot(q, (snapshot) => {
      const stats = snapshot.docs.map(doc => ({
        id: doc.id,
        ...doc.data()
      })) as StatDoc[];
      setAllStats(stats);
      setLoading(false);
    }, (error) => {
      console.error("Leaderboard Sync Error:", error);
      setLoading(false);
    });

    return () => {
      unsubscribeUsers();
      unsubscribeStats();
    };
  }, [roomId]);

  const aggregatedRanks = useMemo(() => {
    const dailyMap = new Map<string, any>();
    const weeklyMap = new Map<string, any>();
    const monthlyMap = new Map<string, any>();
    const allTimeMap = new Map<string, any>();

    // For win tracking
    const dayWinners = new Map<string, { userId: string; score: number }>();

    // Pre-initialize maps with all users (default 0 points)
    const breakdownAggregation = {
      daily: new Map<string, any>(),
      weekly: new Map<string, any>(),
      monthly: new Map<string, any>(),
      allTime: new Map<string, any>(),
    };

    allUsers.forEach(user => {
      const baseObj = {
        userId: user.uid,
        name: user.displayName || 'Unknown Driver',
        photo: user.photoURL,
        total: 0,
        entries: 0,
        wins: 0,
        breakdown: { tasks: 0, flashcards: 0, questions: 0, hours: 0 }
      };

      const baseBreakdown = { hours: 0, flashcards: 0, questions: 0 };

      dailyMap.set(user.uid, { ...baseObj });
      weeklyMap.set(user.uid, { ...baseObj });
      monthlyMap.set(user.uid, { ...baseObj });
      allTimeMap.set(user.uid, { ...baseObj });

      breakdownAggregation.daily.set(user.uid, { ...baseBreakdown });
      breakdownAggregation.weekly.set(user.uid, { ...baseBreakdown });
      breakdownAggregation.monthly.set(user.uid, { ...baseBreakdown });
      breakdownAggregation.allTime.set(user.uid, { ...baseBreakdown });
    });

    // Week structure: Sunday to Saturday
    const weekStart = startOfWeek(currentDate, { weekStartsOn: 0 }).getTime();
    const weekEnd = endOfWeek(currentDate, { weekStartsOn: 0 }).getTime();
    const monthStart = startOfMonth(currentDate).getTime();
    const monthEnd = endOfMonth(currentDate).getTime();

    // First pass: Deduplicate stats by user and date, keeping only the latest updated record
    const uniqueStatsMap = new Map<string, StatDoc>();
    allStats.forEach(stat => {
      const key = `${stat.userId}_${stat.date}`;
      const existing = uniqueStatsMap.get(key);
      const statTime = stat.updatedAt?.toMillis() || 0;
      const existingTime = existing?.updatedAt?.toMillis() || 0;
      
      if (!existing || statTime > existingTime) {
        uniqueStatsMap.set(key, stat);
      }
    });

    const uniqueStats = Array.from(uniqueStatsMap.values());

    // Second pass: Calculate points and daily winners
    uniqueStats.forEach(stat => {
      const statDate = parse(stat.date, 'yyyy-MM-dd', new Date());
      const statTime = statDate.getTime();
      
      const statScore = Number(stat.dailyPointScore) || 0;
      
      // Ensure the statistic belongs to a valid non-admin user (in allUsers)
      const isRegisteredUser = allUsers.some(u => u.uid === stat.userId);
      if (isRegisteredUser) {
        // Track potential winner for this specific day
        const currentDayWinner = dayWinners.get(stat.date);
        if (!currentDayWinner || statScore > currentDayWinner.score) {
          dayWinners.set(stat.date, { userId: stat.userId, score: statScore });
        }
      }

      const updateData = (map: Map<string, any>, breakdownMap: Map<string, any>, isPeriodMatch: boolean, isExactDay: boolean) => {
        const userStats = map.get(stat.userId);
        const bStats = breakdownMap.get(stat.userId);
        
        if (userStats && bStats && (isPeriodMatch || isExactDay)) {
          userStats.total += statScore;
          userStats.entries += 1;
          
          bStats.hours += Number(stat.studyHours) || 0;
          bStats.flashcards += Number(stat.flashcardsRevision || stat.ankiRevision) || 0;
          bStats.questions += Number(stat.practiceQuestions) || 0;
        }
      };

      updateData(allTimeMap, breakdownAggregation.allTime, true, false);
      updateData(monthlyMap, breakdownAggregation.monthly, statTime >= monthStart && statTime <= monthEnd, false);
      updateData(weeklyMap, breakdownAggregation.weekly, statTime >= weekStart && statTime <= weekEnd, false);
      updateData(dailyMap, breakdownAggregation.daily, stat.date === todayStr, false);
    });

    // Second pass: Attribute wins (only for current week/month)
    dayWinners.forEach((winner, date) => {
      const winnerDate = parse(date, 'yyyy-MM-dd', new Date());
      const winnerTime = winnerDate.getTime();

      if (winnerTime >= weekStart && winnerTime <= weekEnd) {
        const user = weeklyMap.get(winner.userId);
        if (user) user.wins += 1;
      }
      if (winnerTime >= monthStart && winnerTime <= monthEnd) {
        const user = monthlyMap.get(winner.userId);
        if (user) user.wins += 1;
      }
    });

    const sortFn = (a: any, b: any) => b.total - a.total;

    // Weekly Champions Calculation (Sunday to Saturday)
    const sunStart = startOfWeek(currentDate, { weekStartsOn: 0 });
    const satEnd = endOfWeek(currentDate, { weekStartsOn: 0 });
    const weekDays = eachDayOfInterval({ start: sunStart, end: satEnd });
    
    const weekChampions = weekDays.map(day => {
      const dateKey = format(day, 'yyyy-MM-dd');
      const winner = dayWinners.get(dateKey);
      const user = winner ? allUsers.find(u => u.uid === winner.userId) : null;
      return {
        date: day,
        winner: user ? {
          name: user.displayName || 'TBD',
          photo: user.photoURL,
          score: winner?.score || 0
        } : null
      };
    });

    return {
      daily: Array.from(dailyMap.values()).sort(sortFn),
      weekly: Array.from(weeklyMap.values()).sort(sortFn),
      monthly: Array.from(monthlyMap.values()).sort(sortFn),
      allTime: Array.from(allTimeMap.values()).sort(sortFn),
      breakdowns: breakdownAggregation,
      weekChampions
    };
  }, [allStats, todayStr, allUsers, currentDate]);

  const currentRanking = useMemo(() => {
    let list = aggregatedRanks[activeTab === 'all-time' ? 'allTime' : activeTab];
    if (searchQuery.trim()) {
      list = list.filter(u => u.name.toLowerCase().includes(searchQuery.toLowerCase()));
    }
    return list.slice(0, 100);
  }, [aggregatedRanks, activeTab, searchQuery]);

  const currentBreakdowns = aggregatedRanks.breakdowns[activeTab === 'all-time' ? 'allTime' : activeTab];

  const getPerfLevel = (score: number) => {
    let avg = score;
    if (activeTab === 'weekly') avg = score / 7;
    if (activeTab === 'monthly') avg = score / 30;
    if (activeTab === 'all-time') avg = score / 100;

    if (avg < 40) return { label: 'Rookie', color: 'var(--text-muted)', class: 'bg-[var(--bg-modifier-hover)] text-[var(--text-muted)]' };
    if (avg < 70) return { label: 'Disciplined', color: 'var(--color-discord-blurple)', class: 'bg-[#5865F2]/10 text-[#5865F2]' };
    if (avg < 85) return { label: 'Elite', color: '#23A559', class: 'bg-[#23A559]/10 text-[#23A559]' };
    if (avg < 95) return { label: 'Master', color: '#D97706', class: 'bg-[#D97706]/10 text-[#D97706]' };
    return { label: 'Legendary', color: '#ED4245', class: 'bg-[#ED4245]/10 text-[#ED4245]' };
  };

  const getEffectiveStatus = (user: any) => {
    if (!user) return 'offline';
    if (user.status === 'offline') return 'offline';
    if (!user.lastSeen) return 'offline';

    const lastSeenDate = (user.lastSeen as any)?.toDate?.() || new Date(user.lastSeen as any);
    const diff = (new Date().getTime() - lastSeenDate.getTime()) / 1000;
    
    if (diff > 60) return 'offline'; // Heartbeat lost, mark as offline
    return user.status || 'online';
  };

  const getStatusColor = (status: string) => {
    switch (status) {
      case 'online': return 'bg-[#23A559]';
      case 'busy': return 'bg-[#F23F43]';
      case 'idle': return 'bg-[#F0B232]';
      default: return 'bg-[#949BA4]';
    }
  };

  const top3 = currentRanking.slice(0, 3);

  return (
    <div className="bg-[var(--bg-secondary)] rounded-3xl border border-[var(--border-subtle)] overflow-hidden flex flex-col shadow-2xl h-full relative font-sans group/board">
      <Tooltip 
        id="leaderboard-tooltip" 
        className="!bg-[#111214] !text-[var(--text-normal)] !p-3 !rounded-xl !border !border-[var(--border-subtle)] !shadow-2xl !z-[200] !font-sans !text-[11px]" 
      />
      {/* Background Subtle Gradient */}
      <div className="absolute inset-0 bg-gradient-to-br from-[#5865F2]/5 via-transparent to-transparent pointer-events-none" />
      
      {/* Main Header */}
      <div className="p-5 pb-4 relative z-10 border-b border-[var(--border-subtle)]">
        <div className="flex flex-col gap-4">
          <div className="flex items-start justify-between">
            <div className="space-y-0.5">
              <div className="flex items-center gap-2 text-[#5865F2]">
                <Trophy className="w-4 h-4" />
                <span className="text-[10px] font-bold uppercase tracking-widest">Global Rankings</span>
              </div>
              <h2 className="text-2xl font-extrabold text-[var(--header-primary)] tracking-tight">
                Leaderboard
              </h2>
            </div>
            
            <div className="flex items-center gap-3">
              {onClose && (
                <button 
                  onClick={onClose}
                  className="p-2 bg-[var(--bg-tertiary)] hover:bg-[#ED4245] hover:text-white rounded-xl text-[var(--text-muted)] transition-all group/close"
                  title="Close"
                >
                  <X className="w-4 h-4" />
                </button>
              )}
            </div>
          </div>

          <div className="flex flex-col lg:flex-row gap-3 items-center">
            <div className="flex-1 flex flex-col gap-2 w-full">
              <div className="flex items-center p-1 bg-[var(--bg-tertiary)] rounded-xl w-full">
                {(['daily', 'weekly', 'monthly', 'all-time'] as const).map((tab) => (
                  <button
                    key={tab}
                    onClick={() => setActiveTab(tab)}
                    className={`flex-1 relative px-3 py-1.5 rounded-lg text-[11px] font-bold transition-all duration-200 flex items-center justify-center gap-2 ${
                      activeTab === tab 
                        ? 'bg-[var(--bg-modifier-selected)] text-[var(--header-primary)] shadow-sm' 
                        : 'text-[var(--text-muted)] hover:text-[var(--header-primary)] hover:bg-[var(--bg-modifier-hover)]'
                    }`}
                  >
                    <span className="relative z-10 capitalize">
                      {tab === 'all-time' ? 'All Time' : tab}
                    </span>
                  </button>
                ))}
              </div>
              <div className="flex items-center justify-start gap-2 px-1">
                <Timer className="w-3 h-3 text-[var(--text-muted)]" />
                <span className="text-[9px] font-bold text-[var(--text-muted)] uppercase tracking-tight">
                  {activeTab === 'daily' && `Today: ${format(currentDate, 'PPP')}`}
                  {activeTab === 'weekly' && `Week: ${format(startOfWeek(currentDate, { weekStartsOn: 0 }), 'MMM d')} - ${format(endOfWeek(currentDate, { weekStartsOn: 0 }), 'MMM d')}`}
                  {activeTab === 'monthly' && `Month: ${format(currentDate, 'MMMM yyyy')}`}
                  {activeTab === 'all-time' && 'Lifetime Totals'}
                </span>
              </div>
            </div>
            
            <div className="relative w-full lg:w-64 self-start lg:mt-0">
              <input 
                type="text"
                placeholder="Find a member..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="w-full bg-[var(--bg-tertiary)] border-none focus:ring-2 focus:ring-[#5865F2]/30 rounded-xl py-2 pl-10 pr-4 text-xs text-[var(--text-normal)] outline-none transition-all placeholder:text-[var(--text-muted)]/30 shadow-inner"
              />
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-[var(--text-muted)] opacity-50" />
            </div>
          </div>
        </div>
      </div>

      {/* Podium Section */}
      {!loading && currentRanking.length > 0 && !searchQuery && activeTab !== 'weekly' && (
        <div className="px-4 md:px-8 py-3 md:py-6 bg-[var(--bg-secondary)] border-b border-[var(--border-subtle)] relative overflow-hidden">
          <div className="absolute inset-0 bg-gradient-to-t from-[var(--bg-tertiary)]/50 to-transparent pointer-events-none" />
          
          <div className="flex items-end justify-center gap-3 md:gap-6 max-w-2xl mx-auto relative z-10">
            {/* P2 */}
            {top3[1] && (
              <div className="flex-1 flex flex-col items-center gap-1 md:gap-2 group cursor-pointer transition-all hover:-translate-y-1">
                <div className="relative">
                  <div className="w-10 h-10 md:w-14 md:h-14 rounded-2xl border-2 border-slate-400 p-0.5 md:p-1 bg-[var(--bg-tertiary)] overflow-hidden shadow-lg group-hover:shadow-slate-400/20 transition-all">
                    <img src={top3[1].photo || `https://ui-avatars.com/api/?name=${top3[1].name}&background=64748b&color=fff`} className="w-full h-full rounded-xl object-cover" alt="" />
                  </div>
                  <div className="absolute -top-1.5 -right-1.5 md:-top-2 md:-right-2 bg-slate-400 text-[#1E1F22] text-[8px] md:text-[9px] font-bold w-4 h-4 md:w-5 md:h-5 flex items-center justify-center rounded-lg shadow-lg">2</div>
                </div>
                <div className="text-center">
                  <p className="text-[9px] md:text-[11px] font-bold text-[var(--header-primary)] truncate max-w-[65px] md:max-w-[100px]">{top3[1].name}</p>
                  <p className="text-[10px] md:text-sm font-black text-slate-400 leading-none">{top3[1].total}</p>
                </div>
              </div>
            )}

            {/* P1 */}
            {top3[0] && (
              <div className="flex-1 flex flex-col items-center gap-1.5 md:gap-3 translate-y-[-6px] md:translate-y-[-10px] group cursor-pointer transition-all hover:-translate-y-3">
                <Crown className="w-5 h-5 md:w-7 md:h-7 text-[#FEE75C] drop-shadow-[0_0_10px_rgba(254,231,92,0.4)]" />
                <div className="relative">
                  <div className="w-14 h-14 md:w-20 md:h-20 rounded-3xl border-4 border-[#5865F2] p-1 md:p-1.5 bg-[var(--bg-tertiary)] shadow-[0_0_50px_rgba(88,101,242,0.15)] group-hover:shadow-[0_0_60px_rgba(88,101,242,0.25)] transition-all">
                    <img src={top3[0].photo || `https://ui-avatars.com/api/?name=${top3[0].name}&background=5865f2&color=fff`} className="w-full h-full rounded-2xl object-cover" alt="" />
                  </div>
                  <div className="absolute -top-1.5 -right-1.5 md:-top-3 md:-right-3 bg-[#5865F2] text-white text-[9px] md:text-[10px] font-bold w-5 h-5 md:w-8 md:h-8 flex items-center justify-center rounded-xl shadow-xl ring-4 ring-[var(--bg-secondary)]">1</div>
                </div>
                <div className="text-center">
                  <p className="text-xs md:text-sm font-black text-[var(--header-primary)] tracking-tight leading-none truncate max-w-[75px] md:max-w-none">{top3[0].name}</p>
                  <p className="text-lg md:text-2xl font-black text-[#5865F2] tracking-tighter mt-1">{top3[0].total}</p>
                </div>
              </div>
            )}

            {/* P3 */}
            {top3[2] && (
              <div className="flex-1 flex flex-col items-center gap-1 md:gap-2 group cursor-pointer transition-all hover:-translate-y-1">
                <div className="relative">
                  <div className="w-9 h-9 md:w-12 md:h-12 rounded-xl border-2 border-[#b45309] p-0.5 md:p-1 bg-[var(--bg-tertiary)] overflow-hidden shadow-lg group-hover:shadow-[#b45309]/20 transition-all">
                    <img src={top3[2].photo || `https://ui-avatars.com/api/?name=${top3[2].name}&background=b45309&color=fff`} className="w-full h-full rounded-xl object-cover" alt="" />
                  </div>
                  <div className="absolute -top-1.5 -right-1.5 md:-top-2 md:-right-2 bg-[#b45309] text-white text-[7px] md:text-[8px] font-bold w-4 h-4 flex items-center justify-center rounded-lg shadow-lg">3</div>
                </div>
                <div className="text-center">
                  <p className="text-[9px] md:text-[11px] font-bold text-[var(--header-primary)] truncate max-w-[65px] md:max-w-[100px]">{top3[2].name}</p>
                  <p className="text-[10px] md:text-sm font-black text-[#b45309] leading-none">{top3[2].total}</p>
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Weekly Winners Bar Chart */}
      {!loading && activeTab === 'weekly' && !searchQuery && (
        <div className="px-4 md:px-8 py-4 md:py-6 border-b border-[var(--border-subtle)] bg-[var(--bg-tertiary)]/10 relative overflow-hidden">
          <div className="relative z-10">
            <div className="flex items-center justify-between mb-4 md:mb-8">
              <div className="flex items-center gap-2">
                <Crown className="w-4 h-4 text-[#FEE75C]" />
                <h3 className="text-[10px] font-black uppercase tracking-widest text-[var(--header-primary)]">Weekly Records</h3>
              </div>
              <div className="flex items-center gap-1.5">
                <div className="w-2 h-2 rounded-full bg-[#5865F2] animate-pulse" />
                <span className="text-[8px] md:text-[9px] font-bold text-[var(--text-muted)] uppercase">Live Overview</span>
              </div>
            </div>

            <div className="relative h-32 md:h-52 flex items-end justify-between px-8 md:px-12">
              {/* Horizontal grid lines & Y-Axis */}
              <div className="absolute inset-x-8 md:inset-x-12 bottom-6 top-0 flex flex-col justify-between pointer-events-none opacity-10">
                {[...Array(5)].map((_, i) => (
                  <div key={i} className="relative w-full border-t border-[var(--border-subtle)]">
                    <span className="absolute -left-6 md:-left-8 -top-2 text-[7px] md:text-[8px] font-bold text-[var(--text-muted)]">
                      {100 - (i * 25)}
                    </span>
                  </div>
                ))}
              </div>

              {aggregatedRanks.weekChampions.map((dayInfo, idx) => {
                const isDayToday = isSameDay(dayInfo.date, new Date());
                const maxScore = 100;
                const score = dayInfo.winner?.score || 0;
                // Boost visibility for small scores while maintaining proportionality
                const barHeight = score > 0 ? (score / maxScore) * 100 : 0;
                const isHighlighted = hoveredDayIdx === idx || (hoveredDayIdx === null && isDayToday);

                return (
                  <div 
                    key={idx}
                    className="relative flex-1 flex flex-col items-center group cursor-pointer"
                    onMouseEnter={() => setHoveredDayIdx(idx)}
                    onMouseLeave={() => setHoveredDayIdx(null)}
                    onClick={() => setHoveredDayIdx(idx === hoveredDayIdx ? null : idx)}
                  >
                    {/* Winner Info Bubble */}
                    <AnimatePresence>
                      {isHighlighted && dayInfo.winner && (
                        <motion.div 
                          initial={{ opacity: 0, y: 10, scale: 0.9 }}
                          animate={{ opacity: 1, y: 0, scale: 1 }}
                          exit={{ opacity: 0, y: 10, scale: 0.9 }}
                          className="absolute -top-16 md:-top-20 z-20 flex flex-col items-center"
                        >
                          <div className="bg-[var(--bg-secondary)] border border-[var(--border-subtle)] p-1.5 md:p-2 rounded-xl shadow-2xl flex items-center gap-2 min-w-[100px] md:min-w-[120px]">
                            <img 
                              src={dayInfo.winner.photo || `https://ui-avatars.com/api/?name=${dayInfo.winner.name}&background=5865f2&color=fff`} 
                              className="w-6 h-6 md:w-8 md:h-8 rounded-lg object-cover border border-[var(--border-subtle)]"
                              alt=""
                            />
                            <div className="flex flex-col min-w-0">
                              <p className="text-[10px] md:text-xs font-black text-[var(--header-primary)] truncate">{dayInfo.winner.name}</p>
                              <p className="text-[9px] md:text-[10px] font-bold text-[#5865F2]">{dayInfo.winner.score} pts</p>
                            </div>
                          </div>
                          <div className="w-2 h-2 bg-[var(--bg-secondary)] border-r border-b border-[var(--border-subtle)] rotate-45 -mt-1" />
                        </motion.div>
                      )}
                    </AnimatePresence>

                    {/* Bar Area */}
                    <div className="h-24 md:h-40 w-full flex items-end justify-center">
                      <div className="relative w-6 md:w-16 h-full flex items-end">
                        <div className="absolute inset-x-0 bottom-0 top-0 bg-[var(--bg-tertiary)]/20 rounded-t-lg md:rounded-t-xl" />
                        <motion.div 
                          initial={{ height: 0 }}
                          animate={{ height: `${Math.min(Math.max(barHeight, score > 0 ? 4 : 0), 100)}%` }}
                          transition={{ type: "spring", stiffness: 100, damping: 15 }}
                          className={`w-full rounded-t-lg md:rounded-t-xl transition-colors duration-300 relative z-10 ${
                            isDayToday 
                              ? 'bg-gradient-to-t from-[#5865F2] to-[#7289DA] shadow-[0_0_20px_rgba(88,101,242,0.3)]' 
                              : isHighlighted 
                                ? 'bg-[#5865F2]/60' 
                                : 'bg-[#5865F2]/20'
                          }`}
                        >
                          {isDayToday && !isHighlighted && dayInfo.winner && (
                             <div className="absolute -top-6 left-1/2 -translate-x-1/2 opacity-60">
                               <img 
                                  src={dayInfo.winner.photo || `https://ui-avatars.com/api/?name=${dayInfo.winner.name}&background=5865f2&color=fff`} 
                                  className="w-4 h-4 rounded-full border border-[#5865F2]"
                                  alt=""
                               />
                             </div>
                          )}
                        </motion.div>
                      </div>
                    </div>

                    {/* Label */}
                    <span className={`mt-3 text-[9px] md:text-[10px] font-black uppercase tracking-tighter transition-colors duration-200 ${
                      isDayToday ? 'text-[#5865F2]' : 'text-[var(--text-muted)] group-hover:text-[var(--header-primary)]'
                    }`}>
                      {format(dayInfo.date, 'eee')}
                    </span>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {/* List Headers */}
      <div className="px-4 md:px-8 py-3 bg-[var(--bg-tertiary)] text-[var(--text-muted)] text-[10px] font-bold uppercase tracking-widest grid grid-cols-[35px_1fr_60px] xs:grid-cols-[40px_1fr_60px_70px] md:grid-cols-[50px_1fr_100px_180px_80px] gap-2 md:gap-4 items-center">
        <span>Rank</span>
        <span>User</span>
        <span className="hidden md:block text-center">Level</span>
        <span className="hidden xs:block text-center">Stats</span>
        <span className="text-right">Pts</span>
      </div>

      {/* Main List */}
      <div className="flex-1 overflow-y-auto custom-scrollbar p-1.5 md:p-4 pb-4 md:pb-4 space-y-1 bg-[var(--bg-primary)]">
        <AnimatePresence mode="wait">
          {loading ? (
            <div className="h-64 flex flex-col items-center justify-center gap-3 text-center px-4">
              <div className="w-8 h-8 border-2 border-[#5865F2]/20 border-t-[#5865F2] rounded-full animate-spin" />
              <span className="text-xs font-bold text-[var(--text-muted)] animate-pulse">Loading rankings...</span>
            </div>
          ) : currentRanking.length === 0 ? (
            <div className="h-64 flex flex-col items-center justify-center text-center text-[var(--text-muted)] py-12 px-4">
              <Trophy className="w-12 h-12 mb-4 opacity-10" />
              <p className="text-lg font-bold">No results found</p>
              <p className="text-sm opacity-50">Try adjusting your search or filters.</p>
            </div>
          ) : (
            <motion.div 
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              className="space-y-1"
            >
              {currentRanking.map((userStats, index) => {
                const rank = index + 1;
                const perf = getPerfLevel(userStats.total);
                const isCurrentUser = user?.uid === userStats.userId;
                const periodBreakdown = currentBreakdowns?.get(userStats.userId) || { hours: 0, flashcards: 0, questions: 0 };
                
                // Find full user object to get real-time status
                const fullUser = allUsers.find(u => u.uid === userStats.userId);
                const effectiveStatus = getEffectiveStatus(fullUser);

                return (
                  <motion.div
                    key={userStats.userId}
                    initial={{ opacity: 0, y: 5 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{ delay: (index % 15) * 0.02 }}
                    className={`group grid grid-cols-[35px_1fr_60px] xs:grid-cols-[40px_1fr_60px_70px] md:grid-cols-[50px_1fr_100px_180px_80px] items-center gap-2 md:gap-4 px-2.5 md:px-4 py-2.5 rounded-xl transition-all duration-200 relative overflow-hidden ${
                      isCurrentUser 
                        ? 'bg-[#5865F2]/15 border border-[#5865F2]/40 shadow-sm' 
                        : 'hover:bg-[var(--bg-modifier-hover)] border border-transparent hover:border-[var(--border-subtle)]'
                    } ${effectiveStatus === 'offline' ? 'opacity-60' : ''}`}
                  >
                    {/* Hover Glow Effect */}
                    <div className="absolute inset-0 bg-gradient-to-r from-[#5865F2]/0 via-[#5865F2]/5 to-[#5865F2]/0 opacity-0 group-hover:opacity-100 transition-opacity pointer-events-none" />
                    
                    {/* Position */}
                    <div className="flex items-center justify-center relative z-10">
                      <span className={`text-xs md:text-sm font-black ${rank <= 3 ? (rank === 1 ? 'text-[#D97706]' : rank === 2 ? 'text-slate-500' : 'text-[#b45309]') : 'text-[var(--text-muted)]'}`}>
                         #{rank}
                      </span>
                    </div>

                    {/* User Identity */}
                    <div className="flex items-center gap-2 md:gap-3 min-w-0 relative z-10">
                      <div className="relative shrink-0">
                        <img 
                          src={userStats.photo || `https://ui-avatars.com/api/?name=${userStats.name}&background=random`} 
                          className="w-6 h-6 md:w-8 md:h-8 rounded-full object-cover border-2 border-[var(--bg-tertiary)]" 
                          alt="" 
                        />
                        <div className={`absolute -bottom-0.5 -right-0.5 w-2 h-2 md:w-3 md:h-3 ${getStatusColor(effectiveStatus)} rounded-full border-2 border-[var(--bg-primary)] shadow-sm`} />
                      </div>
                      <div className="min-w-0 flex flex-col">
                        <p className={`text-[11px] md:text-sm font-bold truncate ${isCurrentUser ? 'text-[var(--header-primary)]' : 'text-[var(--text-normal)] group-hover:text-[var(--header-primary)]'}`}>
                          {userStats.name}
                        </p>
                        {activeTab !== 'daily' && userStats.wins > 0 && (
                          <div className="hidden md:flex items-center gap-1 text-[8px] font-black text-[#FEE75C] uppercase tracking-tighter">
                            <Crown className="w-2 h-2" />
                            {userStats.wins} Daily {userStats.wins === 1 ? 'Win' : 'Wins'}
                          </div>
                        )}
                      </div>
                    </div>

                    {/* Status/Level */}
                    <div className="hidden md:flex items-center justify-center relative z-10">
                      <span className={`text-[9px] px-2 py-0.5 rounded-md font-bold uppercase tracking-wider ${perf.class}`}>
                        {perf.label}
                      </span>
                    </div>

                    {/* Stats Group */}
                    <div className="hidden xs:flex items-center justify-center gap-1.5 md:gap-3 relative z-10">
                      <div className="flex flex-col items-center min-w-[28px] md:min-w-[36px]">
                        <span className="text-[7px] md:text-[8px] font-black text-blue-500 uppercase leading-none mb-1 text-center font-mono">H</span>
                        <span className="text-[9px] md:text-[10px] font-bold text-[var(--text-normal)] leading-none">{Math.round(periodBreakdown.hours * 10) / 10}</span>
                      </div>
                      <div className="w-[1px] h-3 md:h-4 bg-[var(--border-subtle)]" />
                      <div className="flex flex-col items-center min-w-[28px] md:min-w-[36px]">
                        <span className="text-[7px] md:text-[8px] font-black text-red-500 uppercase leading-none mb-1 text-center font-mono">C</span>
                        <span className="text-[9px] md:text-[10px] font-bold text-[var(--text-normal)] leading-none">{periodBreakdown.flashcards}</span>
                      </div>
                      <div className="hidden xs:flex w-[1px] h-3 md:h-4 bg-[var(--border-subtle)]" />
                      <div className="hidden xs:flex flex-col items-center min-w-[28px] md:min-w-[36px]">
                        <span className="text-[7px] md:text-[8px] font-black text-emerald-500 uppercase leading-none mb-1 text-center font-mono">Q</span>
                        <span className="text-[9px] md:text-[10px] font-bold text-[var(--text-normal)] leading-none">{periodBreakdown.questions}</span>
                      </div>
                    </div>

                    {/* Points */}
                    <div className="text-right shrink-0 relative z-10">
                      <p className={`text-sm md:text-base font-black tracking-tighter ${isCurrentUser ? 'text-[#5865F2]' : 'text-[var(--header-primary)]'}`}>
                        {userStats.total}
                      </p>
                    </div>
                  </motion.div>
                );
              })}
            </motion.div>
          )}
        </AnimatePresence>
      </div>

      {/* Footer System Tray */}
      <div className="py-1.5 px-3 md:p-4 md:px-8 bg-[var(--bg-tertiary)] border-t border-[var(--border-subtle)] flex items-center justify-between z-10">
        <div className="flex items-center gap-2 md:gap-6 text-[var(--text-muted)]">
          <div className="flex items-center gap-1 md:gap-2">
            <Activity className="w-3 h-3 md:w-4 md:h-4 text-[#23A559]" />
            <span className="text-[8px] md:text-[10px] font-bold uppercase tracking-wider">Live Active</span>
          </div>
          <div className="hidden md:flex items-center gap-2 border-l border-[var(--border-subtle)] pl-6">
            <span className="text-[10px] font-bold uppercase tracking-wider">Users tracked: {allStats.length}</span>
          </div>
        </div>
        
        <div className="flex items-center gap-1 md:gap-2 text-[var(--text-muted)]">
          <TrendingUp className="w-3 h-3 md:w-4 md:h-4" />
          <span className="text-[8px] md:text-[10px] font-bold uppercase tracking-wider italic">DeepMind</span>
        </div>
      </div>
    </div>
  );
}

