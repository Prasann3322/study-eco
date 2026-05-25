import React, { useState, useEffect, useRef } from 'react';
import { auth, db, handleFirebaseError, OperationType } from '../../lib/firebase';
import { UserProfile } from '../../types';
import { soundService } from '../../lib/audio';
import { doc, onSnapshot, updateDoc, serverTimestamp, collection, addDoc, deleteDoc, query, orderBy } from 'firebase/firestore';
import { uploadToImgBB } from '../../lib/upload-service';
import { 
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
  ListTodo,
  Plus,
  Circle,
  CheckCircle2,
  Calendar,
  Clock,
  Timer,
  Menu,
  Activity,
  Flame,
  Trophy,
  TrendingUp,
  Save
} from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';
import { signOut, updateProfile } from 'firebase/auth'; // Added updateProfile
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../../context/AuthContext';
import { formatDistanceToNow, isToday, isYesterday, format, subDays, startOfYear, eachDayOfInterval, startOfDay, startOfWeek, endOfWeek } from 'date-fns';
import { Timestamp, setDoc, getDoc } from 'firebase/firestore';
import CalendarHeatmap from 'react-calendar-heatmap';
import 'react-calendar-heatmap/dist/styles.css';
import { Tooltip } from 'react-tooltip';
import 'react-tooltip/dist/react-tooltip.css';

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
          stroke={percentage === 100 ? "#23A559" : "#5865F2"}
          strokeWidth={strokeWidth}
          fill="transparent"
          strokeDasharray={circumference}
          initial={{ strokeDashoffset: circumference }}
          animate={{ strokeDashoffset: offset }}
          transition={{ duration: 1, ease: "easeOut" }}
          strokeLinecap="round"
        />
      </svg>
      <span className={`absolute text-[9px] font-black tracking-tighter ${percentage === 100 ? 'text-[#23A559]' : 'text-[var(--header-primary)]'}`}>
        {Math.round(percentage)}%
      </span>
    </div>
  );
};

