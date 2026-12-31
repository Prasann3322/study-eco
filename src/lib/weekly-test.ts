export interface WeeklyTestConfig {
  enabled: boolean;
  weight: number;
  dayOfWeek: number; // 0 (Sunday) .. 6 (Saturday)
}

export interface ScorableMetric {
  id: string;
  displayName: string;
  type: 'number' | 'boolean';
  weight: number;
  standard?: number;
  elite?: number;
}

export const WEEK_DAYS = [
  { value: 0, label: 'Sunday', short: 'Sun' },
  { value: 1, label: 'Monday', short: 'Mon' },
  { value: 2, label: 'Tuesday', short: 'Tue' },
  { value: 3, label: 'Wednesday', short: 'Wed' },
  { value: 4, label: 'Thursday', short: 'Thu' },
  { value: 5, label: 'Friday', short: 'Fri' },
  { value: 6, label: 'Saturday', short: 'Sat' },
] as const;

export const DEFAULT_WEEKLY_TEST_CONFIG: WeeklyTestConfig = {
  enabled: false,
  weight: 40,
  dayOfWeek: 0,
};

export function clampTestWeight(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.max(0, Math.min(100, Math.round(value)));
}

export function clampDayOfWeek(value: number): number {
  if (!Number.isFinite(value)) return 0;
  const rounded = Math.round(value);
  if (rounded < 0 || rounded > 6) return 0;
  return rounded;
}

export function getWeeklyTestDayName(dayOfWeek: number | undefined | null): string {
  const safe = clampDayOfWeek(typeof dayOfWeek === 'number' ? dayOfWeek : 0);
  return WEEK_DAYS[safe].label;
}

/**
 * Safely reads weeklyTest configuration from `rooms/{roomId}/config/metrics`.
 * Disabled by default (with Sunday as default day) until a room admin explicitly enables it.
 */
export function parseWeeklyTestConfig(docData: Record<string, any> | undefined | null): WeeklyTestConfig {
  if (!docData) return { ...DEFAULT_WEEKLY_TEST_CONFIG };
  const raw = docData.weeklyTest;
  if (raw && typeof raw === 'object') {
    return {
      enabled: Boolean(raw.enabled),
      weight:
        typeof raw.weight === 'number' && Number.isFinite(raw.weight)
          ? clampTestWeight(raw.weight)
          : DEFAULT_WEEKLY_TEST_CONFIG.weight,
      dayOfWeek:
        typeof raw.dayOfWeek === 'number' && Number.isFinite(raw.dayOfWeek)
          ? clampDayOfWeek(raw.dayOfWeek)
          : DEFAULT_WEEKLY_TEST_CONFIG.dayOfWeek,
    };
  }
  return { ...DEFAULT_WEEKLY_TEST_CONFIG };
}

export function isWeeklyTestDay(config: WeeklyTestConfig | undefined | null, dateObj: Date): boolean {
  if (!config?.enabled) return false;
  return dateObj.getDay() === clampDayOfWeek(config.dayOfWeek);
}

/**
 * Computes exact integer weights summing to 100 on the configured weekly test day:
 * the test keeps the admin's chosen weight, and all other metrics are scaled proportionally
 * using largest-remainder rounding so the total is always strictly 100.
 */
export function getEffectiveWeights(
  metrics: ScorableMetric[],
  weeklyTest: WeeklyTestConfig | undefined | null,
  dateObj: Date
): { isTestActive: boolean; testWeight: number; metricWeights: Record<string, number> } {
  const isTestActive = isWeeklyTestDay(weeklyTest, dateObj);
  const metricWeights: Record<string, number> = {};

  if (!isTestActive) {
    metrics.forEach((m) => {
      metricWeights[m.id] = Math.max(0, Number(m.weight) || 0);
    });
    return { isTestActive: false, testWeight: 0, metricWeights };
  }

  const testWeight = clampTestWeight(weeklyTest?.weight ?? DEFAULT_WEEKLY_TEST_CONFIG.weight);
  const remaining = Math.max(0, 100 - testWeight);

  if (metrics.length === 0 || remaining === 0) {
    metrics.forEach((m) => {
      metricWeights[m.id] = 0;
    });
    return { isTestActive: true, testWeight, metricWeights };
  }

  const baseTotal = metrics.reduce((sum, m) => sum + Math.max(0, Number(m.weight) || 0), 0);

  const items = metrics.map((m, idx) => {
    const baseWeight = Math.max(0, Number(m.weight) || 0);
    const exactShare = baseTotal > 0 ? (baseWeight / baseTotal) * remaining : remaining / metrics.length;
    const floored = Math.floor(exactShare);
    return {
      id: m.id,
      baseWeight,
      idx,
      floored,
      remainder: exactShare - floored,
    };
  });

  let leftover = remaining - items.reduce((sum, item) => sum + item.floored, 0);
  const sortedForRounding = [...items].sort((a, b) => {
    if (b.remainder !== a.remainder) return b.remainder - a.remainder;
    if (b.baseWeight !== a.baseWeight) return b.baseWeight - a.baseWeight;
    return a.idx - b.idx;
  });

  for (let i = 0; i < sortedForRounding.length && leftover > 0; i++) {
    sortedForRounding[i].floored += 1;
    leftover -= 1;
  }

  items.forEach((item) => {
    metricWeights[item.id] = item.floored;
  });

  return { isTestActive: true, testWeight, metricWeights };
}

