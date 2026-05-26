import React, { useState, useEffect, useRef } from 'react';
import { db } from '../../lib/firebase';
import { 
  doc, 
  setDoc, 
  onSnapshot, 
  updateDoc, 
  deleteField, 
  collection, 
  getDocs, 
  where, 
  query 
} from 'firebase/firestore';
import { useAuth } from '../../context/AuthContext';
import { 
  Plus, 
  Trash2, 
  Activity, 
  Info, 
  RotateCcw,
  BarChart3,
  CheckCircle2,
  LayoutGrid,
  ChevronRight,
  TrendingUp,
  Target,
  SlidersHorizontal,
  Zap
} from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';
import { format } from 'date-fns';

export interface MetricConfig {
  id: string;
  displayName: string;
  type: 'number' | 'boolean';
  weight: number;
  displayFormat: 'heatmap' | 'weekly' | 'consistency';
  standard?: number;
  elite?: number;
}

export const DEFAULT_METRICS: MetricConfig[] = [
  { id: 'tasks', displayName: 'Todo Targets', type: 'boolean', weight: 40, displayFormat: 'consistency' },
  { id: 'flashcardsRevision', displayName: 'Flashcards', type: 'number', weight: 20, displayFormat: 'heatmap', standard: 70, elite: 150 },
  { id: 'practiceQuestions', displayName: 'Practice Qs', type: 'number', weight: 20, displayFormat: 'heatmap', standard: 50, elite: 150 },
  { id: 'studyHours', displayName: 'Study Hours', type: 'number', weight: 20, displayFormat: 'weekly', standard: 7, elite: 13 }
];

