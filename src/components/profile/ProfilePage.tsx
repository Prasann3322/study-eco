import React, { useState, useEffect, useRef, useMemo } from 'react';
import { auth, db, handleFirebaseError, OperationType } from '../../lib/firebase';
import { UserProfile } from '../../types';
import { soundService, SOUNDS } from '../../lib/audio';
import { doc, onSnapshot, updateDoc, setDoc, serverTimestamp, collection, addDoc, deleteDoc, query, orderBy, getDocs } from 'firebase/firestore';
import { uploadToImgBB } from '../../lib/upload-service';
import { signOutStudyEco } from '../../lib/sign-out';
import {
  DEFAULT_WEEKLY_TEST_CONFIG,
  WeeklyTestConfig,
  calculateDailyScore,
  getWeeklyTestDayName,
  isWeeklyTestDay,
  parseWeeklyTestConfig,
} from '../../lib/weekly-test';
import { 
  ArrowLeft,
  X, 
  Camera, 
  LogOut, 
  Check, 
  Edit2, 
  User as UserIcon, 
  Shield, 
  Monitor, 
  Smartphone,
  Eye,
  EyeOff,
  Trash2,
  Lock,
  ChevronLeft,
  ChevronRight,
  ListTodo,
  Plus,
  Circle,
  CheckCircle2,
  Calendar,
  Clock,
  Timer,
  Activity,
  Flame,
  Trophy,
  TrendingUp,
  Save,
  MessageSquare,
  Send,
  Mail,
  Info,
  Play,
  Pause
} from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';
import { signOut, updateProfile } from 'firebase/auth'; // Added updateProfile
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../../context/AuthContext';
import { formatClock, formatDurationCompact, useStudyTimer } from '../../context/StudyTimerContext';
import { formatDistanceToNow, isToday, isYesterday, format, subDays, startOfYear, eachDayOfInterval, startOfDay, startOfWeek, endOfWeek } from 'date-fns';
import { Timestamp, getDoc } from 'firebase/firestore';
import { getTodoBucket, getTodayScoringCounts, isActiveTodoForView } from '../../lib/todos';
import CalendarHeatmap from 'react-calendar-heatmap';
import 'react-calendar-heatmap/dist/styles.css';
import { Tooltip } from 'react-tooltip';
import 'react-tooltip/dist/react-tooltip.css';

const ConsistencyStrip = ({
  history,
  currentDate,
}: {
  history: { date: string; dayName: string; done: boolean; isToday: boolean }[];
  currentDate: Date;
}) => {
  const scrollRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const el = scrollRef.current;
    if (el) {
      el.scrollLeft = el.scrollWidth;
    }
  }, []);

  return (
    <div
      ref={scrollRef}
      className="w-full overflow-x-auto pb-2.5 touch-pan-x overscroll-x-contain custom-scrollbar"
    >
      <div className="flex items-center gap-3 min-w-max pr-1">
        {history.map((day, dIdx) => (
          <div key={day.date} className="flex flex-col items-center gap-1.5 shrink-0 w-9">
            <div
              className={`w-8 h-8 rounded-full flex items-center justify-center transition-colors ${
                day.done
                  ? 'bg-[var(--accent)] text-[var(--accent-text-on)]'
                  : 'bg-[var(--header-primary)]/[0.06] text-[var(--text-muted)] border border-[var(--border-subtle)]'
              } ${day.isToday ? 'ring-2 ring-[var(--accent)]/45 ring-offset-2 ring-offset-[var(--bg-secondary)]' : ''}`}
            >
              {day.done ? (
                <Check className="w-3.5 h-3.5 stroke-[3]" />
              ) : (
                <span className="text-[10px] font-medium">{day.dayName}</span>
              )}
            </div>
            <span className={`text-[10px] font-mono tabular-nums whitespace-nowrap ${day.isToday ? 'text-[var(--accent)] font-semibold' : 'text-[var(--text-muted)]'}`}>
              {day.isToday ? 'Now' : format(subDays(currentDate, 13 - dIdx), 'd')}
            </span>
          </div>
        ))}
      </div>
    </div>
  );
};

const CircularProgress = ({ percentage, sizePoint = 44, strokeWidth = 3 }: { percentage: number, sizePoint?: number, strokeWidth?: number }) => {
  const radius = (sizePoint - strokeWidth) / 2;
  const circumference = radius * 2 * Math.PI;
  const offset = circumference - (percentage / 100) * circumference;
  
  return (
    <div className="relative flex items-center justify-center shrink-0" style={{ width: sizePoint, height: sizePoint }}>
      <svg className="transform -rotate-90" width={sizePoint} height={sizePoint}>
        <circle
          cx={sizePoint / 2}
          cy={sizePoint / 2}
          r={radius}
          stroke="currentColor"
          strokeWidth={strokeWidth}
          fill="transparent"
          className="text-[var(--border-subtle)]"
        />
        <motion.circle
          cx={sizePoint / 2}
          cy={sizePoint / 2}
          r={radius}
          stroke="var(--accent)"
          strokeWidth={strokeWidth}
          fill="transparent"
          strokeDasharray={circumference}
          initial={{ strokeDashoffset: circumference }}
          animate={{ strokeDashoffset: offset }}
          transition={{ duration: 1, ease: "easeOut" }}
          strokeLinecap="round"
        />
      </svg>
      <span className={`absolute text-[10px] font-semibold font-mono tabular-nums ${percentage === 100 ? 'text-[var(--accent)]' : 'text-[var(--header-primary)]'}`}>
        {Math.round(percentage)}%
      </span>
    </div>
  );
};

