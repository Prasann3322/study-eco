import React, { useState, useEffect, useMemo, useRef } from 'react';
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
  query,
} from 'firebase/firestore';
import { useAuth } from '../../context/AuthContext';
import { Plus, Trash2, Info, CheckCircle2, RotateCcw, Check, Calendar } from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';
import { format } from 'date-fns';
import {
  DEFAULT_WEEKLY_TEST_CONFIG,
  WEEK_DAYS,
  WeeklyTestConfig,
  clampDayOfWeek,
  clampTestWeight,
  getEffectiveWeights,
  getWeeklyTestDayName,
  parseWeeklyTestConfig,
} from '../../lib/weekly-test';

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
  { id: 'studyHours', displayName: 'Study Hours', type: 'number', weight: 20, displayFormat: 'weekly', standard: 7, elite: 13 },
];

function clampWeight(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.max(0, Math.min(100, Math.round(value)));
}

function serializeMetrics(list: MetricConfig[]): string {
  return JSON.stringify(
    list.map((m) => ({
      id: m.id,
      displayName: m.displayName,
      type: m.type,
      weight: clampWeight(m.weight),
      displayFormat: m.displayFormat,
      ...(m.type === 'number'
        ? {
            standard: m.standard ?? 50,
            elite: m.elite ?? 150,
          }
        : {}),
    }))
  );
}

