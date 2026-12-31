import { useState, useEffect, useMemo, useCallback } from 'react';
import { db } from '../../lib/firebase';
import {
  collection,
  query,
  where,
  onSnapshot,
  limit,
  Timestamp,
  orderBy,
} from 'firebase/firestore';
import { motion, AnimatePresence } from 'motion/react';
import { useAuth } from '../../context/AuthContext';
import { ArrowLeft, X, Trophy, Search, Users, Globe, RefreshCw } from 'lucide-react';
import {
  format,
  startOfWeek,
  endOfWeek,
  startOfMonth,
  endOfMonth,
  parse,
  eachDayOfInterval,
  isSameDay,
} from 'date-fns';
import { ADMIN_EMAILS } from '../../lib/admin';

type LeaderboardScope = 'room' | 'global';
type TimeTab = 'daily' | 'weekly' | 'monthly' | 'all-time';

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
  date: string;
  updatedAt: Timestamp;
}

interface RankedMember {
  userId: string;
  name: string;
  photo: string | null | undefined;
  roomId: string;
  total: number;
  entries: number;
  wins: number;
}

const getMillis = (ts: any): number => {
  if (!ts) return 0;
  if (typeof ts.toMillis === 'function') return ts.toMillis();
  if (typeof ts.seconds === 'number') return ts.seconds * 1000;
  return 0;
};

const isRankedMember = (u: any): boolean =>
  !ADMIN_EMAILS.includes(u?.email) && u?.role !== 'admin';

