import React, { useState, useEffect, useRef } from 'react';
import { db, handleFirestoreError, OperationType } from '../lib/firebase';
import {
  collection,
  onSnapshot,
  query,
  orderBy,
  addDoc,
  serverTimestamp,
  deleteDoc,
  doc,
  updateDoc,
  setDoc,
} from 'firebase/firestore';
import {
  ArrowLeft,
  X,
  Circle,
  Check,
  CheckCircle2,
  Trash2,
  ListTodo,
  ShieldAlert,
} from 'lucide-react';
import { format, isToday, isYesterday, formatDistanceToNow } from 'date-fns';
import {
  DEFAULT_WEEKLY_TEST_CONFIG,
  WeeklyTestConfig,
  calculateDailyScore,
  getWeeklyTestDayName,
  isWeeklyTestDay,
  parseWeeklyTestConfig,
} from '../lib/weekly-test';
import { motion, AnimatePresence } from 'motion/react';

import { soundService, SOUNDS } from '../lib/audio';
import { useAuth } from '../context/AuthContext';
import { useStudyTimer } from '../context/StudyTimerContext';
import {
  getTodoBucket,
  isActiveTodoForView,
  isAssignedTodayForPoints,
  getTodayScoringCounts,
} from '../lib/todos';

interface TodayTargetViewProps {
  onClose: () => void;
}

const CircularProgress = ({
  percentage,
  sizePoint = 40,
  strokeWidth = 2.5,
}: {
  percentage: number;
  sizePoint?: number;
  strokeWidth?: number;
}) => {
  const radius = (sizePoint - strokeWidth) / 2;
  const circumference = radius * 2 * Math.PI;
  const offset = circumference - (percentage / 100) * circumference;

  return (
    <div
      className="relative flex items-center justify-center shrink-0"
      style={{ width: sizePoint, height: sizePoint }}
    >
      <svg className="transform -rotate-90" width={sizePoint} height={sizePoint}>
        <circle
          cx={sizePoint / 2}
          cy={sizePoint / 2}
          r={radius}
          stroke="var(--border-subtle)"
          strokeWidth={strokeWidth}
          fill="transparent"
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
          transition={{ duration: 0.6, ease: 'easeOut' }}
          strokeLinecap="round"
        />
      </svg>
      <span
        className={`absolute text-[10px] font-mono tabular-nums font-semibold ${
          percentage === 100 ? 'text-[var(--accent)]' : 'text-[var(--header-primary)]'
        }`}
      >
        {Math.round(percentage)}%
      </span>
    </div>
  );
};