export default function ProfilePage() {
  const { user: authUser, impersonatedUser, roomId, isCurrentRoomAdmin } = useAuth();
  const {
    isRunning: isTimerRunning,
    remainingSeconds: timerRemainingSeconds,
    liveTodayStudySeconds,
    todayStudySeconds,
    startTimer,
    pauseTimer,
  } = useStudyTimer();
  const user = impersonatedUser || authUser;
  const isImpersonating = !!impersonatedUser;
  const canManageRoomSafety = !isImpersonating && isCurrentRoomAdmin(roomId);
  const [safeDirectMessaging, setSafeDirectMessaging] = useState(true);
  const [isUpdatingSafety, setIsUpdatingSafety] = useState(false);

  const navigate = useNavigate();

  useEffect(() => {
    document.title = 'profile';
  }, []);
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [isEditingBio, setIsEditingBio] = useState(false);
  const [bioText, setBioText] = useState('');
  const [isEditingDisplayName, setIsEditingDisplayName] = useState(false);
  const [displayNameText, setDisplayNameText] = useState('');
  const [loading, setLoading] = useState(false);
  const [isDeletingAccount, setIsDeletingAccount] = useState(false);
  const [uploadProgress, setUploadProgress] = useState(0);
  const [isSidebarOpen, setIsSidebarOpen] = useState(false);
  const [showMobileMenu, setShowMobileMenu] = useState(() =>
    typeof window !== 'undefined' ? window.innerWidth < 1024 : false
  );
  const [activeTab, setActiveTab] = useState<'account' | 'profile' | 'safety' | 'appearance' | 'todos' | 'notifications' | 'contact'>('account');
  const [showEmail, setShowEmail] = useState(false);
  const [todos, setTodos] = useState<{ id: string, text: string, completed: boolean, createdAt: Timestamp, completedAt?: Timestamp, dueDate?: string }[]>([]);
  const [newTodoText, setNewTodoText] = useState('');
  const [activeTodoFilter, setActiveTodoFilter] = useState<'today' | 'yesterday' | 'someday'>('today');
  const [error, setError] = useState<string | null>(null);
  const [lastDeletedTodo, setLastDeletedTodo] = useState<any | null>(null);
  const [showUndoSnackbar, setShowUndoSnackbar] = useState(false);
  const snackbarTimerRef = useRef<NodeJS.Timeout | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const [feedbackText, setFeedbackText] = useState('');
  const [isSubmittingFeedback, setIsSubmittingFeedback] = useState(false);
  const [feedbackSuccess, setFeedbackSuccess] = useState(false);

  const [metrics, setMetrics] = useState<any[]>([]);
  const [weeklyTest, setWeeklyTest] = useState<WeeklyTestConfig>({ ...DEFAULT_WEEKLY_TEST_CONFIG });
  const [statsRecord, setStatsRecord] = useState<Record<string, any>>({});
  const [testMaxMarks, setTestMaxMarks] = useState<number | string>('');
  const [testObtainedMarks, setTestObtainedMarks] = useState<number | string>('');
  const [showAllTestRecords, setShowAllTestRecords] = useState(false);
  const [selectedTestDate, setSelectedTestDate] = useState<string | null>(null);
  const [allDailyStats, setAllDailyStats] = useState<any[]>([]);
  const [isSavingStats, setIsSavingStats] = useState(false);
  const [isBackgroundSaving, setIsBackgroundSaving] = useState(false);
  const [currentDayStr, setCurrentDayStr] = useState(format(new Date(), 'yyyy-MM-dd'));
  const [currentDate, setCurrentDate] = useState(new Date());

  const DEFAULT_METRICS = [
    { id: 'tasks', displayName: 'Todo Targets', type: 'boolean', weight: 40, displayFormat: 'consistency' },
    { id: 'flashcardsRevision', displayName: 'Flashcards', type: 'number', weight: 20, standard: 70, elite: 150, displayFormat: 'heatmap' },
    { id: 'practiceQuestions', displayName: 'Practice Qs', type: 'number', weight: 20, standard: 50, elite: 150, displayFormat: 'heatmap' },
    { id: 'studyHours', displayName: 'Study Hours', type: 'number', weight: 20, standard: 7, elite: 13, displayFormat: 'weekly' }
  ];
  const [metricStreaks, setMetricStreaks] = useState<Record<string, { current: number, highest: number }>>({});
  const [selectedBarDate, setSelectedBarDate] = useState<string | null>(null);

  // Helper for Streak Logic
  const calculateStreak = (activeDates: string[]) => {
    if (activeDates.length === 0) return { current: 0, highest: 0 };
    const sortedDates = [...new Set(activeDates)].sort((a, b) => a.localeCompare(b));
    
    let max = 1;
    let temp = 1;
    for (let i = 1; i < sortedDates.length; i++) {
      const diff = Math.round((new Date(sortedDates[i]).getTime() - new Date(sortedDates[i-1]).getTime()) / (1000 * 60 * 60 * 24));
      if (diff === 1) temp++;
      else temp = 1;
      max = Math.max(max, temp);
    }

    let current = 0;
    const dateSet = new Set(sortedDates);
    let check = new Date();
    let checkStr = format(check, 'yyyy-MM-dd');

    if (!dateSet.has(checkStr)) {
      const yesterday = format(subDays(check, 1), 'yyyy-MM-dd');
      if (dateSet.has(yesterday)) {
        check = subDays(check, 1);
        checkStr = yesterday;
      } else {
        return { current: 0, highest: max };
      }
    }

    while (dateSet.has(checkStr)) {
      current++;
      check = subDays(check, 1);
      checkStr = format(check, 'yyyy-MM-dd');
    }
    return { current, highest: max };
  };

  useEffect(() => {
    if (!metrics.length || !allDailyStats.length) return;

    const newStreaks: Record<string, { current: number, highest: number }> = {};
    metrics.forEach(m => {
      const activeDates = allDailyStats
        .filter(s => {
          const val = s[m.id];
          if (m.type === 'boolean') return val === true || val === 'true';
          return Number(val) > 0;
        })
        .map(s => s.date);
      newStreaks[m.id] = calculateStreak(activeDates);
    });
    setMetricStreaks(newStreaks);
  }, [allDailyStats, metrics]);

  // Update currentDayStr and currentDate periodically to handle day transitions
  useEffect(() => {
    const interval = setInterval(() => {
      const now = new Date();
      const nowStr = format(now, 'yyyy-MM-dd');
      if (nowStr !== currentDayStr) {
        setCurrentDayStr(nowStr);
        setCurrentDate(now);
      }
    }, 30000); // Check every 30 seconds
    return () => clearInterval(interval);
  }, [currentDayStr]);

  // Refined filtering logic for active tasks
  // activeTodos = things you still need to do or just finished today
  const getEffectiveDueDate = (todo: any) => getTodoBucket(todo, currentDate);
  const activeTodos = todos.filter(t => isActiveTodoForView(t));

  // Strict Today / Yesterday / Someday buckets:
  // - Today: ONLY today's todos
  // - Yesterday: previous calendar day's pending todos
  // - Someday: older pending todos (2+ days ago) and explicit someday items
  const todayTodos = activeTodos.filter(t => getEffectiveDueDate(t) === 'today');
  const yesterdayPendingTodos = activeTodos.filter(
    t => !t.completed && getEffectiveDueDate(t) === 'yesterday'
  );
  const somedayTodos = activeTodos.filter(t => getEffectiveDueDate(t) === 'someday');

  const displayedTodos =
    activeTodoFilter === 'yesterday'
      ? yesterdayPendingTodos
      : activeTodoFilter === 'someday'
        ? somedayTodos
        : todayTodos;

  const todayCompleted = todayTodos.filter(t => t.completed).length;
  const todayTotal = todayTodos.length;
  const todayProgress = todayTotal > 0 ? (todayCompleted / todayTotal) * 100 : 0;

  // Task logic specifically for "Records" scoring — ONLY tasks assigned today count toward points
  const {
    scoredTodos: strictlyTodayTodos,
    completed: strictlyTodayCompleted,
    total: strictlyTodayTotal,
  } = getTodayScoringCounts(todos, currentDate);

  // Auto-cleanup for old completed tasks (deleted from DB next day)
  useEffect(() => {
    if (!user || isImpersonating || !todos.length) return;
    
    const oldCompleted = todos.filter(t => {
      if (!t.completed) return false;
      
      const comparisonDate = t.completedAt ? t.completedAt.toDate() : (t.createdAt ? t.createdAt.toDate() : null);
      if (!comparisonDate) return false;
      
      return !isToday(comparisonDate);
    });

    if (oldCompleted.length > 0) {
      oldCompleted.forEach(async (todo) => {
        try {
          if (roomId) {
            await deleteDoc(doc(db, `rooms/${roomId}/users/${user.uid}/todos/${todo.id}`));
          } else {
            await deleteDoc(doc(db, `users/${user.uid}/todos/${todo.id}`));
          }
        } catch (error) {
          console.error("Auto-delete failed for todo:", todo.id, error);
        }
      });
    }
  }, [user, currentDayStr, todos]);
  
  const showWeeklyTest = isWeeklyTestDay(weeklyTest, currentDate);
  const weeklyTestDayName = getWeeklyTestDayName(weeklyTest.dayOfWeek);

  const testRecordsStats = useMemo(() => {
    const records = allDailyStats
      .map((s) => {
        if (!s?.date || typeof s.date !== 'string') return null;
        const maxVal = Number(s.testMaxMarks);
        if (!Number.isFinite(maxVal) || maxVal <= 0) return null;
        const rawObt =
          s.testObtainedMarks !== undefined && s.testObtainedMarks !== null && s.testObtainedMarks !== ''
            ? Number(s.testObtainedMarks)
            : 0;
        const safeObt = Number.isFinite(rawObt) ? Math.max(0, rawObt) : 0;
        const clampedObt = Math.min(safeObt, maxVal);
        const pct = Math.round((clampedObt / maxVal) * 1000) / 10;
        const score =
          typeof s.scoreBreakdown?.test === 'number' && Number.isFinite(s.scoreBreakdown.test)
            ? Math.round(s.scoreBreakdown.test)
            : Math.round((pct / 100) * weeklyTest.weight);
        const [y, m, d] = s.date.split('-').map(Number);
        const dateObj = new Date(y, (m || 1) - 1, d || 1);
        return {
          date: s.date,
          dateObj,
          maxMarks: maxVal,
          obtainedMarks: safeObt,
          percentage: pct,
          testScore: score,
          dailyTotal: Number(s.dailyPointScore) || 0,
          isToday: s.date === currentDayStr,
        };
      })
      .filter((r): r is NonNullable<typeof r> => r !== null)
      .sort((a, b) => b.date.localeCompare(a.date));

    if (records.length === 0) {
      return {
        records: [] as typeof records,
        chartRecords: [] as typeof records,
        count: 0,
        avgPct: 0,
        avgScore: 0,
        best: null as (typeof records)[number] | null,
        latest: null as (typeof records)[number] | null,
      };
    }

    const avgPct =
      Math.round((records.reduce((sum, r) => sum + r.percentage, 0) / records.length) * 10) / 10;
    const avgScore = Math.round(records.reduce((sum, r) => sum + r.testScore, 0) / records.length);
    const best = records.reduce((acc, cur) => {
      if (!acc) return cur;
      if (cur.percentage > acc.percentage) return cur;
      if (cur.percentage === acc.percentage && cur.testScore > acc.testScore) return cur;
      return acc;
    }, records[0]);

    return {
      records,
      chartRecords: [...records].slice(0, 8).reverse(),
      count: records.length,
      avgPct,
      avgScore,
      best,
      latest: records[0],
    };
  }, [allDailyStats, weeklyTest.weight, currentDayStr]);

  const formatMark = (val: number) =>
    Number.isInteger(val) ? String(val) : (Math.round(val * 10) / 10).toString();

  const calculatePoints = (
    currentStats = statsRecord,
    tCompleted: number = strictlyTodayCompleted,
    tTotal: number = strictlyTodayTotal,
    tMaxMarks: number | string = testMaxMarks,
    tObtainedMarks: number | string = testObtainedMarks
  ) =>
    calculateDailyScore({
      metrics,
      weeklyTest,
      statsRecord: currentStats,
      tasksCompleted: tCompleted,
      tasksTotal: tTotal,
      dateObj: currentDate,
      testMaxMarksOverride: tMaxMarks,
      testObtainedMarksOverride: tObtainedMarks,
    });

  const currentScore = calculatePoints();

  // Auto-sync TODO progress to DB
  useEffect(() => {
    if (!user || isImpersonating) return;

    // We only auto-sync when the primary completion metrics change
    const timer = setTimeout(() => {
      handleSaveStats(true); // silent = true
    }, 1500); // 1.5 second debounce

    return () => clearTimeout(timer);
  }, [strictlyTodayCompleted, strictlyTodayTotal, user, testMaxMarks, testObtainedMarks]);

  const getPerformanceLevel = (score: number) => {
    if (score < 40) return { label: 'Novice', color: 'var(--text-muted)', next: 'Standard @ 70' };
    if (score < 70) return { label: 'Disciplined', color: 'var(--accent)', next: 'Standard @ 70' };
    if (score < 85) return { label: 'Productive', color: 'var(--accent)', next: 'Excellent @ 85' };
    if (score < 95) return { label: 'Excellent', color: '#D97706', next: 'Elite @ 95+' };
    return { label: 'Elite', color: '#B45309', next: 'Legendary Status' };
  };

  const perfLevel = getPerformanceLevel(currentScore.total);
  const strictlyTodayProgress = strictlyTodayTotal > 0 ? (strictlyTodayCompleted / strictlyTodayTotal) * 100 : 0;

  const getTodayFeedback = () => {
    if (strictlyTodayTotal === 0) return "Fresh start! No targets set yet for this morning.";
    if (strictlyTodayProgress === 0) return "Your day's just starting. Let's make some progress!";
    if (strictlyTodayProgress < 40) return "Good start! Keep that momentum going.";
    if (strictlyTodayProgress < 70) return "You're making great headway. Over halfway there!";
    if (strictlyTodayProgress < 100) return "So close! Just a few more targets to clear.";
    return "Mission accomplished. You've dominated your day!";
  };

  const formatStudyTime = (hours: number) => {
    const totalMins = Math.round(hours * 60);
    return `${totalMins} ${totalMins === 1 ? 'min' : 'mins'}`;
  };

  const getWeeklyStudyData = () => {
    const start = startOfWeek(currentDate);
    const days = eachDayOfInterval({ start, end: endOfWeek(currentDate) });
    
    return days.map(day => {
      const dateStr = format(day, 'yyyy-MM-dd');
      const stat = allDailyStats.find(s => s.date === dateStr);
      return {
        date: dateStr,
        dayName: format(day, 'EEE'),
        hours: Number(stat?.studyHours) || 0,
        isToday: isToday(day)
      };
    });
  };

  const weeklyData = getWeeklyStudyData();
  const maxHours = Math.max(...weeklyData.map(d => d.hours), 9);

  const getHistorical14Days = () => {
    const days = [];
    for (let i = 0; i < 14; i++) {
      const d = subDays(currentDate, i);
      const dateStr = format(d, 'yyyy-MM-dd');
      
      let score = 0;
      if (isToday(d)) {
        score = currentScore.total;
      } else {
        const stat = allDailyStats.find(s => s.date === dateStr);
        score = Number(stat?.dailyPointScore) || 0;
      }
      
      days.push({
        date: dateStr,
        score,
        isToday: isToday(d),
      });
    }
    return days.reverse();
  };

  useEffect(() => {
    if (!user) {
      navigate('/login');
      return;
    }

    const unsubscribe = onSnapshot(doc(db, 'users', user.uid), (doc) => {
      if (doc.exists()) {
        const data = doc.data() as UserProfile;
        setProfile(data);
        setBioText(data.bio || '');
        setDisplayNameText(data.displayName || '');
      }
    }, (error) => {
      handleFirebaseError(error, OperationType.GET, `users/${user.uid}`);
    });

    if (!roomId) return;

    const todosQuery = query(
      collection(db, 'rooms', roomId, 'users', user.uid, 'todos'),
      orderBy('createdAt', 'desc')
    );

    const unsubscribeTodos = onSnapshot(todosQuery, (snapshot) => {
      const todosData = snapshot.docs.map(doc => ({
        id: doc.id,
        ...doc.data()
      })) as any[];
      setTodos(todosData);
    }, (error) => {
      handleFirebaseError(error, OperationType.GET, `rooms/${roomId}/users/${user.uid}/todos`);
    });

    const metricsDocRef = doc(db, 'rooms', roomId, 'config', 'metrics');
    const unsubMetrics = onSnapshot(metricsDocRef, (snap) => {
      if (snap.exists()) {
        const data = snap.data();
        if (data && Array.isArray(data.metrics)) {
          setMetrics(data.metrics);
        } else {
          setMetrics(DEFAULT_METRICS);
        }
        setWeeklyTest(parseWeeklyTestConfig(data));
      } else {
        setMetrics(DEFAULT_METRICS);
        setWeeklyTest({ ...DEFAULT_WEEKLY_TEST_CONFIG });
      }
    }, () => {
      setMetrics(DEFAULT_METRICS);
      setWeeklyTest({ ...DEFAULT_WEEKLY_TEST_CONFIG });
    });

    const safetyDocRef = doc(db, 'rooms', roomId, 'config', 'safety');
    const unsubSafety = onSnapshot(
      safetyDocRef,
      (snap) => {
        if (snap.exists() && typeof snap.data()?.safeDirectMessaging === 'boolean') {
          setSafeDirectMessaging(snap.data().safeDirectMessaging);
        } else {
          // Enabled by default unless the room admin explicitly disables it
          setSafeDirectMessaging(true);
        }
      },
      () => {
        setSafeDirectMessaging(true);
      }
    );

    const statsDocRef = doc(db, 'rooms', roomId, 'users', user.uid, 'dailyStats', currentDayStr);
    const unsubTodayStats = onSnapshot(statsDocRef, (snap) => {
      if (snap.exists()) {
        const data = snap.data();
        setStatsRecord(data);
        setTestMaxMarks(data.testMaxMarks !== undefined ? data.testMaxMarks : '');
        setTestObtainedMarks(data.testObtainedMarks !== undefined ? data.testObtainedMarks : '');
      } else {
        setStatsRecord({});
        setTestMaxMarks('');
        setTestObtainedMarks('');
      }
    }, (err) => {
      console.warn('[ProfilePage] Error subscribing to todayDailyStats:', err);
    });

    // Fetch All Daily Stats for Heatmap
    const allStatsQuery = collection(db, 'rooms', roomId, 'users', user.uid, 'dailyStats');
    const unsubscribeAllStats = onSnapshot(allStatsQuery, (snapshot) => {
      const stats = snapshot.docs.map(doc => ({
        date: doc.id,
        ...doc.data()
      }));
      setAllDailyStats(stats);
    }, (error) => {
      handleFirebaseError(error, OperationType.GET, `rooms/${roomId}/users/${user.uid}/dailyStats_all`);
    });

    return () => {
      unsubscribe();
      unsubscribeTodos();
      unsubscribeAllStats();
      unsubMetrics();
      unsubSafety();
      unsubTodayStats();
    };
  }, [user, navigate, currentDayStr, roomId]);

  const handleAddTodo = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user || !newTodoText.trim() || !roomId) return;

    const path = `rooms/${roomId}/users/${user.uid}/todos`;
    const dueDateToSave = activeTodoFilter === 'someday' ? 'someday' : 'today';
    try {
      await addDoc(collection(db, path), {
        text: newTodoText.trim(),
        completed: false,
        createdAt: serverTimestamp(),
        ...(dueDateToSave !== 'someday' && { dueDate: dueDateToSave })
      });
      setNewTodoText('');
      if (activeTodoFilter === 'yesterday') setActiveTodoFilter('today');
    } catch (error) {
      handleFirebaseError(error, OperationType.CREATE, path);
    }
  };

  const handleToggleTodo = async (todoId: string, completed: boolean) => {
    if (!user || isImpersonating || !roomId) return;
    const path = `rooms/${roomId}/users/${user.uid}/todos/${todoId}`;
    try {
      await updateDoc(doc(db, path), {
        completed: !completed,
        completedAt: !completed ? serverTimestamp() : null
      });
      
      // Todo completion handled by useEffect auto-sync
    } catch (error) {
      handleFirebaseError(error, OperationType.UPDATE, path);
    }
  };

  const handleDeleteTodo = async (todoId: string) => {
    if (!user || isImpersonating || !roomId) return;
    
    // Find the todo before deleting to support undo
    const todoToDelete = todos.find(t => t.id === todoId);
    if (!todoToDelete) return;

    const path = `rooms/${roomId}/users/${user.uid}/todos/${todoId}`;
    try {
      await deleteDoc(doc(db, path));
      
      // Setup undo snackbar
      setLastDeletedTodo(todoToDelete);
      setShowUndoSnackbar(true);
      
      if (snackbarTimerRef.current) clearTimeout(snackbarTimerRef.current);
      snackbarTimerRef.current = setTimeout(() => {
        setShowUndoSnackbar(false);
      }, 5000);
    } catch (error) {
      handleFirebaseError(error, OperationType.DELETE, path);
    }
  };

  const handleUndoDelete = async () => {
    if (!user || !lastDeletedTodo || !roomId) return;

    const path = `rooms/${roomId}/users/${user.uid}/todos`;
    try {
      const { id, ...todoData } = lastDeletedTodo;
      await addDoc(collection(db, path), todoData);
      setShowUndoSnackbar(false);
      setLastDeletedTodo(null);
    } catch (error) {
      handleFirebaseError(error, OperationType.CREATE, path);
    }
  };

  const handleToggleSetting = async (field: string, enabled: boolean) => {
    if (!user || isImpersonating) return;
    const path = `users/${user.uid}`;
    try {
      if (field === 'soundsEnabled') {
        soundService.setMute(!enabled);
      }
      await updateDoc(doc(db, path), {
        [field]: enabled,
        lastSeen: serverTimestamp()
      });
    } catch (error) {
      handleFirebaseError(error, OperationType.UPDATE, path);
    }
  };

  const handleToggleProfanityFilter = async (enabled: boolean) => {
    if (!user || !roomId || !canManageRoomSafety || isUpdatingSafety) return;
    const path = `rooms/${roomId}/config/safety`;
    setIsUpdatingSafety(true);
    try {
      await setDoc(
        doc(db, path),
        {
          safeDirectMessaging: enabled,
          updatedAt: serverTimestamp(),
          updatedBy: authUser?.uid || user.uid,
        },
        { merge: true }
      );
    } catch (error) {
      handleFirebaseError(error, OperationType.WRITE, path);
    } finally {
      setIsUpdatingSafety(false);
    }
  };

  const handleSaveBio = async () => {
    if (!user || isImpersonating) return;
    setLoading(true);
    const path = `users/${user.uid}`;
    try {
      await updateDoc(doc(db, path), {
        bio: bioText,
        lastSeen: serverTimestamp()
      });
      setIsEditingBio(false);
    } catch (error) {
      handleFirebaseError(error, OperationType.UPDATE, path);
    } finally {
      setLoading(false);
    }
  };

  const handleSaveDisplayName = async () => {
    if (!user || isImpersonating || !displayNameText.trim()) return;
    setLoading(true);
    const path = `users/${user.uid}`;
    try {
      // Update Auth Profile (only for real user, not POJO)
      if (user === authUser) {
        await updateProfile(authUser, { displayName: displayNameText });
      }
      
      // Update Firestore Profile
      await updateDoc(doc(db, path), {
        displayName: displayNameText,
        lastSeen: serverTimestamp()
      });
      setIsEditingDisplayName(false);
    } catch (error) {
      handleFirebaseError(error, OperationType.UPDATE, path);
    } finally {
      setLoading(false);
    }
  };

  const handleUpdateTheme = async (theme: 'dark' | 'light') => {
    if (!user) return;
    const path = `users/${user.uid}`;
    try {
      await updateDoc(doc(db, path), {
        theme,
        lastSeen: serverTimestamp()
      });
    } catch (error) {
      handleFirebaseError(error, OperationType.UPDATE, path);
    }
  };

  const handleAvatarUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !user) return;

    // 5MB limit for avatars
    if (file.size > 5 * 1024 * 1024) {
      setError("File size too large (max 5MB)");
      if (fileInputRef.current) fileInputRef.current.value = '';
      return;
    }

    setLoading(true);
    setUploadProgress(0);
    setError(null);
    const path = `users/${user.uid}`;
    
    console.log(`[STORAGE] Starting avatar upload for user: ${user.uid}, size: ${file.size} bytes`);
    
    try {
      // 1. Upload to ImgBB
      console.log('[IMGBB] Starting avatar upload...');
      const downloadURL = await uploadToImgBB(file);
      console.log('[IMGBB] Avatar upload success, URL obtained');

      // 2. Update Auth Profile (only for real user, not POJO)
      if (user === authUser) {
        await updateProfile(authUser, { photoURL: downloadURL });
      }

      // 3. Update Firestore Profile
      await updateDoc(doc(db, path), {
        photoURL: downloadURL,
        lastSeen: serverTimestamp()
      });
      console.log('[FIRESTORE] User profile updated with new photoURL');
    } catch (err: any) {
      console.error('[AVATAR_UPLOAD_FLOW] Failed:', err);
      let errorMessage = 'Failed to upload avatar.';
      if (err.code === 'storage/unauthorized') {
        errorMessage = 'Permission denied. Ensure you are signed in.';
      }
      setError(errorMessage);
      if (err.code?.startsWith('firestore/') || err.code?.startsWith('storage/')) {
        handleFirebaseError(err, OperationType.UPDATE, path);
      }
    } finally {
      setLoading(false);
      setUploadProgress(0);
    }
  };

  const handleSaveStats = async (
    silent = false, 
    customStats = statsRecord,
    customTestMax = testMaxMarks,
    customTestObtained = testObtainedMarks
  ) => {
    if (!user || isImpersonating) return;
    if (!silent) setIsSavingStats(true);
    else setIsBackgroundSaving(true);
    setError(null);

    const scoreData = calculatePoints(customStats, strictlyTodayCompleted, strictlyTodayTotal, customTestMax, customTestObtained);
    const isWeeklyTestActive = isWeeklyTestDay(weeklyTest, currentDate);

    const flashcardsVal = parseInt(customStats.flashcardsRevision?.toString() || '0') || 0;
    const practiceVal = parseInt(customStats.practiceQuestions?.toString() || '0') || 0;
    const storedSeconds =
      typeof customStats.studySeconds === 'number' && Number.isFinite(customStats.studySeconds)
        ? Math.max(customStats.studySeconds, todayStudySeconds)
        : Math.max(
            Math.round((parseFloat(customStats.studyHours?.toString() || '0') || 0) * 3600),
            todayStudySeconds
          );
    const studyVal = Number((storedSeconds / 3600).toFixed(4));

    const statsData = {
      ...customStats,
      flashcardsRevision: flashcardsVal,
      practiceQuestions: practiceVal,
      studySeconds: storedSeconds,
      studyHours: studyVal,
      ...(isWeeklyTestActive && customTestMax !== undefined && customTestMax !== null && customTestMax !== '' && {
        testMaxMarks: Math.max(0, parseFloat(customTestMax.toString()) || 0),
      }),
      ...(isWeeklyTestActive && customTestObtained !== undefined && customTestObtained !== null && customTestObtained !== '' && {
        testObtainedMarks: Math.max(0, parseFloat(customTestObtained.toString()) || 0),
      }),
      dailyPointScore: scoreData.total,
      scoreBreakdown: scoreData.breakdown,
      tasksCompleted: strictlyTodayCompleted,
      tasksTotal: strictlyTodayTotal,
      updatedAt: serverTimestamp(),
      date: currentDayStr,
      userDisplayName: profile?.displayName || user.displayName || 'Unknown User',
      userPhotoURL: profile?.photoURL || user.photoURL || null,
      userId: user.uid
    };

    const path = roomId 
      ? `rooms/${roomId}/users/${user.uid}/dailyStats/${currentDayStr}`
      : `users/${user.uid}/dailyStats/${currentDayStr}`;
    const globalPath = roomId
      ? `rooms/${roomId}/globalDailyStats/${user.uid}_${currentDayStr}`
      : `globalDailyStats/${user.uid}_${currentDayStr}`;
    
    try {
      // Execute writes sequentially to isolate errors if one fails
      console.log(`[STATS] ${silent ? 'Auto-syncing' : 'Saving'} user record to: ${path}`);
      try {
        await setDoc(doc(db, path), statsData);
      } catch (err) {
        if (!silent) {
          handleFirebaseError(err, OperationType.WRITE, path);
        } else {
          console.warn(`[STATS] Silent save error for ${path}:`, err);
        }
      }
      
      console.log(`[STATS] ${silent ? 'Auto-syncing' : 'Syncing'} global record to: ${globalPath}`);
      try {
        await setDoc(doc(db, globalPath), statsData);
      } catch (err) {
        if (!silent) {
          handleFirebaseError(err, OperationType.WRITE, globalPath);
        } else {
          console.warn(`[STATS] Silent save error for ${globalPath}:`, err);
        }
      }
      
      if (!silent) {
        const successMsg = document.createElement('div');
        successMsg.className = 'fixed top-5 right-5 bg-[var(--accent)] text-[var(--accent-text-on)] px-5 py-2.5 rounded-full z-[100] text-sm font-medium animate-in fade-in slide-in-from-top-4 duration-300';
        successMsg.textContent = 'Record saved';
        document.body.appendChild(successMsg);
        setTimeout(() => {
          successMsg.className = 'fixed top-5 right-5 bg-[var(--accent)] text-[var(--accent-text-on)] px-5 py-2.5 rounded-full z-[100] text-sm font-medium animate-out fade-out slide-out-to-top-4 duration-300';
          setTimeout(() => successMsg.remove(), 300);
        }, 3000);
      }

    } catch (err: any) {
      console.error("[STATS_SAVE_ERROR]", err);
      if (!silent) {
        setError("Failed to save record. Check connection or permissions.");
      }
    } finally {
      setIsSavingStats(false);
      setIsBackgroundSaving(false);
    }
  };

  const handleLogout = async () => {
    try {
      await signOutStudyEco();
      navigate('/login');
    } catch (error) {
      console.error('Logout error:', error);
    }
  };

  const handleDeleteAccount = async () => {
    if (isImpersonating) {
      alert("You are currently impersonating this user. You cannot delete their authentication account directly from here. Please use the Admin Panel to manage users instead.");
      return;
    }

    if (!authUser) return;

    const confirmFirst = window.confirm(
      "Are you absolutely sure you want to permanently delete your account and all associated study data? This action is IRREVERSIBLE."
    );
    if (!confirmFirst) return;

    const confirmSecond = window.confirm(
      "FINAL CONFIRMATION:\nAll your daily progress stats, targets, milestones, and configuration details will be lost forever. Press OK to permanently destroy your account."
    );
    if (!confirmSecond) return;

    setIsDeletingAccount(true);
    try {
      // 1. Delete todos for this user in their room
      if (roomId) {
        try {
          const todosSnap = await getDocs(collection(db, 'rooms', roomId, 'users', authUser.uid, 'todos'));
          const deletePromises = todosSnap.docs.map(doc => deleteDoc(doc.ref));
          await Promise.all(deletePromises);
        } catch (err) {
          console.error("Failed to delete todos records:", err);
        }

        // 2. Delete dailyStats for this user
        try {
          const statsSnap = await getDocs(collection(db, 'rooms', roomId, 'users', authUser.uid, 'dailyStats'));
          const deletePromises = statsSnap.docs.map(doc => deleteDoc(doc.ref));
          await Promise.all(deletePromises);
        } catch (err) {
          console.error("Failed to delete daily stats records:", err);
        }
      }

      // 3. Delete user document from 'users' collection
      try {
        await deleteDoc(doc(db, 'users', authUser.uid));
      } catch (err) {
        console.error("Failed to delete user profile Firestore doc:", err);
      }

      // 4. Delete Auth User
      await authUser.delete();

      // Successful deletion! Notify and navigate
      alert("Successfully deleted your account. Returning to login screen.");
      navigate('/login');
    } catch (err: any) {
      console.error("Delete account failed:", err);
      if (err.code === 'auth/requires-recent-login') {
        alert(
          "SECURITY REQUIREMENT:\nFor security reasons, you must have logged in recently to satisfy the deletion verification. Please log out, log back in with your credentials, and try again."
        );
      } else {
        alert("An error occurred while deleting your account: " + err.message);
      }
    } finally {
      setIsDeletingAccount(false);
    }
  };

  const getStatusColor = (status: string) => {
    switch (status) {
      case 'online': return 'bg-[var(--accent)]';
      case 'busy': return 'bg-rose-500';
      case 'idle': return 'bg-amber-400';
      default: return 'bg-[var(--text-muted)]';
    }
  };

  const formatTodoDate = (timestamp: Timestamp) => {
    if (!timestamp) return '';
    const date = timestamp.toDate();
    if (isToday(date)) return 'Today';
    if (isYesterday(date)) return 'Yesterday';
    return formatDistanceToNow(date, { addSuffix: true });
  };

  const handleSendFeedback = async () => {
    if (!feedbackText.trim() || !user || isImpersonating) return;
    setIsSubmittingFeedback(true);
    try {
      await addDoc(collection(db, 'feedbacks'), {
        userId: user.uid,
        userEmail: user.email,
        displayName: profile?.displayName || user.displayName || 'Anonymous',
        message: feedbackText,
        createdAt: serverTimestamp(),
        status: 'new'
      });
      setFeedbackText('');
      setFeedbackSuccess(true);
      setTimeout(() => setFeedbackSuccess(false), 3000);
    } catch (err: any) {
      handleFirebaseError(err, OperationType.WRITE, 'feedbacks');
      setError("Failed to send feedback. Please check your connection.");
    } finally {
      setIsSubmittingFeedback(false);
    }
  };

  const SidebarItem = ({ id, icon: Icon, label }: { id: typeof activeTab, icon: any, label: string }) => (
    <button
      type="button"
      onClick={() => {
        setActiveTab(id);
        setIsSidebarOpen(false);
        setShowMobileMenu(false);
      }}
      className={`w-full flex items-center gap-2.5 px-3.5 py-2 rounded-full text-sm transition-colors cursor-pointer touch-manipulation select-none ${
        activeTab === id
          ? 'bg-[var(--header-primary)]/[0.08] text-[var(--header-primary)] font-medium'
          : 'text-[var(--text-muted)] hover:bg-[var(--header-primary)]/[0.04] hover:text-[var(--text-normal)]'
      }`}
    >
      <Icon className={`w-4 h-4 shrink-0 pointer-events-none ${activeTab === id ? 'text-[var(--accent)]' : ''}`} />
      <span className="truncate pointer-events-none">{label}</span>
    </button>
  );

  const MobileMenuRow = ({ id, icon: Icon, label }: { id: typeof activeTab, icon: any, label: string }) => (
    <button
      type="button"
      onClick={() => {
        soundService.play(SOUNDS.CLICK);
        setActiveTab(id);
        setShowMobileMenu(false);
      }}
      className="w-full flex items-center justify-between px-1 py-4 text-left hover:bg-[var(--header-primary)]/[0.03] active:bg-[var(--header-primary)]/[0.05] transition-colors cursor-pointer touch-manipulation select-none"
    >
      <div className="flex items-center gap-3.5 min-w-0 pointer-events-none">
        <Icon className="w-[18px] h-[18px] text-[var(--text-muted)] shrink-0 pointer-events-none" />
        <span className="text-[15px] font-medium text-[var(--header-primary)] truncate pointer-events-none">{label}</span>
      </div>
      <ChevronRight className="w-4 h-4 text-[var(--text-muted)] shrink-0 pointer-events-none" />
    </button>
  );

  return (
    <div className="flex h-screen bg-[var(--bg-primary)] text-[var(--text-normal)] overflow-hidden relative">
      {/* Sidebar Overlay (Mobile) */}
      <AnimatePresence>
        {isSidebarOpen && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={() => setIsSidebarOpen(false)}
            className="fixed inset-0 bg-black/50 backdrop-blur-[2px] z-30 lg:hidden"
          />
        )}
      </AnimatePresence>

      {/* Settings Navigation (Desktop) */}
      <aside className={`
        fixed inset-y-0 left-0 z-40 w-64 bg-[var(--bg-secondary)] border-r border-[var(--border-subtle)] flex flex-col pt-10 px-4 transition-transform duration-300 ease-in-out
        lg:relative lg:translate-x-0 shrink-0 overflow-y-auto custom-scrollbar
        ${isSidebarOpen ? 'translate-x-0' : '-translate-x-full'}
      `}>
        <div className="mb-8 mt-10 lg:mt-0">
          <h3 className="px-3.5 text-[var(--text-muted)] text-xs font-medium mb-2">User settings</h3>
          <nav className="space-y-0.5">
            <SidebarItem id="account" icon={UserIcon} label="My account" />
            <SidebarItem id="todos" icon={ListTodo} label="Records" />
            <SidebarItem id="notifications" icon={Activity} label="Notifications" />
            <SidebarItem id="safety" icon={Shield} label="Privacy & safety" />
          </nav>
        </div>

        <div className="mb-8">
          <h3 className="px-3.5 text-[var(--text-muted)] text-xs font-medium mb-2">App settings</h3>
          <nav className="space-y-0.5">
            <SidebarItem id="appearance" icon={Monitor} label="Appearance" />
            <SidebarItem id="contact" icon={Mail} label="Contact us" />
          </nav>
        </div>

        <div className="mt-auto pb-6 pt-4 border-t border-[var(--border-subtle)]">
          <button
            onClick={handleLogout}
            className="w-full flex items-center justify-between px-3.5 py-2 text-rose-500 hover:bg-rose-500/10 rounded-full transition-colors cursor-pointer"
          >
            <span className="text-sm font-medium">Log out</span>
            <LogOut className="w-4 h-4" />
          </button>
        </div>
      </aside>

      {/* Main Content Area */}
      <main className="flex-1 flex flex-col bg-[var(--bg-primary)] overflow-hidden relative">
        {/* Top Header */}
        <div className="h-14 border-b border-[var(--border-subtle)] flex items-center justify-between px-4 md:px-8 shrink-0 bg-[var(--bg-primary)]/90 backdrop-blur-md sticky top-0 z-20">
          <div className="flex items-center gap-2 md:gap-3 min-w-0">
            <button
              type="button"
              onClick={() => {
                if (!showMobileMenu) {
                  setShowMobileMenu(true);
                  return;
                }
                if (window.history.length > 1) navigate(-1);
                else navigate('/');
              }}
              className="lg:hidden -ml-1.5 flex h-9 w-9 items-center justify-center rounded-full text-[var(--header-primary)] hover:bg-[var(--header-primary)]/[0.06] active:scale-95 transition-all shrink-0 cursor-pointer"
              aria-label="Back"
            >
              <ArrowLeft className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() => {
                if (window.history.length > 1) navigate(-1);
                else navigate('/');
              }}
              className="hidden lg:flex h-8 w-8 items-center justify-center rounded-full text-[var(--text-muted)] hover:text-[var(--header-primary)] hover:bg-[var(--header-primary)]/[0.06] transition-colors cursor-pointer"
              aria-label="Back"
            >
              <ChevronLeft className="w-4 h-4" />
            </button>
            <h2 className="font-semibold text-[var(--header-primary)] text-[15px] md:text-base tracking-tight truncate">
              <span className={showMobileMenu ? 'lg:hidden' : 'hidden'}>Settings</span>
              <span className={showMobileMenu ? 'hidden lg:inline' : 'inline'}>
                {activeTab === 'account' && 'My account'}
                {activeTab === 'profile' && 'User profile'}
                {activeTab === 'todos' && 'Records'}
                {activeTab === 'safety' && 'Privacy & safety'}
                {activeTab === 'appearance' && 'Appearance'}
                {activeTab === 'notifications' && 'Notifications'}
                {activeTab === 'contact' && 'Contact us'}
              </span>
            </h2>
          </div>
          {error && (
            <div className="hidden md:flex items-center gap-3 bg-rose-500/10 text-rose-500 px-3.5 py-1 rounded-full text-xs">
              <span>{error}</span>
              <button onClick={() => setError(null)} className="cursor-pointer"><X className="w-3.5 h-3.5" /></button>
            </div>
          )}
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => navigate('/')}
              className="hidden lg:flex items-center justify-center w-8 h-8 rounded-full bg-[var(--header-primary)]/[0.06] text-[var(--text-muted)] hover:text-[var(--header-primary)] hover:bg-[var(--header-primary)]/[0.1] transition-colors cursor-pointer"
              aria-label="Close"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Mobile Settings Menu */}
        {showMobileMenu && (
          <div className="flex-1 overflow-y-auto custom-scrollbar px-5 py-6 pb-12 lg:hidden">
            <div className="max-w-[520px] mx-auto space-y-8">
              {/* Compact Profile Header */}
              <button
                type="button"
                onClick={() => {
                  soundService.play(SOUNDS.CLICK);
                  setActiveTab('account');
                  setShowMobileMenu(false);
                }}
                className="w-full flex items-center gap-4 pb-6 border-b border-[var(--border-subtle)] hover:opacity-90 active:scale-[0.99] transition-all text-left cursor-pointer"
              >
                <div className="w-13 h-13 rounded-full bg-[var(--bg-secondary)] overflow-hidden border border-[var(--border-subtle)] shrink-0">
                  {profile?.photoURL ? (
                    <img src={profile.photoURL} alt="Avatar" className="w-full h-full object-cover" />
                  ) : (
                    <div className="w-full h-full flex items-center justify-center text-[var(--accent)] font-semibold text-lg">
                      {(profile?.displayName || user?.email || 'U')[0].toUpperCase()}
                    </div>
                  )}
                </div>
                <div className="min-w-0 flex-1">
                  <p className="text-[17px] font-semibold text-[var(--header-primary)] tracking-tight truncate">
                    {profile?.displayName || 'Study Eco user'}
                  </p>
                  <p className="text-[13px] text-[var(--text-muted)] truncate mt-0.5">
                    {profile?.email || user?.email || 'View your account'}
                  </p>
                </div>
                <ChevronRight className="w-4 h-4 text-[var(--text-muted)] shrink-0" />
              </button>

              {/* User Settings Group */}
              <div>
                <h3 className="text-[var(--text-muted)] text-xs font-medium mb-1">
                  User settings
                </h3>
                <div className="divide-y divide-[var(--border-subtle)] border-b border-[var(--border-subtle)]">
                  <MobileMenuRow id="todos" icon={ListTodo} label="Records" />
                  <MobileMenuRow id="notifications" icon={Activity} label="Notifications" />
                  <MobileMenuRow id="safety" icon={Shield} label="Privacy & safety" />
                </div>
              </div>

              {/* App Settings Group */}
              <div>
                <h3 className="text-[var(--text-muted)] text-xs font-medium mb-1">
                  App settings
                </h3>
                <div className="divide-y divide-[var(--border-subtle)] border-b border-[var(--border-subtle)]">
                  <MobileMenuRow id="appearance" icon={Monitor} label="Appearance" />
                  <MobileMenuRow id="contact" icon={Mail} label="Contact us" />
                </div>
              </div>

              {/* Logout */}
              <div className="pt-2">
                <button
                  type="button"
                  onClick={handleLogout}
                  className="w-full flex items-center gap-3.5 px-1 py-3.5 text-rose-500 hover:opacity-80 transition-opacity cursor-pointer"
                >
                  <LogOut className="w-[18px] h-[18px]" />
                  <span className="text-[15px] font-medium">Log out</span>
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Scrollable Content */}
        <div className={`flex-1 overflow-y-auto custom-scrollbar px-5 py-8 md:px-12 md:py-12 ${showMobileMenu ? 'hidden lg:block' : 'block'}`}>
          <div className="max-w-[780px] mx-auto space-y-10">

            {activeTab === 'account' && (
              <motion.div
                initial={{ opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                className="space-y-10"
              >
                {/* Open Profile Header */}
                <div className="flex flex-col sm:flex-row sm:items-center gap-5 pb-8 border-b border-[var(--border-subtle)]">
                  <div className="relative inline-block shrink-0 self-start">
                    <div className="w-20 h-20 rounded-full border border-[var(--border-subtle)] bg-[var(--bg-secondary)] overflow-hidden relative group">
                      {profile?.photoURL ? (
                        <img src={profile.photoURL} alt="Avatar" className="w-full h-full object-cover" />
                      ) : (
                        <div className="w-full h-full flex items-center justify-center text-2xl font-semibold bg-[var(--accent-soft)] text-[var(--accent)]">
                          {profile?.displayName?.slice(0, 2) || 'U'}
                        </div>
                      )}
                      <div
                        onClick={() => fileInputRef.current?.click()}
                        className="absolute inset-0 bg-black/45 opacity-0 group-hover:opacity-100 flex items-center justify-center transition-opacity cursor-pointer text-white"
                      >
                        <Camera className="w-5 h-5" />
                      </div>
                      {loading && (
                        <div className="absolute inset-0 bg-black/60 flex flex-col items-center justify-center">
                          <div className="w-5 h-5 border-2 border-white border-t-transparent rounded-full animate-spin mb-1" />
                          <span className="text-[10px] font-medium text-white">Saving</span>
                        </div>
                      )}
                    </div>
                    <input
                      type="file"
                      ref={fileInputRef}
                      onChange={handleAvatarUpload}
                      className="hidden"
                      accept="image/*"
                    />
                    <div className={`absolute bottom-0.5 right-0.5 w-4 h-4 ${getStatusColor(profile?.status || 'online')} border-[3px] border-[var(--bg-primary)] rounded-full`} />
                  </div>
                  <div className="min-w-0 flex-1">
                    <h1 className="text-2xl font-semibold text-[var(--header-primary)] tracking-tight truncate">{profile?.displayName}</h1>
                    <p className="text-sm text-[var(--text-muted)] mt-0.5">
                      Study Eco member{roomId ? ` · ${roomId}` : ''}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    className="eco-btn-soft px-4 py-2 text-xs self-start sm:self-center shrink-0"
                  >
                    Change photo
                  </button>
                </div>

                {/* Account Details — Hairline Rows */}
                <div className="divide-y divide-[var(--border-subtle)] border-b border-[var(--border-subtle)]">
                  <div className="py-5 flex items-center justify-between gap-4">
                    <div className="min-w-0 flex-1">
                      <p className="text-xs font-medium text-[var(--text-muted)] mb-1">Display name</p>
                      {isEditingDisplayName ? (
                        <input
                          type="text"
                          value={displayNameText}
                          onChange={(e) => setDisplayNameText(e.target.value)}
                          className="eco-field max-w-xs h-9"
                          autoFocus
                        />
                      ) : (
                        <p className="text-[15px] text-[var(--header-primary)] font-medium truncate">{profile?.displayName}</p>
                      )}
                    </div>
                    <button
                      onClick={() => isEditingDisplayName ? handleSaveDisplayName() : setIsEditingDisplayName(true)}
                      className={isEditingDisplayName ? 'eco-btn-primary px-4 py-2 text-xs' : 'eco-btn-soft px-4 py-2 text-xs'}
                    >
                      {isEditingDisplayName ? (loading ? 'Saving...' : 'Save') : 'Edit'}
                    </button>
                  </div>

                  <div className="py-5 flex items-center justify-between gap-4">
                    <div className="min-w-0">
                      <p className="text-xs font-medium text-[var(--text-muted)] mb-1">Email</p>
                      <p className="text-[15px] text-[var(--header-primary)] font-medium truncate">
                        {showEmail ? profile?.email : '••••••••••••••••'}
                      </p>
                    </div>
                    <button
                      onClick={() => setShowEmail(!showEmail)}
                      className="text-xs font-medium text-[var(--accent)] hover:opacity-80 transition-opacity shrink-0 cursor-pointer"
                    >
                      {showEmail ? 'Hide' : 'Reveal'}
                    </button>
                  </div>
                </div>

                {/* About Me & Preview */}
                <div className="grid grid-cols-1 md:grid-cols-[1.25fr_1fr] gap-8 md:gap-12 pt-2">
                  <div className="space-y-4">
                    <div>
                      <h2 className="text-base font-semibold text-[var(--header-primary)] mb-1">About me</h2>
                      <p className="text-xs text-[var(--text-muted)] mb-4">Write a short note for others in your room.</p>
                      <textarea
                        value={bioText}
                        onChange={(e) => setBioText(e.target.value)}
                        className="w-full bg-transparent text-[var(--header-primary)] py-3 px-0 border-0 border-b border-[var(--border-subtle)] focus:border-[var(--accent)] outline-none resize-none placeholder:text-[var(--text-muted)]/60 text-sm leading-relaxed transition-colors"
                        rows={4}
                        placeholder="Add a brief introduction..."
                      />
                    </div>
                    <button
                      onClick={handleSaveBio}
                      disabled={loading}
                      className="eco-btn-primary px-5 py-2.5 text-sm"
                    >
                      {loading ? 'Saving...' : 'Save description'}
                    </button>
                  </div>

                  <div className="space-y-3">
                    <p className="text-xs font-medium text-[var(--text-muted)]">Preview</p>
                    <div className="rounded-2xl bg-[var(--bg-secondary)] border border-[var(--border-subtle)] p-5 space-y-4">
                      <div className="flex items-center gap-3.5">
                        <div className="relative shrink-0">
                          <div className="w-12 h-12 rounded-full border border-[var(--border-subtle)] bg-[var(--bg-tertiary)] overflow-hidden">
                            {profile?.photoURL ? (
                              <img src={profile.photoURL} alt="Avatar" className="w-full h-full object-cover" />
                            ) : (
                              <div className="w-full h-full flex items-center justify-center text-sm font-semibold bg-[var(--accent-soft)] text-[var(--accent)]">
                                {profile?.displayName?.slice(0, 2) || 'U'}
                              </div>
                            )}
                          </div>
                          <div className={`absolute bottom-0 right-0 w-3 h-3 ${getStatusColor(profile?.status || 'online')} border-2 border-[var(--bg-secondary)] rounded-full`} />
                        </div>
                        <div className="min-w-0">
                          <h3 className="text-[15px] font-semibold text-[var(--header-primary)] truncate">{displayNameText || profile?.displayName}</h3>
                          <p className="text-xs text-[var(--text-muted)] truncate">Study Eco</p>
                        </div>
                      </div>
                      <div className="pt-3 border-t border-[var(--border-subtle)]">
                        <p className="text-xs text-[var(--text-muted)] mb-1">About</p>
                        <p className="text-sm text-[var(--text-normal)] whitespace-pre-wrap leading-relaxed max-h-24 overflow-y-auto custom-scrollbar">
                          {bioText || 'No bio added yet.'}
                        </p>
                      </div>
                    </div>
                  </div>
                </div>

                {/* Account Removal */}
                <div className="pt-8 border-t border-[var(--border-subtle)] flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                  <div>
                    <h2 className="text-base font-semibold text-[var(--header-primary)]">Delete account</h2>
                    <p className="text-xs text-[var(--text-muted)] mt-1">Permanently remove your profile and study history.</p>
                  </div>
                  <button
                    onClick={handleDeleteAccount}
                    disabled={isDeletingAccount}
                    className="rounded-full bg-rose-500/10 hover:bg-rose-500 text-rose-500 hover:text-white px-5 py-2.5 text-sm font-medium transition-colors disabled:opacity-50 disabled:cursor-not-allowed self-start sm:self-center shrink-0 cursor-pointer"
                  >
                    {isDeletingAccount ? 'Deleting...' : 'Delete account'}
                  </button>
                </div>
              </motion.div>
            )}

            {activeTab === 'todos' && (
              <motion.div
                initial={{ opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                className="space-y-6"
              >
                {/* Header */}
                <div className="eco-panel p-6 md:p-7 flex flex-col sm:flex-row sm:items-end justify-between gap-5">
                  <div className="space-y-1.5">
                    <p className="text-[11px] font-semibold uppercase tracking-[0.12em] text-[var(--accent)]">
                      {format(currentDate, 'EEEE, MMMM d')}
                    </p>
                    <h1 className="text-2xl md:text-3xl font-semibold text-[var(--header-primary)] tracking-tight leading-tight">Records</h1>
                    <p className="text-sm text-[var(--text-muted)] pt-0.5">{getTodayFeedback()}</p>
                  </div>
                  {strictlyTodayTotal > 0 && (
                    <div className="flex items-center gap-3.5 shrink-0">
                      <CircularProgress percentage={Math.round(strictlyTodayProgress)} sizePoint={46} strokeWidth={3.5} />
                      <div>
                        <p className="text-xs text-[var(--text-muted)]">Today's scored</p>
                        <p className="text-lg font-mono tabular-nums font-semibold text-[var(--header-primary)] leading-tight">
                          {strictlyTodayCompleted} / {strictlyTodayTotal}
                        </p>
                      </div>
                    </div>
                  )}
                </div>

                {/* Add Target + Task List */}
                <div className="eco-panel p-6 md:p-7 space-y-5">
                  <div className="flex items-baseline justify-between pb-3 border-b border-[var(--border-subtle)]">
                    <h2 className="text-[11px] font-semibold uppercase tracking-[0.12em] text-[var(--text-muted)]">Tasks</h2>
                    {todayTotal > 0 && (
                      <span className="text-xs font-mono tabular-nums text-[var(--text-muted)]">{todayCompleted} / {todayTotal} done today</span>
                    )}
                  </div>

                  {/* Clean Today / Yesterday / Someday Tabs */}
                  <div className="flex items-center gap-6 border-b border-[var(--border-subtle)]">
                    {(['today', 'yesterday', 'someday'] as const).map((tab) => {
                      const isActive = activeTodoFilter === tab;
                      const count =
                        tab === 'today'
                          ? todayTodos.length
                          : tab === 'yesterday'
                            ? yesterdayPendingTodos.length
                            : somedayTodos.length;
                      return (
                        <button
                          key={tab}
                          type="button"
                          onClick={() => setActiveTodoFilter(tab)}
                          className={`relative pb-2.5 text-sm font-medium capitalize flex items-center gap-1.5 transition-colors cursor-pointer ${
                            isActive
                              ? 'text-[var(--header-primary)]'
                              : 'text-[var(--text-muted)] hover:text-[var(--text-normal)]'
                          }`}
                        >
                          <span>{tab}</span>
                          {count > 0 && (
                            <span
                              className={`text-xs font-mono tabular-nums ${
                                isActive
                                  ? 'text-[var(--accent)]'
                                  : tab === 'yesterday'
                                    ? 'text-amber-500'
                                    : 'text-[var(--text-muted)]/70'
                              }`}
                            >
                              {count}
                            </span>
                          )}
                          {isActive && (
                            <motion.span
                              layoutId="profile-tasks-tab-underline"
                              transition={{ duration: 0.16, ease: [0.16, 1, 0.3, 1] }}
                              className="absolute left-0 right-0 -bottom-[1px] h-[2px] bg-[var(--accent)]"
                            />
                          )}
                        </button>
                      );
                    })}
                  </div>

                  <form onSubmit={handleAddTodo} className="flex items-center gap-3">
                    <input
                      type="text"
                      value={isImpersonating ? 'View-only mode' : newTodoText}
                      onChange={(e) => !isImpersonating && setNewTodoText(e.target.value)}
                      placeholder={
                        isImpersonating
                          ? 'Editing disabled'
                          : activeTodoFilter === 'someday'
                            ? 'Add a task for someday...'
                            : 'Add a target for today...'
                      }
                      disabled={isImpersonating}
                      className={`eco-field flex-1 ${isImpersonating ? 'opacity-50 cursor-not-allowed' : ''}`}
                    />
                    <button
                      type="submit"
                      disabled={!newTodoText.trim() || isImpersonating}
                      className="eco-btn-primary px-5 h-9 text-xs shrink-0"
                    >
                      Add
                    </button>
                  </form>

                  <div className="divide-y divide-[var(--border-subtle)] border-t border-b border-[var(--border-subtle)] max-h-[420px] overflow-y-auto custom-scrollbar">
                    {displayedTodos.length === 0 ? (
                      <div className="py-10 text-center space-y-1.5">
                        <p className="text-[15px] font-medium text-[var(--header-primary)]">
                          {activeTodoFilter === 'yesterday'
                            ? 'All caught up'
                            : activeTodoFilter === 'someday'
                              ? 'No older or someday tasks'
                              : 'No tasks for today'}
                        </p>
                        <p className="text-sm text-[var(--text-muted)]">
                          {activeTodoFilter === 'yesterday'
                            ? 'No pending tasks left over from yesterday.'
                            : activeTodoFilter === 'someday'
                              ? 'Pending tasks older than yesterday and someday items appear here.'
                              : 'Add a target above to start tracking today.'}
                        </p>
                      </div>
                    ) : (
                      displayedTodos.map((todo) => {
                        const effective = getEffectiveDueDate(todo);
                        return (
                          <div
                            key={todo.id}
                            className="py-3.5 flex items-start sm:items-center gap-3.5 hover:bg-[var(--header-primary)]/[0.02] transition-colors group"
                          >
                            <button
                              onClick={() => handleToggleTodo(todo.id, todo.completed)}
                              className={`shrink-0 mt-0.5 sm:mt-0 transition-colors cursor-pointer ${todo.completed ? 'text-[var(--accent)]' : 'text-[var(--text-muted)] hover:text-[var(--header-primary)]'}`}
                            >
                              {todo.completed ? <CheckCircle2 className="w-5 h-5" /> : <Circle className="w-5 h-5" />}
                            </button>
                            <div className="flex-1 min-w-0">
                              <p className={`text-[15px] leading-snug break-words ${todo.completed ? 'text-[var(--text-muted)] line-through' : 'text-[var(--header-primary)]'}`}>
                                {todo.text}
                              </p>
                              <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5 mt-1 text-xs text-[var(--text-muted)]">
                                <span>{formatTodoDate(todo.createdAt)}</span>
                                <span
                                  className={
                                    !todo.completed && effective === 'yesterday'
                                      ? 'text-amber-500'
                                      : effective === 'today'
                                        ? 'text-[var(--accent)]'
                                        : 'text-[var(--text-muted)]'
                                  }
                                >
                                  ·{' '}
                                  {effective === 'yesterday'
                                    ? 'Yesterday · Pending · No points'
                                    : effective === 'someday'
                                      ? 'Someday · No points'
                                      : 'Today'}
                                </span>
                              </div>
                            </div>
                            <button
                              onClick={() => handleDeleteTodo(todo.id)}
                              className="text-[var(--text-muted)] hover:text-rose-500 transition-colors opacity-60 sm:opacity-0 group-hover:opacity-100 p-1.5 cursor-pointer"
                              aria-label="Delete task"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          </div>
                        );
                      })
                    )}
                  </div>

                  {todayTotal > 0 && (
                    <div className="flex items-center justify-between text-xs text-[var(--text-muted)] pt-1">
                      <span>{todayCompleted} of {todayTotal} completed today</span>
                      <span className="font-mono tabular-nums text-[var(--header-primary)]">{Math.round(todayProgress)}%</span>
                    </div>
                  )}
                </div>

                {/* Ranking Points & Performance Level */}
                <div className="grid grid-cols-1 md:grid-cols-[1.5fr_1fr] gap-6">
                  <div className="eco-panel p-6 md:p-7 space-y-6">
                    <div className="flex items-end justify-between gap-4 pb-4 border-b border-[var(--border-subtle)]">
                      <div>
                        <p className="text-[11px] font-semibold uppercase tracking-[0.12em] text-[var(--text-muted)] mb-1.5">Today&apos;s ranking points</p>
                        <h3 className="text-xl font-semibold text-[var(--header-primary)] tracking-tight">Score breakdown</h3>
                      </div>
                      <div className="text-right">
                        <span className="text-4xl md:text-[44px] font-semibold font-mono tabular-nums text-[var(--accent)] leading-none">{currentScore.total}</span>
                        <p className="text-[11px] uppercase tracking-[0.08em] text-[var(--text-muted)] mt-1">points</p>
                      </div>
                    </div>

                    <div className="space-y-3.5">
                      {[
                        ...(currentScore.isTestActive ? [{
                          label: `${weeklyTestDayName} Test`,
                          score: currentScore.breakdown.test || 0,
                          max: currentScore.testWeight,
                        }] : []),
                        ...(metrics.some(m => m.id === 'tasks') ? [{
                          label: 'Tasks',
                          score: currentScore.breakdown.tasks || 0,
                          max: currentScore.metricWeights.tasks ?? 0,
                        }] : []),
                        ...metrics.filter(m => m.id !== 'tasks').map(m => ({
                          label: m.displayName,
                          score: currentScore.breakdown[m.id] || 0,
                          max: currentScore.metricWeights[m.id] ?? 0,
                        }))
                      ].map((item) => (
                        <div key={item.label} className="space-y-1.5">
                          <div className="flex items-center justify-between text-xs">
                            <span className="text-[var(--text-normal)] font-medium">{item.label}</span>
                            <span className="font-mono tabular-nums text-[var(--text-muted)]">{item.score} / {item.max}</span>
                          </div>
                          <div className="h-1.5 w-full rounded-full overflow-hidden bg-[var(--header-primary)]/[0.06]">
                            <motion.div
                              initial={{ width: 0 }}
                              animate={{ width: `${item.max > 0 ? Math.min(100, (item.score / item.max) * 100) : 0}%` }}
                              className="h-full rounded-full bg-[var(--accent)]"
                            />
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>

                  <div className="eco-panel p-6 md:p-7 flex flex-col justify-between gap-5">
                    <div className="space-y-4">
                      <div className="flex items-center gap-3 pb-4 border-b border-[var(--border-subtle)]">
                        <div
                          className="w-10 h-10 rounded-xl flex items-center justify-center shrink-0 border"
                          style={{
                            borderColor: 'var(--border-subtle)',
                            backgroundColor: 'var(--bg-primary)',
                            color: perfLevel.color,
                          }}
                        >
                          <Trophy className="w-5 h-5" />
                        </div>
                        <p className="text-[11px] font-semibold uppercase tracking-[0.12em] text-[var(--text-muted)]">
                          Performance level
                        </p>
                      </div>

                      <div className="space-y-1.5">
                        <p className="text-[28px] font-bold tracking-tight leading-tight" style={{ color: perfLevel.color }}>
                          {perfLevel.label}
                        </p>
                        <p className="text-sm font-medium text-[var(--header-primary)]/85">
                          {perfLevel.next}
                        </p>
                      </div>
                    </div>

                    <p className="text-xs text-[var(--text-muted)] pt-4 border-t border-[var(--border-subtle)] leading-relaxed">
                      Save your daily record to update your standing on the room leaderboard.
                    </p>
                  </div>
                </div>

                {/* 14-Day Points History */}
                <div className="eco-panel p-6 md:p-7 space-y-5">
                  <div className="flex items-center justify-between pb-4 border-b border-[var(--border-subtle)]">
                    <h3 className="text-[11px] font-semibold uppercase tracking-[0.12em] text-[var(--text-muted)]">14-day points history</h3>
                    <span className="text-xs text-[var(--text-muted)]">Past 2 weeks</span>
                  </div>
                  <div className="grid grid-cols-2 sm:grid-cols-7 gap-2.5 select-none">
                    {getHistorical14Days().map((day) => {
                      const [year, month, dateDay] = day.date.split('-').map(Number);
                      const dateObj = new Date(year, month - 1, dateDay);
                      const formattedDate = format(dateObj, 'EEE d');
                      return (
                        <div
                          key={day.date}
                          className={`flex flex-col justify-between p-3 rounded-xl border transition-colors ${
                            day.isToday
                              ? 'bg-[var(--accent-soft)] border-[var(--accent)]/40'
                              : 'bg-[var(--bg-secondary)] border-[var(--border-subtle)]'
                          }`}
                        >
                          <span className={`text-[11px] font-medium truncate ${day.isToday ? 'text-[var(--accent)]' : 'text-[var(--text-muted)]'}`}>
                            {day.isToday ? 'Today' : formattedDate}
                          </span>
                          <div className="my-2 flex items-baseline gap-1">
                            <span className={`text-lg font-mono tabular-nums font-semibold ${day.score > 0 ? (day.isToday ? 'text-[var(--accent)]' : 'text-[var(--header-primary)]') : 'text-[var(--text-muted)]/40'}`}>
                              {day.score}
                            </span>
                            <span className="text-[10px] text-[var(--text-muted)]">pts</span>
                          </div>
                          <div className="w-full h-1 bg-[var(--header-primary)]/[0.06] rounded-full overflow-hidden">
                            <div
                              className={`h-full rounded-full ${day.score >= 50 ? 'bg-[var(--accent)]' : day.score > 0 ? 'bg-amber-500' : 'bg-transparent'}`}
                              style={{ width: `${Math.min(100, (day.score / 100) * 100)}%` }}
                            />
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>

                {/* Daily Revision Tracker */}
                <div className="eco-panel p-6 md:p-7 space-y-6">
                  <div className="space-y-1 pb-4 border-b border-[var(--border-subtle)]">
                    <p className="text-[11px] font-semibold uppercase tracking-[0.12em] text-[var(--text-muted)]">Daily revision log</p>
                    <h3 className="text-lg font-semibold text-[var(--header-primary)] tracking-tight">{format(currentDate, 'MMMM d, yyyy')}</h3>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-6 items-end">
                    {showWeeklyTest && (
                      <>
                        <div className="space-y-1">
                          <label className="text-xs text-[var(--text-muted)] block">Test max marks</label>
                          <input
                            type="number"
                            min="1"
                            value={testMaxMarks !== undefined && testMaxMarks !== 0 && testMaxMarks !== '0' ? testMaxMarks : ''}
                            onChange={(e) => setTestMaxMarks(e.target.value === '' ? '' : Number(e.target.value))}
                            placeholder="100"
                            className="eco-field font-mono tabular-nums"
                          />
                        </div>
                        <div className="space-y-1">
                          <label className="text-xs text-[var(--text-muted)] block">Marks obtained</label>
                          <input
                            type="number"
                            min="0"
                            value={testObtainedMarks !== undefined && testObtainedMarks !== 0 && testObtainedMarks !== '0' ? testObtainedMarks : ''}
                            onChange={(e) => setTestObtainedMarks(e.target.value === '' ? '' : Number(e.target.value))}
                            placeholder="85"
                            className="eco-field font-mono tabular-nums"
                          />
                        </div>
                      </>
                    )}
                    {metrics.filter(m => m.id !== 'tasks').map((m) => {
                      const val = statsRecord[m.id];
                      if (m.id === 'studyHours') {
                        return (
                          <div key={m.id} className="space-y-1.5">
                            <label className="text-xs text-[var(--text-muted)] block truncate">{m.displayName}</label>
                            <div className="flex items-center justify-between gap-2 h-11 border-b border-[var(--border-subtle)]">
                              <button
                                type="button"
                                disabled={isImpersonating}
                                onClick={() => (isTimerRunning ? pauseTimer() : startTimer())}
                                className="eco-btn-primary h-7 px-3 text-[11px] flex items-center gap-1.5 shrink-0"
                                title={isTimerRunning ? 'Pause & log' : 'Start study timer'}
                              >
                                {isTimerRunning ? <Pause className="w-3 h-3 fill-current" /> : <Play className="w-3 h-3 fill-current" />}
                                <span className="font-mono tabular-nums">
                                  {isTimerRunning ? formatClock(timerRemainingSeconds) : 'Start'}
                                </span>
                              </button>
                              <button
                                type="button"
                                onClick={() => navigate('/timer')}
                                className="text-sm font-mono tabular-nums font-medium text-[var(--header-primary)] hover:text-[var(--accent)] transition-colors truncate cursor-pointer"
                                title="Open Study Timer"
                              >
                                {formatDurationCompact(liveTodayStudySeconds)}
                              </button>
                            </div>
                          </div>
                        );
                      }
                      const isBoolDone = val === true || val === 'true';
                      return (
                        <div key={m.id} className="space-y-1.5">
                          {m.type === 'boolean' ? (
                            <button
                              type="button"
                              role="checkbox"
                              aria-checked={isBoolDone}
                              onClick={() => {
                                setStatsRecord({ ...statsRecord, [m.id]: !isBoolDone });
                              }}
                              className={`w-full flex items-center gap-3 py-2.5 px-3 rounded-xl border text-left transition-colors cursor-pointer ${
                                isBoolDone
                                  ? 'border-[var(--accent)]/40 bg-[var(--accent-soft)]'
                                  : 'border-[var(--border-subtle)] bg-[var(--bg-primary)]/40 hover:border-[var(--border-strong)]'
                              }`}
                            >
                              <span
                                className={`w-5 h-5 rounded-md border flex items-center justify-center shrink-0 transition-colors ${
                                  isBoolDone
                                    ? 'bg-[var(--accent)] border-[var(--accent)] text-[var(--accent-text-on)]'
                                    : 'border-[var(--border-strong)] bg-transparent'
                                }`}
                              >
                                {isBoolDone && <Check className="w-3.5 h-3.5 stroke-[2.5]" />}
                              </span>
                              <div className="min-w-0">
                                <span className="block text-sm font-medium text-[var(--header-primary)] leading-tight truncate">
                                  {m.displayName}
                                </span>
                                <span className={`block text-[11px] mt-0.5 ${isBoolDone ? 'text-[var(--accent)] font-medium' : 'text-[var(--text-muted)]'}`}>
                                  {isBoolDone ? 'Completed' : 'Pending'}
                                </span>
                              </div>
                            </button>
                          ) : (
                            <>
                              <label className="text-xs text-[var(--text-muted)] block truncate">{m.displayName}</label>
                              <input
                                type="number"
                                min="0"
                                step="1"
                                value={val !== undefined && val !== 0 && val !== '0' ? val : ''}
                                onChange={(e) => {
                                  const valInput = e.target.value;
                                  setStatsRecord({ ...statsRecord, [m.id]: valInput === '' ? 0 : Number(valInput) });
                                }}
                                placeholder="0"
                                className="eco-field font-mono tabular-nums"
                              />
                            </>
                          )}
                        </div>
                      );
                    })}
                    <div>
                      <button
                        type="button"
                        onClick={() => !isImpersonating && handleSaveStats()}
                        disabled={isSavingStats || isImpersonating}
                        className="eco-btn-primary w-full h-10 px-5 text-sm flex items-center justify-center gap-2"
                      >
                        {isSavingStats ? (
                          <div className="w-4 h-4 border-2 border-[var(--accent-text-on)]/30 border-t-[var(--accent-text-on)] rounded-full animate-spin" />
                        ) : (
                          <>
                            <Save className="w-4 h-4" />
                            <span>{isImpersonating ? 'Restricted' : 'Save record'}</span>
                          </>
                        )}
                      </button>
                    </div>
                  </div>

                  {/* Weekly Test Records & Statistics (only when enabled in this room) */}
                  {weeklyTest.enabled && (
                    <div className="eco-panel p-6 md:p-7 space-y-6">
                      <div className="flex flex-wrap items-end justify-between gap-3 pb-4 border-b border-[var(--border-subtle)]">
                        <div className="space-y-1">
                          <p className="text-[11px] font-semibold uppercase tracking-[0.12em] text-[var(--text-muted)]">
                            Weekly test records
                          </p>
                          <h3 className="text-lg font-semibold text-[var(--header-primary)] tracking-tight">
                            Marks &amp; score statistics
                          </h3>
                        </div>
                        <span className="text-xs text-[var(--text-muted)] font-mono tabular-nums">
                          Every {weeklyTestDayName} · {weeklyTest.weight} pts weight
                        </span>
                      </div>

                      {testRecordsStats.count === 0 ? (
                        <div className="py-10 text-center space-y-1.5">
                          <p className="text-sm font-medium text-[var(--header-primary)]">
                            No test records logged yet
                          </p>
                          <p className="text-xs text-[var(--text-muted)] max-w-md mx-auto leading-relaxed">
                            On {weeklyTestDayName}, enter your test max marks and marks obtained in the daily revision log above to track your marks, percentages, and test points here.
                          </p>
                        </div>
                      ) : (
                        <>
                          {/* 4-column hairline KPI strip */}
                          <div className="grid grid-cols-2 lg:grid-cols-4 gap-5 pb-6 border-b border-[var(--border-subtle)]">
                            <div className="space-y-1">
                              <p className="text-xs text-[var(--text-muted)]">Tests logged</p>
                              <p className="text-2xl font-mono tabular-nums font-semibold text-[var(--header-primary)]">
                                {testRecordsStats.count}
                              </p>
                              <p className="text-[11px] text-[var(--text-muted)]">
                                Recorded sessions
                              </p>
                            </div>
                            <div className="space-y-1">
                              <p className="text-xs text-[var(--text-muted)]">Average</p>
                              <p className="text-2xl font-mono tabular-nums font-semibold text-[var(--accent)]">
                                {formatMark(testRecordsStats.avgPct)}%
                              </p>
                              <p className="text-[11px] text-[var(--text-muted)] font-mono tabular-nums">
                                Avg {testRecordsStats.avgScore} pts
                              </p>
                            </div>
                            <div className="space-y-1">
                              <p className="text-xs text-[var(--text-muted)]">Best result</p>
                              <p className="text-2xl font-mono tabular-nums font-semibold text-[var(--header-primary)]">
                                {testRecordsStats.best ? `${formatMark(testRecordsStats.best.percentage)}%` : '—'}
                              </p>
                              <p className="text-[11px] text-[var(--text-muted)] font-mono tabular-nums">
                                {testRecordsStats.best
                                  ? `${formatMark(testRecordsStats.best.obtainedMarks)} / ${formatMark(testRecordsStats.best.maxMarks)}`
                                  : '—'}
                              </p>
                            </div>
                            <div className="space-y-1">
                              <p className="text-xs text-[var(--text-muted)]">Latest test</p>
                              <p className="text-2xl font-mono tabular-nums font-semibold text-[var(--header-primary)]">
                                {testRecordsStats.latest
                                  ? `${formatMark(testRecordsStats.latest.obtainedMarks)}/${formatMark(testRecordsStats.latest.maxMarks)}`
                                  : '—'}
                              </p>
                              <p className="text-[11px] text-[var(--text-muted)] font-mono tabular-nums">
                                {testRecordsStats.latest
                                  ? `${testRecordsStats.latest.testScore} pts · ${format(testRecordsStats.latest.dateObj, 'MMM d')}`
                                  : '—'}
                              </p>
                            </div>
                          </div>

                          {/* Percentage trend chart across recent tests */}
                          <div className="space-y-3">
                            <div className="flex items-center justify-between text-xs text-[var(--text-muted)]">
                              <span>Accuracy trend</span>
                              <span>Last {testRecordsStats.chartRecords.length} {testRecordsStats.chartRecords.length === 1 ? 'test' : 'tests'}</span>
                            </div>
                            <div className="bg-[var(--bg-secondary)] p-5 rounded-2xl border border-[var(--border-subtle)]">
                              <div className="relative h-40 flex items-end justify-between">
                                <div className="absolute inset-0 flex flex-col justify-between pointer-events-none pb-7">
                                  {[100, 75, 50, 25, 0].map((val) => (
                                    <div key={val} className="flex items-center">
                                      <div className="flex-1 h-px bg-[var(--border-subtle)]" />
                                      <span className="text-[10px] font-mono text-[var(--text-muted)] ml-3 w-8 text-right">
                                        {val}%
                                      </span>
                                    </div>
                                  ))}
                                </div>

                                <div className="relative z-10 w-full flex items-end justify-around pr-10 gap-2">
                                  {testRecordsStats.chartRecords.map((rec) => {
                                    const isSelected = selectedTestDate === rec.date;
                                    const isBest = testRecordsStats.best?.date === rec.date;
                                    return (
                                      <div
                                        key={rec.date}
                                        onClick={() => setSelectedTestDate(isSelected ? null : rec.date)}
                                        className="flex flex-col items-center gap-2 group/tbar relative cursor-pointer flex-1 min-w-0 select-none"
                                      >
                                        <div
                                          className={`absolute -top-11 left-1/2 -translate-x-1/2 transition-opacity pointer-events-none z-20 ${
                                            isSelected ? 'opacity-100' : 'opacity-0 group-hover/tbar:opacity-100'
                                          }`}
                                        >
                                          <div className="bg-[var(--bg-floating)] border border-[var(--border-strong)] shadow-lg rounded-lg px-2.5 py-1 text-center whitespace-nowrap">
                                            <p className="text-[10px] font-mono tabular-nums font-semibold text-[var(--accent)]">
                                              {formatMark(rec.obtainedMarks)}/{formatMark(rec.maxMarks)} · {formatMark(rec.percentage)}%
                                            </p>
                                            <p className="text-[9px] font-mono text-[var(--text-muted)]">
                                              {rec.testScore} pts
                                            </p>
                                          </div>
                                        </div>
                                        <div className="relative w-full max-w-[30px] bg-[var(--header-primary)]/[0.04] rounded-t-md h-28 overflow-hidden">
                                          <motion.div
                                            initial={{ height: 0 }}
                                            animate={{ height: `${Math.max(4, Math.min(100, rec.percentage))}%` }}
                                            transition={{ duration: 0.65, ease: [0.23, 1, 0.32, 1] }}
                                            className={`w-full absolute bottom-0 rounded-t-md ${
                                              rec.isToday || isBest ? 'bg-[var(--accent)]' : 'bg-[var(--text-muted)]/45'
                                            }`}
                                          />
                                        </div>
                                        <span
                                          className={`text-[10px] font-mono whitespace-nowrap ${
                                            rec.isToday || isBest ? 'text-[var(--accent)] font-medium' : 'text-[var(--text-muted)]'
                                          }`}
                                        >
                                          {format(rec.dateObj, 'MMM d')}
                                        </span>
                                      </div>
                                    );
                                  })}
                                </div>
                              </div>
                            </div>
                          </div>

                          {/* Hairline test history table */}
                          <div className="space-y-1">
                            <div className="grid grid-cols-[1fr_76px_68px_62px] sm:grid-cols-[1fr_100px_130px_84px_84px] gap-3 py-2.5 text-[11px] font-medium text-[var(--text-muted)] border-b border-[var(--border-subtle)]">
                              <span>Date</span>
                              <span className="text-right">Marks</span>
                              <span className="text-right">Percent</span>
                              <span className="text-right">Test pts</span>
                              <span className="hidden sm:block text-right">Day total</span>
                            </div>
                            <div className="divide-y divide-[var(--border-subtle)]">
                              {(showAllTestRecords
                                ? testRecordsStats.records
                                : testRecordsStats.records.slice(0, 6)
                              ).map((rec) => (
                                <div
                                  key={rec.date}
                                  className="grid grid-cols-[1fr_76px_68px_62px] sm:grid-cols-[1fr_100px_130px_84px_84px] items-center gap-3 py-3 text-[13px]"
                                >
                                  <div className="min-w-0">
                                    <p className="text-[var(--header-primary)] font-medium truncate">
                                      {rec.isToday ? 'Today' : format(rec.dateObj, 'EEE, MMM d, yyyy')}
                                    </p>
                                  </div>
                                  <span className="text-right font-mono tabular-nums text-[var(--header-primary)]">
                                    {formatMark(rec.obtainedMarks)}
                                    <span className="text-[var(--text-muted)]">/{formatMark(rec.maxMarks)}</span>
                                  </span>
                                  <div className="flex items-center justify-end gap-2">
                                    <div className="hidden sm:block w-14 h-1.5 bg-[var(--header-primary)]/[0.06] rounded-full overflow-hidden">
                                      <div
                                        className={`h-full rounded-full ${
                                          rec.percentage >= 70
                                            ? 'bg-[var(--accent)]'
                                            : rec.percentage >= 40
                                              ? 'bg-amber-500'
                                              : 'bg-rose-500'
                                        }`}
                                        style={{ width: `${Math.min(100, rec.percentage)}%` }}
                                      />
                                    </div>
                                    <span className="font-mono tabular-nums text-[var(--header-primary)] w-11 text-right">
                                      {formatMark(rec.percentage)}%
                                    </span>
                                  </div>
                                  <span className="text-right font-mono tabular-nums font-semibold text-[var(--accent)]">
                                    {rec.testScore}
                                  </span>
                                  <span className="hidden sm:block text-right font-mono tabular-nums text-[var(--text-muted)]">
                                    {rec.dailyTotal} pts
                                  </span>
                                </div>
                              ))}
                            </div>

                            {testRecordsStats.records.length > 6 && (
                              <div className="pt-3 flex justify-center">
                                <button
                                  type="button"
                                  onClick={() => setShowAllTestRecords((prev) => !prev)}
                                  className="text-xs font-medium text-[var(--accent)] hover:underline cursor-pointer"
                                >
                                  {showAllTestRecords
                                    ? 'Show fewer tests'
                                    : `Show all ${testRecordsStats.records.length} tests`}
                                </button>
                              </div>
                            )}
                          </div>
                        </>
                      )}
                    </div>
                  )}

                  {/* Heatmaps */}
                  <div className="grid grid-cols-1 lg:grid-cols-2 gap-8 pt-4">
                    {metrics.filter(m => m.displayFormat === 'heatmap').map((m) => {
                      const streaks = metricStreaks[m.id] || { current: 0, highest: 0 };
                      const tooltipId = `metric-tooltip-${m.id}`;
                      return (
                        <div key={m.id} className="space-y-3">
                          <div className="flex items-center justify-between">
                            <h4 className="text-sm font-medium text-[var(--header-primary)]">{m.displayName}</h4>
                            <div className="flex items-center gap-4 text-xs text-[var(--text-muted)]">
                              <span>Streak <strong className="font-mono tabular-nums text-[var(--header-primary)]">{streaks.current}d</strong></span>
                              <span>Best <strong className="font-mono tabular-nums text-[var(--accent)]">{streaks.highest}d</strong></span>
                            </div>
                          </div>
                          <div className="bg-[var(--bg-secondary)] p-5 rounded-2xl border border-[var(--border-subtle)] heatmap-compact flex flex-col items-center">
                            <CalendarHeatmap
                              startDate={subDays(new Date(), 80)}
                              endDate={new Date()}
                              values={allDailyStats.map(s => ({ date: s.date, count: s[m.id] || 0 }))}
                              classForValue={(value) => {
                                if (!value || value.count === 0) return 'color-empty';
                                if (m.type === 'boolean') return 'color-scale-4';
                                if (value.count < (m.standard / 2)) return 'color-scale-1';
                                if (value.count < m.standard) return 'color-scale-2';
                                if (value.count < m.elite) return 'color-scale-3';
                                return 'color-scale-4';
                              }}
                              tooltipDataAttrs={(value: any) => ({
                                'data-tooltip-id': tooltipId,
                                'data-tooltip-content': value.date ? `${value.date}: ${value.count} ${m.displayName.toLowerCase()}` : `No ${m.displayName.toLowerCase()} recorded`,
                              })}
                            />
                            <Tooltip id={tooltipId} />
                          </div>
                        </div>
                      );
                    })}
                  </div>

                  {/* Consistency Checkpoints */}
                  {metrics.filter(m => (m.displayFormat === 'consistency' || m.type === 'boolean') && m.id !== 'tasks').length > 0 && (
                    <div className="pt-6 border-t border-[var(--border-subtle)] space-y-5">
                      <div className="flex items-center justify-between">
                        <h4 className="text-[11px] font-semibold uppercase tracking-[0.12em] text-[var(--text-muted)]">Consistency</h4>
                        <span className="text-xs text-[var(--text-muted)]">Past 14 days</span>
                      </div>
                      <div className="grid grid-cols-1 xl:grid-cols-2 gap-5">
                        {metrics.filter(m => (m.displayFormat === 'consistency' || m.type === 'boolean') && m.id !== 'tasks').map((m) => {
                          const history = [];
                          for (let i = 0; i < 14; i++) {
                            const d = subDays(currentDate, i);
                            const dStr = format(d, 'yyyy-MM-dd');
                            const s = allDailyStats.find(st => st.date === dStr);
                            const val = s?.[m.id];
                            history.push({
                              date: dStr,
                              dayName: format(d, 'EEEEE').charAt(0),
                              done: val === true || val === 'true',
                              isToday: isToday(d)
                            });
                          }
                          const finalHistory = history.reverse();
                          const streaks = metricStreaks[m.id] || { current: 0, highest: 0 };

                          return (
                            <div
                              key={m.id}
                              className="bg-[var(--bg-secondary)] p-5 rounded-2xl border border-[var(--border-subtle)] space-y-4 min-w-0 overflow-hidden"
                            >
                              <div className="flex items-center justify-between gap-3">
                                <span className="text-sm font-medium text-[var(--header-primary)] truncate">{m.displayName}</span>
                                <div className="flex items-center gap-3 text-xs text-[var(--text-muted)] shrink-0">
                                  <span>Streak <strong className="font-mono tabular-nums text-[var(--header-primary)]">{streaks.current}d</strong></span>
                                  <span>Best <strong className="font-mono tabular-nums text-[var(--accent)]">{streaks.highest}d</strong></span>
                                </div>
                              </div>
                              <ConsistencyStrip history={finalHistory} currentDate={currentDate} />
                              <p className="sm:hidden text-[11px] text-[var(--text-muted)]/70 -mt-2">
                                Swipe horizontally to view all 14 days
                              </p>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  )}

                  {/* Weekly Charts */}
                  <div className="pt-6 border-t border-[var(--border-subtle)] space-y-10">
                    {metrics.filter(m => m.displayFormat === 'weekly' && m.type !== 'boolean').map((m) => {
                      const todayValue = Number(statsRecord[m.id] || 0);
                      const mMaxHours = m.elite || 13;
                      const mWeeklyData = eachDayOfInterval({
                        start: startOfWeek(new Date(), { weekStartsOn: 1 }),
                        end: endOfWeek(new Date(), { weekStartsOn: 1 })
                      }).map(date => {
                        const dateStr = format(date, 'yyyy-MM-dd');
                        const dayStats = allDailyStats.find(s => s.date === dateStr);
                        return {
                          date: dateStr,
                          dayName: format(date, 'EEEEE'),
                          value: Number(dayStats?.[m.id] || 0),
                          isToday: dateStr === currentDayStr
                        };
                      });
                      const mAvg = mWeeklyData.reduce((acc, d) => acc + d.value, 0) / 7;

                      return (
                        <div key={m.id} className="space-y-5">
                          <div className="flex items-end justify-between gap-4">
                            <div>
                              <p className="text-xs text-[var(--text-muted)] mb-1">Today's {m.displayName.toLowerCase()}</p>
                              <h3 className="text-3xl font-semibold font-mono tabular-nums text-[var(--header-primary)] tracking-tight">
                                {m.id === 'studyHours' ? formatStudyTime(todayValue) : todayValue}
                              </h3>
                            </div>
                            <div className="text-right text-xs text-[var(--text-muted)]">
                              <p>Weekly avg</p>
                              <p className="text-base font-mono tabular-nums font-medium text-[var(--header-primary)]">
                                {mAvg.toFixed(1)}{m.id === 'studyHours' ? 'h' : ''} / day
                              </p>
                            </div>
                          </div>

                          <div className="bg-[var(--bg-secondary)] p-6 rounded-2xl border border-[var(--border-subtle)]">
                            <div className="relative h-44 flex items-end justify-between">
                              <div className="absolute inset-0 flex flex-col justify-between pointer-events-none pb-7">
                                {[Math.ceil(mMaxHours), Math.ceil(mMaxHours * 0.66), Math.ceil(mMaxHours * 0.33), 0].map((val) => (
                                  <div key={val} className="flex items-center">
                                    <div className="flex-1 h-px bg-[var(--border-subtle)]" />
                                    <span className="text-[10px] font-mono text-[var(--text-muted)] ml-3 w-7 text-right">{val}{m.id === 'studyHours' ? 'h' : ''}</span>
                                  </div>
                                ))}
                              </div>

                              <div className="relative z-10 w-full flex items-end justify-between pr-9 gap-2">
                                {mWeeklyData.map((day) => {
                                  const isSelected = selectedBarDate === day.date;
                                  return (
                                    <div
                                      key={day.date}
                                      onClick={() => setSelectedBarDate(isSelected ? null : day.date)}
                                      className="flex flex-col items-center gap-2.5 group/bar relative cursor-pointer flex-1 min-w-0 select-none"
                                    >
                                      <div className={`absolute -top-6 left-1/2 -translate-x-1/2 transition-opacity pointer-events-none z-20 ${
                                        isSelected ? 'opacity-100' : 'opacity-0 group-hover/bar:opacity-100'
                                      }`}>
                                        <span className="text-[10px] font-mono tabular-nums font-medium text-[var(--accent-text-on)] bg-[var(--accent)] px-2 py-0.5 rounded-full whitespace-nowrap">
                                          {day.value.toFixed(1)}{m.id === 'studyHours' ? 'h' : ''}
                                        </span>
                                      </div>
                                      <div className="relative w-full max-w-[26px] bg-[var(--header-primary)]/[0.04] rounded-t-md h-32 overflow-hidden">
                                        <motion.div
                                          initial={{ height: 0 }}
                                          animate={{ height: `${Math.min(100, (day.value / mMaxHours) * 100)}%` }}
                                          transition={{ duration: 0.8, ease: [0.23, 1, 0.32, 1] }}
                                          className={`w-full absolute bottom-0 rounded-t-md ${day.isToday ? 'bg-[var(--accent)]' : 'bg-[var(--text-muted)]/40'}`}
                                        />
                                      </div>
                                      <span className={`text-[11px] font-medium ${day.isToday ? 'text-[var(--accent)]' : 'text-[var(--text-muted)]'}`}>
                                        {day.dayName}
                                      </span>
                                    </div>
                                  );
                                })}
                              </div>
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              </motion.div>
            )}

            {activeTab === 'notifications' && (
              <motion.div
                initial={{ opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                className="space-y-8"
              >
                <div className="space-y-1.5 pb-6 border-b border-[var(--border-subtle)]">
                  <h1 className="text-2xl font-semibold text-[var(--header-primary)] tracking-tight">Notifications & sound</h1>
                  <p className="text-sm text-[var(--text-muted)]">Control how you receive alerts and audio cues.</p>
                </div>

                <div className="divide-y divide-[var(--border-subtle)] border-b border-[var(--border-subtle)]">
                  <div className="py-5 flex items-center justify-between gap-6">
                    <div className="space-y-1">
                      <p className="text-[15px] font-medium text-[var(--header-primary)]">Desktop notifications</p>
                      <p className="text-sm text-[var(--text-muted)] leading-relaxed">
                        Receive browser alerts for mentions and messages while the app is in the background.
                      </p>
                    </div>
                    <button
                      onClick={() => handleToggleSetting('notificationsEnabled', !(profile?.notificationsEnabled ?? true))}
                      className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 ${(profile?.notificationsEnabled ?? true) ? 'bg-[var(--accent)]' : 'bg-[var(--border-strong)]'}`}
                    >
                      <span
                        className={`pointer-events-none inline-block h-5 w-5 transform rounded-full bg-white transition duration-200 ${(profile?.notificationsEnabled ?? true) ? 'translate-x-5' : 'translate-x-0'}`}
                      />
                    </button>
                  </div>

                  <div className="py-5 flex items-center justify-between gap-6">
                    <div className="space-y-1">
                      <p className="text-[15px] font-medium text-[var(--header-primary)]">Sound effects</p>
                      <p className="text-sm text-[var(--text-muted)] leading-relaxed">
                        Play subtle sounds for messages, mentions, and interactions.
                      </p>
                    </div>
                    <button
                      onClick={() => handleToggleSetting('soundsEnabled', !(profile?.soundsEnabled ?? true))}
                      className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 ${(profile?.soundsEnabled ?? true) ? 'bg-[var(--accent)]' : 'bg-[var(--border-strong)]'}`}
                    >
                      <span
                        className={`pointer-events-none inline-block h-5 w-5 transform rounded-full bg-white transition duration-200 ${(profile?.soundsEnabled ?? true) ? 'translate-x-5' : 'translate-x-0'}`}
                      />
                    </button>
                  </div>
                </div>
              </motion.div>
            )}

            {activeTab === 'safety' && (
              <motion.div
                initial={{ opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                className="space-y-8"
              >
                <div className="space-y-1.5 pb-6 border-b border-[var(--border-subtle)]">
                  <h1 className="text-2xl font-semibold text-[var(--header-primary)] tracking-tight">Privacy & safety</h1>
                  <p className="text-sm text-[var(--text-muted)]">Moderation defaults and safety protections for your room.</p>
                </div>

                <div className="divide-y divide-[var(--border-subtle)] border-b border-[var(--border-subtle)]">
                  <div className="py-5 flex items-center justify-between gap-6">
                    <div className="space-y-1 min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <p className="text-[15px] font-medium text-[var(--header-primary)]">Safe direct messaging</p>
                        {!canManageRoomSafety && (
                          <span className="inline-flex items-center gap-1 text-xs text-[var(--text-muted)]">
                            <Lock className="w-3 h-3" />
                            Admin only
                          </span>
                        )}
                      </div>
                      <p className="text-sm text-[var(--text-muted)] leading-relaxed">
                        Automatically detect and filter abusive language across this room. Enabled by default and controlled exclusively by the room admin.
                      </p>
                    </div>

                    {canManageRoomSafety ? (
                      <button
                        type="button"
                        disabled={isUpdatingSafety}
                        onClick={() => handleToggleProfanityFilter(!safeDirectMessaging)}
                        aria-label="Toggle Safe Direct Messaging"
                        aria-pressed={safeDirectMessaging}
                        className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 disabled:opacity-60 ${safeDirectMessaging ? 'bg-[var(--accent)]' : 'bg-[var(--border-strong)]'}`}
                      >
                        <span
                          className={`pointer-events-none inline-block h-5 w-5 transform rounded-full bg-white transition duration-200 ${safeDirectMessaging ? 'translate-x-5' : 'translate-x-0'}`}
                        />
                      </button>
                    ) : (
                      <span
                        className={`shrink-0 inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-medium ${
                          safeDirectMessaging
                            ? 'bg-[var(--accent-soft)] text-[var(--accent)]'
                            : 'bg-[var(--header-primary)]/[0.06] text-[var(--text-muted)]'
                        }`}
                      >
                        <span className={`w-1.5 h-1.5 rounded-full ${safeDirectMessaging ? 'bg-[var(--accent)]' : 'bg-[var(--text-muted)]'}`} />
                        {safeDirectMessaging ? 'On' : 'Off'}
                      </span>
                    )}
                  </div>

                  <div className="py-5 flex items-start gap-4">
                    <Shield className="w-5 h-5 text-[var(--text-muted)] mt-0.5 shrink-0" />
                    <div className="space-y-1">
                      <p className="text-[15px] font-medium text-[var(--header-primary)]">Room privacy default</p>
                      <p className="text-sm text-[var(--text-muted)] leading-relaxed">
                        {canManageRoomSafety
                          ? 'As the room admin, changing this setting updates message filtering immediately for everyone in the room.'
                          : 'Safe direct messaging is on by default for every room. Only your room admin can change this setting.'}
                      </p>
                    </div>
                  </div>
                </div>
              </motion.div>
            )}

            {activeTab === 'appearance' && (
              <motion.div
                initial={{ opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                className="space-y-8"
              >
                <div className="space-y-1.5 pb-6 border-b border-[var(--border-subtle)]">
                  <h1 className="text-2xl font-semibold text-[var(--header-primary)] tracking-tight">Appearance</h1>
                  <p className="text-sm text-[var(--text-muted)]">Choose how Study Eco looks across your devices.</p>
                </div>
                <div className="grid grid-cols-2 gap-5 max-w-lg">
                  <button
                    type="button"
                    onClick={() => handleUpdateTheme('dark')}
                    className={`bg-[#070B09] border rounded-2xl p-4 flex flex-col items-start gap-3 cursor-pointer transition-all text-left ${
                      (profile?.theme || 'dark') === 'dark' ? 'border-[var(--accent)] ring-1 ring-[var(--accent)]' : 'border-[var(--border-subtle)] hover:border-[var(--border-strong)]'
                    }`}
                  >
                    <div className="w-full h-16 bg-[#0B110E] rounded-xl border border-white/10 p-3 flex flex-col justify-between">
                      <div className="h-1.5 w-10 rounded-full bg-[#18C984]" />
                      <div className="space-y-1.5">
                        <div className="h-1.5 w-full rounded-full bg-white/10" />
                        <div className="h-1.5 w-2/3 rounded-full bg-white/10" />
                      </div>
                    </div>
                    <span className={`text-sm font-medium ${(profile?.theme || 'dark') === 'dark' ? 'text-[#18C984]' : 'text-[#9BA8A1]'}`}>Dark</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => handleUpdateTheme('light')}
                    className={`bg-[#F8FAF9] border rounded-2xl p-4 flex flex-col items-start gap-3 cursor-pointer transition-all text-left ${
                      profile?.theme === 'light' ? 'border-[var(--accent)] ring-1 ring-[var(--accent)]' : 'border-[var(--border-subtle)] hover:border-[var(--border-strong)]'
                    }`}
                  >
                    <div className="w-full h-16 bg-white rounded-xl border border-[#0C1A13]/10 p-3 flex flex-col justify-between">
                      <div className="h-1.5 w-10 rounded-full bg-[#047857]" />
                      <div className="space-y-1.5">
                        <div className="h-1.5 w-full rounded-full bg-[#0C1A13]/10" />
                        <div className="h-1.5 w-2/3 rounded-full bg-[#0C1A13]/10" />
                      </div>
                    </div>
                    <span className={`text-sm font-medium ${profile?.theme === 'light' ? 'text-[#047857]' : 'text-[#5C7065]'}`}>Light</span>
                  </button>
                </div>
              </motion.div>
            )}

            {/* Contact Us Section */}
            {activeTab === 'contact' && (
              <motion.div
                initial={{ opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                className="space-y-8"
              >
                <div className="space-y-1.5 pb-6 border-b border-[var(--border-subtle)]">
                  <h1 className="text-2xl font-semibold text-[var(--header-primary)] tracking-tight">Contact us</h1>
                  <p className="text-sm text-[var(--text-muted)]">Share feedback or report an issue directly with the team.</p>
                </div>

                <div className="space-y-5">
                  <textarea
                    value={feedbackText}
                    onChange={(e) => setFeedbackText(e.target.value)}
                    placeholder="Tell us what's on your mind..."
                    className="w-full h-36 bg-transparent text-[var(--header-primary)] py-3 px-0 border-0 border-b border-[var(--border-subtle)] focus:border-[var(--accent)] outline-none text-[15px] transition-colors resize-none placeholder:text-[var(--text-muted)]/60 leading-relaxed"
                    disabled={isSubmittingFeedback || isImpersonating}
                  />

                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pt-1">
                    <span className="flex items-center gap-2 text-xs text-[var(--text-muted)]">
                      <Shield className="w-3.5 h-3.5" />
                      Only visible to administrators
                    </span>
                    <button
                      onClick={handleSendFeedback}
                      disabled={!feedbackText.trim() || isSubmittingFeedback || isImpersonating}
                      className="eco-btn-primary px-6 py-2.5 text-sm flex items-center justify-center gap-2"
                    >
                      {isSubmittingFeedback ? (
                        <Activity className="w-4 h-4 animate-spin" />
                      ) : feedbackSuccess ? (
                        <Check className="w-4 h-4" />
                      ) : (
                        <Send className="w-4 h-4" />
                      )}
                      {isSubmittingFeedback ? 'Sending...' : feedbackSuccess ? 'Sent' : 'Send feedback'}
                    </button>
                  </div>

                  {isImpersonating && (
                    <p className="text-xs text-rose-500">Feedback is disabled while viewing as another user.</p>
                  )}
                </div>
              </motion.div>
            )}

          </div>
        </div>

        {/* Undo Snackbar */}
        <AnimatePresence>
          {showUndoSnackbar && (
            <motion.div
              initial={{ opacity: 0, y: 24, scale: 0.98 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: 12, scale: 0.98 }}
              className="fixed bottom-5 left-4 right-4 md:left-1/2 md:right-auto md:-translate-x-1/2 z-50 flex items-center justify-between gap-5 bg-[var(--bg-floating)] border border-[var(--border-subtle)] px-5 py-3 rounded-full md:min-w-[300px]"
            >
              <span className="text-sm text-[var(--header-primary)]">Target deleted</span>
              <div className="flex items-center gap-3 shrink-0">
                <button
                  onClick={handleUndoDelete}
                  className="text-sm font-medium text-[var(--accent)] hover:opacity-80 transition-opacity cursor-pointer"
                >
                  Undo
                </button>
                <button
                  onClick={() => setShowUndoSnackbar(false)}
                  className="text-[var(--text-muted)] hover:text-[var(--header-primary)] p-0.5 cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </motion.div>
          )}
        </AnimatePresence>
      </main>
    </div>
  );
}