export default function MetricsManager() {
  const { roomId, adminRoomId } = useAuth();
  const [metrics, setMetrics] = useState<MetricConfig[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  // Form State
  const [displayName, setDisplayName] = useState('');
  const [id, setId] = useState('');
  const [type, setType] = useState<'number' | 'boolean'>('number');
  const [displayFormat, setDisplayFormat] = useState<'heatmap' | 'weekly' | 'consistency'>('heatmap');
  const [standard, setStandard] = useState(50);
  const [elite, setElite] = useState(150);

  const [errorMessage, setErrorMessage] = useState('');
  const [metricToDeleteId, setMetricToDeleteId] = useState<string | null>(null);

  useEffect(() => {
    const activeRoomId = roomId || adminRoomId;
    if (!activeRoomId) {
      setLoading(false);
      return;
    }

    setLoading(true);
    const docRef = doc(db, 'rooms', activeRoomId, 'config', 'metrics');
    
    const unsubscribe = onSnapshot(docRef, (snap) => {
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
      setLoading(false);
    }, (err) => {
      console.error("Error subscribing to room metrics:", err);
      setLoading(false);
    });

    return () => unsubscribe();
  }, [roomId, adminRoomId]);

  // Clean form and auto-slugify
  useEffect(() => {
    const slug = displayName
      .toLowerCase()
      .trim()
      .replace(/[^a-z0-9 ]/g, '')
      .replace(/\s+/g, '_');
    setId(slug);
  }, [displayName]);

  const handleInitializeDefaults = async () => {
    const activeRoomId = roomId || adminRoomId;
    if (!activeRoomId) return;
    setSaving(true);
    try {
      const docRef = doc(db, 'rooms', activeRoomId, 'config', 'metrics');
      await setDoc(docRef, { metrics: DEFAULT_METRICS }, { merge: true });
    } catch (err) {
      console.error("Error initializing mock defaults:", err);
    } finally {
      setSaving(false);
    }
  };

  const handleWeightAdjustment = async (targetId: string, newValue: number) => {
    if (metrics.length <= 1) return;
    
    const targetIdx = metrics.findIndex(m => m.id === targetId);
    if (targetIdx === -1) return;

    const oldValue = metrics[targetIdx].weight;
    const delta = newValue - oldValue;
    
    const updatedMetrics = [...metrics];
    updatedMetrics[targetIdx].weight = newValue;

    // Distribute the inverse of delta across other items
    const otherMetrics = updatedMetrics.filter(m => m.id !== targetId);
    const sumOthers = otherMetrics.reduce((s, m) => s + m.weight, 0);

    if (sumOthers === 0) {
      // If others are all 0, distribute equally
      const share = Math.floor(delta / otherMetrics.length);
      otherMetrics.forEach(m => {
        m.weight = Math.max(0, m.weight - share);
      });
    } else {
      // Distribute proportionally
      otherMetrics.forEach(m => {
        const proportion = m.weight / sumOthers;
        m.weight = Math.max(0, Math.round(m.weight - (delta * proportion)));
      });
    }

    // Final normalization to ensure exactly 100
    let finalSum = updatedMetrics.reduce((s, m) => s + m.weight, 0);
    let roundingError = 100 - finalSum;
    
    if (roundingError !== 0) {
      // Apply error to the one with largest weight that isn't the target
      const compensator = updatedMetrics
        .filter(m => m.id !== targetId)
        .sort((a, b) => b.weight - a.weight)[0] || updatedMetrics[0];
      compensator.weight = Math.max(0, compensator.weight + roundingError);
    }

    // Double check sum (last resort)
    finalSum = updatedMetrics.reduce((s, m) => s + m.weight, 0);
    if (finalSum !== 100) {
      updatedMetrics[0].weight += (100 - finalSum);
    }

    setMetrics(updatedMetrics);
    
    // Auto-save to Firebase (debounce ideally, but here we save on change)
    const activeRoomId = roomId || adminRoomId;
    if (activeRoomId) {
      const docRef = doc(db, 'rooms', activeRoomId, 'config', 'metrics');
      await setDoc(docRef, { metrics: updatedMetrics });
    }
  };

  const handleTypeChange = (newType: 'number' | 'boolean') => {
    setType(newType);
    if (newType === 'boolean') {
      setDisplayFormat('consistency');
    } else if (displayFormat === 'consistency') {
      setDisplayFormat('heatmap');
    }
  };

  const handleAddMetric = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMessage('');
    
    const activeRoomId = roomId || adminRoomId;
    if (!activeRoomId) return;

    if (!displayName.trim() || !id.trim()) {
      setErrorMessage('Please provide a metric name.');
      return;
    }

    if (metrics.some(m => m.id === id)) {
      setErrorMessage(`A metric with identifier "${id}" already exists.`);
      return;
    }

    // When adding a new metric, we give it a default weight (e.g. 10) 
    // and take it proportionally from others to maintain 100 total.
    const newWeight = metrics.length === 0 ? 100 : 10;
    const newMetric: MetricConfig = {
      id,
      displayName: displayName.trim(),
      type,
      weight: newWeight,
      displayFormat,
      ...(type === 'number' && {
        standard: Number(standard) || 50,
        elite: Number(elite) || 150
      })
    };

    let updatedMetrics: MetricConfig[];
    if (metrics.length > 0) {
      const reductionProportion = (100 - newWeight) / 100;
      updatedMetrics = metrics.map(m => ({
        ...m,
        weight: Math.round(m.weight * reductionProportion)
      }));
      updatedMetrics.push(newMetric);
      
      // Normalize
      const sum = updatedMetrics.reduce((s, m) => s + m.weight, 0);
      updatedMetrics[0].weight += (100 - sum);
    } else {
      updatedMetrics = [newMetric];
    }
    
    setSaving(true);
    try {
      const docRef = doc(db, 'rooms', activeRoomId, 'config', 'metrics');
      await setDoc(docRef, { metrics: updatedMetrics });
      
      const usersSnap = await getDocs(query(collection(db, 'users'), where('roomId', '==', activeRoomId)));
      const todayStr = format(new Date(), 'yyyy-MM-dd');
      const initialValue = type === 'number' ? 0 : false;

      const batchPromises = usersSnap.docs.map(async (userDoc) => {
        const statsDocRef = doc(db, 'rooms', activeRoomId, 'users', userDoc.id, 'dailyStats', todayStr);
        await setDoc(statsDocRef, { [id]: initialValue }, { merge: true });
      });
      await Promise.all(batchPromises);

      setDisplayName('');
      setType('number');
      setDisplayFormat('heatmap');
      setStandard(50);
      setElite(150);
    } catch (err) {
      console.error("Error saving metric:", err);
      setErrorMessage('Permission denied or network failure.');
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteMetric = async (metricId: string) => {
    const activeRoomId = roomId || adminRoomId;
    if (!activeRoomId) return;

    const remainingMetrics = metrics.filter(m => m.id !== metricId);
    
    // Rebalance remaining to sum to 100
    if (remainingMetrics.length > 0) {
      const currentSum = remainingMetrics.reduce((s, m) => s + m.weight, 0);
      const factor = 100 / currentSum;
      remainingMetrics.forEach(m => {
        m.weight = Math.round(m.weight * factor);
      });
      const finalSum = remainingMetrics.reduce((s, m) => s + m.weight, 0);
      remainingMetrics[0].weight += (100 - finalSum);
    }
    
    setSaving(true);
    try {
      const docRef = doc(db, 'rooms', activeRoomId, 'config', 'metrics');
      await setDoc(docRef, { metrics: remainingMetrics });
      
      const usersSnap = await getDocs(query(collection(db, 'users'), where('roomId', '==', activeRoomId)));
      const todayStr = format(new Date(), 'yyyy-MM-dd');

      const batchPromises = usersSnap.docs.map(async (userDoc) => {
        const statsDocRef = doc(db, 'rooms', activeRoomId, 'users', userDoc.id, 'dailyStats', todayStr);
        try {
          await updateDoc(statsDocRef, { [metricId]: deleteField() });
        } catch (e) {}
      });
      await Promise.all(batchPromises);
      setMetricToDeleteId(null);
    } catch (err) {
      console.error("Delete Failed:", err);
    } finally {
      setSaving(false);
    }
  };

  if (loading) {
    return (
      <div className="p-8 flex items-center justify-center">
        <div className="w-10 h-10 border-4 border-[#5865F2] border-t-transparent rounded-full animate-spin" />
      </div>
    );
  }

  return (
    <div className="p-4 md:p-8 max-w-7xl mx-auto space-y-10">
      <header>
        <div className="flex items-center gap-3 flex-wrap">
          <h2 className="text-2xl md:text-3xl font-black text-[var(--header-primary)] tracking-tight">Metrics Engine</h2>
          <div className="px-3 py-1 bg-[#23A559]/10 text-[#23A559] font-mono text-[10px] font-black rounded-full uppercase tracking-widest border border-[#23A559]/20">
            System Priority Mode
          </div>
        </div>
        <p className="text-xs md:text-sm text-[var(--text-muted)] mt-2 font-medium opacity-60">
          Configure study modules and balance their point distribution dynamically.
        </p>
      </header>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
        
        {/* Module 1: Add New Metric */}
        <div className="lg:col-span-4 bg-[var(--bg-secondary)] p-6 rounded-[2rem] border border-[var(--border-subtle)] shadow-2xl space-y-6 group/addbox transition-all hover:border-[#5865F2]/20">
          <div className="flex items-center gap-4 border-b border-white/5 pb-4">
            <div className="w-12 h-12 rounded-2xl bg-[#5865F2]/10 flex items-center justify-center text-[#5865F2] group-hover/addbox:scale-110 transition-transform">
              <Plus className="w-6 h-6" />
            </div>
            <div>
              <h3 className="font-black text-[var(--header-primary)] text-lg">Add Module</h3>
              <p className="text-[9px] font-black text-[var(--text-muted)] uppercase tracking-widest opacity-40">Configure New KPI</p>
            </div>
          </div>

          <form onSubmit={handleAddMetric} className="space-y-6">
            {errorMessage && (
              <motion.div 
                initial={{ opacity: 0, height: 0 }}
                animate={{ opacity: 1, height: 'auto' }}
                className="p-3 bg-[#ED4245]/10 border border-[#ED4245]/20 rounded-xl text-[#ED4245] text-[10px] font-black uppercase tracking-tight flex items-center gap-2"
              >
                <Info className="w-3.5 h-3.5" />
                {errorMessage}
              </motion.div>
            )}

            <div className="space-y-2">
              <label className="text-[10px] font-black text-[var(--text-muted)] uppercase tracking-[0.2em] block ml-1">Module Identity</label>
              <div className="relative">
                <input 
                  type="text" 
                  value={displayName}
                  onChange={(e) => setDisplayName(e.target.value)}
                  placeholder="e.g. Solve LeetCode"
                  required
                  className="w-full bg-[var(--bg-primary)] border border-[var(--border-subtle)] rounded-2xl py-4 px-5 text-sm text-[var(--text-normal)] focus:outline-none focus:ring-2 focus:ring-[#5865F2]/20 focus:border-[#5865F2] transition-all font-bold placeholder:opacity-20"
                />
                <Activity className="absolute right-4 top-1/2 -translate-y-1/2 w-4 h-4 text-[var(--text-muted)] opacity-20" />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-4">
              <div className="space-y-2">
                <label className="text-[10px] font-black text-[var(--text-muted)] uppercase tracking-[0.2em] block ml-1">Data Type</label>
                <select 
                  value={type} 
                  onChange={(e) => handleTypeChange(e.target.value as 'number' | 'boolean')}
                  className="w-full bg-[var(--bg-primary)] border border-[var(--border-subtle)] rounded-2xl py-3.5 px-4 text-xs text-[var(--text-normal)] focus:outline-none focus:border-[#5865F2] font-black cursor-pointer appearance-none"
                >
                  <option value="number">Numeric Track</option>
                  <option value="boolean">Check Habit</option>
                </select>
              </div>

              <div className="space-y-2">
                <label className="text-[10px] font-black text-[var(--text-muted)] uppercase tracking-[0.2em] block ml-1">Layout</label>
                <div className="relative">
                  <select 
                    value={displayFormat} 
                    onChange={(e) => setDisplayFormat(e.target.value as 'heatmap' | 'weekly' | 'consistency')}
                    disabled={type === 'boolean'}
                    className="w-full bg-[var(--bg-primary)] border border-[var(--border-subtle)] rounded-2xl py-3.5 px-4 text-xs text-[var(--text-normal)] focus:outline-none focus:border-[#5865F2] font-black appearance-none disabled:opacity-40 cursor-pointer"
                  >
                    {type === 'number' ? (
                      <>
                        <option value="heatmap">Heatmap</option>
                        <option value="weekly">Bar Chart</option>
                      </>
                    ) : (
                      <option value="consistency">Daily Tiles</option>
                    )}
                  </select>
                  <ChevronRight className="absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none opacity-40 w-3 h-3 rotate-90" />
                </div>
              </div>
            </div>

            {type === 'number' && (
              <div className="p-5 bg-[var(--bg-tertiary)]/50 rounded-[1.5rem] border border-[var(--border-subtle)] space-y-4">
                <div className="flex items-center gap-2 mb-1">
                  <Target className="w-3.5 h-3.5 text-[#5865F2]" />
                  <span className="text-[10px] font-black text-[var(--text-muted)] uppercase tracking-widest">Performance Targets</span>
                </div>
                <div className="grid grid-cols-2 gap-4">
                  <div className="space-y-1.5">
                    <label className="text-[9px] font-black text-[var(--text-muted)] uppercase block opacity-50">Base Goal</label>
                    <input 
                      type="number" 
                      value={standard === 0 ? '' : standard} 
                      onChange={(e) => setStandard(e.target.value === '' ? 0 : Number(e.target.value))} 
                      placeholder="50"
                      className="w-full bg-[var(--bg-tertiary)] text-[var(--text-normal)] py-2 pt-2 pr-0 pl-[10px] rounded-xl text-base font-black focus:outline-none focus:border-[#5865F2] transition-colors border border-[var(--border-subtle)]" 
                    />
                  </div>
                  <div className="space-y-1.5">
                    <label className="text-[9px] font-black text-[var(--text-muted)] uppercase block opacity-50">Elite Level</label>
                    <input 
                      type="number" 
                      value={elite === 0 ? '' : elite} 
                      onChange={(e) => setElite(e.target.value === '' ? 0 : Number(e.target.value))} 
                      placeholder="150"
                      className="w-full bg-[var(--bg-tertiary)] text-[var(--text-normal)] pl-[10px] rounded-xl py-2 text-base font-black focus:outline-none focus:border-[#E31C79] border border-[var(--border-subtle)] transition-colors" 
                    />
                  </div>
                </div>
              </div>
            )}

            <button 
              type="submit" 
              disabled={saving} 
              className="w-full py-4 bg-[#5865F2] text-white rounded-2xl text-[10px] font-black uppercase tracking-[0.25em] shadow-xl hover:brightness-110 active:scale-[0.98] transition-all flex items-center justify-center gap-2 overflow-hidden relative group/btn"
            >
              <div className="absolute inset-0 bg-white/10 translate-y-full group-hover/btn:translate-y-0 transition-transform duration-300" />
              <Zap className="w-3.5 h-3.5 fill-white relative z-10" />
              <span className="relative z-10">{saving ? 'Deploying...' : 'Deploy Study Metric'}</span>
            </button>
          </form>
        </div>

        {/* Module 2: Priority Sliders (Middle) */}
        <div className="lg:col-span-8 bg-[var(--bg-secondary)] p-6 rounded-[2rem] border border-[var(--border-subtle)] shadow-2xl flex flex-col">
          <div className="flex items-center justify-between border-b border-white/5 pb-4 mb-6">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-2xl bg-[#D97706]/10 flex items-center justify-center text-[#D97706]">
                <SlidersHorizontal className="w-6 h-6" />
              </div>
              <div className="space-y-0.5">
                <h3 className="font-black text-[var(--header-primary)]">Priority Balancing</h3>
                <p className="text-[9px] font-black text-[var(--text-muted)] uppercase tracking-widest opacity-40">Auto-calculated weights (Total: 100%)</p>
              </div>
            </div>
            {metrics.length === 0 && (
               <button onClick={handleInitializeDefaults} disabled={saving} className="px-4 py-2 bg-[#23A559]/10 text-[#23A559] rounded-xl text-[10px] font-black uppercase tracking-widest border border-[#23A559]/20 hover:bg-[#23A559]/20 transition-all">
                Load Default Template
              </button>
            )}
          </div>

          <div className="space-y-8 flex-1">
            {!metrics.some(m => m.id === 'tasks') && metrics.length > 0 && (
              <div className="p-4 bg-[var(--bg-tertiary)] rounded-2xl border border-dashed border-[#5865F2]/30 flex flex-col items-center justify-center gap-3 text-center">
                <div className="w-8 h-8 rounded-full bg-[#5865F2]/10 flex items-center justify-center text-[#5865F2]">
                  <CheckCircle2 className="w-4 h-4" />
                </div>
                <div className="space-y-1">
                  <p className="text-xs font-black text-[var(--header-primary)] uppercase tracking-tight">Todo System Missing</p>
                  <p className="text-[10px] text-[var(--text-muted)] font-medium">Add Todo tracking to the point balancing system.</p>
                </div>
                <button 
                  onClick={async () => {
                    const activeRoomId = roomId || adminRoomId;
                    if (!activeRoomId) return;
                    
                    const tasksMetric: MetricConfig = {
                      id: 'tasks',
                      displayName: 'Todo Targets',
                      type: 'boolean',
                      weight: 10,
                      displayFormat: 'consistency'
                    };

                    const newWeight = 10;
                    const reductionProportion = (100 - newWeight) / 100;
                    const updatedMetrics = metrics.map(m => ({
                      ...m,
                      weight: Math.round(m.weight * reductionProportion)
                    }));
                    updatedMetrics.push(tasksMetric);
                    
                    const sum = updatedMetrics.reduce((s, m) => s + m.weight, 0);
                    updatedMetrics[0].weight += (100 - sum);

                    setSaving(true);
                    try {
                      const docRef = doc(db, 'rooms', activeRoomId, 'config', 'metrics');
                      await setDoc(docRef, { metrics: updatedMetrics });
                    } catch (err) {
                      console.error("Error adding tasks metric:", err);
                    } finally {
                      setSaving(false);
                    }
                  }}
                  disabled={saving}
                  className="px-4 py-2 bg-[#5865F2]/10 text-[#5865F2] hover:bg-[#5865F2] hover:text-white rounded-xl text-[10px] font-black uppercase tracking-widest transition-all disabled:opacity-50"
                >
                  {saving ? 'Adding...' : 'Integrate Now'}
                </button>
              </div>
            )}
            {metrics.length === 0 ? (
              <div className="h-full flex flex-col items-center justify-center p-12 text-center opacity-40 border-2 border-dashed border-white/5 rounded-3xl">
                <Activity className="w-12 h-12 mb-4" />
                <p className="text-sm font-bold">No active tracking modules found.</p>
              </div>
            ) : (
              <div className="space-y-8">
                {metrics.map((m, idx) => (
                  <div key={m.id} className="space-y-3 group/slider">
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-3">
                        <span className="w-6 h-6 rounded-lg bg-[var(--bg-tertiary)] flex items-center justify-center text-[10px] font-black text-[var(--text-muted)]">{idx + 1}</span>
                        <span className="text-sm font-black text-[var(--header-primary)] group-hover/slider:text-[#5865F2] transition-colors">{m.displayName}</span>
                      </div>
                      <div className="flex items-center gap-3">
                         <div className="relative group/input">
                           <input 
                             type="number"
                             min="0"
                             max="100"
                             value={Math.round(m.weight) === 0 ? '' : Math.round(m.weight)}
                             onChange={(e) => handleWeightAdjustment(m.id, e.target.value === '' ? 0 : Number(e.target.value))}
                             className="w-16 bg-[var(--bg-primary)] border border-white/5 rounded-lg py-1 px-2 text-sm font-black text-[#5865F2] tabular-nums focus:outline-none focus:border-[#5865F2]/50 transition-colors text-center appearance-none"
                           />
                           <span className="absolute right-1 top-1/2 -translate-y-1/2 text-[10px] font-black text-[#5865F2] opacity-0 group-focus-within/input:opacity-100 transition-opacity">%</span>
                         </div>
                         <span className="text-[9px] font-black text-[var(--text-muted)] uppercase opacity-30 mt-1.5">Weight</span>
                      </div>
                    </div>
                    
                    <div className="relative group/range flex items-center gap-4">
                      <input 
                        type="range"
                        min="0"
                        max="100"
                        step="1"
                        value={m.weight}
                        onChange={(e) => handleWeightAdjustment(m.id, Number(e.target.value))}
                        className="flex-1 h-3 bg-[var(--bg-tertiary)] rounded-full appearance-none cursor-pointer accent-[#5865F2] focus:outline-none overflow-hidden border border-white/5"
                      />
                      {m.id !== 'tasks' && (
                        <button 
                          onClick={() => setMetricToDeleteId(m.id)}
                          className="p-3 text-[var(--text-muted)] hover:text-[#ED4245] hover:bg-[#ED4245]/10 rounded-2xl transition-all"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          <AnimatePresence>
            {metricToDeleteId && (
              <motion.div 
                initial={{ opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: 10 }}
                className="mt-8 p-4 bg-[#ED4245]/10 border border-[#ED4245]/20 rounded-2xl flex items-center justify-between"
              >
                <div className="flex items-center gap-3">
                  <Info className="w-4 h-4 text-[#ED4245]" />
                  <span className="text-[10px] font-black uppercase text-[#ED4245]">Confirm module removal? This cannot be undone.</span>
                </div>
                <div className="flex items-center gap-2">
                  <button onClick={() => handleDeleteMetric(metricToDeleteId)} disabled={saving} className="px-4 py-1.5 bg-[#ED4245] text-white text-[9px] font-black uppercase rounded-lg hover:brightness-110">Confirm</button>
                  <button onClick={() => setMetricToDeleteId(null)} disabled={saving} className="px-4 py-1.5 bg-white/5 text-[var(--text-muted)] text-[9px] font-black uppercase rounded-lg">Cancel</button>
                </div>
              </motion.div>
            )}
          </AnimatePresence>
        </div>

      </div>
    </div>
  );
}
