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
  const [flashcardsRevision, setFlashcardsRevision] = useState<number | string>(0);
  const [practiceQuestions, setPracticeQuestions] = useState<number | string>(0);
  const [studyHours, setStudyHours] = useState<number | string>(0);
  const [testMaxMarks, setTestMaxMarks] = useState<number | string>('');
  const [testObtainedMarks, setTestObtainedMarks] = useState<number | string>('');
  const [isSavingStats, setIsSavingStats] = useState(false);
  const [profile, setProfile] = useState<any>(null);

  useEffect(() => {
    if (!user) return;

    // Fetch Profile for metadata
    const unsubProfile = onSnapshot(doc(db, 'users', user.uid), (snap) => {
      if (snap.exists()) setProfile(snap.data());
    });

    if (!roomId) return;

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
    }, (error) => handleFirestoreError(error, OperationType.LIST, `rooms/${roomId}/users/${user.uid}/todos`));

    // Fetch Today's Stats inside room sandbox
    const statsDocRef = doc(db, 'rooms', roomId, 'users', user.uid, 'dailyStats', currentDayStr);
    const unsubStats = onSnapshot(statsDocRef, (snap) => {
      if (snap.exists()) {
        const data = snap.data();
        setFlashcardsRevision(data.flashcardsRevision || 0);
        setPracticeQuestions(data.practiceQuestions || 0);
        setStudyHours(data.studyHours || 0);
        setTestMaxMarks(data.testMaxMarks !== undefined ? data.testMaxMarks : '');
        setTestObtainedMarks(data.testObtainedMarks !== undefined ? data.testObtainedMarks : '');
      } else {
        setFlashcardsRevision(0);
        setPracticeQuestions(0);
        setStudyHours(0);
        setTestMaxMarks('');
        setTestObtainedMarks('');
      }
    });

    return () => {
      unsubProfile();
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

  const strictlyTodayTodos = activeTodos.filter(t => getEffectiveDueDate(t) === 'today');
  const strictlyTodayCompleted = strictlyTodayTodos.filter(t => t.completed).length;
  const strictlyTodayTotal = strictlyTodayTodos.length;
  const strictlyTodayProgress = strictlyTodayTotal > 0 ? (strictlyTodayCompleted / strictlyTodayTotal) * 100 : 0;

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

  // Auto-sync stats to leaderboard
  useEffect(() => {
    const isSundayDate = currentDate.getDay() === 0;
    const hasNoActivity = strictlyTodayTotal === 0 && 
                          parseInt(flashcardsRevision.toString()) === 0 && 
                          parseInt(practiceQuestions.toString()) === 0 && 
                          parseFloat(studyHours.toString()) === 0 &&
                          (!isSundayDate || (parseInt(testMaxMarks.toString()) === 0 && parseInt(testObtainedMarks.toString()) === 0));

    if (!user || isImpersonating || hasNoActivity) return;

    const timer = setTimeout(() => {
      handleSaveStats();
    }, 2000); // Debounce for 2 seconds

    return () => clearTimeout(timer);
  }, [
    strictlyTodayCompleted, 
    strictlyTodayTotal, 
    flashcardsRevision, 
    practiceQuestions, 
    studyHours,
    testMaxMarks,
    testObtainedMarks,
    user?.uid
  ]);

  const handleSaveStats = async () => {
    if (!user || isImpersonating) return;
    setIsSavingStats(true);

    const scoreData = calculatePoints();
    const isSundayDate = currentDate.getDay() === 0;

    const statsData = {
      flashcardsRevision: Math.max(0, parseInt(flashcardsRevision.toString()) || 0),
      practiceQuestions: Math.max(0, parseInt(practiceQuestions.toString()) || 0),
      studyHours: Math.max(0, parseFloat(studyHours.toString()) || 0),
      ...(isSundayDate && {
        testMaxMarks: Math.max(0, parseFloat(testMaxMarks.toString()) || 0),
        testObtainedMarks: Math.max(0, parseFloat(testObtainedMarks.toString()) || 0),
      }),
      dailyPointScore: scoreData.total,
      scoreBreakdown: scoreData.breakdown,
      updatedAt: serverTimestamp(),
      date: currentDayStr,
      userDisplayName: profile?.displayName || user.displayName || 'Unknown User',
      userPhotoURL: profile?.photoURL || user.photoURL || null,
      userId: user.uid
    };

    try {
      // Create a predictable document ID for global stats: userId_date
      const globalStatId = `${user.uid}_${currentDayStr}`;
      const userPath = `rooms/${roomId}/users/${user.uid}/dailyStats/${currentDayStr}`;
      const globalPath = `rooms/${roomId}/globalDailyStats/${globalStatId}`;
      
      // Update local user stats (subcollection)
      try {
        await setDoc(doc(db, userPath), statsData, { merge: true });
      } catch (err) {
        handleFirestoreError(err, OperationType.WRITE, userPath);
      }
      
      // Update global stats (leaderboard collection)
      try {
        await setDoc(doc(db, globalPath), statsData, { merge: true });
      } catch (err) {
        handleFirestoreError(err, OperationType.WRITE, globalPath);
      }
    } finally {
      setIsSavingStats(false);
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
                      ...(currentDate.getDay() === 0 ? [{ label: 'Test', score: currentScore.breakdown.test, max: 40 }] : []),
                      { label: 'Tasks', score: currentScore.breakdown.tasks, max: currentDate.getDay() === 0 ? 30 : 40 },
                      { label: 'Flashcards', score: currentScore.breakdown.flashcards, max: currentDate.getDay() === 0 ? 15 : 30 },
                      { label: 'Questions', score: currentScore.breakdown.questions, max: currentDate.getDay() === 0 ? 7.5 : 15 },
                      { label: 'Hours', score: currentScore.breakdown.hours, max: currentDate.getDay() === 0 ? 7.5 : 15 }
                    ].map((item) => (
                      <div key={item.label} className="space-y-1">
                        <div className="flex items-center justify-between text-[10px] font-black uppercase tracking-widest">
                          <span className="text-white/70">{item.label}</span>
                          <span>{item.score} / {item.max}</span>
                        </div>
                        <div className="h-1.5 w-full bg-black/20 rounded-full overflow-hidden">
                          <motion.div 
                            initial={{ width: 0 }}
                            animate={{ width: `${(item.score / item.max) * 100}%` }}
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
                          value={testMaxMarks}
                          onChange={(e) => setTestMaxMarks(e.target.value)}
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
                          value={testObtainedMarks}
                          onChange={(e) => setTestObtainedMarks(e.target.value)}
                          disabled={isImpersonating}
                          placeholder="e.g. 85"
                          className="w-full bg-[var(--bg-tertiary)] text-[var(--text-normal)] p-3 rounded-xl border border-transparent focus:border-[#5865F2] outline-none font-bold text-sm transition-all"
                        />
                      </div>
                    </div>
                  )}

                  <div className="space-y-1.5">
                    <label className="text-[9px] font-black text-[var(--text-muted)] uppercase tracking-widest ml-1">Flashcards</label>
                    <input 
                      type="number" 
                      min="0"
                      value={flashcardsRevision}
                      onChange={(e) => setFlashcardsRevision(e.target.value)}
                      disabled={isImpersonating}
                      className="w-full bg-[var(--bg-tertiary)] text-[var(--text-normal)] p-3 rounded-xl border border-transparent focus:border-[#5865F2] outline-none font-bold text-sm transition-all"
                    />
                  </div>
                  <div className="space-y-1.5">
                    <label className="text-[9px] font-black text-[var(--text-muted)] uppercase tracking-widest ml-1">Practice Qs</label>
                    <input 
                      type="number" 
                      min="0"
                      value={practiceQuestions}
                      onChange={(e) => setPracticeQuestions(e.target.value)}
                      disabled={isImpersonating}
                      className="w-full bg-[var(--bg-tertiary)] text-[var(--text-normal)] p-3 rounded-xl border border-transparent focus:border-[#5865F2] outline-none font-bold text-sm transition-all"
                    />
                  </div>
                  <div className="space-y-1.5">
                    <label className="text-[9px] font-black text-[var(--text-muted)] uppercase tracking-widest ml-1">Study Hours</label>
                    <input 
                      type="number" 
                      min="0"
                      step="0.5"
                      value={studyHours}
                      onChange={(e) => setStudyHours(e.target.value)}
                      disabled={isImpersonating}
                      className="w-full bg-[var(--bg-tertiary)] text-[var(--text-normal)] p-3 rounded-xl border border-transparent focus:border-[#5865F2] outline-none font-bold text-sm transition-all"
                    />
                  </div>
                  <motion.button 
                    whileHover={!isImpersonating ? { scale: 1.02 } : {}}
                    whileTap={!isImpersonating ? { scale: 0.98 } : {}}
                    onClick={handleSaveStats}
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