export default function TodayTargetView({ onClose }: TodayTargetViewProps) {
  const { user: authUser, impersonatedUser, roomId } = useAuth();
  const { todayStudySeconds } = useStudyTimer();
  const user = impersonatedUser || authUser;
  const isImpersonating = !!impersonatedUser;

  const [todos, setTodos] = useState<any[]>([]);
  const [newTodoText, setNewTodoText] = useState('');
  const [activeTodoFilter, setActiveTodoFilter] = useState<'today' | 'yesterday' | 'someday'>('today');
  const [currentDate] = useState(new Date());
  const [currentDayStr] = useState(format(new Date(), 'yyyy-MM-dd'));

  const [metrics, setMetrics] = useState<any[]>([]);
  const [weeklyTest, setWeeklyTest] = useState<WeeklyTestConfig>({ ...DEFAULT_WEEKLY_TEST_CONFIG });
  const [statsRecord, setStatsRecord] = useState<Record<string, any>>({});
  const [isSavingStats, setIsSavingStats] = useState(false);
  const [isBackgroundSaving, setIsBackgroundSaving] = useState(false);
  const [profile, setProfile] = useState<any>(null);

  const isLocalUpdate = useRef(false);
  const focusedFieldRef = useRef<string | null>(null);

  const DEFAULT_METRICS = [
    { id: 'tasks', displayName: 'Todo Targets', type: 'boolean', weight: 40, displayFormat: 'consistency' },
    { id: 'flashcardsRevision', displayName: 'Flashcards', type: 'number', weight: 20, displayFormat: 'heatmap', standard: 70, elite: 150 },
    { id: 'practiceQuestions', displayName: 'Practice Qs', type: 'number', weight: 20, displayFormat: 'heatmap', standard: 50, elite: 150 },
    { id: 'studyHours', displayName: 'Study Hours', type: 'number', weight: 20, displayFormat: 'weekly', standard: 7, elite: 13 },
  ];

  useEffect(() => {
    if (!user) return;

    const unsubProfile = onSnapshot(
      doc(db, 'users', user.uid),
      (snap) => {
        if (snap.exists()) setProfile(snap.data());
      },
      (err) => {
        console.warn('[TodayTargetView] Profile listener permission error:', err);
      }
    );

    if (!roomId) return;

    const metricsDocRef = doc(db, 'rooms', roomId, 'config', 'metrics');
    const unsubMetrics = onSnapshot(
      metricsDocRef,
      (snap) => {
        if (snap.exists()) {
          const data = snap.data();
          if (data && Array.isArray(data.metrics)) setMetrics(data.metrics);
          else setMetrics(DEFAULT_METRICS);
          setWeeklyTest(parseWeeklyTestConfig(data));
        } else {
          setMetrics(DEFAULT_METRICS);
          setWeeklyTest({ ...DEFAULT_WEEKLY_TEST_CONFIG });
        }
      },
      () => {
        setMetrics(DEFAULT_METRICS);
        setWeeklyTest({ ...DEFAULT_WEEKLY_TEST_CONFIG });
      }
    );

    const todosQuery = query(
      collection(db, 'rooms', roomId, 'users', user.uid, 'todos'),
      orderBy('createdAt', 'desc')
    );

    const unsubscribeTodos = onSnapshot(
      todosQuery,
      (snapshot) => {
        setTodos(snapshot.docs.map((d) => ({ id: d.id, ...d.data() })));
      },
      (error) => console.warn('Error listening to todos:', error)
    );

    const statsDocRef = doc(db, 'rooms', roomId, 'users', user.uid, 'dailyStats', currentDayStr);
    const unsubStats = onSnapshot(
      statsDocRef,
      (snap) => {
        if (snap.exists()) {
          const serverData = snap.data();
          setStatsRecord((prev) =>
            focusedFieldRef.current
              ? { ...serverData, [focusedFieldRef.current]: prev[focusedFieldRef.current] }
              : serverData
          );
        } else {
          setStatsRecord((prev) =>
            focusedFieldRef.current ? { [focusedFieldRef.current]: prev[focusedFieldRef.current] } : {}
          );
        }
      },
      (error) => console.warn('Error listening to daily stats:', error)
    );

    return () => {
      unsubProfile();
      unsubMetrics();
      unsubscribeTodos();
      unsubStats();
    };
  }, [user, currentDayStr, roomId]);

  const activeTodos = todos.filter((t) => isActiveTodoForView(t));
  const getEffectiveDueDate = (todo: any) => getTodoBucket(todo, currentDate);

  const todayDisplayTodos = activeTodos.filter((t) => {
    const bucket = getEffectiveDueDate(t);
    return bucket === 'today' || (bucket === 'yesterday' && !t.completed) || (bucket === 'yesterday' && t.completed);
  });

  const yesterdayPendingTodos = activeTodos.filter(
    (t) => !t.completed && getEffectiveDueDate(t) === 'yesterday'
  );

  const somedayTodos = activeTodos.filter((t) => getEffectiveDueDate(t) === 'someday');

  const displayedTodos =
    activeTodoFilter === 'yesterday'
      ? yesterdayPendingTodos
      : activeTodoFilter === 'someday'
        ? somedayTodos
        : todayDisplayTodos;

  const {
    completed: strictlyTodayCompleted,
    total: strictlyTodayTotal,
    progress: strictlyTodayProgress,
  } = getTodayScoringCounts(todos, currentDate);

  const showWeeklyTest = isWeeklyTestDay(weeklyTest, currentDate);
  const weeklyTestDayName = getWeeklyTestDayName(weeklyTest.dayOfWeek);

  const calculatePoints = (currentStats = statsRecord) =>
    calculateDailyScore({
      metrics,
      weeklyTest,
      statsRecord: currentStats,
      tasksCompleted: strictlyTodayCompleted,
      tasksTotal: strictlyTodayTotal,
      dateObj: currentDate,
    });

  const currentScore = calculatePoints();

  useEffect(() => {
    if (!user || isImpersonating) return;
    if (!isLocalUpdate.current) return;

    const timer = setTimeout(() => {
      handleSaveStats(statsRecord, true);
    }, 2000);

    return () => clearTimeout(timer);
  }, [strictlyTodayCompleted, strictlyTodayTotal, statsRecord, user?.uid]);

  const handleSaveStats = async (updatedRecord = statsRecord, isBackground = false) => {
    if (!user || isImpersonating || !roomId) return;
    isLocalUpdate.current = false;

    if (isBackground) setIsBackgroundSaving(true);
    else setIsSavingStats(true);

    const scoreData = calculatePoints(updatedRecord);
    const flashcardsVal = parseInt(updatedRecord.flashcardsRevision?.toString() || '0') || 0;
    const practiceVal = parseInt(updatedRecord.practiceQuestions?.toString() || '0') || 0;
    const storedSeconds =
      typeof updatedRecord.studySeconds === 'number' && Number.isFinite(updatedRecord.studySeconds)
        ? Math.max(updatedRecord.studySeconds, todayStudySeconds)
        : Math.max(Math.round((parseFloat(updatedRecord.studyHours?.toString() || '0') || 0) * 3600), todayStudySeconds);
    const studyVal = Number((storedSeconds / 3600).toFixed(4));

    const statsData: Record<string, any> = {
      ...updatedRecord,
      flashcardsRevision: flashcardsVal,
      practiceQuestions: practiceVal,
      studySeconds: storedSeconds,
      studyHours: studyVal,
      dailyPointScore: scoreData.total,
      scoreBreakdown: scoreData.breakdown,
      tasksCompleted: strictlyTodayCompleted,
      tasksTotal: strictlyTodayTotal,
      updatedAt: serverTimestamp(),
      date: currentDayStr,
      userDisplayName: profile?.displayName || user.displayName || 'Unknown User',
      userPhotoURL: profile?.photoURL || user.photoURL || null,
      userId: user.uid,
    };

    if ('testMaxMarks' in statsData) {
      const parsed = parseFloat(statsData.testMaxMarks?.toString() || '');
      if (statsData.testMaxMarks === null || statsData.testMaxMarks === '' || isNaN(parsed)) delete statsData.testMaxMarks;
      else statsData.testMaxMarks = parsed;
    }

    if ('testObtainedMarks' in statsData) {
      const parsed = parseFloat(statsData.testObtainedMarks?.toString() || '');
      if (statsData.testObtainedMarks === null || statsData.testObtainedMarks === '' || isNaN(parsed)) delete statsData.testObtainedMarks;
      else statsData.testObtainedMarks = parsed;
    }

    try {
      const globalStatId = `${user.uid}_${currentDayStr}`;
      await setDoc(doc(db, `rooms/${roomId}/users/${user.uid}/dailyStats/${currentDayStr}`), statsData, { merge: true });
      await setDoc(doc(db, `rooms/${roomId}/globalDailyStats/${globalStatId}`), statsData, { merge: true });
    } catch (err) {
      console.error('Error saving daily stats:', err);
      if (!isBackground) {
        handleFirestoreError(err, OperationType.WRITE, `rooms/${roomId}/users/${user.uid}/dailyStats/${currentDayStr}`);
      }
    } finally {
      setIsSavingStats(false);
      setIsBackgroundSaving(false);
    }
  };

  const handleAddTodo = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user || !newTodoText.trim() || isImpersonating || !roomId) return;

    try {
      isLocalUpdate.current = true;
      const dueDateToSave = activeTodoFilter === 'someday' ? 'someday' : 'today';
      await addDoc(collection(db, `rooms/${roomId}/users/${user.uid}/todos`), {
        text: newTodoText.trim(),
        completed: false,
        createdAt: serverTimestamp(),
        ...(dueDateToSave !== 'someday' && { dueDate: dueDateToSave }),
      });
      setNewTodoText('');
      if (activeTodoFilter === 'yesterday') setActiveTodoFilter('today');
    } catch (error) {
      handleFirestoreError(error, OperationType.CREATE, `rooms/${roomId}/users/${user.uid}/todos`);
    }
  };

  const handleToggleTodo = async (todoId: string, completed: boolean) => {
    if (!user || isImpersonating || !roomId) return;
    try {
      isLocalUpdate.current = true;
      if (!completed) soundService.play(SOUNDS.SUCCESS);
      await updateDoc(doc(db, `rooms/${roomId}/users/${user.uid}/todos`, todoId), {
        completed: !completed,
        completedAt: !completed ? serverTimestamp() : null,
      });
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, `rooms/${roomId}/users/${user.uid}/todos/${todoId}`);
    }
  };

  const handleDeleteTodo = async (todoId: string) => {
    if (!user || isImpersonating || !roomId) return;
    try {
      isLocalUpdate.current = true;
      await deleteDoc(doc(db, `rooms/${roomId}/users/${user.uid}/todos`, todoId));
    } catch (error) {
      handleFirestoreError(error, OperationType.DELETE, `rooms/${roomId}/users/${user.uid}/todos/${todoId}`);
    }
  };

  const formatTodoDate = (timestamp: any) => {
    if (!timestamp) return '';
    const date = timestamp.toDate();
    if (isToday(date)) return 'Today';
    if (isYesterday(date)) return 'Yesterday';
    return formatDistanceToNow(date, { addSuffix: true });
  };

  const scoreBreakdownItems = [
    ...(currentScore.isTestActive
      ? [{ label: `${weeklyTestDayName} Test`, score: currentScore.breakdown.test || 0, max: currentScore.testWeight }]
      : []),
    ...(metrics.some((m) => m.id === 'tasks')
      ? [
          {
            label: 'Today’s Tasks',
            score: currentScore.breakdown.tasks || 0,
            max: currentScore.metricWeights.tasks ?? 0,
          },
        ]
      : []),
    ...metrics
      .filter((m) => m.id !== 'tasks')
      .map((m) => ({
        label: m.displayName,
        score: currentScore.breakdown[m.id] || 0,
        max: currentScore.metricWeights[m.id] ?? 0,
      })),
  ];

  return (
    <div className="flex-1 flex flex-col h-full bg-[var(--bg-primary)] overflow-hidden">
      {/* Clean Header */}
      <header className="px-5 py-4 md:px-10 md:py-5 border-b border-[var(--border-subtle)] flex items-center justify-between gap-4 shrink-0 bg-[var(--bg-primary)]">
        <div className="flex items-center gap-3.5 min-w-0">
          <button
            type="button"
            onClick={onClose}
            className="md:hidden -ml-2 flex h-9 w-9 items-center justify-center rounded-full text-[var(--header-primary)] hover:bg-[var(--header-primary)]/[0.06] transition-colors shrink-0 cursor-pointer"
            aria-label="Back"
          >
            <ArrowLeft className="w-5 h-5" />
          </button>
          <CircularProgress percentage={Math.round(strictlyTodayProgress)} sizePoint={38} strokeWidth={2.5} />
          <div className="min-w-0">
            <h3 className="text-[18px] md:text-[22px] font-semibold text-[var(--header-primary)] tracking-tight leading-tight truncate">
              Daily targets
            </h3>
            <p className="text-[12px] text-[var(--text-muted)] truncate mt-0.5">
              {format(currentDate, 'EEEE, MMMM d')}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-4 shrink-0">
          <div className="hidden md:flex items-baseline gap-2 text-[13px] text-[var(--text-muted)] font-mono tabular-nums">
            <span className="text-[var(--header-primary)] font-semibold">{strictlyTodayCompleted}</span>
            <span>/ {strictlyTodayTotal} today</span>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="hidden md:flex h-9 w-9 items-center justify-center rounded-full text-[var(--text-muted)] hover:text-[var(--header-primary)] hover:bg-[var(--header-primary)]/[0.06] transition-colors cursor-pointer"
            aria-label="Close"
          >
            <X className="w-5 h-5" />
          </button>
        </div>
      </header>

      {/* Open Two-Column Split */}
      <div className="flex-1 min-h-0 overflow-y-auto custom-scrollbar">
        <div className="w-full max-w-6xl mx-auto grid grid-cols-1 lg:grid-cols-[1.45fr_1fr] items-stretch min-h-full">
          {/* Left Column: Tasks */}
          <section className="px-5 py-6 md:px-10 md:py-8 pb-28 md:pb-10">
            {isImpersonating && (
              <div className="mb-6 flex items-center gap-2 text-amber-500 text-[12px] font-medium">
                <ShieldAlert className="w-4 h-4 shrink-0" />
                View-only mode — changes are disabled.
              </div>
            )}

            {/* Minimal Underline Tabs */}
            <div className="flex items-center gap-7 border-b border-[var(--border-subtle)] mb-6">
              {(['today', 'yesterday', 'someday'] as const).map((tab) => {
                const count =
                  tab === 'yesterday'
                    ? yesterdayPendingTodos.length
                    : tab === 'today'
                      ? todayDisplayTodos.filter((t) => !t.completed).length
                      : somedayTodos.filter((t) => !t.completed).length;
                const isActive = activeTodoFilter === tab;
                return (
                  <button
                    key={tab}
                    type="button"
                    onClick={() => setActiveTodoFilter(tab)}
                    className={`relative pb-3 text-[14px] font-medium transition-colors whitespace-nowrap flex items-center gap-2 cursor-pointer capitalize ${
                      isActive
                        ? 'text-[var(--header-primary)]'
                        : 'text-[var(--text-muted)] hover:text-[var(--header-primary)]'
                    }`}
                  >
                    <span>{tab}</span>
                    {count > 0 && (
                      <span
                        className={`text-[12px] font-mono tabular-nums ${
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
                        layoutId="targets-tab-underline"
                        transition={{ duration: 0.16, ease: [0.16, 1, 0.3, 1] }}
                        className="absolute left-0 right-0 -bottom-[1px] h-[2px] bg-[var(--accent)]"
                      />
                    )}
                  </button>
                );
              })}
            </div>

            {/* Clean Underline Add Form */}
            <form onSubmit={handleAddTodo} className="flex items-center gap-3 mb-7">
              <input
                type="text"
                value={newTodoText}
                onChange={(e) => setNewTodoText(e.target.value)}
                placeholder={
                  isImpersonating
                    ? 'Editing disabled'
                    : activeTodoFilter === 'someday'
                      ? 'Add a task for someday...'
                      : 'Add a target for today...'
                }
                disabled={isImpersonating}
                className={`eco-field flex-1 min-w-0 ${isImpersonating ? 'opacity-50 cursor-not-allowed' : ''}`}
              />
              <button
                type="submit"
                disabled={!newTodoText.trim() || isImpersonating}
                className="eco-btn-primary h-9 px-5 text-[13px] shrink-0 whitespace-nowrap"
              >
                Add
              </button>
            </form>

            {/* Hairline Task List */}
            {displayedTodos.length === 0 ? (
              <div className="py-16 text-center space-y-3">
                <ListTodo className="w-8 h-8 text-[var(--text-muted)]/35 mx-auto" />
                <p className="text-[15px] font-medium text-[var(--header-primary)]">
                  {activeTodoFilter === 'yesterday' ? 'All caught up' : 'No tasks here yet'}
                </p>
                <p className="text-[13px] text-[var(--text-muted)] max-w-xs mx-auto">
                  {activeTodoFilter === 'yesterday'
                    ? 'No pending tasks left over from yesterday.'
                    : activeTodoFilter === 'someday'
                      ? 'Older pending tasks and backlog items appear here.'
                      : 'Add a task above to start tracking today.'}
                </p>
              </div>
            ) : (
              <AnimatePresence mode="wait" initial={false}>
                <motion.div
                  key={activeTodoFilter}
                  initial={{ opacity: 0, y: 6 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -4 }}
                  transition={{ duration: 0.16, ease: [0.16, 1, 0.3, 1] }}
                  className="divide-y divide-[var(--border-subtle)] border-t border-[var(--border-subtle)]"
                >
                  {displayedTodos.map((todo) => {
                    const effectiveDue = getEffectiveDueDate(todo);
                    const isCarriedOverYesterday = effectiveDue === 'yesterday';
                    const countsForPoints = isAssignedTodayForPoints(todo, currentDate);
                    return (
                      <div
                        key={todo.id}
                        className="py-4 flex items-start gap-3.5 group"
                      >
                        <button
                          type="button"
                          onClick={() => handleToggleTodo(todo.id, todo.completed)}
                          className={`mt-0.5 shrink-0 transition-colors cursor-pointer ${
                            todo.completed
                              ? 'text-[var(--accent)]'
                              : 'text-[var(--text-muted)]/70 hover:text-[var(--accent)]'
                          }`}
                        >
                          {todo.completed ? (
                            <CheckCircle2 className="w-[19px] h-[19px]" />
                          ) : (
                            <Circle className="w-[19px] h-[19px]" />
                          )}
                        </button>

                        <div className="flex-1 min-w-0">
                          <p
                            className={`text-[15px] leading-relaxed break-words transition-opacity ${
                              todo.completed
                                ? 'text-[var(--text-muted)] line-through opacity-60'
                                : 'text-[var(--header-primary)]'
                            }`}
                          >
                            {todo.text}
                          </p>
                          <div className="flex flex-wrap items-center gap-2 mt-1 text-[12px] text-[var(--text-muted)]">
                            <span>{formatTodoDate(todo.createdAt)}</span>
                            <span aria-hidden="true">·</span>
                            <span
                              className={
                                isCarriedOverYesterday && !todo.completed
                                  ? 'text-amber-500'
                                  : countsForPoints
                                    ? 'text-[var(--accent)]'
                                    : ''
                              }
                            >
                              {isCarriedOverYesterday
                                ? todo.completed
                                  ? 'From yesterday · No points'
                                  : 'Yesterday pending · No points'
                                : effectiveDue === 'today'
                                  ? 'Today'
                                  : 'Someday'}
                            </span>
                          </div>
                        </div>

                        <button
                          type="button"
                          onClick={() => handleDeleteTodo(todo.id)}
                          className="text-[var(--text-muted)]/60 hover:text-rose-500 transition-all md:opacity-0 md:group-hover:opacity-100 p-1.5 rounded-full hover:bg-rose-500/10 cursor-pointer"
                          aria-label="Delete task"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    );
                  })}
                </motion.div>
              </AnimatePresence>
            )}
          </section>

          {/* Right Column: Separated Score & Revision Log Panels */}
          <aside className="lg:border-l border-t lg:border-t-0 border-[var(--border-subtle)] bg-[var(--bg-primary)]/40 px-5 py-6 md:px-7 md:py-8 pb-28 md:pb-10 space-y-6">
            {/* Total Score Panel */}
            <div className="eco-panel p-5 sm:p-6 space-y-5">
              <div className="flex items-baseline justify-between pb-4 border-b border-[var(--border-subtle)]">
                <div>
                  <p className="text-[11px] font-semibold uppercase tracking-[0.12em] text-[var(--text-muted)] mb-1.5">Daily score</p>
                  <h2 className="text-[40px] font-mono tabular-nums font-semibold tracking-tight text-[var(--accent)] leading-none">
                    {currentScore.total}
                  </h2>
                </div>
                <span className="text-[12px] font-medium text-[var(--text-muted)]">
                  {Math.round(strictlyTodayProgress)}% done
                </span>
              </div>

              <div className="space-y-4">
                {scoreBreakdownItems.map((item) => (
                  <div key={item.label} className="space-y-1.5">
                    <div className="flex items-center justify-between text-[12px]">
                      <span className="text-[var(--text-normal)] font-medium">{item.label}</span>
                      <span className="font-mono tabular-nums text-[var(--text-muted)]">
                        {item.score} / {item.max}
                      </span>
                    </div>
                    <div className="h-[3px] w-full rounded-full bg-[var(--border-subtle)] overflow-hidden">
                      <motion.div
                        initial={{ width: 0 }}
                        animate={{ width: `${item.max > 0 ? Math.min(100, (item.score / item.max) * 100) : 0}%` }}
                        transition={{ duration: 0.4, ease: [0.16, 1, 0.3, 1] }}
                        className="h-full rounded-full bg-[var(--accent)]"
                      />
                    </div>
                  </div>
                ))}
              </div>
            </div>

            {/* Revision Log Panel */}
            <div className={`eco-panel p-5 sm:p-6 space-y-5 ${isImpersonating ? 'opacity-50' : ''}`}>
              <div className="flex items-baseline justify-between pb-4 border-b border-[var(--border-subtle)]">
                <div>
                  <h4 className="text-[11px] font-semibold uppercase tracking-[0.12em] text-[var(--text-muted)]">
                    Revision log
                  </h4>
                  <p className="text-[12px] text-[var(--text-muted)]/80 mt-1">
                    Auto-saves as you type
                  </p>
                </div>
                {isBackgroundSaving && (
                  <span className="text-[11px] text-[var(--accent)] font-medium">Saving…</span>
                )}
              </div>

              <div className="space-y-5">
                {showWeeklyTest && (
                  <div className="grid grid-cols-2 gap-4 pb-4 border-b border-[var(--border-subtle)]">
                    <p className="col-span-2 text-[12px] font-medium text-[var(--accent)]">
                      {weeklyTestDayName} test score ({currentScore.testWeight} pts)
                    </p>
                    <div>
                      <label className="text-[12px] text-[var(--text-muted)] block mb-1">
                        Max marks
                      </label>
                      <input
                        type="number"
                        min="1"
                        value={statsRecord.testMaxMarks !== undefined && statsRecord.testMaxMarks !== 0 ? statsRecord.testMaxMarks : ''}
                        onFocus={() => { focusedFieldRef.current = 'testMaxMarks'; }}
                        onBlur={() => { focusedFieldRef.current = null; }}
                        onChange={(e) => {
                          isLocalUpdate.current = true;
                          setStatsRecord({
                            ...statsRecord,
                            testMaxMarks: e.target.value === '' ? 0 : Number(e.target.value),
                          });
                        }}
                        disabled={isImpersonating}
                        placeholder="100"
                        className="eco-field font-mono tabular-nums"
                      />
                    </div>
                    <div>
                      <label className="text-[12px] text-[var(--text-muted)] block mb-1">
                        Obtained
                      </label>
                      <input
                        type="number"
                        min="0"
                        value={statsRecord.testObtainedMarks !== undefined && statsRecord.testObtainedMarks !== 0 ? statsRecord.testObtainedMarks : ''}
                        onFocus={() => { focusedFieldRef.current = 'testObtainedMarks'; }}
                        onBlur={() => { focusedFieldRef.current = null; }}
                        onChange={(e) => {
                          isLocalUpdate.current = true;
                          setStatsRecord({
                            ...statsRecord,
                            testObtainedMarks: e.target.value === '' ? 0 : Number(e.target.value),
                          });
                        }}
                        disabled={isImpersonating}
                        placeholder="85"
                        className="eco-field font-mono tabular-nums"
                      />
                    </div>
                  </div>
                )}

                {metrics
                  .filter((m) => m.id !== 'tasks' && m.id !== 'studyHours')
                  .map((m) => {
                    const val = statsRecord[m.id];
                    const isTrue = val === true || val === 'true';
                    return (
                      <div key={m.id}>
                        {m.type === 'boolean' ? (
                          <button
                            type="button"
                            role="checkbox"
                            aria-checked={isTrue}
                            onClick={() => {
                              isLocalUpdate.current = true;
                              setStatsRecord({ ...statsRecord, [m.id]: !isTrue });
                            }}
                            disabled={isImpersonating}
                            className={`w-full flex items-center justify-between gap-3 py-3 px-3.5 rounded-xl border transition-colors text-left cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed ${
                              isTrue
                                ? 'border-[var(--accent)]/40 bg-[var(--accent-soft)]'
                                : 'border-[var(--border-subtle)] bg-[var(--bg-primary)]/40 hover:border-[var(--border-strong)]'
                            }`}
                          >
                            <div className="flex items-center gap-3 min-w-0">
                              <span
                                className={`w-5 h-5 rounded-md border flex items-center justify-center shrink-0 transition-colors ${
                                  isTrue
                                    ? 'bg-[var(--accent)] border-[var(--accent)] text-[var(--accent-text-on)]'
                                    : 'border-[var(--border-strong)] bg-transparent'
                                }`}
                              >
                                {isTrue && <Check className="w-3.5 h-3.5 stroke-[2.5]" />}
                              </span>
                              <div className="min-w-0">
                                <span className={`block text-[14px] font-medium leading-snug ${isTrue ? 'text-[var(--header-primary)]' : 'text-[var(--text-normal)]'}`}>
                                  {m.displayName}
                                </span>
                                <span className={`block text-[11px] mt-0.5 ${isTrue ? 'text-[var(--accent)] font-medium' : 'text-[var(--text-muted)]'}`}>
                                  {isTrue ? 'Completed' : 'Pending · click to mark done'}
                                </span>
                              </div>
                            </div>
                          </button>
                        ) : (
                          <>
                            <div className="flex items-baseline justify-between mb-1">
                              <label className="text-[12px] font-medium text-[var(--text-muted)]">
                                {m.displayName}
                              </label>
                              {m.standard ? (
                                <span className="text-[11px] font-mono tabular-nums text-[var(--text-muted)]/75">
                                  Goal {m.standard}
                                </span>
                              ) : null}
                            </div>
                            <input
                              type="number"
                              min="0"
                              step="1"
                              value={val !== undefined && val !== 0 ? val : ''}
                              onFocus={() => { focusedFieldRef.current = m.id; }}
                              onBlur={() => { focusedFieldRef.current = null; }}
                              onChange={(e) => {
                                isLocalUpdate.current = true;
                                setStatsRecord({
                                  ...statsRecord,
                                  [m.id]: e.target.value === '' ? 0 : Number(e.target.value),
                                });
                              }}
                              disabled={isImpersonating}
                              placeholder="0"
                              className="eco-field font-mono tabular-nums"
                            />
                          </>
                        )}
                      </div>
                    );
                  })}

                <button
                  type="button"
                  onClick={() => handleSaveStats(statsRecord)}
                  disabled={isSavingStats || isImpersonating}
                  className="eco-btn-primary w-full h-11 text-[14px] mt-2"
                >
                  {isSavingStats ? 'Saving...' : isImpersonating ? 'Read-only' : 'Save record'}
                </button>
              </div>
            </div>
          </aside>
        </div>
      </div>
    </div>
  );
}
