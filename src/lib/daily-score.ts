import { collection, doc, getDocsFromServer, runTransaction, serverTimestamp } from 'firebase/firestore';
import { db } from './firebase';
import { getTodayScoringCounts } from './todos';
import { calculateDailyScore, parseWeeklyTestConfig } from './weekly-test';

export const DEFAULT_SCORE_METRICS = [
  { id: 'tasks', displayName: 'Todo Targets', type: 'boolean' as const, weight: 40, displayFormat: 'consistency' },
  { id: 'flashcardsRevision', displayName: 'Flashcards', type: 'number' as const, weight: 20, displayFormat: 'heatmap', standard: 70, elite: 150 },
  { id: 'practiceQuestions', displayName: 'Practice Qs', type: 'number' as const, weight: 20, displayFormat: 'heatmap', standard: 50, elite: 150 },
  { id: 'studyHours', displayName: 'Study Hours', type: 'number' as const, weight: 20, displayFormat: 'weekly', standard: 7, elite: 13 },
];

export interface DailyScoreScope {
  uid: string;
  roomId: string;
  date: string;
  displayName?: string | null;
  photoURL?: string | null;
}

type MetricPatch = Record<string, number | boolean>;
const queue = new Map<string, Promise<unknown>>();

function same(a: any, b: any): boolean {
  if (Object.is(a, b)) return true;
  if (!a || !b || typeof a !== 'object' || typeof b !== 'object') return false;
  if (typeof a.isEqual === 'function') return a.isEqual(b);
  const keys = Object.keys(a);
  return keys.length === Object.keys(b).length && keys.every(k => Object.prototype.hasOwnProperty.call(b, k) && same(a[k], b[k]));
}

const numberValue = (value: any): number => {
  const n = Number(value);
  return Number.isFinite(n) ? Math.max(0, n) : 0;
};

/** All score writers use one transaction. The personal and leaderboard records commit together. */
export function updateDailyScore(scope: DailyScoreScope, patch: MetricPatch = {}, deltaSeconds = 0): Promise<Record<string, any>> {
  const key = `${scope.roomId}/${scope.uid}/${scope.date}`;
  const before = queue.get(key) || Promise.resolve();
  const work = before.catch(() => undefined).then(async () => {
    const { uid, roomId, date } = scope;
    const dateObj = new Date(`${date}T00:00:00`);
    const personalRef = doc(db, 'rooms', roomId, 'users', uid, 'dailyStats', date);
    const publicRef = doc(db, 'rooms', roomId, 'globalDailyStats', `${uid}_${date}`);
    const configRef = doc(db, 'rooms', roomId, 'config', 'metrics');
    const todosSnap = await getDocsFromServer(collection(db, 'rooms', roomId, 'users', uid, 'todos'));
    const counts = getTodayScoringCounts(todosSnap.docs.map(d => d.data()), dateObj);

    return runTransaction(db, async transaction => {
      const [personal, publicStat, config] = await Promise.all([
        transaction.get(personalRef), transaction.get(publicRef), transaction.get(configRef),
      ]);
      const existing = personal.data() || {};
      if (!personal.exists() && counts.total === 0 && !Object.keys(patch).length && deltaSeconds <= 0) return existing;
      const data = config.data();
      const metrics = Array.isArray(data?.metrics) ? data.metrics : DEFAULT_SCORE_METRICS;
      const allowed = new Set<string>(['testMaxMarks', 'testObtainedMarks', ...metrics.map((m: any) => m.id)]);
      const record: Record<string, any> = { ...existing };
      delete record.updatedAt;
      for (const [field, value] of Object.entries(patch)) {
        if (allowed.has(field) && field !== 'tasks' && field !== 'studyHours' && field !== 'studySeconds') {
          record[field] = typeof value === 'boolean' ? value : numberValue(value);
        }
      }
      const seconds = typeof existing.studySeconds === 'number' && Number.isFinite(existing.studySeconds)
        ? numberValue(existing.studySeconds) : numberValue(existing.studyHours) * 3600;
      record.studySeconds = Math.round(seconds) + Math.max(0, Math.floor(deltaSeconds));
      record.studyHours = Number((record.studySeconds / 3600).toFixed(4));
      record.flashcardsRevision = Math.floor(numberValue(record.flashcardsRevision));
      record.practiceQuestions = Math.floor(numberValue(record.practiceQuestions));
      for (const field of ['testMaxMarks', 'testObtainedMarks']) {
        if (field in record) record[field] = numberValue(record[field]);
      }
      const score = calculateDailyScore({ metrics, weeklyTest: parseWeeklyTestConfig(data), statsRecord: record,
        tasksCompleted: counts.completed, tasksTotal: counts.total, dateObj });
      Object.assign(record, {
        tasksCompleted: counts.completed, tasksTotal: counts.total,
        dailyPointScore: score.total, scoreBreakdown: score.breakdown,
        date, userId: uid,
        userDisplayName: existing.userDisplayName || scope.displayName || 'Student',
        userPhotoURL: existing.userPhotoURL ?? scope.photoURL ?? null,
      });
      const matches = (old: Record<string, any> | undefined) => {
        if (!old) return false;
        const { updatedAt, ...rest } = old;
        return !!updatedAt && same(rest, record);
      };
      // Idempotent: a snapshot of our own write will not trigger another write.
      if (!matches(personal.data()) || !matches(publicStat.data())) {
        const payload = { ...record, updatedAt: serverTimestamp() };
        transaction.set(personalRef, payload);
        transaction.set(publicRef, payload);
      }
      return record;
    });
  });
  queue.set(key, work);
  const clear = () => { if (queue.get(key) === work) queue.delete(key); };
  void work.then(clear, clear);
  return work;
}
