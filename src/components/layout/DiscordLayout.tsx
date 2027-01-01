import { useState, useEffect, useRef, useCallback } from 'react';
import { Capacitor } from '@capacitor/core';
import Sidebar from '../chat/Sidebar';
import ChatArea from '../chat/ChatArea';
import GeminiAssistant from '../chat/GeminiAssistant';
import { useParams, useNavigate, useLocation } from 'react-router-dom';
import { auth, db, forceReconnect } from '../../lib/firebase';
import { collection, onSnapshot, query, orderBy, addDoc, updateDoc, serverTimestamp, doc, where } from 'firebase/firestore';
import { Channel, Message } from '../../types';
import AnnouncementsView from '../AnnouncementsView';
import Leaderboard from '../leaderboard/Leaderboard';
import TodayTargetView from '../TodayTargetView';
import { isToday, startOfDay, format } from 'date-fns';
import { getTodayScoringCounts, getTodoBucket, isActiveTodoForView } from '../../lib/todos';
import { ArrowLeft, Menu, Sparkles, User as UserIcon, Megaphone, Trophy, X, MessageSquare, UserCircle, LayoutDashboard, ChevronRight, Clock, Target, Zap, LogOut, ShieldAlert, ShieldCheck, Timer, Play, Pause, RotateCcw, BellOff, CheckCircle2, Circle, Plus, Minus, Volume2, VolumeX, Settings } from 'lucide-react';
import { ArcheryTarget } from '../Icons';
import { motion, AnimatePresence } from 'motion/react';
import { useNotificationContext } from '../../context/NotificationContext';
import { soundService, SOUNDS } from '../../lib/audio';
import { useAuth } from '../../context/AuthContext';
import { formatClock, useStudyTimer } from '../../context/StudyTimerContext';
import TimerDial from '../timer/TimerDial';
import StudyTimerPage from '../timer/StudyTimerPage';
import { useChannelMessages } from '../../hooks/useChannelMessages';

enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

enum MobileTab {
  HOME = 'home',
  CHAT = 'chat',
  TASKS = 'tasks',
  RANKS = 'ranks',
  PROFILE = 'profile'
}

function handleFirestoreError(error: unknown, operationType: OperationType, path: string | null) {
  const errInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
    },
    operationType,
    path
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

