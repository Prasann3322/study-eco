import { useState, useEffect } from 'react';
import Sidebar from '../chat/Sidebar';
import ChatArea from '../chat/ChatArea';
import GeminiAssistant from '../chat/GeminiAssistant';
import { useParams, useNavigate, useLocation } from 'react-router-dom';
import { auth, db, forceReconnect } from '../../lib/firebase';
import { collection, onSnapshot, query, orderBy, addDoc, serverTimestamp, doc, where } from 'firebase/firestore';
import { Channel, Message } from '../../types';
import AnnouncementsView from '../AnnouncementsView';
import Leaderboard from '../leaderboard/Leaderboard';
import TodayTargetView from '../TodayTargetView';
import { isToday, startOfDay, format } from 'date-fns';
import { Menu, Sparkles, User as UserIcon, Megaphone, Trophy, X, MessageSquare, UserCircle, LayoutDashboard, ChevronRight, Clock, Target, Zap, LogOut, ShieldAlert, ShieldCheck } from 'lucide-react';
import { ArcheryTarget } from '../Icons';
import { motion, AnimatePresence } from 'motion/react';
import { useNotificationContext } from '../../context/NotificationContext';
import { soundService, SOUNDS } from '../../lib/audio';
import { useAuth } from '../../context/AuthContext';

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
  
  // Effective User: If admin is impersonating, use the impersonated user's ID for data fetching
  const user = impersonatedUser || authUser;
  const isImpersonating = !!impersonatedUser;

  const [profile, setProfile] = useState<any>(null);
  const { channelId } = useParams();
  const [channels, setChannels] = useState<Channel[]>([]);
  const [activeChannel, setActiveChannel] = useState<Channel | null>(null);
  const [messages, setMessages] = useState<Message[]>([]);
  const [isSidebarOpen, setIsSidebarOpen] = useState(false);
  const [isGeminiOpen, setIsGeminiOpen] = useState(false);
  const [isAnnouncementsOpen, setIsAnnouncementsOpen] = useState(false);
  const [isLeaderboardOpen, setIsLeaderboardOpen] = useState(false);
  const [isTodayTargetOpen, setIsTodayTargetOpen] = useState(false);
  const [isOffline, setIsOffline] = useState(false);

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

  // Compute total unread messages across all channels, ignoring the current one if active
  const totalUnreadMessages = Object.entries(unreadCounts).reduce((total, [cid, count]) => {
    if (activeTab === MobileTab.CHAT && activeChannel?.id === cid) {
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
    const todayStr = format(new Date(), 'yyyy-MM-dd');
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
  }, [user?.uid, roomId]);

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
          setIsChatSelectorOpen(false);
        }
      } else if (channelData.length > 0) {
        setActiveChannel(channelData[0]);
      }
    }, (error) => handleFirestoreError(error, OperationType.LIST, `rooms/${roomId}/channels`));

    return () => unsubscribe();
  }, [channelId, roomId]);

  useEffect(() => {
    if (!activeChannel || !roomId) return;

    const q = query(
      collection(db, 'rooms', roomId, 'channels', activeChannel.id, 'messages'),
      orderBy('createdAt', 'asc')
    );

    const unsubscribe = onSnapshot(q, (snapshot) => {
      const msgs = snapshot.docs.map(doc => ({
        id: doc.id,
        ...doc.data()
      })) as Message[];
      setMessages(msgs);
    }, (error) => handleFirestoreError(error, OperationType.LIST, `rooms/${roomId}/channels/${activeChannel.id}/messages`));

    return () => unsubscribe();
  }, [activeChannel, roomId]);

  // Handle cross-tab navigation
  useEffect(() => {
    if (isTodayTargetOpen) setActiveTab(MobileTab.TASKS);
    if (isLeaderboardOpen) setActiveTab(MobileTab.RANKS);
  }, [isTodayTargetOpen, isLeaderboardOpen]);

  // Synchronize active channel and register navigation callback for background notifications
  useEffect(() => {
    registerNavigate((path) => navigate(path));
  }, [navigate, registerNavigate]);

  useEffect(() => {
    if (activeChannel) {
      setActiveChannelId(activeChannel.id);
    } else {
      setActiveChannelId(null);
    }
    return () => {
      setActiveChannelId(null);
    };
  }, [activeChannel?.id, setActiveChannelId]);

  useEffect(() => {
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
      if (channelId) {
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
    channelId
  ]);

  const MobileHomeView = () => {
    const activeTodos = todayTodos.filter(t => {
      const createdDate = t.createdAt ? (t.createdAt.toDate ? t.createdAt.toDate() : new Date(t.createdAt)) : new Date();
      if (t.completed) {
        const completedDate = t.completedAt ? (t.completedAt.toDate ? t.completedAt.toDate() : new Date(t.completedAt)) : createdDate;
        return isToday(completedDate);
      }
      return true;
    });

    const getEffectiveDueDate = (todo: any) => {
      if (!todo.createdAt || todo.dueDate === 'someday' || !todo.dueDate) return todo.dueDate || 'someday';
      const createdDate = startOfDay(todo.createdAt.toDate ? todo.createdAt.toDate() : new Date(todo.createdAt));
      const today = startOfDay(new Date());
      
      if (todo.dueDate === 'tomorrow') return today > createdDate ? 'today' : 'tomorrow';
      if (todo.dueDate === 'today') return today > createdDate ? 'overdue' : 'today';
      return todo.dueDate;
    };

    const strictlyTodayTodos = activeTodos.filter(t => getEffectiveDueDate(t) === 'today');

    const completed = strictlyTodayTodos.filter(t => t.completed).length;
    const total = strictlyTodayTodos.length;
    const progress = total > 0 ? Math.round((completed / total) * 100) : 0;
    const remaining = total - completed;

    return (
      <div className="flex-1 flex flex-col pt-2 overflow-y-auto custom-scrollbar bg-gradient-to-b from-[var(--bg-tertiary)] to-[var(--bg-primary)]">
        <div className="px-6 space-y-6 pb-32">
          {/* Hero Welcome */}
          <div className="space-y-1">
            <h1 className="text-xl font-bold text-[var(--header-primary)] tracking-tight">
              {profile?.displayName || roomId || 'global'}
            </h1>
            <div className="text-[10px] text-[var(--text-muted)] mt-1 font-mono uppercase bg-[var(--bg-secondary)] px-2 py-0.5 rounded border border-[var(--border-subtle)] inline-block">
              Room ID: <span className="text-[var(--header-primary)] font-bold">{roomId || 'global'}</span>
            </div>
            <p className="text-[9px] font-bold text-[var(--text-muted)] uppercase tracking-widest mt-2 flex items-center gap-2">
              <Clock className="w-2.5 h-2.5" />
              System Online • {new Date().toLocaleDateString('en-US', { month: 'long', day: 'numeric' })}
            </p>
          </div>

          {/* Mission Progress Card - Restored & Refined */}
          <motion.div 
            whileHover={{ y: -2 }}
            onClick={() => {
              soundService.play(SOUNDS.CLICK);
              setActiveTab(MobileTab.TASKS);
            }}
            className="bg-[var(--bg-secondary)] rounded-2xl p-5 border border-[var(--border-subtle)] shadow-xl relative overflow-hidden group active:scale-[0.98] transition-all"
          >
            <div className="absolute top-0 right-0 w-32 h-32 bg-[#5865F2]/10 rounded-full -mr-16 -mt-16 blur-2xl group-hover:bg-[#5865F2]/20 transition-colors" />
            
            <div className="flex items-center justify-between mb-6">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 bg-[#5865F2]/10 rounded-xl flex items-center justify-center">
                  <Target className="w-5 h-5 text-[#5865F2]" />
                </div>
                <div>
                  <h3 className="font-bold text-[var(--header-primary)] text-xs uppercase tracking-wider">Mission Progress</h3>
                  <p className="text-[9px] font-medium text-[var(--text-muted)] tracking-widest uppercase">Ongoing Strategy</p>
                </div>
              </div>
              <div className="text-right">
                <span className="text-xl font-bold text-[#5865F2] leading-none">{progress}%</span>
              </div>
            </div>

            <div className="space-y-3">
              <div className="h-2 w-full bg-[var(--bg-tertiary)] rounded-full overflow-hidden">
                <motion.div 
                  initial={{ width: 0 }}
                  animate={{ width: `${progress}%` }}
                  className="h-full bg-gradient-to-r from-[#5865F2] to-[#4752C4]"
                />
              </div>
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-4">
                  <div className="flex flex-col">
                    <span className="text-[8px] font-bold text-[var(--text-muted)] uppercase tracking-tight">Completed</span>
                    <span className="text-xs font-semibold text-[var(--header-primary)]">{completed} Targets</span>
                  </div>
                  <div className="w-[1px] h-3 bg-[var(--border-subtle)]" />
                  <div className="flex flex-col">
                    <span className="text-[8px] font-bold text-[var(--text-muted)] uppercase tracking-tight">Remaining</span>
                    <span className="text-xs font-semibold text-[var(--header-primary)]">{remaining} Active</span>
                  </div>
                </div>
                <div className="flex items-center gap-1 text-[9px] font-bold text-[#5865F2] uppercase tracking-wide">
                  Manage Tasks <ChevronRight className="w-3 h-3" />
                </div>
              </div>
            </div>
          </motion.div>

          {/* Grid Stats */}
          <div className="grid grid-cols-2 gap-4">
            <div className="bg-[var(--bg-secondary)] p-4 rounded-2xl border border-[var(--border-subtle)] space-y-3 shadow-lg">
              <div className="w-10 h-10 bg-[#23A559]/10 rounded-xl flex items-center justify-center">
                <Zap className="w-5 h-5 text-[#23A559]" />
              </div>
              <div className="space-y-1">
                <p className="text-[10px] font-black text-[var(--text-muted)] uppercase tracking-widest">
                  Total Effort
                </p>
                <div className="flex items-baseline gap-1">
                  <span className="text-2xl font-bold text-[var(--header-primary)] leading-none">{todayStats?.dailyPointScore || 0}</span>
                  <span className="text-[10px] font-bold text-[#23A559]">PTS</span>
                </div>
              </div>
            </div>
            <div 
              onClick={() => {
                soundService.play(SOUNDS.CLICK);
                setActiveTab(MobileTab.RANKS);
              }}
              className="bg-[var(--bg-secondary)] p-4 rounded-2xl border border-[var(--border-subtle)] space-y-3 shadow-lg active:scale-[0.98] transition-all cursor-pointer"
            >
              <div className="w-10 h-10 bg-[#F0B232]/10 rounded-xl flex items-center justify-center">
                <Trophy className="w-5 h-5 text-[#F0B232]" />
              </div>
              <div className="space-y-1">
                <p className="text-[10px] font-black text-[var(--text-muted)] uppercase tracking-widest">
                  Global Rank
                </p>
                <div className="flex items-baseline gap-1">
                  <span className="text-2xl font-bold text-[var(--header-primary)] leading-none">#{rankInfo.rank > 0 ? String(rankInfo.rank).padStart(2, '0') : '--'}</span>
                  <span className="text-[10px] font-bold text-[#F0B232]">TOP {rankInfo.percentile}%</span>
                </div>
              </div>
            </div>
          </div>

          {/* Quick Actions */}
          <div className="space-y-4">
            <div className="flex items-center justify-between px-1">
              <h3 className="text-[10px] font-black text-[var(--text-muted)] uppercase tracking-[0.2em]">Quick Deploy</h3>
            </div>
            <div className="space-y-2">
              <button 
                onClick={() => {
                  soundService.play(SOUNDS.CLICK);
                  setIsGeminiOpen(true);
                }}
                className="w-full h-12 bg-[var(--bg-secondary)] hover:bg-[var(--bg-tertiary)] border border-[var(--border-subtle)] rounded-xl px-4 flex items-center justify-between transition-all active:scale-[0.98]"
              >
                <div className="flex items-center gap-3">
                  <div className="w-8 h-8 rounded-lg bg-[#5865F2]/10 flex items-center justify-center">
                    <Sparkles className="w-4 h-4 text-[#5865F2]" />
                  </div>
                  <span className="font-bold text-xs text-[var(--header-primary)] uppercase tracking-wider">Consult AI</span>
                </div>
                <ChevronRight className="w-4 h-4 text-[var(--text-muted)]" />
              </button>
            </div>
          </div>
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
            className="fixed top-0 left-0 right-0 z-[200] bg-[#23A559] text-white px-4 py-2 flex items-center justify-between shadow-2xl"
          >
            <div className="flex items-center gap-3">
              <ShieldAlert className="w-5 h-5 animate-pulse" />
              <div className="flex flex-col md:flex-row md:items-center gap-1 md:gap-3">
                <span className="text-xs md:text-sm font-bold">MODE: VIEW AS USER</span>
                <span className="hidden md:inline text-[10px] opacity-75">|</span>
                <span className="text-xs font-black uppercase tracking-widest">{user?.displayName} ({user?.email})</span>
              </div>
            </div>
            <div className="flex items-center gap-4">
              <span className="hidden lg:block text-[10px] font-medium opacity-80 italic italic-pulse">Read-Only Access: Messaging is restricted</span>
              <button 
                onClick={() => {
                  impersonate(null);
                  navigate('/admin/users');
                }}
                className="flex items-center gap-2 px-3 py-1 bg-white/20 hover:bg-white/30 rounded-lg text-xs font-bold transition-all border border-white/20"
              >
                Exit View <LogOut className="w-3 h-3" />
              </button>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* PC Rail (Hidden on mobile) */}
      <nav className="hidden md:flex w-[72px] bg-[var(--bg-tertiary)] flex-col items-center py-3 gap-2 shrink-0 h-full z-50">
        <div 
          onClick={() => {
            soundService.play(SOUNDS.CLICK);
            navigate('/profile');
          }}
          className="w-12 h-12 bg-[var(--bg-primary)] rounded-[24px] flex items-center justify-center text-[var(--header-primary)] cursor-pointer hover:rounded-xl hover:bg-[#5865F2] transition-all shadow-lg overflow-hidden group relative"
          title="My Profile"
        >
          {profile?.photoURL || user?.photoURL ? (
            <img src={profile?.photoURL || user?.photoURL} alt="Profile" className="w-full h-full object-cover" />
          ) : (
            <div className="w-full h-full flex items-center justify-center bg-[#5865F2] text-white">
              <UserIcon className="w-7 h-7" />
            </div>
          )}
          <div className={`absolute bottom-0 right-0 w-3.5 h-3.5 rounded-full border-[3px] border-[var(--bg-tertiary)] ${profile?.status === 'offline' ? 'bg-[#80848E]' : 'bg-[#23A559]'}`} />
        </div>
        <div className="w-8 h-[2px] bg-[var(--border-subtle)] rounded-full mx-auto my-1" />
        
        <div 
          onClick={() => {
            soundService.play(SOUNDS.CLICK);
            setIsAnnouncementsOpen(true);
            markAnnouncementsAsRead();
          }}
          className="w-12 h-12 bg-[var(--bg-primary)] rounded-3xl flex items-center justify-center text-[#23A559] hover:bg-[#23A559] hover:text-white transition-all cursor-pointer group relative hover:rounded-xl"
          title="Announcements"
        >
          <Megaphone className="w-6 h-6" />
          {hasNewAnnouncement && (
            <span className="absolute top-0 right-0 w-3 h-3 bg-[#F23F43] rounded-full border-2 border-[var(--bg-tertiary)]" />
          )}
        </div>

        <div 
          onClick={() => {
            soundService.play(SOUNDS.CLICK);
            setIsTodayTargetOpen(!isTodayTargetOpen);
          }}
          className={`w-12 h-12 bg-[var(--bg-primary)] rounded-3xl flex items-center justify-center transition-all cursor-pointer group hover:rounded-xl ${isTodayTargetOpen ? 'text-[#5865F2] rounded-xl bg-[#5865F2]/10' : 'text-[var(--text-muted)] hover:text-[#5865F2] hover:bg-[#5865F2]/10'}`}
          title="Today's Target"
        >
          <ArcheryTarget className="w-6 h-6" />
        </div>
        
        <div 
          onClick={() => {
            soundService.play(SOUNDS.CLICK);
            setIsLeaderboardOpen(!isLeaderboardOpen);
          }}
          className={`w-12 h-12 bg-[var(--bg-primary)] rounded-3xl flex items-center justify-center transition-all cursor-pointer group hover:rounded-xl ${isLeaderboardOpen ? 'text-[#D97706] bg-[#D97706]/10 rounded-xl' : 'text-[var(--text-muted)] hover:text-[#D97706] hover:bg-[#D97706]/10'}`}
          title="Leaderboard"
        >
          <Trophy className="w-6 h-6" />
        </div>

        {isAdmin && (
          <div 
            onClick={() => {
              soundService.play(SOUNDS.CLICK);
              navigate('/admin');
            }}
            className="w-12 h-12 mt-auto bg-amber-500/10 hover:bg-amber-500/20 text-amber-500 rounded-3xl flex items-center justify-center transition-all cursor-pointer group hover:rounded-xl border border-amber-500/20"
            title="Admin Suite"
          >
            <ShieldCheck className="w-6 h-6" />
          </div>
        )}
      </nav>

      {/* PC Channel Sidebar (Hidden on mobile) */}
      <aside className="hidden md:flex flex-col w-60 bg-[var(--bg-secondary)] shrink-0 h-full border-r border-[var(--border-subtle)]">
        <Sidebar 
          channels={channels} 
          activeChannelId={activeChannel?.id} 
          onChannelSelect={() => {}}
        />
      </aside>

      {/* Mobile Top Navigation */}
      {activeTab !== MobileTab.RANKS && activeTab !== MobileTab.TASKS && activeTab !== MobileTab.CHAT && (
        <div className="md:hidden flex h-14 bg-[var(--bg-primary)]/80 backdrop-blur-md border-b border-[var(--border-subtle)] items-center justify-between px-6 z-40 shrink-0 sticky top-0">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 bg-[#5865F2] rounded-xl flex items-center justify-center text-white shadow-lg">
              <LayoutDashboard className="w-5 h-5" />
            </div>
            <div className="flex flex-col">
              <span className="text-[var(--header-primary)] font-black text-sm tracking-tight uppercase">
                {activeTab === MobileTab.HOME && (roomId || 'global')}
                {activeTab === MobileTab.PROFILE && 'Identity'}
              </span>
              <span className="text-[8px] text-[var(--text-muted)] font-black uppercase tracking-[0.2em] leading-none">Study Eco</span>
            </div>
          </div>
          <div className="flex items-center gap-2">
            {isAdmin && (
              <button 
                onClick={() => {
                  soundService.play(SOUNDS.CLICK);
                  navigate('/admin');
                }}
                className="w-10 h-10 flex items-center justify-center rounded-full bg-amber-500/10 text-amber-500 border border-amber-500/20"
                title="Go to Admin Panel"
              >
                <ShieldCheck className="w-5 h-5" />
              </button>
            )}
            <button 
              onClick={() => {
                soundService.play(SOUNDS.CLICK);
                setIsAnnouncementsOpen(true);
                markAnnouncementsAsRead();
              }}
              className="w-10 h-10 flex items-center justify-center rounded-full bg-[var(--bg-secondary)] relative border border-white/5"
            >
              <Megaphone className="w-4 h-4 text-[var(--text-muted)]" />
              {hasNewAnnouncement && (
                <span className="absolute top-0 right-0 w-2.5 h-2.5 bg-[#F23F43] rounded-full border-2 border-[var(--bg-primary)]" />
              )}
            </button>
            <button 
              onClick={() => setIsGeminiOpen(true)}
              className="w-10 h-10 flex items-center justify-center rounded-full bg-[#5865F2]/10 text-[#5865F2] border border-[#5865F2]/20"
            >
              <Sparkles className="w-5 h-5" />
            </button>
          </div>
        </div>
      )}

      <AnnouncementsView 
        isOpen={isAnnouncementsOpen} 
        onClose={() => setIsAnnouncementsOpen(false)} 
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
      
      <main className="flex-1 flex flex-col min-w-0 relative h-full">
        <div className="flex-1 flex min-w-0 relative h-full">
          <AnimatePresence mode="popLayout">
            {/* Mobile Home View */}
            {activeTab === MobileTab.HOME && (
              <motion.div key="home" initial={{ opacity: 0, x: -20 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: 20 }} className="md:hidden flex-1 flex flex-col">
                <MobileHomeView />
              </motion.div>
            )}

            {/* Mobile Chat Flow */}
            {activeTab === MobileTab.CHAT && (
              <motion.div key="chat" initial={{ opacity: 0, x: -20 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: 20 }} className="md:hidden flex-1 flex flex-col pb-14 overflow-hidden">
                {isChatSelectorOpen ? (
                  <div className="flex-1 overflow-y-auto min-h-0">
                    <Sidebar 
                      channels={channels} 
                      activeChannelId={activeChannel?.id} 
                      onChannelSelect={() => {
                        soundService.play(SOUNDS.CLICK);
                        setIsChatSelectorOpen(false);
                      }}
                    />
                  </div>
                ) : (
                  <div className="flex-1 flex flex-col min-h-0 bg-[var(--bg-primary)]">
                    <div className="h-12 flex items-center px-4 border-b border-[var(--border-subtle)] bg-[var(--bg-secondary)]/50 backdrop-blur-md shrink-0">
                      <button onClick={() => setIsChatSelectorOpen(true)} className="mr-3 w-8 h-8 flex items-center justify-center rounded-lg hover:bg-white/5 active:scale-95 transition-all">
                        <ChevronRight className="w-4 h-4 rotate-180 text-[var(--text-muted)]" />
                      </button>
                      <div className="flex flex-col">
                        <span className="font-black text-[13px] text-[var(--header-primary)] leading-none italic tracking-tight"># {activeChannel?.name}</span>
                        <span className="text-[8px] font-bold text-[var(--text-muted)] uppercase tracking-widest mt-0.5">Transmission Hub</span>
                      </div>
                    </div>
                    <div className="flex-1 min-h-0 relative">
                      <ChatArea 
                        channel={activeChannel} 
                        messages={messages}
                        isGeminiOpen={isGeminiOpen}
                        onToggleGemini={() => setIsGeminiOpen(!isGeminiOpen)} 
                      />
                    </div>
                  </div>
                )}
              </motion.div>
            )}

            {/* Mobile Tasks View */}
            {activeTab === MobileTab.TASKS && (
              <motion.div key="tasks" initial={{ opacity: 0, x: -20 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: 20 }} className="md:hidden flex-1 flex flex-col pb-14">
                <TodayTargetView onClose={() => setActiveTab(MobileTab.HOME)} />
              </motion.div>
            )}

            {/* Mobile Ranks View */}
            {activeTab === MobileTab.RANKS && (
              <motion.div key="ranks" initial={{ opacity: 0, x: -20 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: 20 }} className="md:hidden flex-1 flex flex-col pb-14">
                <Leaderboard onClose={() => setActiveTab(MobileTab.HOME)} />
              </motion.div>
            )}
          </AnimatePresence>

          {/* Desktop View (Main Chat Area always visible on desktop) */}
          <div className="hidden md:flex flex-1 min-w-0 flex-col md:flex-row relative h-full">
            <ChatArea 
              channel={activeChannel} 
              messages={messages}
              isGeminiOpen={isGeminiOpen}
              onToggleGemini={() => setIsGeminiOpen(!isGeminiOpen)} 
            />
          </div>
        </div>
        
        <AnimatePresence>
          {isGeminiOpen && (
            <motion.div 
              initial={{ x: '100%' }}
              animate={{ x: 0 }}
              exit={{ x: '100%' }}
              transition={{ type: 'spring', damping: 25, stiffness: 200 }}
              className="fixed inset-y-0 right-0 z-[120] w-full md:w-[450px] h-full shadow-2xl"
            >
              <div className="md:hidden fixed inset-0 bg-black/40" onClick={() => setIsGeminiOpen(false)} />
              <GeminiAssistant 
                recentMessages={messages}
                onClose={() => setIsGeminiOpen(false)} 
              />
            </motion.div>
          )}
        </AnimatePresence>

        {/* Mobile Bottom Navigation - Structural & Clear */}
        <div 
          className="md:hidden fixed bottom-0 left-0 right-0 h-14 bg-[var(--bg-tertiary)] border-t border-[var(--border-subtle)] flex items-center justify-around px-1 z-[60] pb-safe"
          style={{ borderStyle: 'ridge', borderWidth: '0px' }}
        >
          <button 
            onClick={() => {
              soundService.play(SOUNDS.CLICK);
              setActiveTab(MobileTab.HOME);
              setIsTodayTargetOpen(false);
              setIsLeaderboardOpen(false);
            }}
            className={`w-14 h-12 flex flex-col items-center justify-center gap-0.5 transition-all mx-[2px] ${activeTab === MobileTab.HOME ? 'text-[#5865F2]' : 'text-[var(--text-muted)]'}`}
          >
            <LayoutDashboard className={`w-5 h-5 ${activeTab === MobileTab.HOME ? 'fill-current opacity-20' : ''}`} />
            <span className="text-[9px] font-black uppercase tracking-widest leading-none">Home</span>
          </button>

          <button 
            onClick={() => {
              soundService.play(SOUNDS.CLICK);
              setActiveTab(MobileTab.CHAT);
              setIsTodayTargetOpen(false);
              setIsLeaderboardOpen(false);
            }}
            className={`w-14 h-12 flex flex-col items-center justify-center gap-0.5 transition-all mx-[2px] ${activeTab === MobileTab.CHAT ? 'text-[#5865F2]' : 'text-[var(--text-muted)]'}`}
          >
            <div className="relative">
              <MessageSquare className={`w-5 h-5 ${activeTab === MobileTab.CHAT ? 'fill-current opacity-20' : ''}`} />
              {totalUnreadMessages > 0 && (
                <span className="absolute -top-[1px] -right-[1px] w-2 h-2 bg-[#F23F43] rounded-full border-2 border-[var(--bg-tertiary)] animate-pulse" />
              )}
            </div>
            <span className="text-[9px] font-black uppercase tracking-widest leading-none">Chat</span>
          </button>

          <button 
            onClick={() => {
              soundService.play(SOUNDS.CLICK);
              setActiveTab(MobileTab.TASKS);
              setIsTodayTargetOpen(true);
              setIsLeaderboardOpen(false);
            }}
            className={`w-14 h-12 flex flex-col items-center justify-center gap-0.5 transition-all mx-[2px] ${activeTab === MobileTab.TASKS ? 'text-[#5865F2]' : 'text-[var(--text-muted)]'}`}
          >
            <Target className={`w-5 h-5 ${activeTab === MobileTab.TASKS ? 'fill-current opacity-20' : ''}`} />
            <span className="text-[9px] font-black uppercase tracking-widest leading-none">Ops</span>
          </button>

          <button 
            onClick={() => {
              soundService.play(SOUNDS.CLICK);
              setActiveTab(MobileTab.RANKS);
              setIsLeaderboardOpen(true);
              setIsTodayTargetOpen(false);
            }}
            className={`w-14 h-12 flex flex-col items-center justify-center gap-0.5 transition-all mx-[2px] ${activeTab === MobileTab.RANKS ? 'text-[#D97706]' : 'text-[var(--text-muted)]'}`}
          >
            <Trophy className={`w-5 h-5 ${activeTab === MobileTab.RANKS ? 'fill-current opacity-20' : ''}`} />
            <span className="text-[9px] font-black uppercase tracking-widest leading-none">Rank</span>
          </button>

          <button 
            onClick={() => {
              soundService.play(SOUNDS.CLICK);
              navigate('/profile');
            }}
            className={`w-14 h-12 flex flex-col items-center justify-center gap-0.5 transition-all mx-[2px] text-[var(--text-muted)]`}
          >
            <div className="relative">
              <UserCircle className="w-5 h-5" />
              <div className={`absolute -bottom-0.5 -right-0.5 w-1.5 h-1.5 rounded-full border-2 border-[var(--bg-tertiary)] ${profile?.status === 'offline' ? 'bg-[#80848E]' : 'bg-[#23A559]'}`} />
            </div>
            <span className="text-[9px] font-black uppercase tracking-widest leading-none">Self</span>
          </button>
        </div>
      </main>
    </div>
  );
}

