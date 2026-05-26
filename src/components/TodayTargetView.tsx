import React, { useState, useEffect, useRef } from 'react';
import { auth, db, handleFirestoreError, OperationType } from '../lib/firebase';
import { collection, onSnapshot, query, orderBy, addDoc, serverTimestamp, deleteDoc, doc, updateDoc, setDoc, Timestamp } from 'firebase/firestore';
import { 
  X, 
  Plus, 
  Circle, 
  CheckCircle2, 
  Clock, 
  Calendar, 
  Trash2, 
  ListTodo,
  Trophy,
  Activity,
  Save,
  ShieldAlert
} from 'lucide-react';
import { ArcheryTarget } from './Icons';
import { format, isToday, isYesterday, formatDistanceToNow, startOfDay } from 'date-fns';
import { motion, AnimatePresence } from 'motion/react';

import { soundService, SOUNDS } from '../lib/audio';
import { useAuth } from '../context/AuthContext';

interface TodayTargetViewProps {
  onClose: () => void;
}

// Moved to ../lib/firebase.ts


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

export default function TodayTargetView({ onClose }: TodayTargetViewProps) {
  const { user: authUser, impersonatedUser, roomId } = useAuth();
  const user = impersonatedUser || authUser;
  const isImpersonating = !!impersonatedUser;

  const [todos, setTodos] = useState<any[]>([]);
  const [newTodoText, setNewTodoText] = useState('');
  const [newTodoDueDate, setNewTodoDueDate] = useState<'today' | 'tomorrow' | 'someday'>('today');
  const [currentDate, setCurrentDate] = useState(new Date());
  const [currentDayStr, setCurrentDayStr] = useState(format(new Date(), 'yyyy-MM-dd'));

  // Stats State
  const [metrics, setMetrics] = useState<any[]>([]);
  const [statsRecord, setStatsRecord] = useState<Record<string, any>>({});
  const [isSavingStats, setIsSavingStats] = useState(false);
  const [isBackgroundSaving, setIsBackgroundSaving] = useState(false);
  const [profile, setProfile] = useState<any>(null);

  // Sync / Editing tracking refs to avoid race conditions and infinite loops
  const isLocalUpdate = useRef(false);
  const focusedFieldRef = useRef<string | null>(null);

  const DEFAULT_METRICS = [
    { id: 'tasks', displayName: 'Todo Targets', type: 'boolean', weight: 40, displayFormat: 'consistency' },
    { id: 'flashcardsRevision', displayName: 'Flashcards', type: 'number', weight: 20, displayFormat: 'heatmap', standard: 70, elite: 150 },
    { id: 'practiceQuestions', displayName: 'Practice Qs', type: 'number', weight: 20, displayFormat: 'heatmap', standard: 50, elite: 150 },
    { id: 'studyHours', displayName: 'Study Hours', type: 'number', weight: 20, displayFormat: 'weekly', standard: 7, elite: 13 }
  ];

  useEffect(() => {
    if (!user) return;

    // Fetch Profile for metadata
    const unsubProfile = onSnapshot(doc(db, 'users', user.uid), (snap) => {
      if (snap.exists()) setProfile(snap.data());
    }, (err) => {
      console.warn('[TodayTargetView] Profile listener permission error:', err);
    });

    if (!roomId) return;

    // Fetch dynamic metrics for the room configuration
    const metricsDocRef = doc(db, 'rooms', roomId, 'config', 'metrics');
    const unsubMetrics = onSnapshot(metricsDocRef, (snap) => {
      if (snap.exists()) {
        const data = snap.data();
        if (data && Array.isArray(data.metrics)) {
          setMetrics(data.metrics);
        } else {
          setMetrics(DEFAULT_METRICS);
        }
      } else {
        setMetrics(DEFAULT_METRICS);
      }
    }, () => {
      setMetrics(DEFAULT_METRICS);
    });

    // Fetch Todos inside room sandbox
    const todosQuery = query(
      collection(db, 'rooms', roomId, 'users', user.uid, 'todos'),
      orderBy('createdAt', 'desc')
    );

    const unsubscribeTodos = onSnapshot(todosQuery, (snapshot) => {
      const todosData = snapshot.docs.map(doc => ({
        id: doc.id,
        ...doc.data()
      }));
      setTodos(todosData);
    }, (error) => {
      console.warn("Error listening to todos:", error);
    });

    // Fetch Today's Stats inside room sandbox
    const statsDocRef = doc(db, 'rooms', roomId, 'users', user.uid, 'dailyStats', currentDayStr);
    const unsubStats = onSnapshot(statsDocRef, (snap) => {
      if (snap.exists()) {
        const serverData = snap.data();
        setStatsRecord((prev) => {
          if (focusedFieldRef.current) {
            return {
              ...serverData,
              [focusedFieldRef.current]: prev[focusedFieldRef.current]
            };
          }
          return serverData;
        });
      } else {
        setStatsRecord((prev) => {
          if (focusedFieldRef.current) {
            return {
              [focusedFieldRef.current]: prev[focusedFieldRef.current]
            };
          }
          return {};
        });
      }
    }, (error) => {
      console.warn("Error listening to daily stats:", error);
    });

    return () => {
      unsubProfile();
      unsubMetrics();
      unsubscribeTodos();
      unsubStats();
    };
  }, [user, currentDayStr, roomId]);

  const activeTodos = todos.filter(t => {
    const createdDate = t.createdAt ? t.createdAt.toDate() : new Date();
    if (t.completed) {
      const completedDate = t.completedAt ? t.completedAt.toDate() : createdDate;
      return isToday(completedDate);
    }
    return true;
  });

  const getEffectiveDueDate = (todo: any) => {
    if (!todo.createdAt || todo.dueDate === 'someday' || !todo.dueDate) return todo.dueDate || 'someday';
    const createdDate = startOfDay(todo.createdAt.toDate());
    const today = startOfDay(currentDate);
    
    if (todo.dueDate === 'tomorrow') return today > createdDate ? 'today' : 'tomorrow';
    if (todo.dueDate === 'today') return today > createdDate ? 'overdue' : 'today';
    return todo.dueDate;
  };

  const strictlyTodayTodos = activeTodos.filter(t => {
    const effective = getEffectiveDueDate(t);
    return effective === 'today' || effective === 'overdue';
  });
  const strictlyTodayCompleted = strictlyTodayTodos.filter(t => t.completed).length;
  const strictlyTodayTotal = strictlyTodayTodos.length;
  const strictlyTodayProgress = strictlyTodayTotal > 0 ? (strictlyTodayCompleted / strictlyTodayTotal) * 100 : 0;

  const calculatePoints = (currentStats = statsRecord) => {
    const isSundayDate = currentDate.getDay() === 0;

    const getDiminishedPoints = (val: number, standard: number, elite: number, baseWeight: number, maxWeight: number) => {
      if (val <= 0) return 0;
      if (val <= standard) return (val / standard) * baseWeight;
      const excess = val - standard;
      const range = elite - standard;
      const bonusWeight = maxWeight - baseWeight;
      const bonus = Math.min(excess / range, 1) * bonusWeight;
      const postEliteBonus = val > elite ? (val - elite) * (baseWeight / standard) * 0.1 : 0;
      return baseWeight + bonus + postEliteBonus;
    };

    if (isSundayDate) {
      // Sunday-only priority system logic:
      // 1. Test Marks percentage: Max 40 points
      // 2. Todos: Max dynamic weight ONLY IF listed in custom metrics
      // 3. Dynamic Metrics: Weights are halved for Sunday
      const maxM = parseFloat(currentStats.testMaxMarks?.toString() || '0') || 0;
      const obtM = parseFloat(currentStats.testObtainedMarks?.toString() || '0') || 0;
      const testPercent = maxM > 0 ? (Math.min(obtM, maxM) / maxM) * 100 : 0;
      const testScore = (testPercent / 100) * 40;

      const tasksMetric = metrics.find(m => m.id === 'tasks');
      
      let customTotal = testScore;
      const customBreakdown: Record<string, number> = {
        test: Math.round(testScore)
      };

      if (tasksMetric) {
        const tasksWeight = tasksMetric.weight / 2;
        const taskScore = strictlyTodayTotal > 0 ? (strictlyTodayCompleted / strictlyTodayTotal) * tasksWeight : 0;
        customTotal += taskScore;
        customBreakdown.tasks = Math.round(taskScore);
      }

      metrics.forEach((metric) => {
        if (metric.id === 'tasks') return; // Handled separately above
        const val = currentStats[metric.id];
        if (metric.type === 'boolean') {
          const isDone = val === true || val === 'true';
          const score = isDone ? metric.weight / 2 : 0;
          customTotal += score;
          customBreakdown[metric.id] = score;
        } else {
          const numVal = parseFloat(val?.toString() || '0') || 0;
          const standardVal = metric.standard || 50;
          const eliteVal = metric.elite || 150;
          const maxWeight = metric.weight / 2;
          const baseWeight = maxWeight / 2;

          const score = getDiminishedPoints(numVal, standardVal, eliteVal, baseWeight, maxWeight);
          customTotal += score;
          customBreakdown[metric.id] = Math.round(score);
        }
      });

      return { total: Math.round(customTotal), breakdown: customBreakdown };
    } else {
      // Weekdays basic logic with dynamic metrics and weights
      const tasksMetric = metrics.find(m => m.id === 'tasks');
      
      let customTotal = 0;
      const customBreakdown: Record<string, number> = {};

      if (tasksMetric) {
        const tasksWeight = tasksMetric.weight;
        const taskScore = strictlyTodayTotal > 0 ? (strictlyTodayCompleted / strictlyTodayTotal) * tasksWeight : 0;
        customTotal += taskScore;
        customBreakdown.tasks = Math.round(taskScore);
      }

      metrics.forEach((metric) => {
        if (metric.id === 'tasks') return;
        const val = currentStats[metric.id];
        
        if (metric.type === 'boolean') {
          const isDone = val === true || val === 'true';
          const score = isDone ? metric.weight : 0;
          customTotal += score;
          customBreakdown[metric.id] = score;
        } else {
          const numVal = parseFloat(val?.toString() || '0') || 0;
          const standardVal = metric.standard || 50;
          const eliteVal = metric.elite || 150;
          const maxWeight = metric.weight;
          const baseWeight = maxWeight / 2;

          const score = getDiminishedPoints(numVal, standardVal, eliteVal, baseWeight, maxWeight);
          customTotal += score;
          customBreakdown[metric.id] = Math.round(score);
        }
      });

      return {
        total: Math.round(customTotal),
        breakdown: customBreakdown
      };
    }
  };

  const currentScore = calculatePoints();

  // Auto-sync stats to leaderboard
  useEffect(() => {
    if (!user || isImpersonating) return;
    if (!isLocalUpdate.current) return;

    const timer = setTimeout(() => {
      handleSaveStats(statsRecord, true); // true means background save
    }, 2000); // Debounce for 2 seconds

    return () => clearTimeout(timer);
  }, [
    strictlyTodayCompleted, 
    strictlyTodayTotal, 
    statsRecord,
    user?.uid
  ]);

  const handleSaveStats = async (updatedRecord = statsRecord, isBackground = false) => {
    if (!user || isImpersonating || !roomId) return;
    isLocalUpdate.current = false; // Reset local update flag upon saving
    
    if (isBackground) setIsBackgroundSaving(true);
    else setIsSavingStats(true);

    const scoreData = calculatePoints(updatedRecord);
    const isSundayDate = currentDate.getDay() === 0;

    const flashcardsVal = parseInt(updatedRecord.flashcardsRevision?.toString() || '0') || 0;
    const practiceVal = parseInt(updatedRecord.practiceQuestions?.toString() || '0') || 0;
    const studyVal = parseFloat(updatedRecord.studyHours?.toString() || '0') || 0;

    const statsData: Record<string, any> = {
      ...updatedRecord,
      flashcardsRevision: flashcardsVal,
      practiceQuestions: practiceVal,
      studyHours: studyVal,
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

    // Sanitize Sunday test marks if present to satisfy firestore type requirements
    if ('testMaxMarks' in statsData) {
      if (statsData.testMaxMarks === null || statsData.testMaxMarks === '') {
        delete statsData.testMaxMarks;
      } else {
        const parsed = parseFloat(statsData.testMaxMarks.toString());
        if (isNaN(parsed)) {
          delete statsData.testMaxMarks;
        } else {
          statsData.testMaxMarks = parsed;
        }
      }
    }

    if ('testObtainedMarks' in statsData) {
      if (statsData.testObtainedMarks === null || statsData.testObtainedMarks === '') {
        delete statsData.testObtainedMarks;
      } else {
        const parsed = parseFloat(statsData.testObtainedMarks.toString());
        if (isNaN(parsed)) {
          delete statsData.testObtainedMarks;
        } else {
          statsData.testObtainedMarks = parsed;
        }
      }
    }

    try {
      const globalStatId = `${user.uid}_${currentDayStr}`;
      const userPath = `rooms/${roomId}/users/${user.uid}/dailyStats/${currentDayStr}`;
      const globalPath = `rooms/${roomId}/globalDailyStats/${globalStatId}`;
      
      await setDoc(doc(db, userPath), statsData, { merge: true });
      await setDoc(doc(db, globalPath), statsData, { merge: true });
    } catch (err) {
      console.error("Error saving daily stats:", err);
      if (!isBackground) {
        handleFirestoreError(err, OperationType.WRITE, `rooms/${roomId}/users/${user.uid}/dailyStats/${currentDayStr}`);
      }
    } finally {
      setIsSavingStats(false);
      setIsBackgroundSaving(false);
    }
  };

  const getTodayFeedback = () => {
    if (strictlyTodayTotal === 0) return "Fresh start! No targets set yet.";
    if (strictlyTodayProgress === 0) return "Let's make some progress!";
    if (strictlyTodayProgress < 100) return "So close! Keep going.";
    return "Mission accomplished!";
  };

  const handleAddTodo = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user || !newTodoText.trim() || isImpersonating || !roomId) return;

    try {
      isLocalUpdate.current = true;
      await addDoc(collection(db, `rooms/${roomId}/users/${user.uid}/todos`), {
        text: newTodoText,
        completed: false,
        createdAt: serverTimestamp(),
        ...(newTodoDueDate !== 'someday' && { dueDate: newTodoDueDate })
      });
      setNewTodoText('');
      setNewTodoDueDate('today');
    } catch (error) {
      handleFirestoreError(error, OperationType.CREATE, `rooms/${roomId}/users/${user.uid}/todos`);
    }
  };

  const handleToggleTodo = async (todoId: string, completed: boolean) => {
    if (!user || isImpersonating || !roomId) return;
    try {
      isLocalUpdate.current = true;
      if (!completed) {
        soundService.play(SOUNDS.SUCCESS);
      }
      await updateDoc(doc(db, `rooms/${roomId}/users/${user.uid}/todos`, todoId), {
        completed: !completed,
        completedAt: !completed ? serverTimestamp() : null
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

  return (
    <div className="flex-1 flex flex-col h-full bg-[var(--bg-primary)] overflow-hidden">
      <header className="px-4 py-3 md:p-6 border-b border-[var(--border-subtle)] flex items-center justify-between bg-[var(--bg-tertiary)] shadow-sm">
        <div className="flex items-center gap-3 md:gap-4 flex-1 min-w-0">
          <CircularProgress percentage={Math.round(strictlyTodayProgress)} sizePoint={38} strokeWidth={3} />
          <div className="min-w-0">
            <h3 className="text-base md:text-xl font-black text-[var(--header-primary)] tracking-tight truncate uppercase">Mission Control</h3>
            <p className="text-[8px] md:text-[10px] font-bold text-[#5865F2] uppercase tracking-widest truncate">
              {format(currentDate, 'EEEE, MMMM do')}
            </p>
          </div>
        </div>
        <div className="flex items-center gap-4">
          <div className="hidden md:block text-right">
            <span className="text-[10px] font-black uppercase tracking-widest text-[var(--text-muted)] block">Feedback</span>
            <p className="text-xs font-bold text-[var(--header-primary)] italic">
              "{getTodayFeedback()}"
            </p>
          </div>
          <button 
            onClick={onClose}
            className="p-2 text-[var(--text-muted)] hover:text-[var(--header-primary)] hover:bg-[var(--bg-modifier-selected)] rounded-xl transition-all"
          >
            <X className="w-6 h-6" />
          </button>
        </div>
      </header>

      <div className="flex-1 overflow-y-auto custom-scrollbar">
        <div className="max-w-5xl mx-auto p-4 md:p-6 pb-4 md:pb-6 space-y-6 md:space-y-8">
          
          {/* Main Grid */}
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 md:gap-8">
            
            {/* Left Column: Tasks */}
            <div className="lg:col-span-2 space-y-4 md:space-y-6">
              {/* Quick Input Card */}
              <motion.div 
                initial={{ opacity: 0, y: -20 }}
                animate={{ opacity: 1, y: 0 }}
                className="bg-[var(--bg-secondary)] rounded-2xl md:rounded-2xl overflow-hidden border border-[var(--border-subtle)] shadow-xl"
              >
                <div className="p-4 md:p-4 bg-[var(--bg-tertiary)]/30">
                  {isImpersonating && (
                    <div className="mb-4 p-3 bg-[#D97706]/10 border border-[#D97706]/20 rounded-xl flex items-center gap-2 text-[#D97706] text-[10px] font-bold uppercase tracking-wider">
                      <ShieldAlert className="w-4 h-4" />
                      View-Only: Cannot modify user targets
                    </div>
                  )}
                  <form onSubmit={handleAddTodo} className="space-y-3 md:space-y-4">
                    <div className="relative group/input">
                      <input 
                        type="text" 
                        value={newTodoText}
                        onChange={(e) => setNewTodoText(e.target.value)}
                        placeholder={isImpersonating ? "Permission restricted" : "Deploy new target mission..."}
                        disabled={isImpersonating}
                        className={`w-full bg-[var(--bg-modifier-selected)] text-[var(--text-normal)] py-3 md:py-4 pl-11 md:pl-12 pr-24 rounded-xl border border-transparent focus:border-[#5865F2]/50 outline-none transition-all text-xs md:text-sm font-medium shadow-inner ${isImpersonating ? 'opacity-50 cursor-not-allowed italic' : ''}`}
                      />
                      <ArcheryTarget className="absolute left-3.5 md:left-4 top-1/2 -translate-y-1/2 w-4 md:w-5 h-4 md:h-5 text-[#5865F2]" />
                      
                      <button
                        type="submit"
                        disabled={!newTodoText.trim()}
                        className="absolute right-2 md:right-3 top-1/2 -translate-y-1/2 text-[#5865F2] hover:text-[var(--header-primary)] transition-all disabled:opacity-0 disabled:pointer-events-none font-black text-[9px] md:text-xs uppercase tracking-widest px-3 py-1 md:py-1.5 bg-[#5865F2]/10 hover:bg-[#5865F2]/20 rounded-lg"
                      >
                        Add Target
                      </button>
                    </div>
                    
                    <div className="flex items-center gap-2">
                      <div className="flex items-center gap-1.5 md:gap-2">
                        {(['today', 'tomorrow', 'someday'] as const).map((date) => (
                          <button
                            key={date}
                            type="button"
                            onClick={() => setNewTodoDueDate(date)}
                            className={`px-3 md:px-4 py-1.5 rounded-full text-[8px] md:text-[10px] font-black uppercase transition-all tracking-wider ${
                              newTodoDueDate === date 
                                ? 'bg-[#5865F2] text-white shadow-lg shadow-[#5865F2]/20' 
                                : 'bg-[var(--bg-tertiary)] text-[var(--text-muted)] hover:bg-[var(--bg-modifier-selected)]'
                            }`}
                          >
                            {date}
                          </button>
                        ))}
                      </div>
                    </div>
                  </form>
                </div>

                {/* Todo List Content */}
                <div className="divide-y divide-[var(--border-subtle)]">
                  {activeTodos.length === 0 ? (
                    <div className="p-20 text-center space-y-6">
                      <div className="w-24 h-24 bg-[var(--bg-tertiary)] rounded-full flex items-center justify-center mx-auto shadow-inner">
                        <ListTodo className="w-12 h-12 text-[var(--text-muted)] opacity-30" />
                      </div>
                      <div className="max-w-xs mx-auto">
                        <p className="text-xl font-black text-[var(--header-primary)] tracking-tight">Mission Clear</p>
                        <p className="text-[var(--text-muted)] text-sm mt-2">
                          Your today's field is clear of targets. Set a mission above to start tracking.
                        </p>
                      </div>
                    </div>
                  ) : (
                    <AnimatePresence mode="popLayout">
                      {activeTodos.map((todo) => (
                        <motion.div 
                          key={todo.id}
                          initial={{ opacity: 0, x: -20 }}
                          animate={{ opacity: 1, x: 0 }}
                          exit={{ opacity: 0, x: 20 }}
                          className="p-4 md:p-5 flex items-start gap-3 md:gap-4 hover:bg-[var(--bg-modifier-hover)] transition-all group"
                        >
                          <button 
                            onClick={() => handleToggleTodo(todo.id, todo.completed)}
                            className={`mt-0.5 shrink-0 transition-all transform hover:scale-110 ${
                              todo.completed ? 'text-[#23A559]' : 'text-[var(--text-muted)] hover:text-[#5865F2]'
                            }`}
                          >
                            {todo.completed ? <CheckCircle2 className="w-5 h-5 md:w-6 md:h-6" /> : <Circle className="w-5 h-5 md:w-6 md:h-6" />}
                          </button>
                          
                          <div className="flex-1 min-w-0">
                            <p className={`text-sm md:text-[15px] font-medium leading-relaxed break-words transition-all ${
                              todo.completed ? 'text-[var(--text-muted)] line-through opacity-60' : 'text-[var(--text-normal)]'
                            }`}>
                              {todo.text}
                            </p>
                            <div className="flex items-center gap-4 mt-2">
                              <div className="flex items-center gap-1.5 text-[9px] font-black uppercase tracking-widest text-[var(--text-muted)]">
                                <Clock className="w-3 h-3" />
                                {formatTodoDate(todo.createdAt)}
                              </div>
                              {todo.dueDate && (
                                <div className={`flex items-center gap-1.5 text-[9px] font-black uppercase tracking-widest ${
                                  getEffectiveDueDate(todo) === 'overdue' ? 'text-[#F23F43]' : 'text-[#5865F2]'
                                }`}>
                                  <Calendar className="w-3 h-3" />
                                  {getEffectiveDueDate(todo)}
                                </div>
                              )}
                            </div>
                          </div>

                          <button 
                            onClick={() => handleDeleteTodo(todo.id)}
                            className="text-[var(--text-muted)] hover:text-[#F23F43] transition-all opacity-0 group-hover:opacity-100 p-2 hover:bg-[#F23F43]/10 rounded-lg"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </motion.div>
                      ))}
                    </AnimatePresence>
                  )}
                </div>
              </motion.div>
            </div>

            {/* Right Column: Stats & Breakdown */}
            <div className="space-y-6">
              
              {/* Score breakdown Card */}
              <div className="bg-gradient-to-br from-[#5865F2] to-[#4752C4] rounded-2xl p-5 md:p-6 text-white shadow-xl relative overflow-hidden">
                <div className="absolute top-0 right-0 w-32 h-32 bg-white/20 rounded-full -mr-16 -mt-16 blur-2xl" />
                <div className="relative z-10 space-y-3 md:space-y-4">
                  <div className="flex items-center justify-between">
                    <div>
                      <p className="text-[10px] font-black uppercase tracking-widest text-white/60 mb-1">Total Score</p>
                      <h2 className="text-3xl md:text-4xl font-black italic tracking-tighter">{currentScore.total}</h2>
                    </div>
                    <Trophy className="w-7 h-7 md:w-8 md:h-8 text-white/80" />
                  </div>
                  
                  <div className="space-y-3">
                    {[
                      ...(currentDate.getDay() === 0 ? [{ label: 'Sunday Test', score: currentScore.breakdown.test || 0, max: 40 }] : []),
                      ...(metrics.some(m => m.id === 'tasks') ? [{
                        label: 'Tasks Progress',
                        score: currentScore.breakdown.tasks || 0,
                        max: currentDate.getDay() === 0 ? Math.round((metrics.find(m => m.id === 'tasks')?.weight || 60) / 2) : (metrics.find(m => m.id === 'tasks')?.weight || 40)
                      }] : []),
                      ...metrics.filter(m => m.id !== 'tasks').map(m => {
                        const mScore = currentScore.breakdown[m.id] || 0;
                        const mMax = currentDate.getDay() === 0 ? m.weight / 2 : m.weight;
                        return {
                          label: m.displayName,
                          score: mScore,
                          max: mMax
                        };
                      })
                    ].map((item) => (
                      <div key={item.label} className="space-y-1">
                        <div className="flex items-center justify-between text-[10px] font-black uppercase tracking-widest text-[#FFFFFF]">
                          <span className="text-white/70">{item.label}</span>
                          <span>{item.score} / {item.max}</span>
                        </div>
                        <div className="h-1.5 w-full bg-black/20 rounded-full overflow-hidden">
                          <motion.div 
                            initial={{ width: 0 }}
                            animate={{ width: `${item.max > 0 ? (item.score / item.max) * 100 : 0}%` }}
                            className="h-full bg-white"
                          />
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              </div>

              {/* Revision Tracker Sidebar */}
              <div className={`bg-[var(--bg-secondary)] rounded-2xl border border-[var(--border-subtle)] p-5 md:p-6 space-y-5 md:space-y-6 shadow-lg ${isImpersonating ? 'opacity-50 cursor-not-allowed grayscale-[0.5]' : ''}`}>
                <div className="space-y-1 text-center">
                  <h4 className="text-[10px] md:text-xs font-black text-[var(--header-primary)] uppercase tracking-widest flex items-center justify-center gap-2">
                    <Activity className="w-3.5 h-3.5 md:w-4 md:h-4 text-[#23A559]" />
                    Revision Log
                  </h4>
                  {isImpersonating && <p className="text-[8px] text-[#D97706] font-bold uppercase tracking-widest">Locked: Viewing Mode</p>}
                </div>

                <div className="space-y-4">
                  {currentDate.getDay() === 0 && (
                    <div className="grid grid-cols-2 gap-3 p-3 bg-white/5 rounded-xl border border-white/5">
                      <div className="space-y-1.5 col-span-2">
                        <label className="text-[10px] font-black text-[#5865F2] uppercase tracking-widest flex items-center gap-1.5">
                          <span className="w-1.5 h-1.5 rounded-full bg-[#5865F2]" />
                          Sunday Test Score
                        </label>
                      </div>
                      <div className="space-y-1.5">
                        <label className="text-[9px] font-black text-[var(--text-muted)] uppercase tracking-widest ml-1">Max Marks</label>
                        <input 
                          type="number" 
                          min="1"
                          value={statsRecord.testMaxMarks !== undefined && statsRecord.testMaxMarks !== 0 ? statsRecord.testMaxMarks : ''}
                          onFocus={() => { focusedFieldRef.current = 'testMaxMarks'; }}
                          onBlur={() => { focusedFieldRef.current = null; }}
                          onChange={(e) => {
                            isLocalUpdate.current = true;
                            const val = e.target.value;
                            setStatsRecord({
                              ...statsRecord,
                              testMaxMarks: val === '' ? 0 : Number(val)
                            });
                          }}
                          disabled={isImpersonating}
                          placeholder="e.g. 100"
                          className="w-full bg-[var(--bg-tertiary)] text-[var(--text-normal)] p-3 rounded-xl border border-transparent focus:border-[#5865F2] outline-none font-bold text-sm transition-all"
                        />
                      </div>
                      <div className="space-y-1.5">
                        <label className="text-[9px] font-black text-[var(--text-muted)] uppercase tracking-widest ml-1">Obtained</label>
                        <input 
                          type="number" 
                          min="0"
                          value={statsRecord.testObtainedMarks !== undefined && statsRecord.testObtainedMarks !== 0 ? statsRecord.testObtainedMarks : ''}
                          onFocus={() => { focusedFieldRef.current = 'testObtainedMarks'; }}
                          onBlur={() => { focusedFieldRef.current = null; }}
                          onChange={(e) => {
                            isLocalUpdate.current = true;
                            const val = e.target.value;
                            setStatsRecord({
                              ...statsRecord,
                              testObtainedMarks: val === '' ? 0 : Number(val)
                            });
                          }}
                          disabled={isImpersonating}
                          placeholder="e.g. 85"
                          className="w-full bg-[var(--bg-tertiary)] text-[var(--text-normal)] p-3 rounded-xl border border-transparent focus:border-[#5865F2] outline-none font-bold text-sm transition-all"
                        />
                      </div>
                    </div>
                  )}

                  {metrics.filter(m => m.id !== 'tasks').map((m) => {
                    const val = statsRecord[m.id];
                    return (
                      <div key={m.id} className="space-y-1.5">
                        <label className="text-[9px] font-black text-[var(--text-muted)] uppercase tracking-widest ml-1">
                          {m.displayName}
                        </label>
                        {m.type === 'boolean' ? (
                          <button
                            type="button"
                            onClick={() => {
                              isLocalUpdate.current = true;
                              const isTrue = val === true || val === 'true';
                              setStatsRecord({
                                ...statsRecord,
                                [m.id]: !isTrue
                              });
                            }}
                            disabled={isImpersonating}
                            className={`w-full py-3 px-4 rounded-xl font-bold uppercase text-xs tracking-wider transition-all flex items-center justify-center gap-2 border ${
                              val === true || val === 'true'
                                ? 'bg-[#23A559]/20 text-[#23A559] border-[#23A559]/30'
                                : 'bg-[var(--bg-tertiary)] text-[var(--text-muted)] border-transparent'
                            }`}
                          >
                            {val === true || val === 'true' ? 'Completed' : 'Mark as Completed'}
                          </button>
                        ) : (
                          <input 
                            type="number" 
                            min="0"
                            step={m.id === 'studyHours' ? '0.5' : '1'}
                            value={val !== undefined && val !== 0 ? val : ''}
                            onFocus={() => { focusedFieldRef.current = m.id; }}
                            onBlur={() => { focusedFieldRef.current = null; }}
                            onChange={(e) => {
                              isLocalUpdate.current = true;
                              const valInput = e.target.value;
                              setStatsRecord({
                                ...statsRecord,
                                [m.id]: valInput === '' ? 0 : Number(valInput)
                              });
                            }}
                            disabled={isImpersonating}
                            placeholder="0"
                            className="w-full bg-[var(--bg-tertiary)] text-[var(--text-normal)] p-3 rounded-xl border border-transparent focus:border-[#5865F2] outline-none font-bold text-sm transition-all"
                          />
                        )}
                      </div>
                    );
                  })}

                  <motion.button 
                    whileHover={!isImpersonating ? { scale: 1.02 } : {}}
                    whileTap={!isImpersonating ? { scale: 0.98 } : {}}
                    onClick={() => handleSaveStats(statsRecord)}
                    disabled={isSavingStats || isImpersonating}
                    className="w-full bg-[#23A559] hover:bg-[#1C8B4C] text-white py-3 rounded-xl font-black text-[10px] uppercase tracking-widest transition-all disabled:opacity-50 shadow-lg shadow-[#23A559]/10 flex items-center justify-center gap-2"
                  >
                    {isSavingStats ? (
                      <div className="w-4 h-4 border-2 border-white/30 border-t-white rounded-full animate-spin" />
                    ) : (
                      <>
                        <ShieldAlert className="w-3.5 h-3.5" />
                        {isImpersonating ? 'Restricted' : 'Save Record'}
                      </>
                    )}
                  </motion.button>
                </div>
              </div>

            </div>
          </div>
        </div>
      </div>

      <footer className="px-4 py-3 md:p-6 bg-[var(--bg-tertiary)] border-t border-[var(--border-subtle)]">
        <div className="max-w-5xl mx-auto flex items-center justify-between gap-4">
          <div className="hidden sm:flex flex-col">
            <span className="text-[9px] font-black uppercase tracking-widest text-[var(--text-muted)] mb-1">Performance Insight</span>
            <p className="text-[10px] font-bold text-[var(--header-primary)] italic max-w-sm">
              Today's score: {currentScore.total}. {currentScore.total >= 80 ? "You're in the elite zone." : "Consistency is the key to mastery."}
            </p>
          </div>
          <div className="flex items-center gap-4 md:gap-8">
            <div className="text-right">
              <span className="text-[8px] md:text-[10px] font-black uppercase tracking-widest text-[var(--text-muted)] mb-1 block">Completion</span>
              <p className="text-lg md:text-2xl font-black text-[#5865F2] leading-none tracking-tighter">
                {Math.round(strictlyTodayProgress)}%
              </p>
            </div>
            <div className="text-right">
              <span className="text-[8px] md:text-[10px] font-black uppercase tracking-widest text-[var(--text-muted)] mb-1 block">Targets</span>
              <p className="text-lg md:text-2xl font-black text-[var(--header-primary)] leading-none tracking-tighter">
                {strictlyTodayCompleted}<span className="text-[10px] md:text-sm text-[var(--text-muted)] ml-1 font-bold">/ {strictlyTodayTotal}</span>
              </p>
            </div>
          </div>
        </div>
      </footer>
    </div>
  );
}