export default function ProfilePage() {
  const { user: authUser, impersonatedUser, roomId } = useAuth();
  const user = impersonatedUser || authUser;
  const isImpersonating = !!impersonatedUser;

  const navigate = useNavigate();
  // ... existing code ...
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [isEditingBio, setIsEditingBio] = useState(false);
  const [bioText, setBioText] = useState('');
  const [isEditingDisplayName, setIsEditingDisplayName] = useState(false);
  const [displayNameText, setDisplayNameText] = useState('');
  const [loading, setLoading] = useState(false);
  const [uploadProgress, setUploadProgress] = useState(0);
  const [isSidebarOpen, setIsSidebarOpen] = useState(false);
  const [activeTab, setActiveTab] = useState<'account' | 'profile' | 'safety' | 'appearance' | 'todos' | 'notifications'>('account');
  const [showEmail, setShowEmail] = useState(false);
  const [todos, setTodos] = useState<{ id: string, text: string, completed: boolean, createdAt: Timestamp, completedAt?: Timestamp, dueDate?: string }[]>([]);
  const [newTodoText, setNewTodoText] = useState('');
  const [newTodoDueDate, setNewTodoDueDate] = useState<'today' | 'tomorrow' | 'someday'>('today');
  const [error, setError] = useState<string | null>(null);
  const [lastDeletedTodo, setLastDeletedTodo] = useState<any | null>(null);
  const [showUndoSnackbar, setShowUndoSnackbar] = useState(false);
  const snackbarTimerRef = useRef<NodeJS.Timeout | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  // Daily Stats Tracker State
  const [flashcardsRevision, setFlashcardsRevision] = useState<number | string>(0);
  const [practiceQuestions, setPracticeQuestions] = useState<number | string>(0);
  const [studyHours, setStudyHours] = useState<number | string>(0);
  const [testMaxMarks, setTestMaxMarks] = useState<number | string>('');
  const [testObtainedMarks, setTestObtainedMarks] = useState<number | string>('');
  const [allDailyStats, setAllDailyStats] = useState<any[]>([]);
  const [isSavingStats, setIsSavingStats] = useState(false);
  const [currentDayStr, setCurrentDayStr] = useState(format(new Date(), 'yyyy-MM-dd'));
  const [currentDate, setCurrentDate] = useState(new Date());
  const [flashcardsStreaks, setFlashcardsStreaks] = useState({ current: 0, highest: 0 });
  const [practiceStreaks, setPracticeStreaks] = useState({ current: 0, highest: 0 });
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
    const flashcardsDates = allDailyStats.filter(s => s.flashcardsRevision > 0).map(s => s.date);
    const practiceDates = allDailyStats.filter(s => s.practiceQuestions > 0).map(s => s.date);
    setFlashcardsStreaks(calculateStreak(flashcardsDates));
    setPracticeStreaks(calculateStreak(practiceDates));
  }, [allDailyStats]);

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
  const activeTodos = todos.filter(t => {
    const createdDate = t.createdAt ? t.createdAt.toDate() : new Date();
    const isActuallyToday = isToday(createdDate);

    if (t.completed) {
      // Show completed tasks only if they were completed today
      const completedDate = t.completedAt ? t.completedAt.toDate() : (t.createdAt ? t.createdAt.toDate() : new Date());
      return isToday(completedDate);
    }
    
    // For incomplete tasks: Show EVERYTHING
    // This allows tomorrow/someday tasks to stay until marked done,
    // and then they stay for the rest of today after completion.
    return true;
  });

  const todayTodos = activeTodos;
  const todayCompleted = todayTodos.filter(t => t.completed).length;
  const todayTotal = todayTodos.length;
  const todayProgress = todayTotal > 0 ? (todayCompleted / todayTotal) * 100 : 0;

  const getEffectiveDueDate = (todo: any) => {
    if (!todo.createdAt || todo.dueDate === 'someday' || !todo.dueDate) return todo.dueDate || 'someday';
    
    // We normalize to start of day for comparison
    const createdDate = startOfDay(todo.createdAt.toDate());
    const today = startOfDay(currentDate); // Using the state-tracked currentDate
    
    if (todo.dueDate === 'tomorrow') {
      if (today > createdDate) return 'today';
      return 'tomorrow';
    }
    
    if (todo.dueDate === 'today') {
      if (today > createdDate) return 'overdue';
      return 'today';
    }
    
    return todo.dueDate;
  };

  // Task logic specifically for "Today's Record" (header area progress ring)
  // Defines what counts as "Today's Record" - tasks explicitly assigned for "today"
  const strictlyTodayTodos = activeTodos.filter(t => {
    const effective = getEffectiveDueDate(t);
    return effective === 'today';
  });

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
  const strictlyTodayCompleted = strictlyTodayTodos.filter(t => t.completed).length;
  const strictlyTodayTotal = strictlyTodayTodos.filter(t => t.completed || !t.completed).length; // Same as length
  
  const calculatePoints = (
    flashcards: number | string = flashcardsRevision, 
    qs: number | string = practiceQuestions, 
    hrs: number | string = studyHours,
    tCompleted: number = strictlyTodayCompleted,
    tTotal: number = strictlyTodayTotal,
    tMaxMarks: number | string = testMaxMarks,
    tObtainedMarks: number | string = testObtainedMarks
  ) => {
    const isSundayDate = currentDate.getDay() === 0;

    const flashcardsCards = parseInt(flashcards.toString()) || 0;
    const practiceQs = parseInt(qs.toString()) || 0;
    const studyHrs = parseFloat(hrs.toString()) || 0;
    const maxM = parseFloat(tMaxMarks.toString()) || 0;
    const obtM = parseFloat(tObtainedMarks.toString()) || 0;
    
    // Diminishing Returns Helper
    const getDiminishedPoints = (val: number, standard: number, elite: number, baseWeight: number, maxWeight: number) => {
      if (val <= 0) return 0;
      if (val <= standard) return (val / standard) * baseWeight;
      // After standard, progress is rewarded at a different rate
      const excess = val - standard;
      const range = elite - standard;
      const bonusWeight = maxWeight - baseWeight;
      const bonus = Math.min(excess / range, 1) * bonusWeight;
      
      // Post-elite tiny bonus (0.1x multiplier of the base rate for that category)
      const postEliteBonus = val > elite ? (val - elite) * (baseWeight / standard) * 0.1 : 0;
      
      return baseWeight + bonus + postEliteBonus;
    };

    if (isSundayDate) {
      // Sunday-only priority system logic:
      // 1. Test Marks percentage: Max 40 points
      // 2. Todos: Max 30 points
      // 3. Flashcards: Max 15 points (base 7.5, max 15)
      // 4. Practice Qs: Max 7.5 points (base 3.75, max 7.5)
      // 5. Study Hours: Max 7.5 points (base 3.75, max 7.5)
      const testPercent = maxM > 0 ? (Math.min(obtM, maxM) / maxM) * 100 : 0;
      const testScore = (testPercent / 100) * 40;

      const taskScore = tTotal > 0 ? (tCompleted / tTotal) * 30 : 0;

      const s_flashcards = getDiminishedPoints(flashcardsCards, 70, 150, 7.5, 15);
      const s_qs = getDiminishedPoints(practiceQs, 50, 150, 3.75, 7.5);
      const s_hrs = getDiminishedPoints(studyHrs, 7, 13, 3.75, 7.5);

      const total = Math.round(testScore + taskScore + s_flashcards + s_qs + s_hrs);
      return {
        total,
        breakdown: {
          test: Math.round(testScore),
          tasks: Math.round(taskScore),
          flashcards: Math.round(s_flashcards),
          questions: Math.round(s_qs),
          hours: Math.round(s_hrs)
        }
      };
    } else {
      // Rest of the days basic logic kept exactly as it is right now
      const taskScore = tTotal > 0 ? (tCompleted / tTotal) * 40 : 0;

      const s_flashcards = getDiminishedPoints(flashcardsCards, 70, 150, 15, 30);
      const s_qs = getDiminishedPoints(practiceQs, 50, 150, 7.5, 15);
      const s_hrs = getDiminishedPoints(studyHrs, 7, 13, 7.5, 15);
      
      const total = Math.round(taskScore + s_flashcards + s_qs + s_hrs);
      return {
        total,
        breakdown: {
          test: 0,
          tasks: Math.round(taskScore),
          flashcards: Math.round(s_flashcards),
          questions: Math.round(s_qs),
          hours: Math.round(s_hrs)
        }
      };
    }
  };

  const currentScore = calculatePoints();

  // Auto-sync TODO progress to DB
  // This satisfies: "fetch the points from todo automatically... save button only for flashcards..."
  useEffect(() => {
    if (!user || isImpersonating) return;

    const timer = setTimeout(() => {
      // Find the record currently in the DB for today
      const todayRecord = allDailyStats.find(s => s.date === currentDayStr);
      
      // We auto-sync using DB's current manual values + current task completion counts
      // This ensures we update points for tasks without saving unconfirmed manual text inputs
      const dbFlashcards = todayRecord?.flashcardsRevision || 0;
      const dbQs = todayRecord?.practiceQuestions || 0;
      const dbHrs = todayRecord?.studyHours || 0;
      const dbTestMax = todayRecord?.testMaxMarks !== undefined ? todayRecord?.testMaxMarks : '';
      const dbTestObtained = todayRecord?.testObtainedMarks !== undefined ? todayRecord?.testObtainedMarks : '';
      
      handleSaveStats(true, {
        flashcards: dbFlashcards,
        qs: dbQs,
        hrs: dbHrs,
        testMax: dbTestMax,
        testObtained: dbTestObtained
      });
    }, 1000); // 1 second debounce

    return () => clearTimeout(timer);
  }, [strictlyTodayCompleted, strictlyTodayTotal, user, allDailyStats.length]);

  const getPerformanceLevel = (score: number) => {
    if (score < 40) return { label: 'Novice', color: '#949BA4', next: 'Standard @ 70' };
    if (score < 70) return { label: 'Disciplined', color: '#5865F2', next: 'Standard @ 70' };
    if (score < 85) return { label: 'Productive', color: '#23A559', next: 'Excellent @ 85' };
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
    const h = Math.floor(hours);
    const m = Math.round((hours - h) * 60);
    if (h === 0) return `${m} mins`;
    if (m === 0) return `${h} hrs`;
    return `${h} hrs, ${m} mins`;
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

    const statsDocRef = doc(db, 'rooms', roomId, 'users', user.uid, 'dailyStats', currentDayStr);
    getDoc(statsDocRef).then((snap) => {
      if (snap.exists()) {
        const data = snap.data();
        setFlashcardsRevision(data.flashcardsRevision || 0);
        setPracticeQuestions(data.practiceQuestions || 0);
        setStudyHours(data.studyHours || 0);
        setTestMaxMarks(data.testMaxMarks !== undefined ? data.testMaxMarks : '');
        setTestObtainedMarks(data.testObtainedMarks !== undefined ? data.testObtainedMarks : '');
      } else {
        // Reset for new day
        setFlashcardsRevision(0);
        setPracticeQuestions(0);
        setStudyHours(0);
        setTestMaxMarks('');
        setTestObtainedMarks('');
      }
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
    };
  }, [user, navigate, currentDayStr, roomId]);

  const handleAddTodo = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user || !newTodoText.trim() || !roomId) return;

    const path = `rooms/${roomId}/users/${user.uid}/todos`;
    try {
      await addDoc(collection(db, path), {
        text: newTodoText,
        completed: false,
        createdAt: serverTimestamp(),
        ...(newTodoDueDate !== 'someday' && { dueDate: newTodoDueDate })
      });
      setNewTodoText('');
      setNewTodoDueDate('today');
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

  const handleUpdateStatus = async (status: UserProfile['status']) => {
    if (!user || isImpersonating) return;
    const path = `users/${user.uid}`;
    try {
      await updateDoc(doc(db, path), {
        status,
        lastSeen: serverTimestamp()
      });
    } catch (error) {
      handleFirebaseError(error, OperationType.UPDATE, path);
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
    if (!user || isImpersonating) return;
    const path = `users/${user.uid}`;
    try {
      await updateDoc(doc(db, path), {
        profanityFilterEnabled: enabled,
        lastSeen: serverTimestamp()
      });
    } catch (error) {
      handleFirebaseError(error, OperationType.UPDATE, path);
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
    customValues?: { 
      flashcards: number | string, 
      qs: number | string, 
      hrs: number | string,
      testMax?: number | string,
      testObtained?: number | string
    }
  ) => {
    if (!user || isImpersonating) return;
    if (!silent) setIsSavingStats(true);
    setError(null);

    const flashcards = customValues ? customValues.flashcards : flashcardsRevision;
    const qs = customValues ? customValues.qs : practiceQuestions;
    const hrs = customValues ? customValues.hrs : studyHours;
    const tMax = customValues ? (customValues.testMax !== undefined ? customValues.testMax : testMaxMarks) : testMaxMarks;
    const tObt = customValues ? (customValues.testObtained !== undefined ? customValues.testObtained : testObtainedMarks) : testObtainedMarks;

    const scoreData = calculatePoints(flashcards, qs, hrs, strictlyTodayCompleted, strictlyTodayTotal, tMax, tObt);
    const isSundayDate = currentDate.getDay() === 0;

    const statsData = {
      flashcardsRevision: Math.max(0, parseInt(flashcards.toString()) || 0),
      practiceQuestions: Math.max(0, parseInt(qs.toString()) || 0),
      studyHours: Math.max(0, parseFloat(hrs.toString()) || 0),
      ...(isSundayDate && {
        testMaxMarks: Math.max(0, parseFloat(tMax.toString()) || 0),
        testObtainedMarks: Math.max(0, parseFloat(tObt.toString()) || 0),
      }),
      dailyPointScore: scoreData.total,
      scoreBreakdown: scoreData.breakdown,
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
        handleFirebaseError(err, OperationType.WRITE, path);
      }
      
      console.log(`[STATS] ${silent ? 'Auto-syncing' : 'Syncing'} global record to: ${globalPath}`);
      try {
        await setDoc(doc(db, globalPath), statsData);
      } catch (err) {
        handleFirebaseError(err, OperationType.WRITE, globalPath);
      }
      
      // Success feedback
      if (!silent) {
        const successMsg = document.createElement('div');
        successMsg.className = 'fixed top-4 right-4 bg-[#23A559] text-white px-6 py-3 rounded-lg shadow-2xl z-[100] font-bold animate-in fade-in slide-in-from-top-4 duration-300';
        successMsg.textContent = 'Record Saved Successfully!';
        document.body.appendChild(successMsg);
        setTimeout(() => {
          successMsg.className = 'fixed top-4 right-4 bg-[#23A559] text-white px-6 py-3 rounded-lg shadow-2xl z-[100] font-bold animate-out fade-out slide-out-to-top-4 duration-300';
          setTimeout(() => successMsg.remove(), 300);
        }, 3000);
      }

    } catch (err: any) {
      console.error("[STATS_SAVE_ERROR]", err);
      // If we got here, it might be a non-Firebase error or one already handled if I didn't rethrow
      // but handleFirebaseError RETHROWS.
      if (!silent) {
        setError("Failed to save record. Check connection or permissions.");
      }
    } finally {
      if (!silent) setIsSavingStats(false);
    }
  };

  const handleLogout = async () => {
    try {
      await signOut(auth);
      navigate('/login');
    } catch (error) {
      console.error('Logout error:', error);
    }
  };

  const getStatusColor = (status: string) => {
    switch (status) {
      case 'online': return 'bg-[#23A559]';
      case 'busy': return 'bg-[#F23F43]';
      case 'idle': return 'bg-[#F0B232]';
      default: return 'bg-[#949BA4]';
    }
  };

  const formatTodoDate = (timestamp: Timestamp) => {
    if (!timestamp) return '';
    const date = timestamp.toDate();
    if (isToday(date)) return 'Today';
    if (isYesterday(date)) return 'Yesterday';
    return formatDistanceToNow(date, { addSuffix: true });
  };

  const SidebarItem = ({ id, icon: Icon, label }: { id: typeof activeTab, icon: any, label: string }) => (
    <button
      onClick={() => {
        setActiveTab(id);
        setIsSidebarOpen(false);
      }}
      className={`w-full flex items-center gap-2 px-3 py-1.5 rounded text-[15px] transition-colors ${
        activeTab === id 
          ? 'bg-[var(--bg-modifier-selected)] text-[var(--header-primary)]' 
          : 'text-[var(--text-muted)] hover:bg-[var(--bg-modifier-selected)] hover:text-[var(--text-normal)]'
      }`}
    >
      <Icon className="w-4 h-4" />
      {label}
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
            className="fixed inset-0 bg-black/60 z-30 lg:hidden"
          />
        )}
      </AnimatePresence>

      {/* Settings Navigation */}
      <aside className={`
        fixed inset-y-0 left-0 z-40 w-64 bg-[var(--bg-secondary)] flex flex-col pt-12 px-4 transition-transform duration-300 ease-in-out
        lg:relative lg:translate-x-0 shrink-0 overflow-y-auto custom-scrollbar
        ${isSidebarOpen ? 'translate-x-0' : '-translate-x-full'}
      `}>
        <div className="mb-8 mt-12 lg:mt-0">
          <h3 className="px-3 text-[var(--text-muted)] text-[12px] font-bold uppercase tracking-wider mb-2">User Settings</h3>
          <nav className="space-y-0.5">
            <SidebarItem id="account" icon={UserIcon} label="My Account" />
            <SidebarItem id="todos" icon={ListTodo} label="Today's Target" />
            <SidebarItem id="notifications" icon={Activity} label="Notifications" />
            <SidebarItem id="safety" icon={Shield} label="Privacy & Safety" />
          </nav>
        </div>

        <div className="mb-8">
          <h3 className="px-3 text-[var(--text-muted)] text-[12px] font-bold uppercase tracking-wider mb-2">App Settings</h3>
          <nav className="space-y-0.5">
            <SidebarItem id="appearance" icon={Monitor} label="Appearance" />
          </nav>
        </div>

        <div className="mt-auto pb-4">
          <div className="h-[1px] bg-white/5 mb-4" />
          <button 
            onClick={handleLogout}
            className="w-full flex items-center justify-between px-3 py-2 text-[#F23F43] hover:bg-[#F23F43]/10 rounded transition-colors group"
          >
            <span className="text-[15px] font-medium">Log Out</span>
            <LogOut className="w-4 h-4" />
          </button>
        </div>
      </aside>

      {/* Main Content Area */}
      <main className="flex-1 flex flex-col bg-[var(--bg-primary)] overflow-hidden relative">
        {/* Top Header (Mobile & Desktop) */}
        <div className="h-14 border-b border-[var(--border-subtle)] flex items-center justify-between px-4 md:px-6 shrink-0 bg-[var(--bg-primary)]/50 backdrop-blur-md sticky top-0 z-20">
          <div className="flex items-center gap-2 md:gap-4">
            <button 
              onClick={() => setIsSidebarOpen(!isSidebarOpen)}
              className="lg:hidden flex items-center gap-2 px-2.5 py-1 bg-[var(--bg-tertiary)] rounded border border-white/5 text-[var(--text-muted)] hover:text-[var(--header-primary)] shadow-lg transition-all active:scale-95"
            >
              <Menu className="w-5 h-5" />
              <span className="text-[10px] font-bold uppercase tracking-widest text-[var(--text-normal)]">Settings</span>
            </button>
            <button 
              onClick={() => navigate('/')}
              className="hidden lg:flex text-[var(--text-muted)] hover:text-[var(--header-primary)] transition-colors"
            >
              <ChevronLeft className="w-6 h-6" />
            </button>
            <h2 className="font-bold text-[var(--header-primary)] text-base md:text-lg truncate max-w-[150px] md:max-w-none">
              {activeTab === 'account' && 'My Account'}
              {activeTab === 'profile' && 'User Profile'}
              {activeTab === 'todos' && "Today's Target"}
              {activeTab === 'safety' && 'Privacy & Safety'}
              {activeTab === 'appearance' && 'Appearance'}
              {activeTab === 'notifications' && 'Notifications'}
            </h2>
          </div>
          {error && (
            <div className="hidden md:flex items-center gap-4 bg-[#F23F43]/10 text-[#F23F43] px-4 py-1 rounded text-sm">
              <span>{error}</span>
              <button onClick={() => setError(null)}><X className="w-4 h-4" /></button>
            </div>
          )}
          <button 
            onClick={() => navigate('/')}
            className="flex items-center justify-center w-9 h-9 rounded-full border-2 border-[var(--text-muted)] text-[var(--text-muted)] hover:text-[var(--header-primary)] hover:border-[var(--header-primary)] transition-all group"
          >
            <X className="w-5 h-5" />
            <span className="hidden md:block absolute -bottom-8 text-[11px] font-bold uppercase tracking-wider opacity-0 group-hover:opacity-100 transition-opacity">Esc</span>
          </button>
        </div>

        {/* Scrollable Content */}
        <div className="flex-1 overflow-y-auto custom-scrollbar p-4 md:p-12">
          <div className="max-w-[700px] mx-auto space-y-6 md:space-y-10">
            
            {activeTab === 'account' && (
              <motion.div 
                initial={{ opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                className="space-y-8"
              >
                {/* Profile Banner & Info Card */}
                <div className="bg-[var(--bg-tertiary)] rounded-lg overflow-hidden flex flex-col">
                  <div className="h-24 bg-[#5865F2]" />
                  <div className="px-4 pb-4 -mt-10">
                    <div className="relative inline-block mb-3">
                      <div className="w-20 h-20 rounded-full border-[6px] border-[var(--bg-tertiary)] bg-[var(--bg-tertiary)] overflow-hidden relative group">
                        {profile?.photoURL ? (
                          <img src={profile.photoURL} alt="Avatar" className="w-full h-full object-cover" />
                        ) : (
                          <div className="w-full h-full flex items-center justify-center text-3xl font-bold bg-[#5865F2] text-white">
                            {profile?.displayName?.slice(0, 2)}
                          </div>
                        )}
                        <div 
                          onClick={() => fileInputRef.current?.click()}
                          className="absolute inset-0 bg-black/40 opacity-0 group-hover:opacity-100 flex items-center justify-center transition-opacity cursor-pointer text-white"
                        >
                          <Camera className="w-5 h-5" />
                        </div>
                        {loading && (
                          <div className="absolute inset-0 bg-black/60 flex flex-col items-center justify-center">
                            <div className="w-5 h-5 border-2 border-white border-t-transparent rounded-full animate-spin mb-1" />
                            <span className="text-[10px] font-bold text-white">Uploading...</span>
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
                      <div className={`absolute bottom-1 right-1 w-5 h-5 ${getStatusColor(profile?.status || 'online')} border-4 border-[var(--bg-tertiary)] rounded-full`} />
                    </div>
                    <div>
                      <h1 className="text-xl font-bold text-[var(--header-primary)] mb-1">{profile?.displayName}</h1>
                      <p className="text-[var(--text-muted)] text-xs font-bold uppercase tracking-wider">discord user</p>
                    </div>
                  </div>

                  <div className="bg-[var(--bg-secondary)] m-4 mt-0 p-4 rounded-lg space-y-6">
                    {/* Display Name */}
                    <div className="flex items-center justify-between">
                      <div>
                        <p className="text-[var(--text-muted)] text-[12px] font-bold uppercase tracking-wider mb-1">Display Name</p>
                        {isEditingDisplayName ? (
                          <input 
                            type="text" 
                            value={displayNameText}
                            onChange={(e) => setDisplayNameText(e.target.value)}
                            className="bg-[var(--bg-tertiary)] text-[var(--text-normal)] p-1.5 rounded outline-none border border-[#5865F2]"
                            autoFocus
                          />
                        ) : (
                          <p className="text-[var(--header-primary)] font-medium">{profile?.displayName}</p>
                        )}
                      </div>
                      <button 
                        onClick={() => isEditingDisplayName ? handleSaveDisplayName() : setIsEditingDisplayName(true)}
                        className="bg-[var(--bg-modifier-selected)] hover:bg-[var(--bg-modifier-hover)] text-[var(--text-normal)] px-4 py-1.5 rounded text-sm font-medium transition-colors border border-[var(--border-subtle)]"
                      >
                        {isEditingDisplayName ? (loading ? 'Saving...' : 'Save') : 'Edit'}
                      </button>
                    </div>

                    {/* Email */}
                    <div className="flex items-center justify-between">
                      <div>
                        <p className="text-[var(--text-muted)] text-[12px] font-bold uppercase tracking-wider mb-1">Email</p>
                        <div className="flex items-center gap-2">
                          <p className="text-[var(--header-primary)] font-medium">
                            {showEmail ? profile?.email : '••••••••••••••••'}
                          </p>
                          <button onClick={() => setShowEmail(!showEmail)} className="text-[#00A8FC] hover:underline text-sm ml-2">
                            {showEmail ? 'Hide' : 'Reveal'}
                          </button>
                        </div>
                      </div>
                    </div>

                    {/* Status Toggle */}
                    <div>
                      <p className="text-[var(--text-muted)] text-[12px] font-bold uppercase tracking-wider mb-3">Status</p>
                      <div className="flex flex-wrap gap-2">
                        {(['online', 'idle', 'busy'] as const).map((s) => (
                          <button
                            key={s}
                            onClick={() => handleUpdateStatus(s)}
                            className={`flex flex-1 min-w-[80px] md:flex-none items-center justify-center md:justify-start gap-2 px-3 py-1.5 rounded text-sm font-medium transition-all ${
                              profile?.status === s 
                                ? 'bg-[var(--bg-modifier-selected)] text-[var(--header-primary)]' 
                                : 'bg-[var(--bg-tertiary)] text-[var(--text-muted)] hover:bg-[var(--bg-modifier-selected)]'
                            }`}
                          >
                            <div className={`w-2 h-2 rounded-full ${getStatusColor(s)}`} />
                            <span className="capitalize">{s}</span>
                          </button>
                        ))}
                      </div>
                    </div>
                  </div>
                </div>

                {/* My Profile Sub-Layout */}
                <div className="space-y-4 pt-4 border-t border-[var(--border-subtle)]">
                  <h2 className="text-[var(--header-primary)] font-bold text-lg">My Profile</h2>
                  <div className="bg-[var(--bg-secondary)] p-4 md:p-6 rounded-lg space-y-6">
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-6 md:gap-8">
                      {/* About Me Section */}
                      <div className="space-y-4">
                        <div>
                          <p className="text-[var(--text-muted)] text-[12px] font-bold uppercase tracking-wider mb-2">About Me</p>
                          <textarea 
                            value={bioText}
                            onChange={(e) => setBioText(e.target.value)}
                            className="w-full bg-[var(--bg-tertiary)] text-[var(--text-normal)] p-3 rounded outline-none border border-[var(--border-subtle)] focus:border-[#5865F2] resize-none overflow-y-auto placeholder:text-gray-600 text-sm"
                            rows={5}
                            placeholder="It's a empty void in here..."
                          />
                          <p className="text-[var(--text-muted)] text-[10px] mt-2 font-medium">Markdown and links are supported.</p>
                        </div>
                        <button 
                          onClick={handleSaveBio}
                          disabled={loading}
                          className="bg-[#5865F2] hover:bg-[#4752C4] text-white px-5 py-2 rounded text-sm font-bold transition-all disabled:opacity-50"
                        >
                          {loading ? 'Saving...' : 'Save Description'}
                        </button>
                      </div>

                      {/* Preview Section */}
                      <div className="space-y-2">
                        <p className="text-[var(--text-muted)] text-[12px] font-bold uppercase tracking-wider">Preview</p>
                        <div className="bg-[var(--bg-tertiary)] rounded-lg overflow-hidden border border-[var(--border-subtle)] max-w-sm mx-auto md:mx-0 shadow-md">
                          <div className="h-12 bg-[#5865F2]" />
                          <div className="px-4 pb-4 -mt-6">
                            <div className="w-12 h-12 rounded-full border-[3px] border-[var(--bg-tertiary)] bg-[var(--bg-tertiary)] overflow-hidden mb-2 relative">
                               {profile?.photoURL ? (
                                <img src={profile.photoURL} alt="Avatar" className="w-full h-full object-cover animate-fade-in" />
                              ) : (
                                <div className="w-full h-full flex items-center justify-center text-sm font-bold bg-[#5865F2] text-white">
                                  {profile?.displayName?.slice(0, 2)}
                                </div>
                              )}
                              <div className={`absolute bottom-0 right-0 w-3 h-3 ${getStatusColor(profile?.status || 'online')} border-[2px] border-[#1E1F22] rounded-full`} />
                            </div>
                            <div className="bg-[var(--bg-secondary)] p-2.5 rounded-md border border-[var(--border-subtle)]">
                              <h2 className="text-[var(--header-primary)] font-bold text-sm truncate">{displayNameText || profile?.displayName}</h2>
                              <p className="text-[var(--text-muted)] text-[10px] uppercase font-bold tracking-wider mb-2">discord-user</p>
                              
                              <div className="h-[1px] bg-white/5 mb-2" />
                              
                              <h4 className="text-[var(--header-primary)] text-[9px] font-bold uppercase tracking-wider mb-1">About Me</h4>
                              <p className="text-[var(--text-normal)] text-[11px] whitespace-pre-wrap leading-relaxed max-h-24 overflow-y-auto custom-scrollbar">
                                {bioText || "Probably a super cool developer."}
                              </p>
                            </div>
                          </div>
                        </div>
                      </div>
                    </div>
                  </div>
                </div>

                {/* Password & Authentication */}
                <div className="space-y-4">
                  <h2 className="text-[var(--header-primary)] font-bold text-lg">Password and Authentication</h2>
                  <div className="bg-[var(--bg-secondary)] p-4 rounded-lg flex items-center justify-between gap-3">
                    <div className="flex items-center gap-3 md:gap-4">
                      <div className="bg-[var(--bg-tertiary)] p-2 md:p-3 rounded-md shrink-0">
                        <Lock className="w-5 h-5 md:w-6 md:h-6 text-[var(--text-muted)]" />
                      </div>
                      <div>
                        <p className="text-[var(--header-primary)] font-medium text-sm md:text-base capitalize">Authentication Method</p>
                        <p className="text-[var(--text-muted)] text-xs md:text-sm">Signed in with Firebase Auth</p>
                      </div>
                    </div>
                  </div>
                </div>

                {/* Account Removal */}
                <div className="space-y-4 pt-10">
                  <h2 className="text-[var(--header-primary)] font-bold text-lg">Account Removal</h2>
                  <div className="flex items-center gap-4">
                    <button className="bg-[#DA373C] hover:bg-[#A1282D] text-white px-4 py-2 rounded text-sm font-medium transition-colors">
                      Delete Account
                    </button>
                  </div>
                </div>
              </motion.div>
            )}

            {activeTab === 'todos' && (
              <motion.div 
                initial={{ opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                className="space-y-8"
              >
                <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
                  <div className="space-y-1">
                    <div className="flex items-center gap-4">
                      <div>
                        <h1 className="text-2xl font-bold text-[var(--header-primary)]">Today's Target</h1>
                        <p className="text-[10px] font-bold text-[var(--text-muted)] uppercase tracking-[0.2em]">{format(currentDate, 'EEEE, MMMM do')}</p>
                      </div>
                      {strictlyTodayTotal > 0 && (
                        <div className="flex items-center gap-3 bg-[var(--bg-secondary)] backdrop-blur-md pl-1.5 pr-5 py-2 rounded-2xl border border-[var(--border-subtle)] shadow-[0_8px_30px_rgb(0,0,0,0.12)] group hover:border-[#5865F2]/40 hover:shadow-[#5865F2]/5 transition-all cursor-default">
                          <div className="relative">
                            <CircularProgress percentage={Math.round(strictlyTodayProgress)} sizePoint={44} strokeWidth={4} />
                            {strictlyTodayProgress === 100 && (
                              <motion.div 
                                initial={{ scale: 0 }}
                                animate={{ scale: 1 }}
                                className="absolute -top-0.5 -right-0.5 w-3.5 h-3.5 bg-[#23A559] border-2 border-[var(--bg-secondary)] rounded-full z-10"
                              />
                            )}
                          </div>
                          <div className="flex flex-col justify-center">
                            <span className="text-[9px] font-black text-[var(--text-muted)] uppercase tracking-[0.2em] leading-none mb-1.5 opacity-70">Strict Record</span>
                            <div className="flex items-baseline gap-1">
                              <span className="text-2xl font-black text-[var(--header-primary)] leading-none tracking-tighter">
                                {strictlyTodayCompleted}
                              </span>
                              <span className="text-sm font-bold text-[var(--text-muted)] leading-none opacity-40">/ {strictlyTodayTotal}</span>
                            </div>
                          </div>
                        </div>
                      )}
                    </div>
                    <motion.p 
                      key={strictlyTodayProgress}
                      initial={{ opacity: 0, x: -5 }}
                      animate={{ opacity: 1, x: 0 }}
                      className="text-[var(--text-muted)] text-sm font-medium italic"
                    >
                      {getTodayFeedback()}
                    </motion.p>
                  </div>
                </div>

                <div className="h-[1px] bg-white/5" />

                <div className="bg-[var(--bg-secondary)] rounded-lg overflow-hidden border border-[var(--border-subtle)] shadow-xl">
                  {/* Todo Input */}
                  <div className="p-4 bg-[var(--bg-tertiary)]">
                    <form onSubmit={handleAddTodo} className="space-y-3">
                      <div className="relative">
                        <input 
                          type="text" 
                          value={isImpersonating ? "View-Only Mode" : newTodoText}
                          onChange={(e) => !isImpersonating && setNewTodoText(e.target.value)}
                          placeholder={isImpersonating ? "Permission restricted" : "What's on your mind today?"}
                          disabled={isImpersonating}
                          className={`w-full bg-[var(--bg-modifier-selected)] text-[var(--text-normal)] p-3 pl-10 rounded-lg outline-none focus:ring-1 focus:ring-[#5865F2] transition-colors ${isImpersonating ? 'opacity-50 cursor-not-allowed italic' : ''}`}
                        />
                        <div className="absolute left-3 top-1/2 -translate-y-1/2">
                          <Plus className="w-5 h-5 text-[var(--text-muted)]" />
                        </div>
                        <button 
                          type="submit" 
                          disabled={!newTodoText.trim() || isImpersonating}
                          className="absolute right-3 top-1/2 -translate-y-1/2 text-[#5865F2] hover:text-[var(--header-primary)] transition-colors disabled:opacity-0"
                        >
                          Add Target
                        </button>
                      </div>
                      
                      <div className={`flex items-center gap-2 ${isImpersonating ? 'opacity-50 pointer-events-none' : ''}`}>
                        <span className="text-[10px] font-bold uppercase tracking-wider text-[var(--text-muted)]">For:</span>
                        {(['today', 'tomorrow', 'someday'] as const).map((date) => (
                          <button
                            key={date}
                            type="button"
                            onClick={() => setNewTodoDueDate(date)}
                            className={`px-3 py-1 rounded-full text-[11px] font-bold uppercase transition-all ${
                              newTodoDueDate === date 
                                ? 'bg-[#5865F2] text-white' 
                                : 'bg-[var(--bg-tertiary)] text-[var(--text-muted)] hover:bg-[var(--bg-modifier-selected)] hover:text-[var(--text-normal)]'
                            }`}
                          >
                            {date}
                          </button>
                        ))}
                      </div>
                    </form>
                  </div>

                  {/* Todo List */}
                  <div className="divide-y divide-[var(--border-subtle)] max-h-[500px] overflow-y-auto custom-scrollbar">
                    {todayTodos.length === 0 ? (
                      <div className="p-12 text-center space-y-4">
                        <div className="w-16 h-16 bg-[var(--bg-tertiary)] rounded-full flex items-center justify-center mx-auto">
                          <ListTodo className="w-8 h-8 text-[var(--text-muted)]" />
                        </div>
                        <div>
                          <p className="text-[var(--header-primary)] font-medium">Your today's target is clear!</p>
                          <p className="text-[var(--text-muted)] text-sm">Add a task above to get started on your daily goals.</p>
                        </div>
                      </div>
                    ) : (
                      todayTodos.map((todo) => (
                        <div 
                          key={todo.id}
                          className="p-3 md:p-4 flex items-start md:items-center gap-3 md:gap-4 hover:bg-[var(--bg-modifier-selected)] transition-colors group"
                        >
                          <button 
                            onClick={() => handleToggleTodo(todo.id, todo.completed)}
                            className={`shrink-0 mt-0.5 md:mt-0 transition-colors ${todo.completed ? 'text-[#23A559]' : 'text-[var(--text-muted)] hover:text-[var(--text-normal)]'}`}
                          >
                            {todo.completed ? <CheckCircle2 className="w-5 h-5 md:w-6 md:h-6" /> : <Circle className="w-5 h-5 md:w-6 md:h-6" />}
                          </button>
                          
                          <div className="flex-1 min-w-0">
                            <p className={`text-sm md:text-[15px] transition-all leading-tight break-words ${todo.completed ? 'text-[var(--text-muted)] line-through' : 'text-[var(--text-normal)]'}`}>
                              {todo.text}
                            </p>
                            <div className="flex flex-wrap items-center gap-2 md:gap-3 mt-1.5 focus-within:">
                              <div className="flex items-center gap-1 text-[var(--text-muted)]">
                                <Clock className="w-2.5 h-2.5 md:w-3 md:h-3" />
                                <span className="text-[9px] md:text-[10px] font-medium uppercase tracking-tight">
                                  {formatTodoDate(todo.createdAt)}
                                </span>
                              </div>
                              {todo.dueDate && (
                                <div className={`flex items-center gap-1 ${
                                  (() => {
                                    const effective = getEffectiveDueDate(todo);
                                    return !todo.completed && effective === 'overdue' ? 'text-[#F23F43]' : 'text-[#5865F2]';
                                  })()
                                }`}>
                                  <Calendar className="w-2.5 h-2.5 md:w-3 md:h-3" />
                                  <span className="text-[9px] md:text-[10px] font-bold uppercase tracking-tight">
                                    {(() => {
                                      const effective = getEffectiveDueDate(todo);
                                      if (todo.completed) return todo.dueDate;
                                      if (effective === 'overdue') return `Overdue (${formatTodoDate(todo.createdAt)})`;
                                      return effective;
                                    })()}
                                  </span>
                                </div>
                              )}
                            </div>
                          </div>

                          <button 
                            onClick={() => handleDeleteTodo(todo.id)}
                            className="text-[var(--text-muted)] hover:text-[#F23F43] transition-colors opacity-0 group-hover:opacity-100 px-2"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </div>
                      ))
                    )}
                  </div>

                  {/* Stats Footer */}
                  {todayTotal > 0 && (
                    <div className="p-4 bg-[var(--bg-secondary)]/30 backdrop-blur-sm px-6 flex items-center justify-between rounded-b-2xl border-t border-white/5">
                      <div className="flex items-center gap-2">
                        <div className="w-1.5 h-1.5 rounded-full bg-[#5865F2] animate-pulse" />
                        <span className="text-[10px] font-black uppercase tracking-[0.1em] text-[var(--text-muted)]">
                          {todayCompleted} of {todayTotal} targets cleared
                        </span>
                      </div>
                      <div className="flex items-center gap-3">
                        <div className="h-1 w-24 bg-white/5 rounded-full overflow-hidden hidden md:block">
                          <motion.div 
                            initial={{ width: 0 }}
                            animate={{ width: `${todayProgress}%` }}
                            className="h-full bg-[#23A559]"
                          />
                        </div>
                        <span className={`text-[10px] font-black uppercase tracking-widest ${todayProgress === 100 ? 'text-[#23A559]' : 'text-[var(--header-primary)]'}`}>
                          {Math.round(todayProgress)}% COMPLETE
                        </span>
                      </div>
                    </div>
                  )}
                </div>

                {/* Historical Daily Points Block */}
                <div className="bg-[var(--bg-secondary)] rounded-2xl overflow-hidden border border-[var(--border-subtle)] shadow-xl p-5 md:p-6 space-y-4">
                  <div className="flex items-center justify-between border-b border-white/5 pb-3">
                    <div className="flex items-center gap-2">
                      <Trophy className="w-5 h-5 text-[#F0B232]" />
                      <h3 className="text-sm font-bold text-[var(--header-primary)]">14-Day Points History</h3>
                    </div>
                    <span className="text-[10px] uppercase font-black tracking-wider text-[var(--text-muted)]">Past 2 Weeks</span>
                  </div>
                  
                  <div className="grid grid-cols-2 sm:grid-cols-7 gap-3 select-none">
                    {getHistorical14Days().map((day) => {
                      const [year, month, dateDay] = day.date.split('-').map(Number);
                      const dateObj = new Date(year, month - 1, dateDay);
                      const formattedDate = format(dateObj, 'EEE, MMM d');
                      return (
                        <div 
                          key={day.date} 
                          className={`flex flex-col items-center justify-between p-3 rounded-xl border transition-all duration-200 ${
                            day.isToday 
                              ? 'bg-[#5865F2]/10 border-[#5865F2]/40 text-[#5865F2]' 
                              : 'bg-[var(--bg-tertiary)] border-[var(--border-subtle)] text-[var(--text-muted)] hover:border-[var(--text-muted)]/20'
                          }`}
                        >
                          <span className="text-[10px] font-bold text-center leading-tight truncate w-full">
                            {day.isToday ? 'Today' : formattedDate}
                          </span>
                          
                          <div className="my-2 flex flex-col items-center">
                            <span className={`text-base font-black ${day.score > 0 ? (day.isToday ? 'text-[#5865F2]' : 'text-[var(--header-primary)]') : 'text-[var(--text-muted)]/40'}`}>
                              {day.score}
                            </span>
                            <span className="text-[7px] font-black uppercase tracking-widest leading-none text-center block">pts</span>
                          </div>

                          <div className="w-full h-1 bg-[var(--bg-primary)] rounded-full overflow-hidden">
                            <div 
                              className={`h-full rounded-full ${day.score >= 85 ? 'bg-[#23A559]' : day.score >= 50 ? 'bg-[#5865F2]' : day.score > 0 ? 'bg-[#D97706]' : 'bg-transparent'}`} 
                              style={{ width: `${Math.min(100, (day.score / 100) * 100)}%` }}
                            />
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>

                {/* Score Breakdown Section */}
                <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                  <div className="md:col-span-2 bg-gradient-to-br from-[#5865F2] to-[#4752C4] rounded-3xl p-6 text-white relative overflow-hidden shadow-xl border border-white/10">
                    <div className="absolute top-0 right-0 w-32 h-32 bg-white/10 rounded-full -mr-16 -mt-16 blur-2xl" />
                    <div className="relative z-10">
                      <div className="flex items-center justify-between mb-6">
                        <div>
                          <p className="text-[10px] font-black uppercase tracking-[0.2em] text-white/60 mb-1">Today's Performance</p>
                          <h3 className="text-3xl font-black italic tracking-tighter">Ranking Points</h3>
                        </div>
                        <div className="flex flex-col items-end">
                           <span className="text-5xl font-black italic tracking-tighter drop-shadow-lg">{currentScore.total}</span>
                           <span className="text-[10px] font-black uppercase tracking-widest text-white/50">Total Points</span>
                        </div>
                      </div>
                      
                      <div className="grid grid-cols-4 gap-2 md:gap-4">
                        {[
                          { label: 'Tasks', score: currentScore.breakdown.tasks, max: 40, color: '#FFFFFF' },
                          { label: 'Flashcards', score: currentScore.breakdown.flashcards, max: 30, color: '#FFFFFF' },
                          { label: 'Practice', score: currentScore.breakdown.questions, max: 15, color: '#FFFFFF' },
                          { label: 'Hours', score: currentScore.breakdown.hours, max: 15, color: '#FFFFFF' }
                        ].map((item) => (
                          <div key={item.label} className="bg-white/10 rounded-2xl p-2 md:p-3 border border-white/5 backdrop-blur-sm">
                             <div className="flex flex-col">
                               <span className="text-[11px] font-black italic leading-none">{item.score}</span>
                               <div className="h-1 w-full bg-black/20 rounded-full mt-2 overflow-hidden">
                                 <motion.div 
                                   initial={{ width: 0 }}
                                   animate={{ width: `${(item.score / item.max) * 100}%` }}
                                   className="h-full bg-white"
                                 />
                               </div>
                               <span className="text-[7px] font-black uppercase tracking-widest text-white/40 mt-1.5">{item.label}</span>
                             </div>
                          </div>
                        ))}
                      </div>
                    </div>
                  </div>

                  <div className="bg-[var(--bg-tertiary)] rounded-3xl p-6 border border-[var(--border-subtle)] flex flex-col justify-center items-center text-center space-y-3 shadow-xl">
                    <Trophy className="w-10 h-10" style={{ color: perfLevel.color }} />
                    <div>
                      <p className="text-[10px] font-black uppercase tracking-[0.2em] text-[var(--text-muted)]">Performance Level</p>
                      <p className={`text-xl font-black italic tracking-tight mb-1`} style={{ color: perfLevel.color }}>{perfLevel.label}</p>
                      <p className="text-[9px] font-bold text-[var(--text-muted)] uppercase tracking-widest opacity-60">
                        Next: {perfLevel.next}
                      </p>
                      <p className="text-[var(--text-muted)] text-[9px] font-medium italic mt-3 leading-relaxed opacity-40">
                        Save record to update your leaderboard position.
                      </p>
                    </div>
                  </div>
                </div>

                <div className="h-[1px] bg-white/5" />
                <div className="bg-[var(--bg-secondary)] rounded-3xl border border-[var(--border-subtle)] p-6 md:p-8 space-y-8 shadow-2xl relative overflow-hidden group/tracker">
                  <div className="absolute top-0 right-0 w-64 h-64 bg-[#5865F2]/5 rounded-full -mr-32 -mt-32 blur-3xl opacity-0 group-hover/tracker:opacity-100 transition-opacity" />
                  
                  <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-6 relative z-10">
                    <div className="space-y-1">
                      <h3 className="text-xl font-bold text-[var(--header-primary)] flex items-center gap-3">
                        <Activity className="w-5 h-5 text-[#23A559]" />
                        Daily Revision Tracker
                      </h3>
                      <p className="text-[var(--text-muted)] text-[11px] font-bold uppercase tracking-[0.2em] flex items-center gap-2">
                        <Calendar className="w-3 h-3" />
                        Logging for: <span className="text-[#23A559]">{format(currentDate, 'MMMM d, yyyy')}</span>
                      </p>
                    </div>
                    
                    <div className="flex flex-wrap items-end gap-3 md:gap-4 bg-[var(--bg-tertiary)] p-6 rounded-2xl border border-[var(--border-subtle)] shadow-inner w-full lg:w-auto">
                      {currentDate.getDay() === 0 && (
                        <div className="flex items-end gap-3 p-3 bg-white/5 rounded-xl border border-white/5 w-full lg:w-auto mb-2 lg:mb-0">
                          <div className="flex-1 min-w-[90px] space-y-1.5">
                            <label className="text-[10px] font-black text-[#5865F2] uppercase tracking-widest ml-1">Max Marks</label>
                            <input 
                              type="number" 
                              min="1"
                              value={testMaxMarks}
                              onChange={(e) => setTestMaxMarks(e.target.value)}
                              placeholder="e.g. 100"
                              className="w-full bg-[var(--bg-primary)] text-[var(--text-normal)] p-3 rounded-xl border border-[var(--border-subtle)] focus:border-[#5865F2] outline-none text-center font-black text-sm transition-all hover:border-[var(--text-muted)]/30"
                            />
                          </div>
                          <div className="flex-1 min-w-[90px] space-y-1.5">
                            <label className="text-[10px] font-black text-[#6366f1] uppercase tracking-widest ml-1">Obtained</label>
                            <input 
                              type="number" 
                              min="0"
                              value={testObtainedMarks}
                              onChange={(e) => setTestObtainedMarks(e.target.value)}
                              placeholder="e.g. 85"
                              className="w-full bg-[var(--bg-primary)] text-[var(--text-normal)] p-3 rounded-xl border border-[var(--border-subtle)] focus:border-[#5865F2] outline-none text-center font-black text-sm transition-all hover:border-[var(--text-muted)]/30"
                            />
                          </div>
                        </div>
                      )}
                      <div className="flex-1 min-w-[80px] space-y-1.5">
                        <label className="text-[10px] font-black text-[var(--text-muted)] uppercase tracking-widest ml-1">Flashcards</label>
                        <input 
                          type="number" 
                          min="0"
                          value={flashcardsRevision}
                          onChange={(e) => setFlashcardsRevision(e.target.value)}
                          className="w-full bg-[var(--bg-primary)] text-[var(--text-normal)] p-3 rounded-xl border border-[var(--border-subtle)] focus:border-[#5865F2] outline-none text-center font-black text-sm transition-all hover:border-[var(--text-muted)]/30"
                        />
                      </div>
                      <div className="flex-1 min-w-[80px] space-y-1.5">
                        <label className="text-[10px] font-black text-[var(--text-muted)] uppercase tracking-widest ml-1">Questions</label>
                        <input 
                          type="number" 
                          min="0"
                          value={practiceQuestions}
                          onChange={(e) => setPracticeQuestions(e.target.value)}
                          className="w-full bg-[var(--bg-primary)] text-[var(--text-normal)] p-3 rounded-xl border border-[var(--border-subtle)] focus:border-[#5865F2] outline-none text-center font-black text-sm transition-all hover:border-[var(--text-muted)]/30"
                        />
                      </div>
                      <div className="flex-1 min-w-[80px] space-y-1.5">
                        <label className="text-[10px] font-black text-[var(--text-muted)] uppercase tracking-widest ml-1">Study Hours</label>
                        <input 
                          type="number" 
                          min="0"
                          step="0.5"
                          value={studyHours}
                          onChange={(e) => setStudyHours(e.target.value)}
                          className="w-full bg-[var(--bg-primary)] text-[var(--text-normal)] p-3 rounded-xl border border-[var(--border-subtle)] focus:border-[#5865F2] outline-none text-center font-black text-sm transition-all hover:border-[var(--text-muted)]/30"
                        />
                      </div>
                      <div className="w-full md:w-auto">
                        <motion.button 
                          whileHover={!isImpersonating ? { scale: 1.02, translateY: -1 } : {}}
                          whileTap={!isImpersonating ? { scale: 0.98 } : {}}
                          onClick={() => !isImpersonating && handleSaveStats()}
                          disabled={isSavingStats || isImpersonating}
                          className="w-full md:w-auto bg-[#23A559] hover:bg-[#1C8B4C] text-white px-5 py-3 rounded-xl font-black text-[11px] uppercase tracking-widest transition-all h-[44.5px] disabled:opacity-50 shadow-[0_4px_12px_-2px_rgba(35,165,89,0.3)] hover:shadow-[0_8px_16px_-4px_rgba(35,165,89,0.4)] flex items-center justify-center gap-2 min-w-[130px] group relative overflow-hidden"
                        >
                          {isSavingStats ? (
                            <div className="w-4 h-4 border-2 border-white/30 border-t-white rounded-full animate-spin" />
                          ) : (
                            <>
                              <Save className="w-4 h-4 opacity-60 group-hover:opacity-100 transition-opacity" />
                              <span className="relative z-10">{isImpersonating ? 'Restricted' : 'Save Record'}</span>
                              <div className="absolute inset-0 bg-gradient-to-r from-white/0 via-white/10 to-white/0 -translate-x-full group-hover:translate-x-full transition-transform duration-1000 ease-in-out" />
                            </>
                          )}
                        </motion.button>
                      </div>
                    </div>
                  </div>
                  <div className="grid grid-cols-1 lg:grid-cols-2 gap-8 lg:gap-12 pt-4">
                    <div className="space-y-4">
                      <h4 className="text-[11px] font-black text-[var(--text-muted)] uppercase tracking-widest flex items-center gap-2 px-1">
                        <div className="w-1.5 h-1.5 rounded-full bg-[#23A559]" />
                        Flashcard Mastery Map
                      </h4>
                      <div className="bg-[var(--bg-tertiary)] p-6 rounded-2xl border border-[var(--border-subtle)] heatmap-compact flex flex-col items-center shadow-2xl">
                        <CalendarHeatmap
                          startDate={subDays(new Date(), 80)}
                          endDate={new Date()}
                          values={allDailyStats.map(s => ({ date: s.date, count: s.flashcardsRevision }))}
                          classForValue={(value) => {
                            if (!value || value.count === 0) return 'color-empty';
                            if (value.count < 50) return 'color-scale-1';
                            if (value.count < 100) return 'color-scale-2';
                            if (value.count < 200) return 'color-scale-3';
                            return 'color-scale-4';
                          }}
                          tooltipDataAttrs={(value: any) => ({
                            'data-tooltip-id': 'flashcards-tooltip',
                            'data-tooltip-content': value.date ? `${value.date}: ${value.count} flashcards` : 'No flashcards revised',
                          })}
                        />
                        <Tooltip id="flashcards-tooltip" />
                        
                        <div className="w-full flex items-center justify-center gap-10 mt-6 pt-5 border-t border-white/[0.03]">
                          <div className="flex items-center gap-3 group/streak">
                            <div className="p-2 bg-[#D97706]/10 rounded-lg group-hover/streak:bg-[#D97706]/20 transition-colors">
                              <Flame className={`w-4 h-4 ${flashcardsStreaks.current > 0 ? 'text-[#D97706]' : 'text-[var(--text-muted)] opacity-30'}`} />
                            </div>
                            <div className="flex flex-col">
                              <span className="text-sm font-black text-[var(--header-primary)] leading-none tracking-tight">{flashcardsStreaks.current}d</span>
                              <span className="text-[8px] font-bold text-[var(--text-muted)] uppercase tracking-widest mt-1 opacity-60">Current Streak</span>
                            </div>
                          </div>
                          <div className="flex items-center gap-3 group/best">
                            <div className="p-2 bg-[#5865F2]/10 rounded-lg group-hover/best:bg-[#5865F2]/20 transition-colors">
                              <Trophy className={`w-4 h-4 ${flashcardsStreaks.highest > 0 ? 'text-[#5865F2]' : 'text-[var(--text-muted)] opacity-30'}`} />
                            </div>
                            <div className="flex flex-col">
                              <span className="text-sm font-black text-[var(--header-primary)] leading-none tracking-tight">{flashcardsStreaks.highest}d</span>
                              <span className="text-[8px] font-bold text-[var(--text-muted)] uppercase tracking-widest mt-1 opacity-60">Personal Best</span>
                            </div>
                          </div>
                        </div>
                      </div>
                    </div>

                    <div className="space-y-4">
                      <h4 className="text-[11px] font-black text-[var(--text-muted)] uppercase tracking-widest flex items-center gap-2 px-1">
                        <div className="w-1.5 h-1.5 rounded-full bg-[#5865F2]" />
                        Question Analytics
                      </h4>
                      <div className="bg-[var(--bg-tertiary)] p-6 rounded-2xl border border-[var(--border-subtle)] heatmap-compact flex flex-col items-center shadow-2xl">
                        <CalendarHeatmap
                          startDate={subDays(new Date(), 80)}
                          endDate={new Date()}
                          values={allDailyStats.map(s => ({ date: s.date, count: s.practiceQuestions }))}
                          classForValue={(value) => {
                            if (!value || value.count === 0) return 'color-empty';
                            if (value.count < 10) return 'color-scale-1';
                            if (value.count < 25) return 'color-scale-2';
                            if (value.count < 50) return 'color-scale-3';
                            return 'color-scale-4';
                          }}
                          tooltipDataAttrs={(value: any) => ({
                            'data-tooltip-id': 'practice-tooltip',
                            'data-tooltip-content': value.date ? `${value.date}: ${value.count} questions` : 'No questions solved',
                          })}
                        />
                        <Tooltip id="practice-tooltip" />

                        <div className="w-full flex items-center justify-center gap-10 mt-6 pt-5 border-t border-white/[0.03]">
                          <div className="flex items-center gap-3 group/streak-qs">
                            <div className="p-2 bg-[#D97706]/10 rounded-lg group-hover/streak-qs:bg-[#D97706]/20 transition-colors">
                              <Flame className={`w-4 h-4 ${practiceStreaks.current > 0 ? 'text-[#D97706]' : 'text-[var(--text-muted)] opacity-30'}`} />
                            </div>
                            <div className="flex flex-col">
                              <span className="text-sm font-black text-[var(--header-primary)] leading-none tracking-tight">{practiceStreaks.current}d</span>
                              <span className="text-[8px] font-bold text-[var(--text-muted)] uppercase tracking-widest mt-1 opacity-60">Current Streak</span>
                            </div>
                          </div>
                          <div className="flex items-center gap-3 group/best-qs">
                            <div className="p-2 bg-[#5865F2]/10 rounded-lg group-hover/best-qs:bg-[#5865F2]/20 transition-colors">
                              <Trophy className={`w-4 h-4 ${practiceStreaks.highest > 0 ? 'text-[#5865F2]' : 'text-[var(--text-muted)] opacity-30'}`} />
                            </div>
                            <div className="flex flex-col">
                              <span className="text-sm font-black text-[var(--header-primary)] leading-none tracking-tight">{practiceStreaks.highest}d</span>
                              <span className="text-[8px] font-bold text-[var(--text-muted)] uppercase tracking-widest mt-1 opacity-60">Personal Best</span>
                            </div>
                          </div>
                        </div>
                      </div>
                    </div>
                  </div>

                  {/* Study Time Visualization (Digital Wellbeing Style) */}
                  <div className="pt-8 border-t border-white/5 space-y-6">
                    <div className="text-center space-y-1">
                      <h2 className="text-4xl font-black text-[var(--header-primary)] tracking-tight">
                        {formatStudyTime(Number(studyHours))}
                      </h2>
                      <p className="text-[var(--text-muted)] text-[12px] font-black uppercase tracking-widest opacity-60">Today</p>
                    </div>

                    <div className="bg-[var(--bg-floating)] p-8 rounded-[2.5rem] border border-[var(--border-subtle)] relative overflow-hidden group hover:border-[var(--text-muted)]/20 transition-all shadow-xl">
                      <div className="absolute top-0 right-0 w-64 h-64 bg-[#5865F2]/5 rounded-full -mr-32 -mt-32 blur-3xl opacity-0 group-hover:opacity-100 transition-opacity" />
                      
                      <div className="relative h-48 flex items-end justify-between px-2">
                        {/* Grid Lines */}
                        <div className="absolute inset-0 flex flex-col justify-between pointer-events-none pb-8 pr-2">
                          {[9, 6, 3, 0].map((hour) => (
                            <div key={hour} className="relative flex items-center">
                              <div className="flex-1 h-[1px] bg-[var(--border-subtle)]" />
                              <span className="text-[9px] font-black text-[var(--text-muted)] opacity-60 ml-4">{hour}h</span>
                            </div>
                          ))}
                        </div>

                        {/* Bars */}
                        <div className="relative z-10 w-full flex items-end justify-between pr-6 sm:pr-10 gap-1 sm:gap-2">
                          {weeklyData.map((day) => {
                            const isSelected = selectedBarDate === day.date;
                            return (
                              <div 
                                key={day.date} 
                                onClick={() => setSelectedBarDate(isSelected ? null : day.date)}
                                className="flex flex-col items-center gap-3 group/bar relative cursor-pointer mx-0.5 sm:mx-1 flex-1 min-w-0 max-w-[40px] select-none"
                              >
                                {/* Hover Value Label */}
                                <div className={`absolute -top-7 left-1/2 -translate-x-1/2 transition-all duration-200 pointer-events-none scale-90 z-20 ${
                                  isSelected ? 'opacity-100 scale-100' : 'opacity-0 group-hover/bar:opacity-100 group-hover/bar:scale-100'
                                }`}>
                                  <span className="text-[10px] font-black text-white bg-[#5865F2] px-2 py-0.5 rounded-md shadow-xl border border-white/10 whitespace-nowrap">
                                    {day.hours.toFixed(1)}h
                                  </span>
                                </div>
                                
                                <div className={`relative w-full max-w-[22px] sm:max-w-[32px] bg-[var(--bg-modifier-selected)]/20 rounded-t-sm rounded-b-sm h-32 transition-colors overflow-hidden ${
                                  isSelected ? 'bg-[var(--bg-modifier-selected)]/40' : 'group-hover/bar:bg-[var(--bg-modifier-selected)]/40'
                                }`}>
                                  <div className="w-full h-full absolute inset-0">
                                    <motion.div 
                                      whileHover={{ opacity: 0.9 }}
                                      initial={{ height: 0 }}
                                      animate={{ height: `${(day.hours / maxHours) * 100}%` }}
                                      transition={{ duration: 1, ease: [0.23, 1, 0.32, 1] }}
                                      className={`w-full absolute bottom-0 rounded-t-sm ${day.isToday ? 'bg-[#5865F2]' : 'bg-[var(--text-muted)]/60'}`}
                                    />
                                  </div>
                                </div>
                                <span className={`text-[10px] font-black uppercase tracking-widest ${day.isToday ? 'text-[var(--header-primary)]' : 'text-[var(--text-muted)] opacity-40'}`}>
                                  {day.dayName}
                                </span>
                              </div>
                            );
                          })}
                        </div>
                      </div>

                      <div className="mt-8 flex items-center justify-center gap-4 py-4 border-t border-white/[0.03]">
                        <ChevronLeft className="w-4 h-4 text-[var(--text-muted)] cursor-not-allowed opacity-20" />
                        <span className="text-[11px] font-black text-[var(--header-primary)] uppercase tracking-widest">
                          {format(currentDate, 'EEE, d MMM')}
                        </span>
                        <ChevronLeft className="w-4 h-4 text-[var(--text-muted)] transform rotate-180 cursor-not-allowed opacity-20" />
                      </div>
                    </div>

                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                      <div className="bg-[var(--bg-secondary)]/50 p-6 rounded-3xl border border-[var(--border-subtle)] space-y-4">
                        <div className="space-y-1">
                          <h4 className="text-[11px] font-black text-[var(--header-primary)] uppercase tracking-[0.2em] flex items-center gap-2">
                            <div className="w-1.5 h-1.5 rounded-full bg-[#5865F2] animate-pulse" />
                            Focus Continuity
                          </h4>
                          <p className="text-[10px] text-[var(--text-muted)] font-medium leading-relaxed">Consistency in daily focus hours is the predictor of long-term academic excellence.</p>
                        </div>
                        
                        <div className="grid grid-cols-2 gap-3">
                          <div className="bg-[var(--bg-tertiary)] p-3 rounded-2xl border border-[var(--border-subtle)]">
                            <span className="text-[8px] font-black text-[var(--text-muted)] uppercase tracking-widest block mb-1 opacity-50">Efficiency</span>
                            <span className={`text-[11px] font-black leading-none ${Number(studyHours) >= 4 ? 'text-[#23A559]' : 'text-[#D97706]'}`}>
                              {Number(studyHours) >= 8 ? 'Mastery' : Number(studyHours) >= 4 ? 'Deep Focus' : 'Base Focus'}
                            </span>
                          </div>
                          <div className="bg-[var(--bg-tertiary)] p-3 rounded-2xl border border-[var(--border-subtle)]">
                            <span className="text-[8px] font-black text-[var(--text-muted)] uppercase tracking-widest block mb-1 opacity-50">Target</span>
                            <span className="text-[11px] font-black text-[var(--header-primary)] leading-none">7.0h / Day</span>
                          </div>
                        </div>
                      </div>

                      <div className="bg-[var(--bg-secondary)]/50 p-6 rounded-3xl border border-[var(--border-subtle)] flex flex-col justify-center shadow-inner">
                        <div className="flex items-center justify-between mb-4">
                          <span className="text-[10px] font-black text-[var(--text-muted)] uppercase tracking-widest opacity-80">Weekly Average</span>
                          <span className="text-xl font-black text-[var(--header-primary)] leading-none">
                            {(weeklyData.reduce((acc, d) => acc + d.hours, 0) / 7).toFixed(1)}h
                          </span>
                        </div>
                        <div className="h-2 w-full bg-[var(--bg-tertiary)] rounded-full overflow-hidden border border-[var(--border-subtle)]">
                          <motion.div 
                            initial={{ width: 0 }}
                            animate={{ width: `${(weeklyData.reduce((acc, d) => acc + d.hours, 0) / (7 * 9)) * 100}%` }}
                            className="h-full bg-gradient-to-r from-[#5865F2] to-[#4752C4] rounded-full shadow-[0_4px_12px_rgba(88,101,242,0.3)]"
                          />
                        </div>
                      </div>
                    </div>
                  </div>

                </div>
              </motion.div>
            )}

            {activeTab === 'notifications' && (
              <motion.div 
                initial={{ opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                className="space-y-8"
              >
                <div className="space-y-2">
                  <h1 className="text-2xl font-bold text-[var(--header-primary)]">Notifications & Sound</h1>
                  <p className="text-[var(--text-muted)] text-sm">Control how you receive alerts and feedback.</p>
                </div>

                <div className="bg-[var(--bg-secondary)] rounded-lg overflow-hidden border border-[var(--border-subtle)]">
                  <div className="p-4 md:p-6 space-y-6">
                    {/* Desktop Notifications */}
                    <div className="flex items-center justify-between gap-4">
                      <div className="space-y-1">
                        <p className="text-[var(--header-primary)] font-bold">Desktop Notifications</p>
                        <p className="text-[var(--text-muted)] text-sm leading-relaxed">
                          Receive browser push notifications for mentions and direct messages when the app is in the background.
                        </p>
                      </div>
                      <button 
                        onClick={() => handleToggleSetting('notificationsEnabled', !(profile?.notificationsEnabled ?? true))}
                        className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 ease-in-out focus:outline-none ${(profile?.notificationsEnabled ?? true) ? 'bg-[#5865F2] ring-2 ring-[#5865F2]/20' : 'bg-[#4E5058]'}`}
                      >
                        <span 
                          className={`pointer-events-none inline-block h-5 w-5 transform rounded-full bg-white shadow-lg ring-0 transition duration-200 ease-in-out ${(profile?.notificationsEnabled ?? true) ? 'translate-x-5' : 'translate-x-0'}`}
                        />
                      </button>
                    </div>

                    <div className="h-[1px] bg-[var(--border-subtle)]" />

                    {/* Sound Effects */}
                    <div className="flex items-center justify-between gap-4">
                      <div className="space-y-1">
                        <p className="text-[var(--header-primary)] font-bold">Sound Effects</p>
                        <p className="text-[var(--text-muted)] text-sm leading-relaxed">
                          Play subtle sounds for messages, mentions, and UI actions.
                        </p>
                      </div>
                      <button 
                        onClick={() => handleToggleSetting('soundsEnabled', !(profile?.soundsEnabled ?? true))}
                        className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 ease-in-out focus:outline-none ${(profile?.soundsEnabled ?? true) ? 'bg-[#5865F2] ring-2 ring-[#5865F2]/20' : 'bg-[#4E5058]'}`}
                      >
                        <span 
                          className={`pointer-events-none inline-block h-5 w-5 transform rounded-full bg-white shadow-lg ring-0 transition duration-200 ease-in-out ${(profile?.soundsEnabled ?? true) ? 'translate-x-5' : 'translate-x-0'}`}
                        />
                      </button>
                    </div>
                  </div>
                </div>
              </motion.div>
            )}

            {activeTab === 'safety' && (
              <motion.div 
                initial={{ opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                className="space-y-8"
              >
                <div className="space-y-2">
                  <h1 className="text-2xl font-bold text-[var(--header-primary)]">Privacy & Safety</h1>
                  <p className="text-[var(--text-muted)] text-sm">Manage who can interact with you and what you see on Discord.</p>
                </div>

                <div className="bg-[var(--bg-secondary)] rounded-lg overflow-hidden border border-[var(--border-subtle)]">
                  <div className="p-4 md:p-6 space-y-6">
                    <div className="flex items-center justify-between gap-4">
                      <div className="space-y-1">
                        <p className="text-[var(--header-primary)] font-bold">Safe Direct Messaging</p>
                        <p className="text-[var(--text-muted)] text-sm leading-relaxed">
                          Automatically detect and filter abusive language from your outgoing messages. 
                          When enabled, keywords will be replaced with educational instructions.
                        </p>
                      </div>
                      <button 
                        onClick={() => handleToggleProfanityFilter(!profile?.profanityFilterEnabled)}
                        className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 ease-in-out focus:outline-none ${profile?.profanityFilterEnabled ? 'bg-[#23A559]' : 'bg-[#4E5058]'}`}
                      >
                        <span 
                          className={`pointer-events-none inline-block h-5 w-5 transform rounded-full bg-white shadow ring-0 transition duration-200 ease-in-out ${profile?.profanityFilterEnabled ? 'translate-x-5' : 'translate-x-0'}`}
                        />
                      </button>
                    </div>

                    <div className="h-[1px] bg-white/5" />

                    <div className="space-y-4">
                      <div className="flex items-start gap-4">
                        <div className="bg-[var(--bg-tertiary)] p-3 rounded-lg shrink-0">
                          <Shield className="w-6 h-6 text-[var(--text-muted)]" />
                        </div>
                        <div>
                          <p className="text-[var(--header-primary)] font-bold mb-1">Server Privacy Defaults</p>
                          <p className="text-[var(--text-muted)] text-sm">These settings apply when you join a new server. They do not apply to your existing servers.</p>
                        </div>
                      </div>
                    </div>
                  </div>
                </div>
              </motion.div>
            )}

            {activeTab === 'appearance' && (
              <motion.div 
                initial={{ opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                className="space-y-8"
              >
                <div className="space-y-2">
                  <h1 className="text-2xl font-bold text-[var(--header-primary)]">Appearance</h1>
                  <p className="text-[var(--text-muted)] text-sm">Customize how Discord looks for you.</p>
                </div>
                <div className="grid grid-cols-2 gap-4">
                  <div 
                    onClick={() => handleUpdateTheme('dark')}
                    className={`bg-[#313338] border-2 p-4 rounded-lg flex flex-col items-center gap-3 cursor-pointer transition-all ${
                      (profile?.theme || 'dark') === 'dark' ? 'border-[#5865F2]' : 'border-transparent hover:bg-[#383A40]'
                    }`}
                  >
                    <div className="w-full h-12 bg-[#2B2D31] rounded" />
                    <span className={`text-sm font-bold ${(profile?.theme || 'dark') === 'dark' ? 'text-[#5865F2]' : 'text-[#949BA4]'}`}>Dark</span>
                  </div>
                  <div 
                    onClick={() => handleUpdateTheme('light')}
                    className={`bg-[#DBDEE1] border-2 p-4 rounded-lg flex flex-col items-center gap-3 cursor-pointer transition-all ${
                      profile?.theme === 'light' ? 'border-[#5865F2]' : 'border-transparent hover:bg-white'
                    }`}
                  >
                    <div className="w-full h-12 bg-white rounded" />
                    <span className={`text-sm font-bold ${profile?.theme === 'light' ? 'text-[#5865F2]' : 'text-[#313338]'}`}>Light</span>
                  </div>
                </div>
              </motion.div>
            )}

          </div>
        </div>

        {/* Undo Snackbar */}
        <AnimatePresence>
          {showUndoSnackbar && (
              <motion.div
                initial={{ opacity: 0, y: 50, scale: 0.95 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                exit={{ opacity: 0, scale: 0.95 }}
                className="fixed bottom-4 md:bottom-8 left-4 right-4 md:left-1/2 md:right-auto md:-translate-x-1/2 z-50 flex flex-col md:flex-row items-center gap-4 md:gap-6 bg-[#111214] border border-white/5 shadow-2xl px-4 md:px-6 py-3 md:py-4 rounded-lg md:min-w-[320px]"
              >
                <div className="flex items-center gap-3 flex-1 w-full">
                  <div className="w-8 h-8 rounded-full bg-[#F23F43]/10 flex items-center justify-center shrink-0">
                    <Trash2 className="w-4 h-4 text-[#F23F43]" />
                  </div>
                  <p className="text-white text-xs md:text-sm font-medium">Deleted target from your list</p>
                </div>
                <div className="flex items-center justify-between md:justify-end gap-4 w-full md:w-auto mt-1 md:mt-0">
                  <button
                    onClick={handleUndoDelete}
                    className="text-[#5865F2] hover:text-white text-[11px] md:text-sm font-bold uppercase tracking-wider transition-colors"
                  >
                    Undo
                  </button>
                  <div className="hidden md:block w-[1px] h-4 bg-white/10" />
                  <button
                    onClick={() => setShowUndoSnackbar(false)}
                    className="text-[#949BA4] hover:text-white p-1"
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