export default function MetricsManager() {
  const { roomId, adminRoomId } = useAuth();
  const [savedMetrics, setSavedMetrics] = useState<MetricConfig[]>([]);
  const [metrics, setMetrics] = useState<MetricConfig[]>([]);
  const [savedWeeklyTest, setSavedWeeklyTest] = useState<WeeklyTestConfig>({ ...DEFAULT_WEEKLY_TEST_CONFIG });
  const [weeklyTest, setWeeklyTest] = useState<WeeklyTestConfig>({ ...DEFAULT_WEEKLY_TEST_CONFIG });
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  const [displayName, setDisplayName] = useState('');
  const [id, setId] = useState('');
  const [type, setType] = useState<'number' | 'boolean'>('number');
  const [displayFormat, setDisplayFormat] = useState<'heatmap' | 'weekly' | 'consistency'>('heatmap');
  const [newWeight, setNewWeight] = useState<number>(0);
  const [standard, setStandard] = useState(50);
  const [elite, setElite] = useState(150);

  const [errorMessage, setErrorMessage] = useState('');
  const [saveError, setSaveError] = useState('');
  const [saveSuccess, setSaveSuccess] = useState(false);
  const [metricToDeleteId, setMetricToDeleteId] = useState<string | null>(null);

  const hasUnsavedChangesRef = useRef(false);
  const initializedRoomRef = useRef<string | null>(null);

  const totalWeight = useMemo(
    () => metrics.reduce((sum, m) => sum + clampWeight(m.weight), 0),
    [metrics]
  );

  const hasUnsavedChanges = useMemo(
    () =>
      serializeMetrics(metrics) !== serializeMetrics(savedMetrics) ||
      weeklyTest.enabled !== savedWeeklyTest.enabled ||
      clampTestWeight(weeklyTest.weight) !== clampTestWeight(savedWeeklyTest.weight) ||
      clampDayOfWeek(weeklyTest.dayOfWeek) !== clampDayOfWeek(savedWeeklyTest.dayOfWeek),
    [metrics, savedMetrics, weeklyTest, savedWeeklyTest]
  );

  const selectedTestDayName = getWeeklyTestDayName(weeklyTest.dayOfWeek);

  // Preview of exact test-day weights when weekly test is enabled (always sums to 100%)
  const testDayPreview = useMemo(() => {
    const safeDay = clampDayOfWeek(weeklyTest.dayOfWeek);
    const sampleTestDate = new Date(2026, 0, 4 + safeDay); // Jan 4, 2026 is Sunday (0)
    return getEffectiveWeights(
      metrics.map((m) => ({ ...m, weight: clampWeight(m.weight) })),
      { enabled: true, weight: clampTestWeight(weeklyTest.weight), dayOfWeek: safeDay },
      sampleTestDate
    );
  }, [metrics, weeklyTest.weight, weeklyTest.dayOfWeek]);

  useEffect(() => {
    hasUnsavedChangesRef.current = hasUnsavedChanges;
  }, [hasUnsavedChanges]);

  useEffect(() => {
    const activeRoomId = roomId || adminRoomId;
    if (!activeRoomId) {
      setLoading(false);
      return;
    }

    if (initializedRoomRef.current !== activeRoomId) {
      initializedRoomRef.current = activeRoomId;
      hasUnsavedChangesRef.current = false;
      setSaveError('');
      setSaveSuccess(false);
      setErrorMessage('');
      setMetricToDeleteId(null);
    }

    setLoading(true);
    const docRef = doc(db, 'rooms', activeRoomId, 'config', 'metrics');

    const unsubscribe = onSnapshot(
      docRef,
      (snap) => {
        const docData = snap.exists() ? snap.data() : undefined;
        const nextList: MetricConfig[] =
          docData && Array.isArray(docData.metrics)
            ? docData.metrics.map((m: MetricConfig) => ({
                ...m,
                weight: clampWeight(Number(m.weight) || 0),
              }))
            : DEFAULT_METRICS.map((m) => ({ ...m }));
        const nextWeeklyTest = parseWeeklyTestConfig(docData);

        setSavedMetrics(nextList);
        setSavedWeeklyTest(nextWeeklyTest);
        if (!hasUnsavedChangesRef.current) {
          setMetrics(nextList);
          setWeeklyTest(nextWeeklyTest);
        }
        setLoading(false);
      },
      (err) => {
        console.error('Error subscribing to room metrics:', err);
        setLoading(false);
      }
    );

    return () => unsubscribe();
  }, [roomId, adminRoomId]);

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
    setSaveError('');
    try {
      const defaults = DEFAULT_METRICS.map((m) => ({ ...m }));
      const docRef = doc(db, 'rooms', activeRoomId, 'config', 'metrics');
      await setDoc(docRef, { metrics: defaults }, { merge: true });
      setSavedMetrics(defaults);
      setMetrics(defaults);
      setSaveSuccess(true);
      setTimeout(() => setSaveSuccess(false), 2500);
    } catch (err) {
      console.error('Error initializing defaults:', err);
      setSaveError('Could not load default metrics. Please try again.');
    } finally {
      setSaving(false);
    }
  };

  // Manual only: updates solely the targeted metric without touching any other metric or auto-saving
  const handleWeightChange = (targetId: string, newValue: number) => {
    const clamped = clampWeight(newValue);
    setSaveError('');
    setSaveSuccess(false);
    setMetrics((prev) =>
      prev.map((m) => (m.id === targetId ? { ...m, weight: clamped } : m))
    );
  };

  const handleTypeChange = (newType: 'number' | 'boolean') => {
    setType(newType);
    if (newType === 'boolean') {
      setDisplayFormat('consistency');
    } else if (displayFormat === 'consistency') {
      setDisplayFormat('heatmap');
    }
  };

  const handleAddMetric = (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMessage('');
    setSaveError('');
    setSaveSuccess(false);

    if (!displayName.trim() || !id.trim()) {
      setErrorMessage('Please provide a metric name.');
      return;
    }

    if (metrics.some((m) => m.id === id)) {
      setErrorMessage(`A metric with id "${id}" already exists.`);
      return;
    }

    const weightValue = clampWeight(newWeight);
    const newMetric: MetricConfig = {
      id,
      displayName: displayName.trim(),
      type,
      weight: weightValue,
      displayFormat,
      ...(type === 'number' && {
        standard: Number(standard) || 50,
        elite: Number(elite) || 150,
      }),
    };

    // Add to local draft without altering any existing metric weights
    setMetrics((prev) => [...prev, newMetric]);
    setDisplayName('');
    setType('number');
    setDisplayFormat('heatmap');
    setNewWeight(0);
    setStandard(50);
    setElite(150);
  };

  const handleIncludeTasksMetric = () => {
    if (metrics.some((m) => m.id === 'tasks')) return;
    setSaveError('');
    setSaveSuccess(false);
    const tasksMetric: MetricConfig = {
      id: 'tasks',
      displayName: 'Todo Targets',
      type: 'boolean',
      weight: 0,
      displayFormat: 'consistency',
    };
    setMetrics((prev) => [...prev, tasksMetric]);
  };

  const handleDeleteMetric = (metricId: string) => {
    setSaveError('');
    setSaveSuccess(false);
    // Remove from local draft without rescaling remaining metrics
    setMetrics((prev) => prev.filter((m) => m.id !== metricId));
    setMetricToDeleteId(null);
  };

  const handleResetDraft = () => {
    setMetrics(savedMetrics.map((m) => ({ ...m })));
    setWeeklyTest({ ...savedWeeklyTest });
    setSaveError('');
    setErrorMessage('');
    setSaveSuccess(false);
    setMetricToDeleteId(null);
  };

  const handleSaveChanges = async () => {
    const activeRoomId = roomId || adminRoomId;
    if (!activeRoomId) return;

    setSaveError('');
    setSaveSuccess(false);

    if (metrics.length === 0) {
      setSaveError('Add at least one metric totaling 100% before saving.');
      return;
    }

    const normalizedMetrics: MetricConfig[] = metrics.map((m) => ({
      ...m,
      weight: clampWeight(m.weight),
    }));

    const finalTotal = normalizedMetrics.reduce((sum, m) => sum + m.weight, 0);
    if (finalTotal !== 100) {
      setSaveError(
        `Total weight is ${finalTotal}%. Adjust weights so they equal exactly 100% before saving.`
      );
      return;
    }

    const previousIds = new Set(savedMetrics.map((m) => m.id));
    const nextIds = new Set(normalizedMetrics.map((m) => m.id));
    const addedMetrics = normalizedMetrics.filter((m) => !previousIds.has(m.id));
    const removedMetricIds = savedMetrics
      .filter((m) => !nextIds.has(m.id))
      .map((m) => m.id);

    const normalizedWeeklyTest: WeeklyTestConfig = {
      enabled: Boolean(weeklyTest.enabled),
      weight: clampTestWeight(weeklyTest.weight),
      dayOfWeek: clampDayOfWeek(weeklyTest.dayOfWeek),
    };

    setSaving(true);
    try {
      const docRef = doc(db, 'rooms', activeRoomId, 'config', 'metrics');
      await setDoc(docRef, {
        metrics: normalizedMetrics,
        weeklyTest: normalizedWeeklyTest,
      }, { merge: true });

      if (addedMetrics.length > 0 || removedMetricIds.length > 0) {
        const usersSnap = await getDocs(
          query(collection(db, 'users'), where('roomId', '==', activeRoomId))
        );
        const todayStr = format(new Date(), 'yyyy-MM-dd');

        const batchPromises = usersSnap.docs.map(async (userDoc) => {
          const statsDocRef = doc(
            db,
            'rooms',
            activeRoomId,
            'users',
            userDoc.id,
            'dailyStats',
            todayStr
          );

          if (addedMetrics.length > 0) {
            const initFields: Record<string, number | boolean> = {};
            addedMetrics.forEach((m) => {
              initFields[m.id] = m.type === 'number' ? 0 : false;
            });
            await setDoc(statsDocRef, initFields, { merge: true });
          }

          if (removedMetricIds.length > 0) {
            const deleteFields: Record<string, any> = {};
            removedMetricIds.forEach((mid) => {
              deleteFields[mid] = deleteField();
            });
            try {
              await updateDoc(statsDocRef, deleteFields);
            } catch {
              // Ignore missing dailyStats docs for inactive users
            }
          }
        });

        await Promise.all(batchPromises);
      }

      setSavedMetrics(normalizedMetrics);
      setMetrics(normalizedMetrics);
      setSavedWeeklyTest(normalizedWeeklyTest);
      setWeeklyTest(normalizedWeeklyTest);
      setSaveSuccess(true);
      setTimeout(() => setSaveSuccess(false), 2500);
    } catch (err) {
      console.error('Error saving metrics:', err);
      setSaveError('Permission denied or network error while saving metrics.');
    } finally {
      setSaving(false);
    }
  };

  if (loading) {
    return (
      <div className="p-10 flex items-center justify-center">
        <div className="w-7 h-7 border-2 border-[var(--accent)] border-t-transparent rounded-full animate-spin" />
      </div>
    );
  }

  const weightDiff = 100 - totalWeight;
  const isExactTotal = metrics.length > 0 && totalWeight === 100;
  const totalStatusColor =
    metrics.length === 0
      ? 'text-[var(--text-muted)]'
      : isExactTotal
        ? 'text-[var(--accent)]'
        : totalWeight > 100
          ? 'text-rose-500'
          : 'text-amber-500';
  const progressBarColor = isExactTotal
    ? 'bg-[var(--accent)]'
    : totalWeight > 100
      ? 'bg-rose-500'
      : 'bg-amber-500';

  return (
    <div className="px-5 py-8 md:px-10 md:py-10 space-y-10">
      <header className="pb-6 border-b border-[var(--border-subtle)] space-y-1">
        <h2 className="text-2xl md:text-3xl font-semibold text-[var(--header-primary)] tracking-tight">Metrics</h2>
        <p className="text-sm text-[var(--text-muted)]">
          Set each metric weight manually. Changes are only saved once the total equals exactly 100%.
        </p>
      </header>

      <div className="grid grid-cols-1 lg:grid-cols-[1fr_1.4fr] gap-12 items-start">
        {/* Add Metric */}
        <section className="space-y-6">
          <h3 className="text-base font-semibold text-[var(--header-primary)]">Add metric</h3>

          <form onSubmit={handleAddMetric} className="space-y-6">
            {errorMessage && (
              <div className="text-rose-500 text-xs flex items-center gap-2">
                <Info className="w-4 h-4 shrink-0" />
                {errorMessage}
              </div>
            )}

            <div className="space-y-1">
              <label className="text-xs text-[var(--text-muted)] block">Name</label>
              <input
                type="text"
                value={displayName}
                onChange={(e) => setDisplayName(e.target.value)}
                placeholder="e.g. Problem sets"
                required
                className="eco-field"
              />
            </div>

            <div className="grid grid-cols-2 gap-6">
              <div className="space-y-1">
                <label className="text-xs text-[var(--text-muted)] block">Type</label>
                <select
                  value={type}
                  onChange={(e) => handleTypeChange(e.target.value as 'number' | 'boolean')}
                  className="eco-field cursor-pointer"
                >
                  <option value="number" className="bg-[var(--bg-secondary)]">Numeric</option>
                  <option value="boolean" className="bg-[var(--bg-secondary)]">Check habit</option>
                </select>
              </div>

              <div className="space-y-1">
                <label className="text-xs text-[var(--text-muted)] block">Display</label>
                <select
                  value={displayFormat}
                  onChange={(e) => setDisplayFormat(e.target.value as 'heatmap' | 'weekly' | 'consistency')}
                  disabled={type === 'boolean'}
                  className="eco-field cursor-pointer disabled:opacity-50"
                >
                  {type === 'number' ? (
                    <>
                      <option value="heatmap" className="bg-[var(--bg-secondary)]">Heatmap</option>
                      <option value="weekly" className="bg-[var(--bg-secondary)]">Bar chart</option>
                    </>
                  ) : (
                    <option value="consistency" className="bg-[var(--bg-secondary)]">Daily tiles</option>
                  )}
                </select>
              </div>
            </div>

            <div className="space-y-1">
              <label className="text-xs text-[var(--text-muted)] block">Weight (%)</label>
              <input
                type="number"
                min="0"
                max="100"
                step="1"
                value={newWeight === 0 ? '' : newWeight}
                onChange={(e) =>
                  setNewWeight(e.target.value === '' ? 0 : clampWeight(Number(e.target.value)))
                }
                placeholder="0"
                className="eco-field font-mono tabular-nums"
              />
            </div>

            {type === 'number' && (
              <div className="grid grid-cols-2 gap-6">
                <div className="space-y-1">
                  <label className="text-xs text-[var(--text-muted)] block">Standard goal</label>
                  <input
                    type="number"
                    value={standard === 0 ? '' : standard}
                    onChange={(e) => setStandard(e.target.value === '' ? 0 : Number(e.target.value))}
                    placeholder="50"
                    className="eco-field font-mono tabular-nums"
                  />
                </div>
                <div className="space-y-1">
                  <label className="text-xs text-[var(--text-muted)] block">Elite goal</label>
                  <input
                    type="number"
                    value={elite === 0 ? '' : elite}
                    onChange={(e) => setElite(e.target.value === '' ? 0 : Number(e.target.value))}
                    placeholder="150"
                    className="eco-field font-mono tabular-nums"
                  />
                </div>
              </div>
            )}

            <div className="space-y-2 pt-1">
              <button
                type="submit"
                disabled={saving}
                className="eco-btn-soft px-6 py-2.5 text-sm flex items-center gap-2"
              >
                <Plus className="w-4 h-4" />
                Add to draft
              </button>
              <p className="text-[11px] text-[var(--text-muted)]">
                Other weights stay unchanged. Click Save changes once total is 100%.
              </p>
            </div>
          </form>
        </section>

        {/* Weights */}
        <section className="space-y-5">
          <div className="space-y-3">
            <div className="flex items-start justify-between gap-4">
              <div>
                <h3 className="text-base font-semibold text-[var(--header-primary)]">Point weights</h3>
                <p className="text-xs text-[var(--text-muted)] mt-0.5">
                  Manual control — nothing adjusts automatically.
                </p>
              </div>
              <div className="text-right shrink-0">
                <div className={`text-lg font-semibold font-mono tabular-nums leading-tight ${totalStatusColor}`}>
                  {totalWeight}%
                  <span className="text-xs font-normal text-[var(--text-muted)]"> / 100%</span>
                </div>
                <p className={`text-[11px] mt-0.5 ${totalStatusColor}`}>
                  {metrics.length === 0
                    ? 'No metrics'
                    : isExactTotal
                      ? 'Total matches 100%'
                      : weightDiff > 0
                        ? `${weightDiff}% remaining`
                        : `${Math.abs(weightDiff)}% over limit`}
                </p>
              </div>
            </div>

            {metrics.length > 0 && (
              <div className="w-full h-1 bg-[var(--header-primary)]/[0.08] rounded-full overflow-hidden">
                <div
                  className={`h-full transition-all duration-200 rounded-full ${progressBarColor}`}
                  style={{ width: `${Math.min(100, totalWeight)}%` }}
                />
              </div>
            )}

            {metrics.length === 0 && (
              <div>
                <button
                  onClick={handleInitializeDefaults}
                  disabled={saving}
                  className="eco-btn-soft px-4 py-2 text-xs"
                >
                  Load defaults
                </button>
              </div>
            )}
          </div>

          {!metrics.some((m) => m.id === 'tasks') && metrics.length > 0 && (
            <div className="py-4 border-t border-b border-[var(--border-subtle)] flex items-center justify-between gap-4">
              <div className="flex items-center gap-2.5 text-sm text-[var(--text-normal)]">
                <CheckCircle2 className="w-4 h-4 text-[var(--accent)] shrink-0" />
                <span>Todo targets tracking is not included yet.</span>
              </div>
              <button
                type="button"
                onClick={handleIncludeTasksMetric}
                disabled={saving}
                className="eco-btn-soft px-3.5 py-1.5 text-xs shrink-0"
              >
                Include
              </button>
            </div>
          )}

          <div className="divide-y divide-[var(--border-subtle)] border-t border-b border-[var(--border-subtle)]">
            {metrics.length === 0 ? (
              <p className="py-12 text-center text-sm text-[var(--text-muted)]">No active metrics yet.</p>
            ) : (
              metrics.map((m) => (
                <div key={m.id} className="py-5 space-y-3">
                  <div className="flex items-center justify-between gap-4">
                    <div className="min-w-0">
                      <span className="text-[15px] font-medium text-[var(--header-primary)] truncate block">
                        {m.displayName}
                      </span>
                      <span className="text-xs text-[var(--text-muted)] capitalize">
                        {m.type} · {m.displayFormat}
                      </span>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <input
                        type="number"
                        min="0"
                        max="100"
                        step="1"
                        value={clampWeight(m.weight) === 0 ? '' : clampWeight(m.weight)}
                        placeholder="0"
                        onChange={(e) =>
                          handleWeightChange(
                            m.id,
                            e.target.value === '' ? 0 : Number(e.target.value)
                          )
                        }
                        className="w-14 bg-transparent border-0 border-b border-[var(--border-subtle)] focus:border-[var(--accent)] py-1 text-right text-sm font-mono tabular-nums font-medium text-[var(--accent)] focus:outline-none"
                      />
                      <span className="text-xs text-[var(--text-muted)]">%</span>
                      {m.id !== 'tasks' && (
                        <button
                          type="button"
                          onClick={() => setMetricToDeleteId(m.id)}
                          className="ml-2 p-1.5 text-[var(--text-muted)] hover:text-rose-500 rounded-full transition-colors cursor-pointer"
                          aria-label={`Remove ${m.displayName}`}
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      )}
                    </div>
                  </div>
                  <input
                    type="range"
                    min="0"
                    max="100"
                    step="1"
                    value={clampWeight(m.weight)}
                    onChange={(e) => handleWeightChange(m.id, Number(e.target.value))}
                    className="w-full h-1.5 bg-[var(--header-primary)]/[0.08] rounded-full appearance-none cursor-pointer accent-[var(--accent)] focus:outline-none"
                  />
                </div>
              ))
            )}
          </div>

          <AnimatePresence>
            {metricToDeleteId && (
              <motion.div
                initial={{ opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: 8 }}
                className="flex items-center justify-between gap-4 py-3 border-b border-rose-500/30"
              >
                <span className="text-xs text-rose-500">
                  Remove this metric from draft? Remaining weights will not change.
                </span>
                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => handleDeleteMetric(metricToDeleteId)}
                    disabled={saving}
                    className="px-3.5 py-1.5 bg-rose-500 text-white text-xs font-medium rounded-full hover:bg-rose-600 transition-colors cursor-pointer"
                  >
                    Remove
                  </button>
                  <button
                    type="button"
                    onClick={() => setMetricToDeleteId(null)}
                    disabled={saving}
                    className="eco-btn-soft px-3.5 py-1.5 text-xs"
                  >
                    Cancel
                  </button>
                </div>
              </motion.div>
            )}
          </AnimatePresence>

          {/* Weekly Test */}
          <div className="pt-6 border-t border-[var(--border-subtle)] space-y-5">
            <div className="flex items-start justify-between gap-4">
              <div className="space-y-1 min-w-0">
                <div className="flex items-center gap-2">
                  <Calendar className="w-4 h-4 text-[var(--accent)] shrink-0" />
                  <h3 className="text-base font-semibold text-[var(--header-primary)]">
                    Weekly test
                  </h3>
                </div>
                <p className="text-xs text-[var(--text-muted)] leading-relaxed">
                  Show a test marks input every{' '}
                  <span className="font-medium text-[var(--header-primary)]">{selectedTestDayName}</span>{' '}
                  for this room. Your test points stay fixed and all other metrics automatically scale to total 100 on {selectedTestDayName}s.
                </p>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={weeklyTest.enabled}
                aria-label="Enable weekly test"
                onClick={() => {
                  setSaveError('');
                  setSaveSuccess(false);
                  setWeeklyTest((prev) => ({ ...prev, enabled: !prev.enabled }));
                }}
                className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors cursor-pointer ${
                  weeklyTest.enabled ? 'bg-[var(--accent)]' : 'bg-[var(--header-primary)]/[0.14]'
                }`}
              >
                <span
                  className={`inline-block h-4 w-4 transform rounded-full bg-white shadow transition-transform ${
                    weeklyTest.enabled ? 'translate-x-6' : 'translate-x-1'
                  }`}
                />
              </button>
            </div>

            {weeklyTest.enabled && (
              <div className="space-y-5 pl-0 sm:pl-6">
                {/* Test Day Picker */}
                <div className="space-y-2.5">
                  <span className="text-sm font-medium text-[var(--header-primary)] block">
                    Test day
                  </span>
                  <div className="flex flex-wrap gap-1.5" role="radiogroup" aria-label="Weekly test day">
                    {WEEK_DAYS.map((day) => {
                      const isSelected = clampDayOfWeek(weeklyTest.dayOfWeek) === day.value;
                      return (
                        <button
                          key={day.value}
                          type="button"
                          role="radio"
                          aria-checked={isSelected}
                          onClick={() => {
                            setSaveError('');
                            setSaveSuccess(false);
                            setWeeklyTest((prev) => ({ ...prev, dayOfWeek: day.value }));
                          }}
                          className={`px-3 py-1.5 rounded-full text-xs font-medium transition-colors cursor-pointer ${
                            isSelected
                              ? 'bg-[var(--accent)] text-[var(--accent-text-on)]'
                              : 'bg-[var(--header-primary)]/[0.06] text-[var(--text-normal)] hover:bg-[var(--header-primary)]/[0.12] hover:text-[var(--header-primary)]'
                          }`}
                        >
                          {day.short}
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Test Weight */}
                <div className="space-y-3">
                  <div className="flex items-center justify-between gap-4">
                    <label
                      htmlFor="weekly-test-weight"
                      className="text-sm font-medium text-[var(--header-primary)]"
                    >
                      {selectedTestDayName} test points
                    </label>
                    <div className="flex items-center gap-2 shrink-0">
                      <input
                        id="weekly-test-weight"
                        type="number"
                        min="0"
                        max="100"
                        step="1"
                        value={clampTestWeight(weeklyTest.weight) === 0 ? '' : clampTestWeight(weeklyTest.weight)}
                        placeholder="0"
                        onChange={(e) => {
                          setSaveError('');
                          setSaveSuccess(false);
                          const val = e.target.value === '' ? 0 : clampTestWeight(Number(e.target.value));
                          setWeeklyTest((prev) => ({ ...prev, weight: val }));
                        }}
                        className="w-14 bg-transparent border-0 border-b border-[var(--border-subtle)] focus:border-[var(--accent)] py-1 text-right text-sm font-mono tabular-nums font-medium text-[var(--accent)] focus:outline-none"
                      />
                      <span className="text-xs text-[var(--text-muted)]">pts</span>
                    </div>
                  </div>
                  <input
                    type="range"
                    min="0"
                    max="100"
                    step="1"
                    value={clampTestWeight(weeklyTest.weight)}
                    onChange={(e) => {
                      setSaveError('');
                      setSaveSuccess(false);
                      setWeeklyTest((prev) => ({
                        ...prev,
                        weight: clampTestWeight(Number(e.target.value)),
                      }));
                    }}
                    className="w-full h-1.5 bg-[var(--header-primary)]/[0.08] rounded-full appearance-none cursor-pointer accent-[var(--accent)] focus:outline-none"
                  />
                </div>

                {/* Live 100-point breakdown */}
                <div className="space-y-2.5 pt-2 border-t border-[var(--border-subtle)]/70">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-medium text-[var(--text-muted)]">
                      {selectedTestDayName} split preview
                    </span>
                    <span className="font-mono tabular-nums text-[var(--accent)] font-medium">
                      {testDayPreview.testWeight +
                        metrics.reduce(
                          (sum, m) => sum + (testDayPreview.metricWeights[m.id] ?? 0),
                          0
                        )}{' '}
                      / 100 pts
                    </span>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-2 text-xs">
                    <div className="flex items-center justify-between py-1 border-b border-[var(--border-subtle)]/50">
                      <span className="text-[var(--accent)] font-medium">
                        {selectedTestDayName} Test
                      </span>
                      <span className="font-mono tabular-nums text-[var(--accent)] font-semibold">
                        {testDayPreview.testWeight} pts
                      </span>
                    </div>
                    {metrics.map((m) => (
                      <div
                        key={m.id}
                        className="flex items-center justify-between py-1 border-b border-[var(--border-subtle)]/50"
                      >
                        <span className="text-[var(--text-normal)] truncate pr-2">{m.displayName}</span>
                        <span className="font-mono tabular-nums text-[var(--header-primary)] shrink-0">
                          {testDayPreview.metricWeights[m.id] ?? 0} pts
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            )}
          </div>

          {/* Explicit Save Bar */}
          <div className="pt-2 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="text-xs min-h-[18px]">
              {saveError ? (
                <span className="text-rose-500 flex items-center gap-1.5">
                  <Info className="w-3.5 h-3.5 shrink-0" />
                  {saveError}
                </span>
              ) : saveSuccess ? (
                <span className="text-[var(--accent)] flex items-center gap-1.5 font-medium">
                  <Check className="w-3.5 h-3.5 shrink-0" />
                  Saved
                </span>
              ) : hasUnsavedChanges && !isExactTotal ? (
                <span className={totalWeight > 100 ? 'text-rose-500' : 'text-amber-500'}>
                  Total must equal 100% to save ({totalWeight}% now).
                </span>
              ) : hasUnsavedChanges ? (
                <span className="text-[var(--text-muted)]">Unsaved changes ready to save.</span>
              ) : (
                <span className="text-[var(--text-muted)]">All changes saved.</span>
              )}
            </div>

            <div className="flex items-center gap-2.5 shrink-0">
              {hasUnsavedChanges && (
                <button
                  type="button"
                  onClick={handleResetDraft}
                  disabled={saving}
                  className="eco-btn-soft px-4 py-2 text-xs flex items-center gap-1.5"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  Reset
                </button>
              )}
              <button
                type="button"
                onClick={handleSaveChanges}
                disabled={saving || !hasUnsavedChanges || !isExactTotal}
                className="eco-btn-primary px-5 py-2 text-xs font-semibold disabled:opacity-45 disabled:cursor-not-allowed"
              >
                {saving ? 'Saving...' : 'Save changes'}
              </button>
            </div>
          </div>
        </section>
      </div>
    </div>
  );
}