export default function Leaderboard({ onClose }: { onClose?: () => void }) {
  const { user: authUser, impersonatedUser, roomId } = useAuth();
  const user = impersonatedUser || authUser;

  const [scope, setScope] = useState<LeaderboardScope>('room');
  const [roomStats, setRoomStats] = useState<StatDoc[]>([]);
  const [roomUsers, setRoomUsers] = useState<any[]>([]);
  const [roomLoading, setRoomLoading] = useState(true);

  const [globalStats, setGlobalStats] = useState<StatDoc[]>([]);
  const [globalUsers, setGlobalUsers] = useState<any[]>([]);
  const [globalLoading, setGlobalLoading] = useState(false);
  const [globalLoadedOnce, setGlobalLoadedOnce] = useState(false);
  const [globalRefresh, setGlobalRefresh] = useState(0);
  const [globalError, setGlobalError] = useState<string | null>(null);

  const [activeTab, setActiveTab] = useState<TimeTab>('daily');
  const [hoveredDayIdx, setHoveredDayIdx] = useState<number | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [currentDate, setCurrentDate] = useState(new Date());

  const todayStr = useMemo(() => format(currentDate, 'yyyy-MM-dd'), [currentDate]);

  useEffect(() => {
    const timer = setInterval(() => {
      const now = new Date();
      if (now.getDate() !== currentDate.getDate()) setCurrentDate(now);
    }, 60000);
    return () => clearInterval(timer);
  }, [currentDate]);

  // Live subscription for the user's own room
  useEffect(() => {
    if (!roomId) {
      setRoomLoading(false);
      return;
    }

    setRoomLoading(true);
    const usersQ = query(collection(db, 'users'), where('roomId', '==', roomId), limit(500));
    const unsubscribeUsers = onSnapshot(
      usersQ,
      (snapshot) => {
        const users = snapshot.docs
          .map((d) => ({ uid: d.id, ...d.data() }))
          .filter(isRankedMember);
        setRoomUsers(users);
      },
      (err) => console.warn('[Leaderboard] Error subscribing to room users:', err)
    );

    const statsQ = query(
      collection(db, 'rooms', roomId, 'globalDailyStats'),
      orderBy('date', 'desc'),
      limit(1000)
    );
    const unsubscribeStats = onSnapshot(
      statsQ,
      (snapshot) => {
        setRoomStats(snapshot.docs.map((d) => ({ id: d.id, ...d.data() })) as StatDoc[]);
        setRoomLoading(false);
      },
      (error) => {
        console.error('[Leaderboard] Room stats sync error:', error);
        setRoomLoading(false);
      }
    );

    return () => {
      unsubscribeUsers();
      unsubscribeStats();
    };
  }, [roomId]);

  // Subscribe only while the global view is open; retain existing query limits.
  const fetchGlobalLeaderboard = useCallback(() => setGlobalRefresh(n => n + 1), []);
  useEffect(() => {
    if (scope !== 'global') return;
    let closed = false;
    let generation = 0;
    let roomKey = '';
    let roomUnsubs: Array<() => void> = [];
    setGlobalLoading(true);
    setGlobalLoadedOnce(false);
    setGlobalError(null);
    const unsubscribeUsers = onSnapshot(query(collection(db, 'users'), limit(500)), snap => {
      if (closed) return;
      const members = snap.docs.map(d => ({ uid: d.id, ...d.data() }) as any).filter(isRankedMember);
      setGlobalUsers(members);
      const ids = new Set<string>(['global']);
      if (roomId) ids.add(roomId);
      members.forEach(u => ids.add(typeof u.roomId === 'string' && u.roomId.trim() ? u.roomId.trim() : 'global'));
      const roomIds = [...ids].sort();
      const nextKey = JSON.stringify(roomIds);
      if (nextKey === roomKey) return;
      roomKey = nextKey;
      roomUnsubs.forEach(unsub => unsub());
      const version = ++generation;
      const results = new Map<string, StatDoc[]>();
      const failed = new Set<string>();
      const paths = roomIds.map(id => ['rooms', id, 'globalDailyStats']);
      paths.push(['globalDailyStats']); // legacy records
      setGlobalLoading(true);
      setGlobalLoadedOnce(false);
      const publish = () => {
        if (closed || generation !== version || results.size + failed.size < paths.length) return;
        setGlobalStats([...results.values()].flat());
        setGlobalError(results.size === 0 ? 'Unable to load global rankings right now. Please try again.' : null);
        setGlobalLoading(false);
        setGlobalLoadedOnce(true);
      };
      roomUnsubs = paths.map(path => {
        const pathKey = path.join('/');
        const q = query(collection(db, pathKey), orderBy('date', 'desc'), limit(1000));
        return onSnapshot(q, snapshot => {
          if (closed || generation !== version) return;
          failed.delete(pathKey);
          results.set(pathKey, snapshot.docs.map(d => ({ id: d.id, ...d.data() })) as StatDoc[]);
          publish();
        }, err => {
          if (closed || generation !== version) return;
          console.warn('[Leaderboard] Global room subscription failed:', err);
          results.delete(pathKey);
          failed.add(pathKey);
          publish();
        });
      });
    }, err => {
      if (closed) return;
      console.warn('[Leaderboard] Global users subscription failed:', err);
      setGlobalError('Unable to load global rankings right now. Please try again.');
      setGlobalLoading(false);
      setGlobalLoadedOnce(true);
    });
    return () => {
      closed = true;
      unsubscribeUsers();
      roomUnsubs.forEach(unsub => unsub());
    };
  }, [scope, roomId, globalRefresh]);

  const activeUsers = scope === 'global' ? globalUsers : roomUsers;
  const activeStats = scope === 'global' ? globalStats : roomStats;
  const loading = scope === 'global' ? globalLoading && !globalLoadedOnce : roomLoading;

  const userById = useMemo(() => {
    const map = new Map<string, any>();
    activeUsers.forEach((u) => map.set(u.uid, u));
    return map;
  }, [activeUsers]);

  const aggregatedRanks = useMemo(() => {
    const dailyMap = new Map<string, RankedMember>();
    const weeklyMap = new Map<string, RankedMember>();
    const monthlyMap = new Map<string, RankedMember>();
    const allTimeMap = new Map<string, RankedMember>();
    const dayWinners = new Map<string, { userId: string; score: number }>();

    const breakdownAggregation = {
      daily: new Map<string, { hours: number; flashcards: number; questions: number }>(),
      weekly: new Map<string, { hours: number; flashcards: number; questions: number }>(),
      monthly: new Map<string, { hours: number; flashcards: number; questions: number }>(),
      allTime: new Map<string, { hours: number; flashcards: number; questions: number }>(),
    };

    activeUsers.forEach((u) => {
      const baseObj: RankedMember = {
        userId: u.uid,
        name: u.displayName || 'Student',
        photo: u.photoURL,
        roomId: typeof u.roomId === 'string' && u.roomId.trim() ? u.roomId.trim() : 'global',
        total: 0,
        entries: 0,
        wins: 0,
      };
      const baseBreakdown = { hours: 0, flashcards: 0, questions: 0 };

      dailyMap.set(u.uid, { ...baseObj });
      weeklyMap.set(u.uid, { ...baseObj });
      monthlyMap.set(u.uid, { ...baseObj });
      allTimeMap.set(u.uid, { ...baseObj });

      breakdownAggregation.daily.set(u.uid, { ...baseBreakdown });
      breakdownAggregation.weekly.set(u.uid, { ...baseBreakdown });
      breakdownAggregation.monthly.set(u.uid, { ...baseBreakdown });
      breakdownAggregation.allTime.set(u.uid, { ...baseBreakdown });
    });

    const weekStart = startOfWeek(currentDate, { weekStartsOn: 0 }).getTime();
    const weekEnd = endOfWeek(currentDate, { weekStartsOn: 0 }).getTime();
    const monthStart = startOfMonth(currentDate).getTime();
    const monthEnd = endOfMonth(currentDate).getTime();

    const uniqueStatsMap = new Map<string, StatDoc>();
    activeStats.forEach((stat) => {
      if (!stat?.userId || !stat?.date) return;
      const key = `${stat.userId}_${stat.date}`;
      const existing = uniqueStatsMap.get(key);
      if (!existing || getMillis(stat.updatedAt) > getMillis(existing.updatedAt)) {
        uniqueStatsMap.set(key, stat);
      }
    });

    uniqueStatsMap.forEach((stat) => {
      if (!userById.has(stat.userId)) return;

      const parsedDate = parse(stat.date, 'yyyy-MM-dd', new Date());
      const statTime = parsedDate.getTime();
      if (Number.isNaN(statTime)) return;

      const statScore = Number(stat.dailyPointScore) || 0;

      const cur = dayWinners.get(stat.date);
      if (!cur || statScore > cur.score) {
        dayWinners.set(stat.date, { userId: stat.userId, score: statScore });
      }

      const updateData = (
        map: Map<string, RankedMember>,
        bMap: Map<string, { hours: number; flashcards: number; questions: number }>,
        match: boolean
      ) => {
        if (!match) return;
        const us = map.get(stat.userId);
        const bs = bMap.get(stat.userId);
        if (us && bs) {
          us.total += statScore;
          us.entries += 1;
          bs.hours += Number(stat.studyHours) || 0;
          bs.flashcards += Number(stat.flashcardsRevision || stat.ankiRevision) || 0;
          bs.questions += Number(stat.practiceQuestions) || 0;
        }
      };

      updateData(allTimeMap, breakdownAggregation.allTime, true);
      updateData(
        monthlyMap,
        breakdownAggregation.monthly,
        statTime >= monthStart && statTime <= monthEnd
      );
      updateData(
        weeklyMap,
        breakdownAggregation.weekly,
        statTime >= weekStart && statTime <= weekEnd
      );
      updateData(dailyMap, breakdownAggregation.daily, stat.date === todayStr);
    });

    dayWinners.forEach((winner, date) => {
      const winnerTime = parse(date, 'yyyy-MM-dd', new Date()).getTime();
      if (Number.isNaN(winnerTime)) return;
      if (winnerTime >= weekStart && winnerTime <= weekEnd) {
        const u = weeklyMap.get(winner.userId);
        if (u) u.wins += 1;
      }
      if (winnerTime >= monthStart && winnerTime <= monthEnd) {
        const u = monthlyMap.get(winner.userId);
        if (u) u.wins += 1;
      }
    });

    const sortFn = (a: RankedMember, b: RankedMember) =>
      b.total - a.total || b.entries - a.entries || a.name.localeCompare(b.name);

    const weekDays = eachDayOfInterval({
      start: startOfWeek(currentDate, { weekStartsOn: 0 }),
      end: endOfWeek(currentDate, { weekStartsOn: 0 }),
    });

    const weekChampions = weekDays.map((day) => {
      const winner = dayWinners.get(format(day, 'yyyy-MM-dd'));
      const winnerUser = winner ? userById.get(winner.userId) : null;
      return {
        date: day,
        winner: winnerUser
          ? {
              name: winnerUser.displayName || 'Student',
              photo: winnerUser.photoURL,
              roomId:
                typeof winnerUser.roomId === 'string' && winnerUser.roomId.trim()
                  ? winnerUser.roomId.trim()
                  : 'global',
              score: winner?.score || 0,
            }
          : null,
      };
    });

    return {
      daily: Array.from(dailyMap.values()).sort(sortFn),
      weekly: Array.from(weeklyMap.values()).sort(sortFn),
      monthly: Array.from(monthlyMap.values()).sort(sortFn),
      allTime: Array.from(allTimeMap.values()).sort(sortFn),
      breakdowns: breakdownAggregation,
      weekChampions,
    };
  }, [activeStats, todayStr, activeUsers, userById, currentDate]);

  const tabKey = activeTab === 'all-time' ? 'allTime' : activeTab;
  const fullRanking = aggregatedRanks[tabKey];

  const currentRanking = useMemo(() => {
    let list = fullRanking;
    if (searchQuery.trim()) {
      const q = searchQuery.toLowerCase();
      list = list.filter(
        (u) =>
          u.name.toLowerCase().includes(q) ||
          (scope === 'global' && u.roomId.toLowerCase().includes(q))
      );
    }
    return list.slice(0, 100);
  }, [fullRanking, searchQuery, scope]);

  const currentBreakdowns = aggregatedRanks.breakdowns[tabKey];

  const currentUserStanding = useMemo(() => {
    if (!user?.uid) return null;
    const idx = fullRanking.findIndex((u) => u.userId === user.uid);
    if (idx === -1) return null;
    const entry = fullRanking[idx];
    const breakdown = currentBreakdowns.get(user.uid) || {
      hours: 0,
      flashcards: 0,
      questions: 0,
    };
    return {
      rank: idx + 1,
      totalMembers: fullRanking.length,
      entry,
      breakdown,
    };
  }, [fullRanking, currentBreakdowns, user?.uid]);

  const getEffectiveStatus = (u: any) => {
    if (!u || u.status === 'offline' || u.status === 'busy' || !u.lastSeen) return 'busy';
    const lastSeenDate = (u.lastSeen as any)?.toDate?.() || new Date(u.lastSeen as any);
    if ((new Date().getTime() - lastSeenDate.getTime()) / 1000 > 120) return 'busy';
    return u.status || 'online';
  };

  const getStatusColor = (status: string) => {
    if (status === 'online') return 'bg-[var(--accent)]';
    if (status === 'idle') return 'bg-amber-400';
    return 'bg-rose-500';
  };

  const top3 = currentRanking.slice(0, 3);

  const periodSubtitle = useMemo(() => {
    if (activeTab === 'daily') return format(currentDate, 'EEEE, MMMM d');
    if (activeTab === 'weekly') {
      return `${format(startOfWeek(currentDate, { weekStartsOn: 0 }), 'MMM d')} – ${format(
        endOfWeek(currentDate, { weekStartsOn: 0 }),
        'MMM d'
      )}`;
    }
    if (activeTab === 'monthly') return format(currentDate, 'MMMM yyyy');
    return 'All-time totals';
  }, [activeTab, currentDate]);

  const handleJumpToSelf = () => {
    if (!user?.uid) return;
    const el = document.getElementById(`leaderboard-row-${user.uid}`);
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }
  };

  return (
    <div className="bg-[var(--bg-primary)] md:rounded-2xl border-0 md:border border-[var(--border-subtle)] overflow-hidden flex flex-col h-full font-sans">
      {/* Clean Header */}
      <header className="px-5 pt-5 pb-0 md:px-10 md:pt-7 border-b border-[var(--border-subtle)] shrink-0">
        <div className="flex flex-wrap items-center justify-between gap-3 mb-5">
          <div className="flex items-center gap-3 min-w-0">
            {onClose && (
              <button
                type="button"
                onClick={onClose}
                className="md:hidden -ml-2 flex h-9 w-9 items-center justify-center rounded-full text-[var(--header-primary)] hover:bg-[var(--header-primary)]/[0.06] transition-colors shrink-0 cursor-pointer"
                aria-label="Back"
              >
                <ArrowLeft className="w-5 h-5" />
              </button>
            )}
            <div className="min-w-0">
              <h2 className="text-[20px] md:text-[26px] font-semibold text-[var(--header-primary)] tracking-tight leading-tight">
                Leaderboard
              </h2>
              <p className="text-[12px] text-[var(--text-muted)] mt-0.5 truncate">
                {scope === 'global'
                  ? `All users · ${periodSubtitle}`
                  : `${roomId ? `Room ${roomId}` : 'Room'} · ${periodSubtitle}`}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {/* Room / Global Toggle */}
            <div
              role="tablist"
              aria-label="Leaderboard scope"
              className="inline-flex items-center p-0.5 rounded-lg bg-[var(--bg-secondary)] border border-[var(--border-subtle)]"
            >
              {(
                [
                  { id: 'room', label: 'Room', Icon: Users },
                  { id: 'global', label: 'Global', Icon: Globe },
                ] as const
              ).map(({ id, label, Icon }) => {
                const isActive = scope === id;
                return (
                  <button
                    key={id}
                    type="button"
                    role="tab"
                    aria-selected={isActive}
                    onClick={() => {
                      setScope(id);
                      setHoveredDayIdx(null);
                    }}
                    className={`relative flex items-center gap-1.5 px-3 py-1.5 rounded-md text-[12px] font-medium transition-colors cursor-pointer ${
                      isActive
                        ? 'text-[var(--header-primary)]'
                        : 'text-[var(--text-muted)] hover:text-[var(--header-primary)]'
                    }`}
                  >
                    {isActive && (
                      <motion.span
                        layoutId="leaderboard-scope-indicator"
                        transition={{ duration: 0.16, ease: [0.16, 1, 0.3, 1] }}
                        className="absolute inset-0 rounded-md bg-[var(--bg-primary)] border border-[var(--border-subtle)] shadow-xs"
                      />
                    )}
                    <Icon
                      className={`w-3.5 h-3.5 relative z-10 ${
                        isActive ? 'text-[var(--accent)]' : ''
                      }`}
                    />
                    <span className="relative z-10">{label}</span>
                  </button>
                );
              })}
            </div>

            {scope === 'global' && (
              <button
                type="button"
                onClick={fetchGlobalLeaderboard}
                disabled={globalLoading}
                className="flex h-8 w-8 items-center justify-center rounded-lg border border-[var(--border-subtle)] text-[var(--text-muted)] hover:text-[var(--header-primary)] hover:bg-[var(--header-primary)]/[0.05] transition-colors cursor-pointer disabled:opacity-50"
                title="Refresh global rankings"
                aria-label="Refresh global rankings"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${globalLoading ? 'animate-spin' : ''}`} />
              </button>
            )}

            {onClose && (
              <button
                type="button"
                onClick={onClose}
                className="hidden md:flex h-9 w-9 items-center justify-center rounded-full text-[var(--text-muted)] hover:text-[var(--header-primary)] hover:bg-[var(--header-primary)]/[0.06] transition-colors cursor-pointer"
                title="Close"
              >
                <X className="w-5 h-5" />
              </button>
            )}
          </div>
        </div>

        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
          {/* Underline Tabs */}
          <div className="flex items-center gap-6 overflow-x-auto scrollbar-none">
            {(['daily', 'weekly', 'monthly', 'all-time'] as const).map((tab) => {
              const active = activeTab === tab;
              return (
                <button
                  key={tab}
                  type="button"
                  onClick={() => setActiveTab(tab)}
                  className={`relative pb-3 text-[14px] font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    active
                      ? 'text-[var(--header-primary)]'
                      : 'text-[var(--text-muted)] hover:text-[var(--header-primary)]'
                  }`}
                >
                  {tab === 'all-time' ? 'All time' : tab.charAt(0).toUpperCase() + tab.slice(1)}
                  {active && (
                    <motion.span
                      layoutId="leaderboard-tab-underline"
                      transition={{ duration: 0.16, ease: [0.16, 1, 0.3, 1] }}
                      className="absolute left-0 right-0 -bottom-[1px] h-[2px] bg-[var(--accent)]"
                    />
                  )}
                </button>
              );
            })}
          </div>

          {/* Underline Search */}
          <div className="relative w-full sm:w-56 mb-2.5 sm:mb-2">
            <Search className="w-3.5 h-3.5 text-[var(--text-muted)] absolute left-0 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              placeholder={scope === 'global' ? 'Search users or rooms...' : 'Search members...'}
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="w-full bg-transparent pl-6 pr-2 py-1.5 text-[13px] text-[var(--header-primary)] placeholder:text-[var(--text-muted)]/60 border-0 border-b border-[var(--border-subtle)] focus:border-[var(--accent)] outline-none transition-colors"
            />
          </div>
        </div>
      </header>

      <div className="flex-1 overflow-y-auto custom-scrollbar">
        <div className="max-w-5xl mx-auto px-5 md:px-10">
          {/* Your Rank Summary Strip */}
          {!loading && currentUserStanding && (
            <button
              type="button"
              onClick={handleJumpToSelf}
              className="w-full mt-5 px-4 py-3 rounded-xl bg-[var(--accent-soft)] border border-[var(--accent)]/25 flex items-center justify-between gap-4 text-left hover:border-[var(--accent)]/45 transition-colors cursor-pointer"
            >
              <div className="flex items-center gap-3 min-w-0">
                <span className="text-[15px] md:text-[16px] font-mono tabular-nums font-semibold text-[var(--accent)] shrink-0">
                  #{currentUserStanding.rank}
                </span>
                <div className="min-w-0">
                  <p className="text-[13px] font-medium text-[var(--header-primary)] truncate">
                    Your {scope === 'global' ? 'global' : 'room'} rank
                    <span className="text-[var(--text-muted)] font-normal ml-1.5">
                      of {currentUserStanding.totalMembers}
                    </span>
                  </p>
                  <p className="text-[11px] text-[var(--text-muted)] truncate">
                    {activeTab === 'all-time'
                      ? 'All time'
                      : activeTab.charAt(0).toUpperCase() + activeTab.slice(1)}
                    {' · '}
                    {Math.round(currentUserStanding.breakdown.hours * 10) / 10}h ·{' '}
                    {currentUserStanding.breakdown.flashcards} cards ·{' '}
                    {currentUserStanding.breakdown.questions} Qs
                  </p>
                </div>
              </div>
              <div className="text-right shrink-0">
                <p className="font-mono tabular-nums text-[16px] font-semibold text-[var(--accent)] leading-none">
                  {currentUserStanding.entry.total}
                </p>
                <p className="text-[10px] text-[var(--text-muted)] mt-0.5">pts</p>
              </div>
            </button>
          )}

          {/* Global error state */}
          {scope === 'global' && globalError && !loading && (
            <div className="mt-5 px-4 py-3 rounded-xl border border-rose-500/30 bg-rose-500/10 flex items-center justify-between gap-3">
              <p className="text-[13px] text-[var(--header-primary)]">{globalError}</p>
              <button
                type="button"
                onClick={fetchGlobalLeaderboard}
                className="text-[12px] font-medium text-[var(--accent)] hover:underline shrink-0 cursor-pointer"
              >
                Retry
              </button>
            </div>
          )}

          {/* Calm Podium Strip */}
          {!loading && currentRanking.length > 0 && !searchQuery && activeTab !== 'weekly' && (
            <div className="grid grid-cols-3 gap-4 sm:gap-8 py-8 border-b border-[var(--border-subtle)] items-end">
              {[
                { item: top3[1], rank: 2, size: 'w-12 h-12 md:w-14 md:h-14' },
                { item: top3[0], rank: 1, size: 'w-16 h-16 md:w-20 md:h-20' },
                { item: top3[2], rank: 3, size: 'w-11 h-11 md:w-12 md:h-12' },
              ].map(({ item, rank, size }) => (
                <div key={rank} className="flex flex-col items-center text-center min-w-0">
                  {item && (
                    <>
                      <div
                        className={`${size} rounded-full overflow-hidden bg-[var(--bg-tertiary)] mb-3 ring-2 ${
                          rank === 1 ? 'ring-[var(--accent)]' : 'ring-[var(--border-subtle)]'
                        }`}
                      >
                        <img
                          src={
                            item.photo ||
                            `https://ui-avatars.com/api/?name=${encodeURIComponent(
                              item.name
                            )}&background=1f2937&color=fff`
                          }
                          className="w-full h-full object-cover"
                          alt={item.name}
                        />
                      </div>
                      <span
                        className={`text-[11px] font-mono tabular-nums mb-1 ${
                          rank === 1 ? 'text-[var(--accent)] font-semibold' : 'text-[var(--text-muted)]'
                        }`}
                      >
                        #{rank}
                      </span>
                      <p className="text-[13px] md:text-[14px] font-medium text-[var(--header-primary)] truncate max-w-full">
                        {item.name}
                      </p>
                      {scope === 'global' && (
                        <p className="text-[10px] text-[var(--text-muted)] truncate max-w-full">
                          {item.roomId}
                        </p>
                      )}
                      <p
                        className={`font-mono tabular-nums font-semibold mt-0.5 ${
                          rank === 1
                            ? 'text-[22px] text-[var(--accent)]'
                            : 'text-[17px] text-[var(--header-primary)]'
                        }`}
                      >
                        {item.total}
                      </p>
                    </>
                  )}
                </div>
              ))}
            </div>
          )}

          {/* Weekly Champions Bar Chart with Winner Hover Tooltip */}
          {!loading && activeTab === 'weekly' && !searchQuery && (
            <div className="my-6 eco-panel p-5 sm:p-6">
              <div className="flex items-baseline justify-between mb-6 pb-3 border-b border-[var(--border-subtle)]">
                <p className="text-[11px] font-semibold uppercase tracking-[0.12em] text-[var(--text-muted)]">
                  {scope === 'global' ? 'Global daily leaders this week' : 'Daily leaders this week'}
                </p>
                <span className="text-[12px] text-[var(--text-muted)]">
                  Hover a day to see winner
                </span>
              </div>

              <div className="h-64 pt-20 flex items-end justify-between gap-2 sm:gap-5 relative">
                {aggregatedRanks.weekChampions.map((dayInfo, idx) => {
                  const isDayToday = isSameDay(dayInfo.date, new Date());
                  const score = dayInfo.winner?.score || 0;
                  const maxScore = Math.max(
                    100,
                    ...aggregatedRanks.weekChampions.map((d) => d.winner?.score || 0)
                  );
                  const barHeight =
                    score > 0 ? Math.min(Math.max((score / maxScore) * 100, 8), 100) : 0;
                  const isHovered = hoveredDayIdx === idx;
                  const active = isHovered || (hoveredDayIdx === null && isDayToday);
                  const tooltipPosClass =
                    idx <= 1 ? 'left-0' : idx >= 5 ? 'right-0' : 'left-1/2 -translate-x-1/2';

                  return (
                    <div
                      key={idx}
                      onMouseEnter={() => setHoveredDayIdx(idx)}
                      onMouseLeave={() => setHoveredDayIdx(null)}
                      onClick={() => setHoveredDayIdx(idx === hoveredDayIdx ? null : idx)}
                      className="relative flex-1 flex flex-col items-center h-full justify-end cursor-pointer group"
                    >
                      <AnimatePresence>
                        {isHovered && (
                          <motion.div
                            initial={{ opacity: 0, y: 6, scale: 0.96 }}
                            animate={{ opacity: 1, y: 0, scale: 1 }}
                            exit={{ opacity: 0, y: 4, scale: 0.96 }}
                            transition={{ duration: 0.14, ease: [0.16, 1, 0.3, 1] }}
                            className={`absolute top-0 ${tooltipPosClass} z-20 min-w-[168px] max-w-[220px] rounded-xl bg-[var(--bg-floating)] border border-[var(--border-strong)] shadow-xl px-3.5 py-2.5 pointer-events-none`}
                          >
                            <p className="text-[10px] font-semibold uppercase tracking-[0.1em] text-[var(--text-muted)] mb-1.5">
                              {format(dayInfo.date, 'EEEE, MMM d')}
                            </p>
                            {dayInfo.winner && score > 0 ? (
                              <div className="flex items-center gap-2.5">
                                <img
                                  src={
                                    dayInfo.winner.photo ||
                                    `https://ui-avatars.com/api/?name=${encodeURIComponent(
                                      dayInfo.winner.name
                                    )}&background=1f2937&color=fff`
                                  }
                                  alt={dayInfo.winner.name}
                                  className="w-8 h-8 rounded-full object-cover bg-[var(--bg-tertiary)] border border-[var(--accent)]/40 shrink-0"
                                />
                                <div className="min-w-0">
                                  <p className="text-[13px] font-semibold text-[var(--header-primary)] truncate leading-tight">
                                    {dayInfo.winner.name}
                                  </p>
                                  {scope === 'global' && (
                                    <p className="text-[10px] text-[var(--text-muted)] truncate">
                                      {dayInfo.winner.roomId}
                                    </p>
                                  )}
                                  <p className="text-[12px] font-mono tabular-nums font-semibold text-[var(--accent)] mt-0.5 leading-none">
                                    {score} pts
                                  </p>
                                </div>
                              </div>
                            ) : (
                              <p className="text-[12px] text-[var(--text-muted)]">No scores yet</p>
                            )}
                          </motion.div>
                        )}
                      </AnimatePresence>

                      <span className="text-[11px] font-mono tabular-nums text-[var(--text-muted)] mb-2 h-4">
                        {active && dayInfo.winner && score > 0 ? score : ''}
                      </span>
                      <div className="w-full max-w-[38px] h-28 bg-[var(--header-primary)]/[0.04] rounded-t-full flex items-end overflow-hidden border border-b-0 border-[var(--border-subtle)]/70">
                        <motion.div
                          initial={{ height: 0 }}
                          animate={{ height: `${barHeight}%` }}
                          transition={{ duration: 0.35, ease: [0.16, 1, 0.3, 1] }}
                          className={`w-full rounded-t-full transition-colors ${
                            isDayToday || active
                              ? 'bg-[var(--accent)]'
                              : 'bg-[var(--header-primary)]/20'
                          }`}
                        />
                      </div>
                      <span
                        className={`mt-2.5 text-[11px] transition-colors ${
                          isHovered || isDayToday
                            ? 'text-[var(--accent)] font-semibold'
                            : 'text-[var(--text-muted)]'
                        }`}
                      >
                        {format(dayInfo.date, 'eee')}
                      </span>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* Hairline Rankings Table */}
          <div className="py-2 pb-24 md:pb-8">
            <div className="grid grid-cols-[44px_1fr_72px] md:grid-cols-[56px_1fr_180px_84px] gap-3 py-3 text-[12px] text-[var(--text-muted)] border-b border-[var(--border-subtle)]">
              <span>Rank</span>
              <span>Member</span>
              <span className="hidden md:block text-right">Hrs · Cards · Qs</span>
              <span className="text-right">Points</span>
            </div>

            {loading ? (
              <div className="py-16 flex justify-center">
                <div className="w-6 h-6 border-2 border-[var(--border-subtle)] border-t-[var(--accent)] rounded-full animate-spin" />
              </div>
            ) : currentRanking.length === 0 ? (
              <div className="py-20 text-center text-[var(--text-muted)]">
                <Trophy className="w-8 h-8 mx-auto mb-3 opacity-30" />
                <p className="text-[14px]">No matching members found.</p>
              </div>
            ) : (
              <AnimatePresence mode="wait">
                <motion.div
                  key={`${scope}-${activeTab}`}
                  initial={{ opacity: 0 }}
                  animate={{ opacity: 1 }}
                  exit={{ opacity: 0 }}
                  transition={{ duration: 0.14 }}
                  className="divide-y divide-[var(--border-subtle)]"
                >
                  {currentRanking.map((userStats, index) => {
                    const rank = index + 1;
                    const isCurrentUser = user?.uid === userStats.userId;
                    const b = currentBreakdowns?.get(userStats.userId) || {
                      hours: 0,
                      flashcards: 0,
                      questions: 0,
                    };
                    const fullUser = userById.get(userStats.userId);
                    const status = getEffectiveStatus(fullUser);

                    return (
                      <div
                        key={userStats.userId}
                        id={`leaderboard-row-${userStats.userId}`}
                        className={`grid grid-cols-[44px_1fr_72px] md:grid-cols-[56px_1fr_180px_84px] items-center gap-3 py-3.5 px-2 -mx-2 rounded-lg transition-colors ${
                          isCurrentUser
                            ? 'bg-[var(--accent-soft)]'
                            : 'hover:bg-[var(--bg-modifier-hover)]'
                        }`}
                      >
                        <span
                          className={`text-[13px] font-mono tabular-nums pl-1 ${
                            rank === 1
                              ? 'text-[var(--accent)] font-semibold'
                              : 'text-[var(--text-muted)]'
                          }`}
                        >
                          {String(rank).padStart(2, '0')}
                        </span>

                        <div className="flex items-center gap-3 min-w-0">
                          <div className="relative shrink-0">
                            <img
                              src={
                                userStats.photo ||
                                `https://ui-avatars.com/api/?name=${encodeURIComponent(
                                  userStats.name
                                )}&background=1f2937&color=fff`
                              }
                              className="w-8 h-8 rounded-full object-cover bg-[var(--bg-tertiary)]"
                              alt=""
                            />
                            <span
                              className={`absolute bottom-0 right-0 w-2.5 h-2.5 ${getStatusColor(
                                status
                              )} rounded-full border-2 border-[var(--bg-primary)]`}
                            />
                          </div>
                          <div className="min-w-0">
                            <p className="text-[14px] font-medium text-[var(--header-primary)] truncate">
                              {userStats.name}
                              {isCurrentUser && (
                                <span className="ml-2 text-[11px] font-normal text-[var(--accent)]">
                                  You
                                </span>
                              )}
                            </p>
                            {scope === 'global' && (
                              <p className="text-[11px] text-[var(--text-muted)] truncate">
                                {userStats.roomId}
                              </p>
                            )}
                          </div>
                        </div>

                        <div className="hidden md:flex items-center justify-end gap-2 text-[12px] font-mono tabular-nums text-[var(--text-muted)]">
                          <span>{Math.round(b.hours * 10) / 10}h</span>
                          <span aria-hidden="true">·</span>
                          <span>{b.flashcards}</span>
                          <span aria-hidden="true">·</span>
                          <span>{b.questions}</span>
                        </div>

                        <p
                          className={`text-right font-mono tabular-nums text-[15px] font-semibold pr-1 ${
                            isCurrentUser || rank === 1
                              ? 'text-[var(--accent)]'
                              : 'text-[var(--header-primary)]'
                          }`}
                        >
                          {userStats.total}
                        </p>
                      </div>
                    );
                  })}
                </motion.div>
              </AnimatePresence>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