function getDiminishedPoints(
  val: number,
  standard: number,
  elite: number,
  baseWeight: number,
  maxWeight: number
): number {
  if (val <= 0 || maxWeight <= 0) return 0;
  const safeStandard = Math.max(1, standard);
  const safeRange = Math.max(1, elite - safeStandard);
  if (val <= safeStandard) return (val / safeStandard) * baseWeight;
  const excess = val - safeStandard;
  const bonusWeight = maxWeight - baseWeight;
  const bonus = Math.min(excess / safeRange, 1) * bonusWeight;
  const postEliteBonus = val > elite ? (val - elite) * (baseWeight / safeStandard) * 0.1 : 0;
  return baseWeight + bonus + postEliteBonus;
}

export function calculateDailyScore(params: {
  metrics: ScorableMetric[];
  weeklyTest: WeeklyTestConfig | undefined | null;
  statsRecord: Record<string, any>;
  tasksCompleted: number;
  tasksTotal: number;
  dateObj: Date;
  testMaxMarksOverride?: number | string;
  testObtainedMarksOverride?: number | string;
}): {
  total: number;
  breakdown: Record<string, number>;
  isTestActive: boolean;
  testWeight: number;
  metricWeights: Record<string, number>;
} {
  const {
    metrics,
    weeklyTest,
    statsRecord,
    tasksCompleted,
    tasksTotal,
    dateObj,
    testMaxMarksOverride,
    testObtainedMarksOverride,
  } = params;

  const { isTestActive, testWeight, metricWeights } = getEffectiveWeights(metrics, weeklyTest, dateObj);
  let total = 0;
  const breakdown: Record<string, number> = {};

  if (isTestActive) {
    const rawMax = testMaxMarksOverride !== undefined ? testMaxMarksOverride : statsRecord.testMaxMarks;
    const rawObt = testObtainedMarksOverride !== undefined ? testObtainedMarksOverride : statsRecord.testObtainedMarks;
    const maxM = parseFloat(rawMax?.toString() || '0') || 0;
    const obtM = parseFloat(rawObt?.toString() || '0') || 0;
    const testPercent = maxM > 0 ? (Math.min(Math.max(0, obtM), maxM) / maxM) * 100 : 0;
    const testScore = (testPercent / 100) * testWeight;
    total += testScore;
    breakdown.test = Math.round(testScore);
  }

  const tasksMetric = metrics.find((m) => m.id === 'tasks');
  if (tasksMetric) {
    const tasksMax = metricWeights[tasksMetric.id] ?? 0;
    const taskScore = tasksTotal > 0 ? (tasksCompleted / tasksTotal) * tasksMax : 0;
    total += taskScore;
    breakdown.tasks = Math.round(taskScore);
  }

  metrics.forEach((metric) => {
    if (metric.id === 'tasks') return;
    const val = statsRecord[metric.id];
    const maxWeight = metricWeights[metric.id] ?? 0;
    if (metric.type === 'boolean') {
      const score = val === true || val === 'true' ? maxWeight : 0;
      total += score;
      breakdown[metric.id] = score;
    } else {
      const numVal = parseFloat(val?.toString() || '0') || 0;
      const score = getDiminishedPoints(
        numVal,
        metric.standard || 50,
        metric.elite || 150,
        maxWeight / 2,
        maxWeight
      );
      total += score;
      breakdown[metric.id] = Math.round(score);
    }
  });

  return {
    total: Math.round(total),
    breakdown,
    isTestActive,
    testWeight,
    metricWeights,
  };
}