export default function DiscordLayout() {
  const navigate = useNavigate();
  const location = useLocation();
  
  // Mobile specific state
  const [activeTab, setActiveTab] = useState<MobileTab>(MobileTab.HOME);
  const [isChatSelectorOpen, setIsChatSelectorOpen] = useState(true);

  const { 
    hasNewAnnouncement, 
    markAnnouncementsAsRead, 
    setActiveChannelId, 
    requestPermission, 
    registerNavigate,
    unreadCounts
  } = useNotificationContext();
  const { user: authUser, impersonatedUser, impersonate, roomId, isAdmin } = useAuth();
  const {
    durationSeconds: timerDurationSeconds,
    remainingSeconds: timerRemainingSeconds,
    elapsedSeconds: timerElapsedSeconds,
    isRunning: isTimerRunning,
    isRinging: isTimerRinging,
    isCompleted: isTimerCompleted,
    isMuted: isTimerMuted,
    liveTodayStudySeconds,
    setDurationMinutes,
    toggleMute: toggleTimerMute,
    startTimer,
    pauseTimer,
    resetTimer,
    saveAndResetTimer,
    dismissAlarm,
    todayDateStr,
  } = useStudyTimer();
  
  // Effective User: If admin is impersonating, use the impersonated user's ID for data fetching
  const user = impersonatedUser || authUser;
  const isImpersonating = !!impersonatedUser;

  const [profile, setProfile] = useState<any>(null);
  const { channelId } = useParams();
  const [channels, setChannels] = useState<Channel[]>([]);
  const [activeChannel, setActiveChannel] = useState<Channel | null>(null);
  const {
    messages,
    hasMore: hasMoreMessages,
    isLoadingOlder: isLoadingOlderMessages,
    isInitialLoading: isInitialMessagesLoading,
    loadOlderMessages,
  } = useChannelMessages(roomId, activeChannel?.id);
  const [isSidebarOpen, setIsSidebarOpen] = useState(false);
  const [isGeminiOpen, setIsGeminiOpen] = useState(false);
  const [isAnnouncementsOpen, setIsAnnouncementsOpen] = useState(false);
  const [isLeaderboardOpen, setIsLeaderboardOpen] = useState(false);
  const [isTodayTargetOpen, setIsTodayTargetOpen] = useState(false);
  const [desktopShowChat, setDesktopShowChat] = useState(false);
  const [isOffline, setIsOffline] = useState(false);

  const isDesktopChatView = !!channelId || desktopShowChat;

  useEffect(() => {
    if (!channelId && location.pathname === '/') {
      setDesktopShowChat(false);
    }
  }, [channelId, location.pathname]);

  useEffect(() => {
    // Basic connectivity monitoring
    const handleOffline = () => setIsOffline(true);
    const handleOnline = () => setIsOffline(false);
    
    window.addEventListener('offline', handleOffline);
    window.addEventListener('online', handleOnline);
    
    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      setIsOffline(true);
    }
    
    return () => {
      window.removeEventListener('offline', handleOffline);
      window.removeEventListener('online', handleOnline);
    };
  }, []);

  // Compute total unread messages across existing room channels, ignoring the currently viewed channel
  const totalUnreadMessages = Object.entries(unreadCounts).reduce((total, [cid, count]) => {
    if (!count) return total;
    if (channels.length > 0 && !channels.some((c) => c.id === cid)) {
      return total;
    }
    const isViewingThisChannel =
      ((activeTab === MobileTab.CHAT && !isChatSelectorOpen) || isDesktopChatView) &&
      activeChannel?.id === cid;
    if (isViewingThisChannel) {
      return total;
    }
    return total + count;
  }, 0);

  // Stats for MobileHomeView
  const [todayTodos, setTodayTodos] = useState<any[]>([]);
  const [todayStats, setTodayStats] = useState<any>(null);
  const [rankInfo, setRankInfo] = useState({ rank: 0, percentile: 100 });

  useEffect(() => {
    if (!user || !roomId) return;
    const unsub = onSnapshot(
      doc(db, 'users', user.uid),
      (snap) => {
        if (snap.exists()) {
          setProfile(snap.data());
        }
      },
      (err) => {
        console.warn('[DiscordLayout] Profile subscription permission warning/error:', err);
      }
    );

    // Listen to todos under room structure
    const todosQ = query(collection(db, 'rooms', roomId, 'users', user.uid, 'todos'));
    const unsubTodos = onSnapshot(
      todosQ,
      (snap) => {
        const data = snap.docs.map(d => ({ id: d.id, ...d.data() }));
        setTodayTodos(data);
      },
      (err) => {
        console.warn('[DiscordLayout] Todos subscription permission warning/error:', err);
      }
    );

    // Listen to today's stats inside room sandbox
    const todayStr = todayDateStr;
    const statsDocRef = doc(db, 'rooms', roomId, 'users', user.uid, 'dailyStats', todayStr);
    const unsubStats = onSnapshot(
      statsDocRef,
      (snap) => {
        if (snap.exists()) setTodayStats(snap.data());
        else setTodayStats(null);
      },
      (err) => {
        console.warn('[DiscordLayout] Stats subscription permission warning/error:', err);
      }
    );

    // Rank calculation inside the room leaderboard
    const globalQ = query(collection(db, 'rooms', roomId, 'globalDailyStats'), where('date', '==', todayStr));
    const unsubGlobal = onSnapshot(
      globalQ,
      (snap) => {
        const allDailyStats = snap.docs.map(d => d.data());
        const sorted = allDailyStats.sort((a, b) => (b.dailyPointScore || 0) - (a.dailyPointScore || 0));
        const myIndex = sorted.findIndex(s => s.userId === user?.uid);
        
        if (myIndex !== -1) {
          const rank = myIndex + 1;
          const total = sorted.length;
          const percentile = Math.round((rank / total) * 100);
          setRankInfo({ rank, percentile });
        } else {
          setRankInfo({ rank: 0, percentile: 100 });
        }
      },
      (err) => {
        console.warn('[DiscordLayout] Global ranking subscription permission warning/error:', err);
      }
    );

    return () => {
      unsub();
      unsubTodos();
      unsubStats();
      unsubGlobal();
    };
  }, [user?.uid, roomId, todayDateStr]);

  const prevUrlChannelIdRef = useRef<string | undefined>(undefined);

  useEffect(() => {
    if (!roomId) return;
    // Bootstrap some channels if none exist inside room
    const q = query(collection(db, 'rooms', roomId, 'channels'), orderBy('name', 'asc'));
    const unsubscribe = onSnapshot(q, (snapshot) => {
      const channelData = snapshot.docs.map(doc => ({
        id: doc.id,
        ...doc.data()
      })) as Channel[];
      
      setChannels(channelData);

      if (channelData.length === 0) {
        // Create a default channel nested under the room document
        addDoc(collection(db, 'rooms', roomId, 'channels'), {
          name: 'general',
          description: 'The general channel for everyone',
          createdAt: serverTimestamp()
        });
      }

      if (channelId) {
        const found = channelData.find(c => c.id === channelId);
        if (found) {
          setActiveChannel(found);
          if (prevUrlChannelIdRef.current !== channelId) {
            setIsChatSelectorOpen(false);
          }
        }
      } else if (channelData.length > 0) {
        setActiveChannel((prev) => {
          if (prev && channelData.some((c) => c.id === prev.id)) return prev;
          return channelData[0];
        });
      }
      prevUrlChannelIdRef.current = channelId;
    }, (error) => handleFirestoreError(error, OperationType.LIST, `rooms/${roomId}/channels`));

    return () => unsubscribe();
  }, [channelId, roomId]);

  // Real phone/browser Back button & history-synced mobile navigation
  const ecoHistoryDepthRef = useRef(0);
  const mobileNavStateRef = useRef({
    activeTab,
    isChatSelectorOpen,
    isAnnouncementsOpen,
    isGeminiOpen,
  });
  mobileNavStateRef.current = {
    activeTab,
    isChatSelectorOpen,
    isAnnouncementsOpen,
    isGeminiOpen,
  };

  useEffect(() => {
    // Seed initial history entry once without disturbing React Router state keys
    if (typeof window !== 'undefined') {
      const current = window.history.state || {};
      if (!current.ecoMobile) {
        window.history.replaceState(
          {
            ...current,
            ecoMobile: true,
            ecoDepth: 0,
            mobileTab: MobileTab.HOME,
            isChatSelectorOpen: true,
            isAnnouncementsOpen: false,
            isGeminiOpen: false,
          },
          ''
        );
      } else {
        ecoHistoryDepthRef.current = Number(current.ecoDepth) || 0;
      }
    }

    const onPopState = (event: PopStateEvent) => {
      const st = event.state;
      if (st && st.ecoMobile) {
        ecoHistoryDepthRef.current = Number(st.ecoDepth) || 0;
        const nextTab = (st.mobileTab as MobileTab) || MobileTab.HOME;
        setActiveTab(nextTab);
        setIsChatSelectorOpen(st.isChatSelectorOpen !== false);
        setIsAnnouncementsOpen(Boolean(st.isAnnouncementsOpen));
        setIsGeminiOpen(Boolean(st.isGeminiOpen));
        setIsTodayTargetOpen(false);
        setIsLeaderboardOpen(false);
        if (nextTab !== MobileTab.CHAT) {
          setDesktopShowChat(false);
        }
      } else {
        ecoHistoryDepthRef.current = 0;
        setActiveTab(MobileTab.HOME);
        setIsChatSelectorOpen(true);
        setIsAnnouncementsOpen(false);
        setIsGeminiOpen(false);
        setIsTodayTargetOpen(false);
        setIsLeaderboardOpen(false);
        setDesktopShowChat(false);
      }
    };

    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  const pushMobileSnapshot = useCallback(
    (overrides: {
      mobileTab?: MobileTab;
      isChatSelectorOpen?: boolean;
      isAnnouncementsOpen?: boolean;
      isGeminiOpen?: boolean;
    }) => {
      const prev = mobileNavStateRef.current;
      const next = {
        mobileTab: overrides.mobileTab ?? prev.activeTab,
        isChatSelectorOpen: overrides.isChatSelectorOpen ?? prev.isChatSelectorOpen,
        isAnnouncementsOpen: overrides.isAnnouncementsOpen ?? prev.isAnnouncementsOpen,
        isGeminiOpen: overrides.isGeminiOpen ?? prev.isGeminiOpen,
      };

      const unchanged =
        next.mobileTab === prev.activeTab &&
        next.isChatSelectorOpen === prev.isChatSelectorOpen &&
        next.isAnnouncementsOpen === prev.isAnnouncementsOpen &&
        next.isGeminiOpen === prev.isGeminiOpen;

      setActiveTab(next.mobileTab);
      setIsChatSelectorOpen(next.isChatSelectorOpen);
      setIsAnnouncementsOpen(next.isAnnouncementsOpen);
      setIsGeminiOpen(next.isGeminiOpen);

      if (!unchanged && typeof window !== 'undefined' && window.innerWidth < 768) {
        const nextDepth = ecoHistoryDepthRef.current + 1;
        ecoHistoryDepthRef.current = nextDepth;
        window.history.pushState(
          {
            ...(window.history.state || {}),
            ecoMobile: true,
            ecoDepth: nextDepth,
            ...next,
          },
          ''
        );
      }
    },
    []
  );

  const navigateMobileTab = useCallback(
    (tab: MobileTab) => {
      setIsTodayTargetOpen(false);
      setIsLeaderboardOpen(false);
      if (tab !== MobileTab.CHAT) {
        setDesktopShowChat(false);
        if (channelId) {
          navigate('/', { replace: true });
        }
      }
      pushMobileSnapshot({
        mobileTab: tab,
        isChatSelectorOpen: tab === MobileTab.CHAT ? true : mobileNavStateRef.current.isChatSelectorOpen,
        isAnnouncementsOpen: false,
        isGeminiOpen: false,
      });
    },
    [pushMobileSnapshot, channelId, navigate]
  );

  const handleMobileBack = useCallback(() => {
    if (typeof window !== 'undefined' && window.innerWidth < 768 && ecoHistoryDepthRef.current > 0) {
      window.history.back();
      return;
    }
    setActiveTab(MobileTab.HOME);
    setIsChatSelectorOpen(true);
    setIsAnnouncementsOpen(false);
    setIsGeminiOpen(false);
    setIsTodayTargetOpen(false);
    setIsLeaderboardOpen(false);
    setDesktopShowChat(false);
    if (channelId) {
      navigate('/', { replace: true });
    }
  }, [channelId, navigate]);

  // Desktop modal sync
  useEffect(() => {
    if (typeof window !== 'undefined' && window.innerWidth >= 768) {
      if (isTodayTargetOpen) setActiveTab(MobileTab.TASKS);
      if (isLeaderboardOpen) setActiveTab(MobileTab.RANKS);
    }
  }, [isTodayTargetOpen, isLeaderboardOpen]);

  // Synchronize active channel and register navigation callback for background notifications
  useEffect(() => {
    registerNavigate((path) => navigate(path));
  }, [navigate, registerNavigate]);

  useEffect(() => {
    const checkIsMobile = () => typeof window !== 'undefined' && window.innerWidth < 768;
    const syncActiveChannel = () => {
      const isViewingChat = checkIsMobile()
        ? activeTab === MobileTab.CHAT && !isChatSelectorOpen
        : isDesktopChatView;
      setActiveChannelId(activeChannel && isViewingChat ? activeChannel.id : null);
    };

    syncActiveChannel();
    window.addEventListener('resize', syncActiveChannel);
    return () => {
      window.removeEventListener('resize', syncActiveChannel);
      setActiveChannelId(null);
    };
  }, [activeChannel?.id, activeTab, isChatSelectorOpen, isDesktopChatView, setActiveChannelId]);

  useEffect(() => {
    if (Capacitor.isNativePlatform()) return;
    if (typeof window !== 'undefined' && 'Notification' in window) {
      if (Notification.permission === 'default') {
        requestPermission().catch(err => {
          console.error('[BROWSER_NOTIF] Permission request failed:', err);
        });
      }
    }
  }, [requestPermission]);

  // Deep-link to open announcements modal if query param '?announcements=true' is in the URL
  useEffect(() => {
    const searchParams = new URLSearchParams(location.search);
    if (searchParams.get('announcements') === 'true') {
      setIsAnnouncementsOpen(true);
      // Clean up the query param without causing a hard reload
      const cleanUrl = window.location.pathname;
      window.history.replaceState({}, document.title, cleanUrl);
    }
  }, [location, setIsAnnouncementsOpen]);

  // Handle dynamic page title updates for study eco layouts
  useEffect(() => {
    const isMobile = window.innerWidth < 768;

    if (isTodayTargetOpen || (isMobile && activeTab === MobileTab.TASKS)) {
      document.title = "today's target";
    } else if (isLeaderboardOpen || (isMobile && activeTab === MobileTab.RANKS)) {
      document.title = "leaderboard";
    } else if (isAnnouncementsOpen) {
      document.title = "announcements";
    } else if (isMobile) {
      if (activeTab === MobileTab.HOME) {
        document.title = "study eco";
      } else if (activeTab === MobileTab.CHAT) {
        document.title = "chat";
      } else if (activeTab === MobileTab.PROFILE) {
        document.title = "profile";
      }
    } else {
      // Desktop
      if (isDesktopChatView) {
        document.title = "chat";
      } else {
        document.title = "study eco";
      }
    }
  }, [
    activeTab,
    isTodayTargetOpen,
    isLeaderboardOpen,
    isAnnouncementsOpen,
    channelId,
    isDesktopChatView
  ]);

  const [quickTodoText, setQuickTodoText] = useState('');
  const [heroMinutesInput, setHeroMinutesInput] = useState(() =>
    String(Math.round(timerDurationSeconds / 60))
  );

  useEffect(() => {
    setHeroMinutesInput(String(Math.round(timerDurationSeconds / 60)));
  }, [timerDurationSeconds]);

  const handleHeroApplyMinutes = () => {
    const parsed = parseInt(heroMinutesInput, 10);
    const currentMins = Math.round(timerDurationSeconds / 60);
    if (Number.isNaN(parsed)) {
      setHeroMinutesInput(String(currentMins));
      return;
    }
    const clamped = Math.min(240, Math.max(1, parsed));
    setDurationMinutes(clamped);
    setHeroMinutesInput(String(clamped));
  };

  const handleHeroStepMinutes = (delta: number) => {
    if (isTimerRunning) return;
    const currentMins = Math.round(timerDurationSeconds / 60);
    setDurationMinutes(Math.min(240, Math.max(1, currentMins + delta)));
  };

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
      console.warn('[DiscordLayout] Quick todo add warning:', err);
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
      console.warn('[DiscordLayout] Quick todo toggle warning:', err);
    }
  };

  const renderMobileHomeView = () => {
    const nowDate = new Date();
    const displayTodos = todayTodos.filter((t) => {
      if (!isActiveTodoForView(t)) return false;
      const bucket = getTodoBucket(t, nowDate);
      return bucket === 'today' || (bucket === 'yesterday' && !t.completed);
    });
    const { completed, total, progress: rawProgress } = getTodayScoringCounts(todayTodos, nowDate);
    const progress = Math.round(rawProgress);

    const targetMinutes = Math.round(timerDurationSeconds / 60);
    const accentColor = isTimerCompleted || isTimerRinging ? 'var(--accent)' : 'var(--accent)';

    return (
      <div className="flex-1 min-h-0 flex flex-col overflow-y-auto overflow-x-hidden custom-scrollbar bg-[var(--bg-primary)]">
        <div className="px-6 py-6 space-y-8 pb-32">
          {/* Open Hero Study Timer */}
          <section className="flex flex-col items-center relative">
            <button
              type="button"
              onClick={toggleTimerMute}
              className="absolute top-0 right-0 z-20 flex h-9 w-9 items-center justify-center rounded-full hover:bg-[var(--header-primary)]/[0.06] text-[var(--text-muted)] hover:text-[var(--header-primary)] transition-colors cursor-pointer"
              title={isTimerMuted ? 'Unmute bell' : 'Mute bell'}
              aria-label={isTimerMuted ? 'Unmute bell' : 'Mute bell'}
            >
              {isTimerMuted ? (
                <VolumeX className="w-4 h-4 text-rose-500" />
              ) : (
                <Volume2 className="w-4 h-4" />
              )}
            </button>

            <div className="relative z-10 mb-6 pt-2">
              <TimerDial
                durationSeconds={timerDurationSeconds}
                remainingSeconds={timerRemainingSeconds}
                elapsedSeconds={timerElapsedSeconds}
                isRunning={isTimerRunning}
                isCompleted={isTimerCompleted}
                isRinging={isTimerRinging}
                sizeClass="w-[244px] h-[244px]"
              />
            </div>

            {/* Pill Start/Pause + Reset */}
            <div className="w-full flex items-center justify-center gap-3 mb-7">
              {isTimerRinging ? (
                <button
                  type="button"
                  onClick={() => {
                    soundService.play(SOUNDS.CLICK);
                    dismissAlarm();
                  }}
                  className="eco-btn-primary h-12 min-w-[168px] px-7 text-[14px] flex items-center justify-center gap-2"
                >
                  <BellOff className="w-4 h-4" /> Stop
                </button>
              ) : (
                <button
                  type="button"
                  disabled={isImpersonating}
                  onClick={() => {
                    soundService.play(SOUNDS.CLICK);
                    if (isTimerRunning) pauseTimer();
                    else startTimer();
                  }}
                  className="eco-btn-primary h-12 min-w-[168px] px-7 text-[14px] flex items-center justify-center gap-2"
                >
                  {isTimerRunning ? (
                    <>
                      <Pause className="w-4 h-4 fill-current" /> Pause
                    </>
                  ) : (
                    <>
                      <Play className="w-4 h-4 fill-current" /> {timerElapsedSeconds >= 1 && !isTimerCompleted ? 'Resume' : 'Start timer'}
                    </>
                  )}
                </button>
              )}

              {(timerElapsedSeconds >= 1 || isTimerRunning || isTimerCompleted) && (
                <button
                  type="button"
                  onClick={() => {
                    soundService.play(SOUNDS.CLICK);
                    if (isTimerRunning) saveAndResetTimer();
                    else resetTimer();
                  }}
                  className="eco-btn-soft h-12 px-5 text-[14px] flex items-center justify-center gap-1.5 shrink-0"
                  title="Reset timer"
                >
                  <RotateCcw className="w-3.5 h-3.5" /> Reset
                </button>
              )}
            </div>

            {/* Minimal Underline Presets + Custom Minutes */}
            <div className="w-full border-t border-[var(--border-subtle)] pt-5 space-y-4">
              <div className="flex items-center justify-between gap-2">
                {[15, 25, 45, 50, 60, 90].map((mins) => (
                  <button
                    key={mins}
                    type="button"
                    disabled={isTimerRunning}
                    onClick={() => setDurationMinutes(mins)}
                    className={`relative pb-1.5 text-[12px] font-mono tabular-nums transition-colors cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed ${
                      targetMinutes === mins
                        ? 'text-[var(--header-primary)] font-semibold'
                        : 'text-[var(--text-muted)]'
                    }`}
                  >
                    {mins}m
                    {targetMinutes === mins && (
                      <span className="absolute left-0 right-0 bottom-0 h-[2px] bg-[var(--accent)]" />
                    )}
                  </button>
                ))}
              </div>

              <div className="flex items-center justify-center gap-4">
                <button
                  type="button"
                  disabled={isTimerRunning || targetMinutes <= 1}
                  onClick={() => handleHeroStepMinutes(-5)}
                  className="h-9 w-9 rounded-full bg-[var(--header-primary)]/[0.06] text-[var(--header-primary)] flex items-center justify-center transition-colors disabled:opacity-35 cursor-pointer"
                  aria-label="Decrease by 5 minutes"
                >
                  <Minus className="h-3.5 w-3.5" />
                </button>
                <div className="flex items-baseline gap-1 border-b border-[var(--border-subtle)] focus-within:border-[var(--accent)] pb-1 px-2">
                  <input
                    type="number"
                    min={1}
                    max={240}
                    disabled={isTimerRunning}
                    value={heroMinutesInput}
                    onChange={(e) => setHeroMinutesInput(e.target.value)}
                    onBlur={handleHeroApplyMinutes}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') handleHeroApplyMinutes();
                    }}
                    className="w-12 bg-transparent text-center font-mono tabular-nums text-[14px] font-medium text-[var(--header-primary)] outline-none disabled:opacity-50"
                    aria-label="Custom timer minutes"
                  />
                  <span className="text-[12px] text-[var(--text-muted)]">min</span>
                </div>
                <button
                  type="button"
                  disabled={isTimerRunning || targetMinutes >= 240}
                  onClick={() => handleHeroStepMinutes(5)}
                  className="h-9 w-9 rounded-full bg-[var(--header-primary)]/[0.06] text-[var(--header-primary)] flex items-center justify-center transition-colors disabled:opacity-35 cursor-pointer"
                  aria-label="Increase by 5 minutes"
                >
                  <Plus className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>
          </section>

          {/* Separated 3-Column Metrics Panel */}
          <section className="eco-panel p-5 grid grid-cols-3 gap-4 divide-x divide-[var(--border-subtle)]">
            <button
              type="button"
              onClick={() => {
                soundService.play(SOUNDS.CLICK);
                navigateMobileTab(MobileTab.RANKS);
              }}
              className="text-left cursor-pointer"
            >
              <p className="font-mono tabular-nums text-[22px] font-semibold text-[var(--header-primary)] leading-none">
                {rankInfo.rank > 0 ? `#${String(rankInfo.rank).padStart(2, '0')}` : '--'}
              </p>
              <p className="text-[11px] text-[var(--text-muted)] mt-1.5">Rank</p>
            </button>

            <div className="pl-4">
              <p className="font-mono tabular-nums text-[22px] font-semibold text-[var(--accent)] leading-none">
                {todayStats?.dailyPointScore || 0}
              </p>
              <p className="text-[11px] text-[var(--text-muted)] mt-1.5">Points</p>
            </div>

            <div className="pl-4 min-w-0">
              <p className="font-mono tabular-nums text-[22px] font-semibold text-[var(--header-primary)] leading-none truncate">
                {(liveTodayStudySeconds / 3600).toFixed(2)}h
              </p>
              <p className="text-[11px] text-[var(--text-muted)] mt-1.5">Studied</p>
            </div>
          </section>

          {/* Separated Today's Tasks Panel */}
          <section className="eco-panel p-5 space-y-4">
            <div className="flex items-center justify-between gap-2 pb-3 border-b border-[var(--border-subtle)]">
              <div className="flex items-baseline gap-2 min-w-0">
                <h2 className="text-[11px] font-semibold uppercase tracking-[0.12em] text-[var(--text-muted)]">Today&apos;s tasks</h2>
                <span className="text-[12px] font-mono tabular-nums text-[var(--text-muted)]">
                  {completed}/{total} · {progress}%
                </span>
              </div>
              <button
                type="button"
                onClick={() => {
                  soundService.play(SOUNDS.CLICK);
                  navigateMobileTab(MobileTab.TASKS);
                }}
                className="text-[13px] font-medium text-[var(--accent)] flex items-center gap-0.5 whitespace-nowrap shrink-0 cursor-pointer"
              >
                All <ChevronRight className="w-3.5 h-3.5" />
              </button>
            </div>

            <div className="h-[2px] w-full bg-[var(--border-subtle)] overflow-hidden">
              <div
                className="h-full bg-[var(--accent)] transition-[width] duration-300"
                style={{ width: `${progress}%` }}
              />
            </div>

            <form onSubmit={handleQuickAddTodo} className="flex items-center gap-3">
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
                className="eco-btn-soft h-9 px-4 text-[13px] shrink-0"
                title="Add task"
              >
                Add
              </button>
            </form>

            {displayTodos.length === 0 ? (
              <p className="text-[13px] text-[var(--text-muted)] py-4">
                No tasks scheduled for today yet.
              </p>
            ) : (
              <div className="divide-y divide-[var(--border-subtle)] border-t border-[var(--border-subtle)]">
                {displayTodos.slice(0, 4).map((todo) => {
                  const isFromYesterday = getTodoBucket(todo, nowDate) === 'yesterday';
                  return (
                    <button
                      key={todo.id}
                      type="button"
                      disabled={isImpersonating}
                      onClick={() => handleQuickToggleTodo(todo.id, todo.completed)}
                      className="w-full py-3 flex items-center gap-3 text-left transition-opacity hover:opacity-80 cursor-pointer"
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
          </section>
        </div>
      </div>
    );
  };

  return (
    <div className="flex flex-col md:flex-row h-screen h-[100dvh] w-full bg-[var(--bg-primary)] overflow-hidden relative">
      {/* Connectivity Banner */}
      <AnimatePresence>
        {isOffline && (
          <motion.div 
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: 'auto', opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
            className="z-[300] bg-[#ED4245] text-white py-2 px-4 text-[10px] font-black uppercase tracking-widest text-center flex items-center justify-center gap-3"
          >
            <ShieldAlert className="w-3.5 h-3.5" />
            <span>Connection unstable. App is in offline mode.</span>
            <button 
              onClick={() => {
                forceReconnect();
                if (navigator.onLine) setIsOffline(false);
              }}
              className="bg-white/20 hover:bg-white/30 px-2 py-0.5 rounded-md transition-colors"
            >
              Reconnect
            </button>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Impersonation Banner */}
      <AnimatePresence>
        {isImpersonating && (
          <motion.div 
            initial={{ y: -50 }}
            animate={{ y: 0 }}
            exit={{ y: -50 }}
            className="fixed top-0 left-0 right-0 z-[200] bg-[var(--accent)] text-[var(--accent-text-on)] px-5 py-2 flex items-center justify-between"
          >
            <div className="flex items-center gap-2.5 text-[13px]">
              <ShieldAlert className="w-4 h-4 shrink-0" />
              <span className="font-semibold">Viewing as {user?.displayName || user?.email}</span>
              <span className="hidden md:inline opacity-75">· Read-only</span>
            </div>
            <button 
              onClick={() => {
                impersonate(null);
                navigate('/admin/users');
              }}
              className="flex items-center gap-1.5 px-3.5 py-1 rounded-full bg-black/15 hover:bg-black/25 text-[12px] font-medium transition-colors cursor-pointer"
            >
              Exit view <LogOut className="w-3 h-3" />
            </button>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Desktop Minimal Rail */}
      <nav className="hidden md:flex relative w-[64px] bg-[var(--bg-secondary)] border-r border-[var(--border-subtle)] flex-col items-center py-4 gap-2 shrink-0 h-full z-50 pointer-events-auto">
        <button
          type="button"
          onClick={() => {
            soundService.play(SOUNDS.CLICK);
            navigate('/profile');
          }}
          className="w-10 h-10 rounded-full flex items-center justify-center text-[var(--header-primary)] cursor-pointer overflow-hidden relative bg-[var(--header-primary)]/[0.06] hover:opacity-90 transition-opacity touch-manipulation select-none"
          title="My Profile"
        >
          {profile?.photoURL || user?.photoURL ? (
            <img src={profile?.photoURL || user?.photoURL} alt="Profile" className="w-full h-full object-cover pointer-events-none" />
          ) : (
            <UserIcon className="w-4 h-4 text-[var(--text-muted)] pointer-events-none" />
          )}
          <span
            className={`pointer-events-none absolute bottom-0 right-0 w-2.5 h-2.5 rounded-full border-2 border-[var(--bg-secondary)] ${
              profile?.status === 'idle'
                ? 'bg-amber-400'
                : profile?.status === 'busy' || profile?.status === 'offline'
                  ? 'bg-rose-500'
                  : 'bg-[var(--accent)]'
            }`}
          />
        </button>

        <div className="w-6 h-[1px] bg-[var(--border-subtle)] my-2 pointer-events-none" />
        
        <button
          type="button"
          onClick={() => {
            soundService.play(SOUNDS.CLICK);
            setIsAnnouncementsOpen(true);
            markAnnouncementsAsRead();
          }}
          className="w-11 h-11 rounded-full flex items-center justify-center text-[var(--text-muted)] hover:text-[var(--header-primary)] hover:bg-[var(--header-primary)]/[0.06] transition-colors cursor-pointer relative touch-manipulation select-none"
          title="Announcements"
        >
          <Megaphone className="w-[18px] h-[18px] pointer-events-none" />
          {hasNewAnnouncement && (
            <span className="pointer-events-none absolute top-2.5 right-2.5 w-2 h-2 bg-rose-500 rounded-full" />
          )}
        </button>

        <button
          type="button"
          onClick={() => {
            soundService.play(SOUNDS.CLICK);
            setIsTodayTargetOpen(!isTodayTargetOpen);
          }}
          className={`w-11 h-11 rounded-full flex items-center justify-center transition-colors cursor-pointer touch-manipulation select-none ${
            isTodayTargetOpen
              ? 'text-[var(--accent)] bg-[var(--accent-soft)]'
              : 'text-[var(--text-muted)] hover:text-[var(--header-primary)] hover:bg-[var(--header-primary)]/[0.06]'
          }`}
          title="Today's Target"
        >
          <ArcheryTarget className="w-[18px] h-[18px] pointer-events-none" />
        </button>
        
        <button
          type="button"
          onClick={() => {
            soundService.play(SOUNDS.CLICK);
            setIsLeaderboardOpen(!isLeaderboardOpen);
          }}
          className={`w-11 h-11 rounded-full flex items-center justify-center transition-colors cursor-pointer touch-manipulation select-none ${
            isLeaderboardOpen
              ? 'text-[var(--accent)] bg-[var(--accent-soft)]'
              : 'text-[var(--text-muted)] hover:text-[var(--header-primary)] hover:bg-[var(--header-primary)]/[0.06]'
          }`}
          title="Leaderboard"
        >
          <Trophy className="w-[18px] h-[18px] pointer-events-none" />
        </button>

        <button
          type="button"
          onClick={() => {
            soundService.play(SOUNDS.CLICK);
            if (isDesktopChatView) {
              setDesktopShowChat(false);
              navigate('/');
            } else {
              setDesktopShowChat(true);
              if (activeChannel?.id) {
                navigate(`/channel/${activeChannel.id}`);
              }
            }
          }}
          className={`w-11 h-11 rounded-full flex items-center justify-center transition-colors cursor-pointer relative touch-manipulation select-none ${
            isDesktopChatView
              ? 'text-[var(--accent)] bg-[var(--accent-soft)]'
              : 'text-[var(--text-muted)] hover:text-[var(--header-primary)] hover:bg-[var(--header-primary)]/[0.06]'
          }`}
          title={isDesktopChatView ? 'Back to Study Timer' : 'Chat'}
        >
          <MessageSquare className="w-[18px] h-[18px] pointer-events-none" />
          {!isDesktopChatView && totalUnreadMessages > 0 && (
            <span className="pointer-events-none absolute top-2.5 right-2.5 w-2 h-2 bg-rose-500 rounded-full" />
          )}
        </button>

        <div className="mt-auto flex flex-col items-center gap-2">
          {isAdmin && (
            <button
              type="button"
              onClick={() => {
                soundService.play(SOUNDS.CLICK);
                navigate('/admin');
              }}
              className="w-11 h-11 rounded-full flex items-center justify-center text-amber-500 hover:bg-amber-500/10 transition-colors cursor-pointer touch-manipulation select-none"
              title="Admin Suite"
              aria-label="Admin Suite"
            >
              <ShieldCheck className="w-[18px] h-[18px] pointer-events-none" />
            </button>
          )}
          <button
            type="button"
            onClick={() => {
              soundService.play(SOUNDS.CLICK);
              navigate('/profile');
            }}
            className="w-11 h-11 rounded-full flex items-center justify-center text-[var(--text-muted)] hover:text-[var(--header-primary)] hover:bg-[var(--header-primary)]/[0.06] transition-colors cursor-pointer touch-manipulation select-none"
            title="Settings & Profile"
            aria-label="Settings and Profile"
          >
            <Settings className="w-[18px] h-[18px] pointer-events-none" />
          </button>
        </div>
      </nav>

      {/* PC Channel Sidebar (Shown on desktop only when Chat is open) */}
      {isDesktopChatView && (
        <aside className="hidden md:flex flex-col w-60 bg-[var(--bg-secondary)] shrink-0 h-full border-r border-[var(--border-subtle)]">
          <Sidebar 
            channels={channels} 
            activeChannelId={activeChannel?.id} 
            onChannelSelect={() => {}}
            onBrandClick={() => {
              soundService.play(SOUNDS.CLICK);
              setDesktopShowChat(false);
              navigate('/');
            }}
          />
        </aside>
      )}

      {/* Mobile Top Navigation */}
      {activeTab !== MobileTab.RANKS && activeTab !== MobileTab.TASKS && activeTab !== MobileTab.CHAT && (
        <div className="md:hidden flex h-14 bg-[var(--bg-primary)]/90 backdrop-blur-md border-b border-[var(--border-subtle)] items-center justify-between px-5 z-40 shrink-0 sticky top-0">
          <div className="flex items-center gap-2 min-w-0">
            <span className="text-[15px] font-semibold tracking-tight text-[var(--header-primary)] whitespace-nowrap">
              Study Eco
            </span>
            <span className="text-[var(--text-muted)]/40" aria-hidden="true">·</span>
            <span className="text-[12px] font-mono text-[var(--text-muted)] truncate">
              {activeTab === MobileTab.HOME && (roomId || 'Unassigned')}
              {activeTab === MobileTab.PROFILE && 'Profile'}
            </span>
          </div>
          <div className="flex items-center gap-1.5">
            {isAdmin && (
              <button 
                onClick={() => {
                  soundService.play(SOUNDS.CLICK);
                  navigate('/admin');
                }}
                className="w-9 h-9 flex items-center justify-center rounded-full text-amber-500 hover:bg-amber-500/10 transition-colors cursor-pointer"
                title="Go to Admin Panel"
              >
                <ShieldCheck className="w-[18px] h-[18px]" />
              </button>
            )}
            <button 
              type="button"
              onClick={() => {
                soundService.play(SOUNDS.CLICK);
                pushMobileSnapshot({ isAnnouncementsOpen: true });
                markAnnouncementsAsRead();
              }}
              className="w-9 h-9 flex items-center justify-center rounded-full hover:bg-[var(--header-primary)]/[0.06] text-[var(--text-muted)] relative transition-colors cursor-pointer"
              aria-label="Announcements"
            >
              <Megaphone className="w-[18px] h-[18px]" />
              {hasNewAnnouncement && (
                <span className="absolute top-2 right-2 w-2 h-2 bg-rose-500 rounded-full" />
              )}
            </button>
            <button 
              type="button"
              onClick={() => {
                soundService.play(SOUNDS.CLICK);
                pushMobileSnapshot({ isGeminiOpen: true });
              }}
              className="w-9 h-9 flex items-center justify-center rounded-full hover:bg-[var(--header-primary)]/[0.06] text-[var(--accent)] transition-colors cursor-pointer"
              aria-label="Open Assistant"
            >
              <Sparkles className="w-[18px] h-[18px]" />
            </button>
          </div>
        </div>
      )}

      <AnnouncementsView 
        isOpen={isAnnouncementsOpen} 
        onClose={handleMobileBack} 
      />

      <AnimatePresence>
        {isLeaderboardOpen && !isSidebarOpen && (
          <motion.div
            initial={{ opacity: 0, scale: 0.95 }}
            animate={{ opacity: 1, scale: 1 }}
            exit={{ opacity: 0, scale: 0.95 }}
            className="hidden md:flex fixed inset-0 z-[100] md:p-8 items-center justify-center bg-black/80 backdrop-blur-md"
          >
            <div className="w-full h-full md:max-w-7xl mx-auto flex flex-col shadow-2xl">
              <Leaderboard onClose={() => setIsLeaderboardOpen(false)} />
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      <AnimatePresence>
        {isTodayTargetOpen && (
          <motion.div
            initial={{ opacity: 0, scale: 0.95 }}
            animate={{ opacity: 1, scale: 1 }}
            exit={{ opacity: 0, scale: 0.95 }}
            className="hidden md:flex fixed inset-0 z-[100] md:p-8 items-center justify-center bg-black/80 backdrop-blur-md"
          >
            <div className="w-full h-full md:max-w-7xl mx-auto flex flex-col shadow-2xl rounded-2xl overflow-hidden">
              <TodayTargetView onClose={() => setIsTodayTargetOpen(false)} />
            </div>
          </motion.div>
        )}
      </AnimatePresence>
      
      <main className="flex-1 flex flex-col min-w-0 min-h-0 overflow-hidden relative h-full">
        <div className="flex-1 flex min-w-0 min-h-0 overflow-hidden relative h-full">
          <AnimatePresence mode="wait">
            {/* Mobile Home View */}
            {activeTab === MobileTab.HOME && (
              <motion.div
                key="home"
                initial={{ opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -8 }}
                transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
                className="md:hidden flex-1 flex flex-col min-h-0 h-full overflow-hidden pb-16"
              >
                {renderMobileHomeView()}
              </motion.div>
            )}

            {/* Mobile Chat Flow */}
            {activeTab === MobileTab.CHAT && (
              <motion.div
                key="chat"
                initial={{ opacity: 0, x: 18 }}
                animate={{ opacity: 1, x: 0 }}
                exit={{ opacity: 0, x: -18 }}
                transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
                className="md:hidden flex-1 flex flex-col pb-16 overflow-hidden min-h-0 h-full"
              >
                {isChatSelectorOpen ? (
                  <div className="flex-1 flex flex-col min-h-0 bg-[var(--bg-primary)]">
                    <div className="h-14 flex items-center gap-2.5 px-4 border-b border-[var(--border-subtle)] bg-[var(--bg-tertiary)]/95 backdrop-blur-md shrink-0">
                      <button
                        type="button"
                        onClick={handleMobileBack}
                        className="-ml-1 w-10 h-10 flex items-center justify-center rounded-xl text-[var(--header-primary)] hover:bg-[var(--bg-modifier-selected)] active:scale-95 transition-all cursor-pointer"
                        aria-label="Back to Home"
                      >
                        <ArrowLeft className="w-5 h-5" />
                      </button>
                      <h2 className="text-base font-bold text-[var(--header-primary)] tracking-tight">
                        Channels
                      </h2>
                    </div>
                    <div className="flex-1 overflow-y-auto min-h-0">
                      <Sidebar 
                        channels={channels} 
                        activeChannelId={activeChannel?.id} 
                        onChannelSelect={() => {
                          soundService.play(SOUNDS.CLICK);
                          pushMobileSnapshot({
                            mobileTab: MobileTab.CHAT,
                            isChatSelectorOpen: false,
                          });
                        }}
                      />
                    </div>
                  </div>
                ) : (
                  <div className="flex-1 flex flex-col min-h-0 bg-[var(--bg-primary)]">
                    <div className="h-14 flex items-center px-4 border-b border-[var(--border-subtle)] bg-[var(--bg-tertiary)]/95 backdrop-blur-md shrink-0">
                      <button
                        type="button"
                        onClick={handleMobileBack}
                        className="-ml-1 mr-2.5 w-10 h-10 flex items-center justify-center rounded-xl text-[var(--header-primary)] hover:bg-[var(--bg-modifier-selected)] active:scale-95 transition-all cursor-pointer"
                        aria-label="Back to Channels"
                      >
                        <ArrowLeft className="w-5 h-5" />
                      </button>
                      <div className="flex flex-col min-w-0">
                        <span className="font-bold text-sm text-[var(--header-primary)] leading-tight tracking-tight truncate">
                          # {activeChannel?.name}
                        </span>
                        <span className="text-[10px] font-medium text-[var(--text-muted)]">
                          {roomId || 'Room'}
                        </span>
                      </div>
                    </div>
                    <div className="flex-1 min-h-0 relative">
                      <ChatArea 
                        channel={activeChannel} 
                        messages={messages}
                        hasMore={hasMoreMessages}
                        isLoadingOlder={isLoadingOlderMessages}
                        isInitialLoading={isInitialMessagesLoading}
                        onLoadOlder={loadOlderMessages}
                        isGeminiOpen={isGeminiOpen}
                        onToggleGemini={() => pushMobileSnapshot({ isGeminiOpen: !isGeminiOpen })} 
                      />
                    </div>
                  </div>
                )}
              </motion.div>
            )}

            {/* Mobile Tasks View */}
            {activeTab === MobileTab.TASKS && (
              <motion.div
                key="tasks"
                initial={{ opacity: 0, x: 18 }}
                animate={{ opacity: 1, x: 0 }}
                exit={{ opacity: 0, x: -18 }}
                transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
                className="md:hidden flex-1 flex flex-col pb-16 min-h-0 h-full overflow-hidden"
              >
                <TodayTargetView onClose={handleMobileBack} />
              </motion.div>
            )}

            {/* Mobile Ranks View */}
            {activeTab === MobileTab.RANKS && (
              <motion.div
                key="ranks"
                initial={{ opacity: 0, x: 18 }}
                animate={{ opacity: 1, x: 0 }}
                exit={{ opacity: 0, x: -18 }}
                transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
                className="md:hidden flex-1 flex flex-col pb-16 min-h-0 h-full overflow-hidden"
              >
                <Leaderboard onClose={handleMobileBack} />
              </motion.div>
            )}
          </AnimatePresence>

          {/* Desktop View: Timer page by default, Chat when Chat icon or channel route is opened */}
          <div className="hidden md:flex flex-1 min-w-0 flex-col md:flex-row relative h-full">
            {isDesktopChatView ? (
              <ChatArea 
                channel={activeChannel} 
                messages={messages}
                hasMore={hasMoreMessages}
                isLoadingOlder={isLoadingOlderMessages}
                isInitialLoading={isInitialMessagesLoading}
                onLoadOlder={loadOlderMessages}
                isGeminiOpen={isGeminiOpen}
                onToggleGemini={() => setIsGeminiOpen(!isGeminiOpen)} 
              />
            ) : (
              <StudyTimerPage
                embedded
                onOpenTasks={() => setIsTodayTargetOpen(true)}
                onOpenLeaderboard={() => setIsLeaderboardOpen(true)}
                onOpenAssistant={() => setIsGeminiOpen(true)}
              />
            )}
          </div>
        </div>
        
        <AnimatePresence>
          {isGeminiOpen && (
            <motion.div 
              initial={{ x: '100%' }}
              animate={{ x: 0 }}
              exit={{ x: '100%' }}
              transition={{ type: 'spring', damping: 28, stiffness: 260 }}
              className="fixed inset-y-0 right-0 z-[120] w-full md:w-[450px] h-full shadow-2xl"
            >
              <div className="md:hidden fixed inset-0 bg-black/60 backdrop-blur-xs" onClick={handleMobileBack} />
              <GeminiAssistant 
                recentMessages={messages}
                onClose={handleMobileBack} 
              />
            </motion.div>
          )}
        </AnimatePresence>

        {/* Mobile Bottom Navigation — Minimal hairline dock */}
        <div className="md:hidden fixed bottom-0 left-0 right-0 h-16 bg-[var(--bg-primary)]/95 backdrop-blur-md border-t border-[var(--border-subtle)] flex items-stretch justify-around px-1 z-[60] pb-safe pointer-events-auto">
          {([
            { id: MobileTab.HOME, label: 'Home', Icon: LayoutDashboard },
            { id: MobileTab.CHAT, label: 'Chat', Icon: MessageSquare },
            { id: MobileTab.TASKS, label: 'Tasks', Icon: Target },
            { id: MobileTab.RANKS, label: 'Rank', Icon: Trophy },
          ] as const).map(({ id, label, Icon }) => {
            const isActive = activeTab === id;
            return (
              <button
                key={id}
                type="button"
                onClick={() => {
                  soundService.play(SOUNDS.CLICK);
                  navigateMobileTab(id);
                }}
                className={`relative flex-1 h-full flex flex-col items-center justify-center gap-1 transition-colors cursor-pointer touch-manipulation select-none ${
                  isActive ? 'text-[var(--accent)]' : 'text-[var(--text-muted)]'
                }`}
              >
                {isActive && (
                  <motion.span
                    layoutId="mobileNavGlow"
                    transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
                    className="pointer-events-none absolute top-0 w-7 h-[2px] bg-[var(--accent)]"
                  />
                )}
                <div className="relative pointer-events-none">
                  <Icon className="w-[19px] h-[19px] pointer-events-none" />
                  {id === MobileTab.CHAT && totalUnreadMessages > 0 && (
                    <span className="pointer-events-none absolute -top-[2px] -right-[3px] w-2 h-2 bg-rose-500 rounded-full border border-[var(--bg-primary)]" />
                  )}
                </div>
                <span className="pointer-events-none text-[10px] font-medium leading-none">{label}</span>
              </button>
            );
          })}

          <button 
            type="button"
            onClick={() => {
              soundService.play(SOUNDS.CLICK);
              navigate('/profile');
            }}
            className="flex-1 h-full flex flex-col items-center justify-center gap-1 text-[var(--text-muted)] transition-colors cursor-pointer touch-manipulation select-none"
          >
            <div className="relative pointer-events-none">
              <UserCircle className="w-[19px] h-[19px] pointer-events-none" />
              <span
                className={`pointer-events-none absolute -bottom-0.5 -right-0.5 w-2 h-2 rounded-full border border-[var(--bg-primary)] ${
                  profile?.status === 'idle'
                    ? 'bg-amber-400'
                    : profile?.status === 'busy' || profile?.status === 'offline'
                      ? 'bg-rose-500'
                      : 'bg-[var(--accent)]'
                }`}
              />
            </div>
            <span className="pointer-events-none text-[10px] font-medium leading-none">Profile</span>
          </button>
        </div>
      </main>
    </div>
  );
}

