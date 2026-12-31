import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { format } from 'date-fns';
import {
  getTodoBucket,
  isActiveTodoForView,
  getTodayScoringCounts,
} from '../../lib/todos';
import {
  addDoc,
  collection,
  doc,
  onSnapshot,
  query,
  serverTimestamp,
  updateDoc,
  where,
} from 'firebase/firestore';
import { AnimatePresence, motion } from 'motion/react';
import {
  ArrowLeft,
  BellOff,
  BellRing,
  CheckCircle2,
  ChevronRight,
  Circle,
  Minus,
  Pause,
  Play,
  Plus,
  RotateCcw,
  Sparkles,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { db } from '../../lib/firebase';
import { useAuth } from '../../context/AuthContext';
import {
  formatDurationCompact,
  useStudyTimer,
} from '../../context/StudyTimerContext';
import { soundService, SOUNDS } from '../../lib/audio';
import TimerDial from './TimerDial';

const PRESET_MINUTES = [15, 25, 45, 50, 60, 90];

interface StudyTimerPageProps {
  embedded?: boolean;
  onOpenTasks?: () => void;
  onOpenLeaderboard?: () => void;
  onOpenAssistant?: () => void;
}

export default function StudyTimerPage({
  embedded = false,
  onOpenTasks,
  onOpenLeaderboard,
  onOpenAssistant,
}: StudyTimerPageProps) {
  const navigate = useNavigate();
  const { user: authUser, impersonatedUser, roomId } = useAuth();
  const user = impersonatedUser || authUser;
  const isImpersonating = !!impersonatedUser;

  const {
    durationSeconds,
    remainingSeconds,
    elapsedSeconds,
    unloggedSeconds,
    isRunning,
    isCompleted,
    isRinging,
    isSaving,
    sessionLabel,
    liveTodayStudySeconds,
    todayDateStr,
    isMuted,
    setDurationMinutes,
    setSessionLabel,
    toggleMute,
    startTimer,
    pauseTimer,
    resetTimer,
    saveAndResetTimer,
    dismissAlarm,
  } = useStudyTimer();

  const [customMinutesInput, setCustomMinutesInput] = useState(
    String(Math.round(durationSeconds / 60))
  );
  const [todayPoints, setTodayPoints] = useState(0);
  const [rankInfo, setRankInfo] = useState({ rank: 0, total: 0 });
  const [todos, setTodos] = useState<any[]>([]);
  const [quickTodoText, setQuickTodoText] = useState('');

  useEffect(() => {
    if (!embedded && !isRunning && !isRinging) {
      document.title = 'study timer';
    }
  }, [embedded, isRunning, isRinging]);

  useEffect(() => {
    setCustomMinutesInput(String(Math.round(durationSeconds / 60)));
  }, [durationSeconds]);

  useEffect(() => {
    if (!user || !roomId) return;
    const todayStr = todayDateStr;

    const unsubStats = onSnapshot(
      doc(db, 'rooms', roomId, 'users', user.uid, 'dailyStats', todayStr),
      (snap) => {
        if (snap.exists()) {
          setTodayPoints(Number(snap.data().dailyPointScore) || 0);
        } else {
          setTodayPoints(0);
        }
      },
      () => {}
    );

    const globalQ = query(
      collection(db, 'rooms', roomId, 'globalDailyStats'),
      where('date', '==', todayStr)
    );
    const unsubGlobal = onSnapshot(
      globalQ,
      (snap) => {
        const list = snap.docs.map((d) => d.data());
        const sorted = list.sort(
          (a, b) => (b.dailyPointScore || 0) - (a.dailyPointScore || 0)
        );
        const idx = sorted.findIndex((s) => s.userId === user.uid);
        setRankInfo({
          rank: idx !== -1 ? idx + 1 : 0,
          total: sorted.length,
        });
      },
      () => {}
    );

    const unsubTodos = onSnapshot(
      query(collection(db, 'rooms', roomId, 'users', user.uid, 'todos')),
      (snap) => {
        setTodos(snap.docs.map((d) => ({ id: d.id, ...d.data() })));
      },
      () => {}
    );

    return () => {
      unsubStats();
      unsubGlobal();
      unsubTodos();
    };
  }, [user?.uid, roomId, todayDateStr]);

  const targetMinutes = Math.round(durationSeconds / 60);
  const canAdjustDuration = !isRunning;
  const hasElapsed = elapsedSeconds >= 1;

  const nowDate = new Date();
  const displayTodos = todos.filter((t) => {
    if (!isActiveTodoForView(t)) return false;
    const bucket = getTodoBucket(t, nowDate);
    return bucket === 'today' || (bucket === 'yesterday' && !t.completed);
  });

  const {
    completed: completedCount,
    total: totalCount,
    progress: rawTaskProgress,
  } = getTodayScoringCounts(todos, nowDate);
  const taskProgress = Math.round(rawTaskProgress);

  const handleQuickAddTodo = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user || !roomId || isImpersonating || !quickTodoText.trim()) return;
    try {
      await addDoc(collection(db, `rooms/${roomId}/users/${user.uid}/todos`), {
        text: quickTodoText.trim(),
        completed: false,
        createdAt: serverTimestamp(),
        dueDate: 'today',
      });
      setQuickTodoText('');
    } catch (err) {
      console.warn('[StudyTimerPage] Quick todo add warning:', err);
    }
  };

  const handleQuickToggleTodo = async (todoId: string, completed: boolean) => {
    if (!user || !roomId || isImpersonating) return;
    try {
      if (!completed) soundService.play(SOUNDS.SUCCESS);
      await updateDoc(doc(db, `rooms/${roomId}/users/${user.uid}/todos`, todoId), {
        completed: !completed,
        completedAt: !completed ? serverTimestamp() : null,
      });
    } catch (err) {
      console.warn('[StudyTimerPage] Quick todo toggle warning:', err);
    }
  };

  const handleApplyCustomMinutes = () => {
    const parsed = parseInt(customMinutesInput, 10);
    if (Number.isNaN(parsed)) {
      setCustomMinutesInput(String(targetMinutes));
      return;
    }
    const clamped = Math.min(240, Math.max(1, parsed));
    setDurationMinutes(clamped);
    setCustomMinutesInput(String(clamped));
  };

  const handleStepMinutes = (delta: number) => {
    if (!canAdjustDuration) return;
    const next = Math.min(240, Math.max(1, targetMinutes + delta));
    setDurationMinutes(next);
  };

  return (
    <div
      className={`${
        embedded
          ? 'h-full w-full overflow-y-auto custom-scrollbar'
          : 'min-h-screen min-h-[100dvh] w-full'
      } bg-[var(--bg-primary)] text-[var(--text-normal)] flex flex-col`}
    >
      {/* Clean Top Bar */}
      <header className="sticky top-0 z-30 h-14 border-b border-[var(--border-subtle)] bg-[var(--bg-primary)]/90 backdrop-blur-md px-5 md:px-10 flex items-center justify-between gap-4 shrink-0">
        <div className="flex items-center gap-3 min-w-0">
          {!embedded && (
            <button
              type="button"
              onClick={() => navigate('/')}
              className="flex h-9 w-9 items-center justify-center rounded-full text-[var(--text-muted)] hover:text-[var(--header-primary)] hover:bg-[var(--bg-modifier-hover)] transition-colors shrink-0 cursor-pointer"
              title="Back to Workspace"
            >
              <ArrowLeft className="h-4 w-4" />
            </button>
          )}
          <div className="flex items-center gap-2.5 min-w-0">
            <h1 className="text-[15px] font-semibold tracking-tight text-[var(--header-primary)] whitespace-nowrap">
              {embedded ? 'Study Eco' : 'Study Timer'}
            </h1>
            {embedded && (
              <>
                <span className="text-[var(--text-muted)]/40" aria-hidden="true">·</span>
                <span className="hidden sm:inline text-[12px] font-mono text-[var(--text-muted)] truncate">
                  {roomId || 'Unassigned'}
                </span>
              </>
            )}
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={toggleMute}
            className="flex h-9 w-9 items-center justify-center rounded-full hover:bg-[var(--header-primary)]/[0.06] text-[var(--text-muted)] hover:text-[var(--header-primary)] transition-colors shrink-0 cursor-pointer"
            title={isMuted ? 'Unmute completion chime' : 'Mute completion chime'}
            aria-label={isMuted ? 'Unmute completion chime' : 'Mute completion chime'}
          >
            {isMuted ? (
              <VolumeX className="h-4 w-4 text-rose-500" />
            ) : (
              <Volume2 className="h-4 w-4" />
            )}
          </button>

          {onOpenAssistant && (
            <button
              type="button"
              onClick={() => {
                soundService.play(SOUNDS.CLICK);
                onOpenAssistant();
              }}
              className="h-9 px-3.5 rounded-full bg-[var(--header-primary)]/[0.06] hover:bg-[var(--header-primary)]/[0.1] text-[var(--header-primary)] text-[12px] font-medium flex items-center gap-1.5 transition-colors shrink-0 cursor-pointer whitespace-nowrap"
              title="Open Assistant"
              aria-label="Open Assistant"
            >
              <Sparkles className="h-3.5 w-3.5 text-[var(--accent)]" />
              <span className="hidden sm:inline">Assistant</span>
            </button>
          )}
        </div>
      </header>

      {/* Open Full-Width Two-Column Split matching AuthPage */}
      <main className="flex-1 w-full grid grid-cols-1 lg:grid-cols-[1.25fr_1fr] items-stretch">
        {/* Left Column: Open Focus Timer Canvas */}
        <section className="relative flex flex-col items-center justify-center px-6 py-10 sm:px-10 lg:px-14 lg:py-12 overflow-hidden">
          <div
            aria-hidden="true"
            className={`pointer-events-none absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-[560px] h-[560px] rounded-full transition-opacity duration-500 ${
              isRunning || isRinging ? 'eco-hero-glow-active' : 'eco-hero-glow'
            }`}
          />

          <div className="relative z-10 w-full max-w-[440px] flex flex-col items-center">
            {/* Subject Underline Input */}
            <div className="w-full max-w-[280px] mb-8">
              <input
                id="timer-session-label"
                type="text"
                value={sessionLabel}
                onChange={(e) => setSessionLabel(e.target.value)}
                placeholder="What are you studying?"
                aria-label="Focus subject"
                maxLength={80}
                className="w-full bg-transparent text-[var(--header-primary)] placeholder:text-[var(--text-muted)]/60 text-[15px] font-medium text-center pb-2.5 border-0 border-b border-[var(--border-subtle)] focus:border-[var(--accent)] outline-none transition-colors"
              />
            </div>

            {/* Concentric Dial */}
            <div className="mb-9">
              <TimerDial
                durationSeconds={durationSeconds}
                remainingSeconds={remainingSeconds}
                elapsedSeconds={elapsedSeconds}
                isRunning={isRunning}
                isCompleted={isCompleted}
                isRinging={isRinging}
              />
            </div>

            {/* Ringing Banner */}
            <AnimatePresence>
              {isRinging && (
                <motion.div
                  initial={{ opacity: 0, y: 6 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -4 }}
                  transition={{ duration: 0.16 }}
                  className="mb-6 flex items-center gap-3 w-full max-w-sm justify-between py-3 border-y border-[var(--border-subtle)]"
                >
                  <div className="flex items-center gap-2.5">
                    <BellRing className="h-4 w-4 text-[var(--accent)] shrink-0" />
                    <span className="text-[13px] font-medium text-[var(--header-primary)]">
                      Session finished and saved.
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={dismissAlarm}
                    className="eco-btn-primary h-8 px-3.5 text-[12px] flex items-center gap-1.5 whitespace-nowrap shrink-0"
                  >
                    <BellOff className="h-3.5 w-3.5" />
                    Stop
                  </button>
                </motion.div>
              )}
            </AnimatePresence>

            {/* Primary Pill Action + Soft Reset */}
            <div className="flex items-center justify-center gap-3 mb-10">
              {!isRunning ? (
                <button
                  type="button"
                  onClick={startTimer}
                  disabled={isImpersonating}
                  className="eco-btn-primary h-12 min-w-[168px] px-7 text-[14px] flex items-center justify-center gap-2 whitespace-nowrap"
                >
                  <Play className="h-4 w-4 fill-current" />
                  {isCompleted ? 'Start again' : hasElapsed ? 'Resume' : 'Start timer'}
                </button>
              ) : (
                <button
                  type="button"
                  onClick={pauseTimer}
                  disabled={isSaving}
                  className="eco-btn-primary h-12 min-w-[168px] px-7 text-[14px] flex items-center justify-center gap-2 whitespace-nowrap"
                >
                  <Pause className="h-4 w-4 fill-current" />
                  {isSaving ? 'Saving...' : 'Pause'}
                </button>
              )}

              {(hasElapsed || isRunning || isCompleted) && (
                <button
                  type="button"
                  onClick={() => (isRunning ? saveAndResetTimer() : resetTimer())}
                  disabled={isSaving}
                  className="eco-btn-soft h-12 px-5 text-[14px] flex items-center justify-center gap-2 whitespace-nowrap"
                  title="Reset timer"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                  Reset
                </button>
              )}
            </div>

            {isImpersonating && (
              <p className="text-[12px] text-amber-500 font-medium text-center -mt-6 mb-6">
                Viewing as user — timer recording is disabled.
              </p>
            )}

            {/* Minimal Duration Controls */}
            <div className="w-full pt-6 border-t border-[var(--border-subtle)] space-y-5">
              <div className="flex items-center justify-center gap-5 sm:gap-6 flex-wrap">
                {PRESET_MINUTES.map((mins) => {
                  const active = targetMinutes === mins;
                  return (
                    <button
                      key={mins}
                      type="button"
                      disabled={!canAdjustDuration}
                      onClick={() => setDurationMinutes(mins)}
                      className={`relative pb-1.5 text-[13px] font-mono tabular-nums transition-colors cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed ${
                        active
                          ? 'text-[var(--header-primary)] font-semibold'
                          : 'text-[var(--text-muted)] hover:text-[var(--header-primary)]'
                      }`}
                    >
                      {mins}m
                      {active && (
                        <motion.span
                          layoutId="timer-preset-underline"
                          transition={{ duration: 0.16, ease: [0.16, 1, 0.3, 1] }}
                          className="absolute left-0 right-0 bottom-0 h-[2px] bg-[var(--accent)]"
                        />
                      )}
                    </button>
                  );
                })}
              </div>

              <div className="flex items-center justify-center gap-4">
                <button
                  type="button"
                  disabled={!canAdjustDuration || targetMinutes <= 1}
                  onClick={() => handleStepMinutes(-5)}
                  className="h-9 w-9 rounded-full bg-[var(--header-primary)]/[0.05] hover:bg-[var(--header-primary)]/[0.1] text-[var(--header-primary)] flex items-center justify-center transition-colors disabled:opacity-35 disabled:cursor-not-allowed cursor-pointer"
                  title="Decrease by 5 minutes"
                  aria-label="Decrease by 5 minutes"
                >
                  <Minus className="h-3.5 w-3.5" />
                </button>
                <div className="flex items-baseline gap-1.5 border-b border-[var(--border-subtle)] focus-within:border-[var(--accent)] pb-1 px-2 transition-colors">
                  <input
                    type="number"
                    min={1}
                    max={240}
                    disabled={!canAdjustDuration}
                    value={customMinutesInput}
                    onChange={(e) => setCustomMinutesInput(e.target.value)}
                    onBlur={handleApplyCustomMinutes}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') handleApplyCustomMinutes();
                    }}
                    className="w-12 bg-transparent text-center font-mono tabular-nums text-[15px] font-medium text-[var(--header-primary)] outline-none disabled:opacity-50"
                    aria-label="Custom timer minutes"
                  />
                  <span className="text-[12px] text-[var(--text-muted)]">min</span>
                </div>
                <button
                  type="button"
                  disabled={!canAdjustDuration || targetMinutes >= 240}
                  onClick={() => handleStepMinutes(5)}
                  className="h-9 w-9 rounded-full bg-[var(--header-primary)]/[0.05] hover:bg-[var(--header-primary)]/[0.1] text-[var(--header-primary)] flex items-center justify-center transition-colors disabled:opacity-35 disabled:cursor-not-allowed cursor-pointer"
                  title="Increase by 5 minutes"
                  aria-label="Increase by 5 minutes"
                >
                  <Plus className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>
          </div>
        </section>

        {/* Right Column: Clearly Separated Editorial Panels */}
        <aside className="lg:border-l border-t lg:border-t-0 border-[var(--border-subtle)] bg-[var(--bg-primary)]/40 px-6 py-8 sm:px-9 lg:px-10 lg:py-10 flex flex-col gap-6">
          {/* Today's Stats Panel */}
          <div className="eco-panel p-6 sm:p-7">
            <div className="flex items-baseline justify-between mb-5 pb-4 border-b border-[var(--border-subtle)]">
              <h2 className="text-[11px] font-semibold uppercase tracking-[0.12em] text-[var(--text-muted)]">
                Today&apos;s summary
              </h2>
              <span className="text-[12px] text-[var(--text-muted)]">
                {format(nowDate, 'EEE, MMM d')}
              </span>
            </div>

            <div className="grid grid-cols-3 gap-5 pb-5 border-b border-[var(--border-subtle)]">
              <div>
                <p className="font-mono tabular-nums text-[28px] sm:text-[32px] font-semibold tracking-tight text-[var(--header-primary)] leading-none">
                  {(liveTodayStudySeconds / 3600).toFixed(2)}
                </p>
                <p className="text-[12px] text-[var(--text-muted)] mt-2">
                  Hours studied
                </p>
              </div>

              <div>
                <p className="font-mono tabular-nums text-[28px] sm:text-[32px] font-semibold tracking-tight text-[var(--accent)] leading-none">
                  {todayPoints}
                </p>
                <p className="text-[12px] text-[var(--text-muted)] mt-2">
                  Points today
                </p>
              </div>

              <button
                type="button"
                onClick={onOpenLeaderboard}
                className={`text-left group ${onOpenLeaderboard ? 'cursor-pointer' : ''}`}
              >
                <p className="font-mono tabular-nums text-[28px] sm:text-[32px] font-semibold tracking-tight text-[var(--header-primary)] group-hover:text-[var(--accent)] transition-colors leading-none">
                  {rankInfo.rank > 0 ? `#${String(rankInfo.rank).padStart(2, '0')}` : '--'}
                </p>
                <p className="text-[12px] text-[var(--text-muted)] mt-2">
                  Rank{rankInfo.total > 0 ? ` · ${rankInfo.total}` : ''}
                </p>
              </button>
            </div>

            <p className="text-[12px] text-[var(--text-muted)] font-mono tabular-nums mt-4">
              {formatDurationCompact(liveTodayStudySeconds)} logged today
              {unloggedSeconds >= 1
                ? ` · +${formatDurationCompact(unloggedSeconds)} active`
                : ''}
            </p>
          </div>

          {/* Today's Tasks Panel */}
          <div className="eco-panel p-6 sm:p-7 flex-1 flex flex-col min-h-0">
            <div className="flex items-center justify-between gap-2 mb-4 pb-4 border-b border-[var(--border-subtle)]">
              <div className="flex items-baseline gap-2.5 min-w-0">
                <h2 className="text-[11px] font-semibold uppercase tracking-[0.12em] text-[var(--text-muted)]">
                  Today&apos;s tasks
                </h2>
                <span className="text-[12px] font-mono tabular-nums text-[var(--text-muted)]">
                  {completedCount}/{totalCount} · {taskProgress}%
                </span>
              </div>
              {onOpenTasks && (
                <button
                  type="button"
                  onClick={() => {
                    soundService.play(SOUNDS.CLICK);
                    onOpenTasks();
                  }}
                  className="text-[13px] font-medium text-[var(--accent)] hover:opacity-80 flex items-center gap-0.5 whitespace-nowrap shrink-0 cursor-pointer"
                >
                  Open all <ChevronRight className="w-3.5 h-3.5" />
                </button>
              )}
            </div>

            {/* Quiet hairline progress track */}
            <div className="h-[2px] w-full bg-[var(--border-subtle)] overflow-hidden mb-5">
              <div
                className="h-full bg-[var(--accent)] transition-[width] duration-300"
                style={{ width: `${taskProgress}%` }}
              />
            </div>

            {/* Underline Quick-Add */}
            <form onSubmit={handleQuickAddTodo} className="flex items-center gap-3 mb-5">
              <input
                type="text"
                value={quickTodoText}
                onChange={(e) => setQuickTodoText(e.target.value)}
                disabled={isImpersonating}
                placeholder="Add a task for today..."
                className="eco-field flex-1 min-w-0 text-[14px]"
              />
              <button
                type="submit"
                disabled={!quickTodoText.trim() || isImpersonating}
                className="eco-btn-soft h-9 px-4 text-[13px] shrink-0 whitespace-nowrap"
                title="Add task"
                aria-label="Add task"
              >
                Add
              </button>
            </form>

            {displayTodos.length === 0 ? (
              <p className="text-[13px] text-[var(--text-muted)] py-8">
                Nothing scheduled for today yet. Add your first task above.
              </p>
            ) : (
              <div className="divide-y divide-[var(--border-subtle)] border-t border-[var(--border-subtle)] max-h-[340px] overflow-y-auto custom-scrollbar">
                {displayTodos.map((todo) => {
                  const isFromYesterday = getTodoBucket(todo, nowDate) === 'yesterday';
                  return (
                    <button
                      key={todo.id}
                      type="button"
                      disabled={isImpersonating}
                      onClick={() => handleQuickToggleTodo(todo.id, todo.completed)}
                      className="w-full py-3.5 flex items-center gap-3 text-left transition-opacity hover:opacity-80 cursor-pointer"
                    >
                      {todo.completed ? (
                        <CheckCircle2 className="w-[18px] h-[18px] text-[var(--accent)] shrink-0" />
                      ) : (
                        <Circle className="w-[18px] h-[18px] text-[var(--text-muted)]/70 shrink-0" />
                      )}
                      <span
                        className={`text-[14px] truncate flex-1 ${
                          todo.completed
                            ? 'text-[var(--text-muted)] line-through opacity-65'
                            : 'text-[var(--header-primary)]'
                        }`}
                      >
                        {todo.text}
                      </span>
                      {isFromYesterday && !todo.completed && (
                        <span className="text-[11px] text-amber-500 shrink-0 font-medium">
                          Yesterday
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        </aside>
      </main>
    </div>
  );
}
