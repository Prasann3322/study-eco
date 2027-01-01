import React, { createContext, useContext, useState, useEffect, useCallback, useRef } from 'react';
import { Capacitor } from '@capacitor/core';
import { syncNativeTimerNotification } from '../lib/native-timer-notifications';
import { format } from 'date-fns';
import { collection, doc, onSnapshot } from 'firebase/firestore';
import { db } from '../lib/firebase';
import { useAuth } from './AuthContext';
import { timerAlarm } from '../lib/timerAudio';
import { updateDailyScore } from '../lib/daily-score';

export interface StudySessionLog {
  id: string;
  label: string;
  durationSeconds: number;
  loggedAt: number; // Date.now()
  status: 'completed' | 'paused' | 'saved';
}

interface PersistedTimerState {
  durationSeconds: number;
  accumulatedSeconds: number;
  loggedSecondsInSession: number;
  startedAt: number | null;
  isRunning: boolean;
  isCompleted: boolean;
  sessionLabel: string;
  dateStr: string;
}

interface StudyTimerContextType {
  durationSeconds: number;
  remainingSeconds: number;
  elapsedSeconds: number;
  unloggedSeconds: number;
  isRunning: boolean;
  isCompleted: boolean;
  isRinging: boolean;
  isSaving: boolean;
  sessionLabel: string;
  todayDateStr: string;
  todayStudySeconds: number; // Committed in Firestore for today
  liveTodayStudySeconds: number; // Committed + active unlogged seconds
  todaySessions: StudySessionLog[];
  lastSaveMessage: string | null;
  isMuted: boolean;
  setDurationMinutes: (minutes: number) => void;
  setSessionLabel: (label: string) => void;
  toggleMute: () => void;
  startTimer: () => void;
  pauseTimer: () => Promise<void>;
  saveAndResetTimer: () => Promise<void>;
  resetTimer: () => void;
  dismissAlarm: () => void;
}

const DEFAULT_DURATION_SECONDS = 15 * 60; // 15 minutes default
const MIN_MINUTES = 1;
const MAX_MINUTES = 240;

const StudyTimerContext = createContext<StudyTimerContextType | undefined>(undefined);

function getTimerStorageKey(uid: string) {
  return `study_eco_timer_v1_${uid}`;
}

function getSessionsStorageKey(uid: string, dateStr: string) {
  return `study_eco_timer_sessions_v1_${uid}_${dateStr}`;
}

function getMuteStorageKey() {
  return 'study_eco_timer_muted';
}

