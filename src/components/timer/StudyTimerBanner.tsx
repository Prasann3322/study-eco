import { AnimatePresence, motion } from 'motion/react';
import { BellOff, BellRing, CheckCircle2, Pause, Play, Timer } from 'lucide-react';
import { useLocation, useNavigate } from 'react-router-dom';
import { formatClock, useStudyTimer } from '../../context/StudyTimerContext';
import { useAuth } from '../../context/AuthContext';

export default function StudyTimerBanner() {
  const { user } = useAuth();
  const location = useLocation();
  const navigate = useNavigate();
  const {
    isRunning,
    isRinging,
    isCompleted,
    remainingSeconds,
    lastSaveMessage,
    dismissAlarm,
    pauseTimer,
    startTimer,
  } = useStudyTimer();

  if (!user) return null;
  const onTimerPage = location.pathname === '/timer' || location.pathname === '/';
  const showRingingBanner = isRinging;
  const showSavedToast = Boolean(lastSaveMessage) && !showRingingBanner;
  const showFloatingTimer = isRunning && !onTimerPage && !showRingingBanner;

  return (
    <div className="pointer-events-none fixed top-4 right-4 z-[250] flex flex-col items-end gap-2 max-w-[calc(100vw-2rem)]">
      <AnimatePresence>
        {showRingingBanner && (
          <motion.div
            key="ring-banner"
            initial={{ opacity: 0, y: -12 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -12 }}
            transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
            className="pointer-events-auto flex items-center gap-3 rounded-full border border-[var(--border-subtle)] bg-[var(--bg-secondary)]/95 backdrop-blur-md pl-4 pr-2 py-2 text-[var(--header-primary)]"
          >
            <BellRing className="h-4 w-4 shrink-0 text-[var(--accent)]" />
            <div className="min-w-0 pr-1">
              <p className="text-[13px] font-medium leading-tight">Session complete</p>
              <p className="text-[11px] text-[var(--text-muted)]">Saved to today&apos;s hours</p>
            </div>
            <button
              onClick={dismissAlarm}
              className="eco-btn-primary h-8 px-3.5 text-[12px] flex items-center gap-1.5 whitespace-nowrap shrink-0"
            >
              <BellOff className="h-3.5 w-3.5" />
              Dismiss
            </button>
          </motion.div>
        )}

        {showSavedToast && (
          <motion.div
            key="save-toast"
            initial={{ opacity: 0, y: -10 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -10 }}
            transition={{ duration: 0.16 }}
            className="pointer-events-auto flex items-center gap-2 rounded-full border border-[var(--border-subtle)] bg-[var(--bg-secondary)]/95 backdrop-blur-md px-4 py-2 text-[12px] font-medium text-[var(--header-primary)]"
          >
            <CheckCircle2 className="h-4 w-4 shrink-0 text-[var(--accent)]" />
            <span>{lastSaveMessage}</span>
          </motion.div>
        )}

        {showFloatingTimer && (
          <motion.div
            key="floating-timer"
            initial={{ opacity: 0, y: -10 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -10 }}
            transition={{ duration: 0.16 }}
            className="pointer-events-auto hidden md:flex items-center gap-2 rounded-full border border-[var(--border-subtle)] bg-[var(--bg-secondary)]/95 backdrop-blur-md pl-3.5 pr-1.5 py-1.5 text-[var(--header-primary)]"
          >
            <button
              onClick={() => navigate('/')}
              className="flex items-center gap-2 text-left hover:opacity-75 transition-opacity cursor-pointer"
              title="Open Study Timer"
            >
              <Timer className="h-3.5 w-3.5 text-[var(--accent)] shrink-0" />
              <span className="font-mono text-[13px] font-medium tabular-nums">
                {formatClock(remainingSeconds)}
              </span>
            </button>
            <button
              onClick={isRunning ? pauseTimer : startTimer}
              className="flex h-7 w-7 items-center justify-center rounded-full bg-[var(--header-primary)]/[0.06] text-[var(--header-primary)] hover:bg-[var(--accent)] hover:text-[var(--accent-text-on)] transition-colors cursor-pointer"
              title={isRunning ? 'Pause & Log Time' : isCompleted ? 'Restart Timer' : 'Resume Timer'}
            >
              {isRunning ? <Pause className="h-3 w-3" /> : <Play className="h-3 w-3" />}
            </button>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