export function formatClock(totalSeconds: number): string {
  const safe = Math.max(0, Math.floor(totalSeconds));
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export function formatDurationCompact(totalSeconds: number): string {
  const safe = Math.max(0, Math.floor(totalSeconds));
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  if (mins === 0) return `${secs}s`;
  if (secs === 0) return `${mins}m`;
  return `${mins}m ${String(secs).padStart(2, '0')}s`;
}

function createInitialState(dateStr: string): PersistedTimerState {
  return {
    durationSeconds: DEFAULT_DURATION_SECONDS,
    accumulatedSeconds: 0,
    loggedSecondsInSession: 0,
    startedAt: null,
    isRunning: false,
    isCompleted: false,
    sessionLabel: '',
    dateStr,
  };
}

export const StudyTimerProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { user: authUser, impersonatedUser, roomId, loading: authLoading } = useAuth();
  const effectiveUser = impersonatedUser || authUser;
  const isImpersonating = !!impersonatedUser;
  const uid = effectiveUser?.uid || null;

  const [todayStr, setTodayStr] = useState(() => format(new Date(), 'yyyy-MM-dd'));
  const [state, setState] = useState<PersistedTimerState>(() => createInitialState(todayStr));
  const [loadedTimerUid, setLoadedTimerUid] = useState<string | null | undefined>(undefined);
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [isRinging, setIsRinging] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [todayStudySeconds, setTodayStudySeconds] = useState(0);
  const [todaySessions, setTodaySessions] = useState<StudySessionLog[]>([]);
  const [lastSaveMessage, setLastSaveMessage] = useState<string | null>(null);
  const [isMuted, setIsMuted] = useState(() => {
    try {
      return localStorage.getItem(getMuteStorageKey()) === 'true';
    } catch {
      return false;
    }
  });

  const stateRef = useRef(state);
  stateRef.current = state;
  const commitLockRef = useRef(false);
  const completionHandledRef = useRef(false);
  const saveMsgTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const prevTitleRef = useRef<string | null>(null);
  const profileCacheRef = useRef<{ displayName: string; photoURL: string | null }>({
    displayName: 'Student',
    photoURL: null,
  });

  const showSaveToast = useCallback((msg: string) => {
    setLastSaveMessage(msg);
    if (saveMsgTimeoutRef.current) clearTimeout(saveMsgTimeoutRef.current);
    saveMsgTimeoutRef.current = setTimeout(() => {
      setLastSaveMessage(null);
    }, 4500);
  }, []);

  // Load persisted timer & session log when user changes
  useEffect(() => {
    const currentDay = format(new Date(), 'yyyy-MM-dd');
    setTodayStr(currentDay);
    setLoadedTimerUid(uid);
    completionHandledRef.current = false;
    if (!uid) {
      timerAlarm.stopRing();
      setIsRinging(false);
      setState(createInitialState(currentDay));
      setTodaySessions([]);
      setTodayStudySeconds(0);
      return;
    }

    try {
      const savedRaw = localStorage.getItem(getTimerStorageKey(uid));
      if (savedRaw) {
        const parsed = JSON.parse(savedRaw) as PersistedTimerState;
        if (parsed && parsed.durationSeconds >= 60) {
          // If it's a new day and timer isn't running, reset session accumulators cleanly
          if (parsed.dateStr !== currentDay && !parsed.isRunning) {
            setState({
              ...createInitialState(currentDay),
              durationSeconds: parsed.durationSeconds,
              sessionLabel: parsed.sessionLabel || '',
            });
          } else {
            setState({
              ...parsed,
              accumulatedSeconds: Number(parsed.accumulatedSeconds) || 0,
              loggedSecondsInSession: Number(parsed.loggedSecondsInSession) || 0,
            });
            completionHandledRef.current = !!parsed.isCompleted;
          }
        }
      } else {
        setState(createInitialState(currentDay));
      }
    } catch {
      setState(createInitialState(currentDay));
    }

    try {
      const sessionsRaw = localStorage.getItem(getSessionsStorageKey(uid, currentDay));
      if (sessionsRaw) {
        const parsedSessions = JSON.parse(sessionsRaw) as StudySessionLog[];
        setTodaySessions(Array.isArray(parsedSessions) ? parsedSessions : []);
      } else {
        setTodaySessions([]);
      }
    } catch {
      setTodaySessions([]);
    }
  }, [uid]);

  // Native Android alarm follows the persisted wall-clock deadline, not React ticks.
  // On completion do not cancel the already scheduled OS notification.
  useEffect(() => {
    if (authLoading || loadedTimerUid !== uid) return;
    if (!uid || isImpersonating) {
      void syncNativeTimerNotification(null);
      return;
    }
    if (state.isCompleted) return;
    const deadline = state.isRunning && state.startedAt
      ? state.startedAt + (state.durationSeconds - state.accumulatedSeconds) * 1000
      : null;
    void syncNativeTimerNotification(deadline, isMuted);
  }, [uid, loadedTimerUid, authLoading, isImpersonating, state.isRunning, state.startedAt,
      state.durationSeconds, state.accumulatedSeconds, state.isCompleted, isMuted]);

  // Persist timer state changes
  useEffect(() => {
    if (!uid || loadedTimerUid !== uid) return;
    try {
      localStorage.setItem(getTimerStorageKey(uid), JSON.stringify(state));
    } catch {
      // ignore quota errors
    }
  }, [uid, loadedTimerUid, state]);

  // Persist session log
  const appendSessionLog = useCallback((entry: StudySessionLog) => {
    if (!uid) return;
    const currentDay = format(new Date(), 'yyyy-MM-dd');
    setTodaySessions((prev) => {
      const next = [entry, ...prev].slice(0, 30);
      try {
        localStorage.setItem(getSessionsStorageKey(uid, currentDay), JSON.stringify(next));
      } catch {
        // ignore storage errors
      }
      return next;
    });
  }, [uid]);

  // Sync today's committed study time & profile metadata from Firestore
  useEffect(() => {
    if (!uid || !roomId) return;

    const unsubProfile = onSnapshot(
      doc(db, 'users', uid),
      (snap) => {
        if (snap.exists()) {
          const data = snap.data();
          profileCacheRef.current = {
            displayName: data.displayName || effectiveUser?.displayName || 'Student',
            photoURL: data.photoURL || effectiveUser?.photoURL || null,
          };
        }
      },
      () => {}
    );

    const statsRef = doc(db, 'rooms', roomId, 'users', uid, 'dailyStats', todayStr);
    const unsubStats = onSnapshot(
      statsRef,
      (snap) => {
        if (snap.exists()) {
          const data = snap.data();
          if (typeof data.studySeconds === 'number' && Number.isFinite(data.studySeconds)) {
            setTodayStudySeconds(Math.max(0, Math.round(data.studySeconds)));
          } else {
            const hrs = parseFloat(data.studyHours?.toString() || '0') || 0;
            setTodayStudySeconds(Math.max(0, Math.round(hrs * 3600)));
          }
        } else {
          setTodayStudySeconds(0);
        }
      },
      () => {}
    );

    return () => {
      unsubProfile();
      unsubStats();
    };
  }, [uid, roomId, todayStr]);

  // Scores are independent of the timer running state and the currently open screen.
  useEffect(() => {
    if (!uid || !roomId || isImpersonating) return;
    let closed = false;
    let running = false;
    let dirty = false;
    const refresh = async () => {
      if (closed) return;
      dirty = true;
      if (running) return;
      running = true;
      try {
        while (dirty && !closed) {
          dirty = false;
          await updateDailyScore({ uid, roomId, date: todayStr, ...profileCacheRef.current });
        }
      } catch (err) {
        console.warn('[DailyScore] Failed to synchronize daily score:', err);
      } finally {
        running = false;
        if (dirty && !closed) void refresh();
      }
    };
    // Wait for confirmed data, not incomplete cached snapshots or unacknowledged timestamps.
    const onConfirmed = (snap: { metadata: { fromCache: boolean; hasPendingWrites: boolean } }) => {
      if (!snap.metadata.fromCache && !snap.metadata.hasPendingWrites) void refresh();
    };
    const onError = (err: unknown) => console.warn('[DailyScore] Listener failed:', err);
    const options = { includeMetadataChanges: true };
    const unsubscribers = [
      onSnapshot(collection(db, 'rooms', roomId, 'users', uid, 'todos'), options, onConfirmed, onError),
      onSnapshot(doc(db, 'rooms', roomId, 'config', 'metrics'), options, onConfirmed, onError),
      onSnapshot(doc(db, 'rooms', roomId, 'users', uid, 'dailyStats', todayStr), options, onConfirmed, onError),
    ];
    return () => { closed = true; unsubscribers.forEach(unsubscribe => unsubscribe()); };
  }, [uid, roomId, todayStr, isImpersonating]);

  useEffect(() => {
    const updateDay = () => setTodayStr(format(new Date(), 'yyyy-MM-dd'));
    const interval = setInterval(updateDay, 15000);
    document.addEventListener('visibilitychange', updateDay);
    return () => {
      clearInterval(interval);
      document.removeEventListener('visibilitychange', updateDay);
    };
  }, []);

  // Commit unlogged elapsed seconds to Firestore (dailyStats + globalDailyStats)
  const commitStudySeconds = useCallback(
    async (deltaSecondsRaw: number, reason: 'completed' | 'paused' | 'saved', label: string) => {
      const deltaSeconds = Math.floor(deltaSecondsRaw);
      if (deltaSeconds <= 0 || !uid || !roomId || isImpersonating) return 0;

      // Avoid double writes during rapid pause/complete events
      if (commitLockRef.current) return 0;
      commitLockRef.current = true;
      setIsSaving(true);

      const dateObj = new Date();
      const dateStr = format(dateObj, 'yyyy-MM-dd');

      try {
        const updatedRecord = await updateDailyScore({
          uid, roomId, date: dateStr,
          displayName: profileCacheRef.current.displayName || effectiveUser?.displayName,
          photoURL: profileCacheRef.current.photoURL || effectiveUser?.photoURL,
        }, {}, deltaSeconds);
        const newTotalSeconds = Number(updatedRecord.studySeconds) || 0;

        setTodayStudySeconds(newTotalSeconds);
        appendSessionLog({
          id: `${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
          label: label.trim() || 'Study Session',
          durationSeconds: deltaSeconds,
          loggedAt: Date.now(),
          status: reason,
        });

        const formatted = formatDurationCompact(deltaSeconds);
        showSaveToast(`Recorded ${formatted} to today's study time`);
        return deltaSeconds;
      } catch (err) {
        console.error('[StudyTimer] Failed to save study time:', err);
        showSaveToast('Could not save study time — will retry on next action.');
        return 0;
      } finally {
        commitLockRef.current = false;
        setIsSaving(false);
      }
    },
    [uid, roomId, isImpersonating, effectiveUser?.displayName, effectiveUser?.photoURL, appendSessionLog, showSaveToast]
  );

  // Trigger completion alarm + notification + auto-save
  const triggerCompletion = useCallback(async () => {
    if (completionHandledRef.current) return;
    completionHandledRef.current = true;

    const current = stateRef.current;
    const totalElapsed = current.durationSeconds;
    const unlogged = Math.max(0, totalElapsed - current.loggedSecondsInSession);

    setState((prev) => ({
      ...prev,
      accumulatedSeconds: prev.durationSeconds,
      startedAt: null,
      isRunning: false,
      isCompleted: true,
      loggedSecondsInSession: prev.durationSeconds,
    }));

    setIsRinging(true);
    if (!isMuted) {
      timerAlarm.startRing(() => {
        setIsRinging(false);
      });
    } else {
      setTimeout(() => {
        setIsRinging(false);
      }, 2800);
    }

    // Browser notification if permitted (web only; never call window.Notification on Capacitor native)
    if (
      !Capacitor.isNativePlatform() &&
      typeof window !== 'undefined' &&
      'Notification' in window &&
      Notification.permission === 'granted'
    ) {
      try {
        new Notification("Time's up! Study session complete", {
          body: `${formatDurationCompact(unlogged || totalElapsed)} recorded to your study time.`,
          tag: 'study-eco-timer-complete',
        });
      } catch {
        // ignore notification errors in restricted contexts
      }
    }

    if (unlogged > 0) {
      await commitStudySeconds(unlogged, 'completed', current.sessionLabel);
    }
  }, [commitStudySeconds, isMuted]);

  // Wall-clock tick (works accurately even after switching browser tabs!)
  useEffect(() => {
    if (!state.isRunning || !state.startedAt) return;

    const checkTick = () => {
      const now = Date.now();
      setNowMs(now);
      const current = stateRef.current;
      if (!current.isRunning || !current.startedAt) return;
      const elapsed = current.accumulatedSeconds + (now - current.startedAt) / 1000;
      if (elapsed >= current.durationSeconds) {
        triggerCompletion();
      }
    };

    checkTick();
    const interval = setInterval(checkTick, 250);
    const handleVisibility = () => {
      if (document.visibilityState === 'visible') {
        checkTick();
      }
    };
    document.addEventListener('visibilitychange', handleVisibility);

    return () => {
      clearInterval(interval);
      document.removeEventListener('visibilitychange', handleVisibility);
    };
  }, [state.isRunning, state.startedAt, triggerCompletion]);

  // Compute derived live clock values
  const activeRunSeconds =
    state.isRunning && state.startedAt ? Math.max(0, (nowMs - state.startedAt) / 1000) : 0;
  const elapsedSeconds = Math.min(state.durationSeconds, state.accumulatedSeconds + activeRunSeconds);
  const remainingSeconds = Math.max(0, state.durationSeconds - elapsedSeconds);
  const unloggedSeconds = Math.max(0, elapsedSeconds - state.loggedSecondsInSession);
  const liveTodayStudySeconds = todayStudySeconds + Math.floor(unloggedSeconds);

  // Subtle tab title countdown while timer is actively running or ringing
  const remainingWholeSeconds = Math.floor(remainingSeconds);
  useEffect(() => {
    if (isRinging) {
      if (prevTitleRef.current === null && !document.title.includes('· study eco')) {
        prevTitleRef.current = document.title;
      }
      document.title = "Time's up! · study eco";
      return;
    }
    if (state.isRunning) {
      if (prevTitleRef.current === null && !document.title.includes('· study eco')) {
        prevTitleRef.current = document.title;
      }
      document.title = `${formatClock(remainingWholeSeconds)} · study eco`;
      return;
    }
    if (prevTitleRef.current !== null) {
      document.title = prevTitleRef.current;
      prevTitleRef.current = null;
    }
  }, [isRinging, state.isRunning, remainingWholeSeconds]);

  const setDurationMinutes = useCallback((minutes: number) => {
    const clamped = Math.min(MAX_MINUTES, Math.max(MIN_MINUTES, Math.round(minutes) || 15));
    if (stateRef.current.isRunning) return;
    timerAlarm.stopRing();
    setIsRinging(false);
    completionHandledRef.current = false;
    setState((prev) => ({
      ...prev,
      durationSeconds: clamped * 60,
      accumulatedSeconds: 0,
      loggedSecondsInSession: 0,
      startedAt: null,
      isRunning: false,
      isCompleted: false,
      dateStr: format(new Date(), 'yyyy-MM-dd'),
    }));
  }, []);

  const setSessionLabel = useCallback((label: string) => {
    setState((prev) => ({ ...prev, sessionLabel: label.slice(0, 80) }));
  }, []);

  const toggleMute = useCallback(() => {
    setIsMuted((prev) => {
      const next = !prev;
      try {
        localStorage.setItem(getMuteStorageKey(), String(next));
      } catch {
        // ignore
      }
      if (next) {
        timerAlarm.stopRing();
        setIsRinging(false);
      }
      return next;
    });
  }, []);

  const startTimer = useCallback(() => {
    timerAlarm.unlock();
    timerAlarm.stopRing();
    setIsRinging(false);

    const currentDay = format(new Date(), 'yyyy-MM-dd');
    setTodayStr(currentDay);

    setState((prev) => {
      // Starting fresh after a completed session
      if (prev.isCompleted || prev.accumulatedSeconds >= prev.durationSeconds) {
        completionHandledRef.current = false;
        return {
          ...prev,
          accumulatedSeconds: 0,
          loggedSecondsInSession: 0,
          startedAt: Date.now(),
          isRunning: true,
          isCompleted: false,
          dateStr: currentDay,
        };
      }
      if (prev.isRunning) return prev;
      return {
        ...prev,
        startedAt: Date.now(),
        isRunning: true,
        isCompleted: false,
        dateStr: currentDay,
      };
    });
    setNowMs(Date.now());
  }, []);

  const pauseTimer = useCallback(async () => {
    const current = stateRef.current;
    if (!current.isRunning || !current.startedAt) return;

    const now = Date.now();
    const totalElapsed = Math.min(
      current.durationSeconds,
      current.accumulatedSeconds + Math.max(0, (now - current.startedAt) / 1000)
    );
    const deltaToLog = Math.floor(Math.max(0, totalElapsed - current.loggedSecondsInSession));

    // Pause immediately in UI
    setState((prev) => ({
      ...prev,
      accumulatedSeconds: totalElapsed,
      startedAt: null,
      isRunning: false,
      loggedSecondsInSession: prev.loggedSecondsInSession + deltaToLog,
    }));
    setNowMs(now);

    // Automatically log elapsed study time on pause (e.g., 50m timer paused at 10m -> logs 10m!)
    if (deltaToLog >= 1) {
      const committed = await commitStudySeconds(deltaToLog, 'paused', current.sessionLabel);
      if (committed === 0 && !isImpersonating) {
        // Roll back logged marker so user can retry saving
        setState((prev) => ({
          ...prev,
          loggedSecondsInSession: Math.max(0, prev.loggedSecondsInSession - deltaToLog),
        }));
      }
    }
  }, [commitStudySeconds, isImpersonating]);

  const saveAndResetTimer = useCallback(async () => {
    timerAlarm.stopRing();
    setIsRinging(false);

    const current = stateRef.current;
    const now = Date.now();
    const activeExtra = current.isRunning && current.startedAt ? Math.max(0, (now - current.startedAt) / 1000) : 0;
    const totalElapsed = Math.min(current.durationSeconds, current.accumulatedSeconds + activeExtra);
    const deltaToLog = Math.floor(Math.max(0, totalElapsed - current.loggedSecondsInSession));

    completionHandledRef.current = false;
    setState((prev) => ({
      ...prev,
      accumulatedSeconds: 0,
      loggedSecondsInSession: 0,
      startedAt: null,
      isRunning: false,
      isCompleted: false,
      dateStr: format(new Date(), 'yyyy-MM-dd'),
    }));
    setNowMs(now);

    if (deltaToLog >= 1) {
      await commitStudySeconds(deltaToLog, 'saved', current.sessionLabel);
    }
  }, [commitStudySeconds]);

  const resetTimer = useCallback(() => {
    timerAlarm.stopRing();
    setIsRinging(false);
    completionHandledRef.current = false;
    setState((prev) => ({
      ...prev,
      accumulatedSeconds: 0,
      loggedSecondsInSession: 0,
      startedAt: null,
      isRunning: false,
      isCompleted: false,
      dateStr: format(new Date(), 'yyyy-MM-dd'),
    }));
  }, []);

  const dismissAlarm = useCallback(() => {
    timerAlarm.stopRing();
    setIsRinging(false);
  }, []);

  return (
    <StudyTimerContext.Provider
      value={{
        durationSeconds: state.durationSeconds,
        remainingSeconds,
        elapsedSeconds,
        unloggedSeconds,
        isRunning: state.isRunning,
        isCompleted: state.isCompleted,
        isRinging,
        isSaving,
        sessionLabel: state.sessionLabel,
        todayDateStr: todayStr,
        todayStudySeconds,
        liveTodayStudySeconds,
        todaySessions,
        lastSaveMessage,
        isMuted,
        setDurationMinutes,
        setSessionLabel,
        toggleMute,
        startTimer,
        pauseTimer,
        saveAndResetTimer,
        resetTimer,
        dismissAlarm,
      }}
    >
      {children}
    </StudyTimerContext.Provider>
  );
};

export const useStudyTimer = () => {
  const ctx = useContext(StudyTimerContext);
  if (!ctx) {
    throw new Error('useStudyTimer must be used within a StudyTimerProvider');
  }
  return ctx;
};
