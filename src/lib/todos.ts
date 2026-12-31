import { startOfDay, subDays, isToday } from 'date-fns';

export type TodoBucket = 'today' | 'yesterday' | 'someday';

export function parseTodoDate(raw: any): Date | null {
  if (!raw) return null;
  if (typeof raw.toDate === 'function') return raw.toDate();
  const parsed = raw instanceof Date ? raw : new Date(raw);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

/**
 * Classifies a todo into one of three buckets relative to `now`:
 * - 'today': created today (with dueDate !== 'someday')
 * - 'yesterday': created strictly yesterday (previous calendar day only)
 * - 'someday': explicit 'someday' OR pending items older than yesterday (2+ days ago)
 */
export function getTodoBucket(todo: any, now: Date = new Date()): TodoBucket {
  if (!todo || !todo.createdAt || !todo.dueDate || todo.dueDate === 'someday') {
    return 'someday';
  }
  const created = parseTodoDate(todo.createdAt);
  if (!created) return 'someday';

  const todayStart = startOfDay(now).getTime();
  const yesterdayStart = startOfDay(subDays(now, 1)).getTime();
  const createdStart = startOfDay(created).getTime();

  if (createdStart >= todayStart) return 'today';
  if (createdStart === yesterdayStart) return 'yesterday';
  // Tasks older than yesterday (e.g. 1 week or 1 month ago) go to Someday
  return 'someday';
}

/**
 * Returns true ONLY if the todo was assigned today (not carried over from yesterday or someday).
 * Only these tasks contribute to daily points and daily completion ratio.
 */
export function isAssignedTodayForPoints(todo: any, now: Date = new Date()): boolean {
  if (!todo || !todo.createdAt || !todo.dueDate || todo.dueDate === 'someday') {
    return false;
  }
  const created = parseTodoDate(todo.createdAt);
  if (!created) return false;
  return startOfDay(created).getTime() === startOfDay(now).getTime();
}

/**
 * Filters out completed tasks from previous days so completed history doesn't linger in active lists.
 */
export function isActiveTodoForView(todo: any): boolean {
  if (!todo) return false;
  if (todo.completed) {
    const completedDate = parseTodoDate(todo.completedAt) || parseTodoDate(todo.createdAt);
    if (!completedDate) return false;
    return isToday(completedDate);
  }
  return true;
}

/**
 * Computes strictly-today scoring counts:
 * - Only todos assigned today count toward tasksTotal and tasksCompleted (points).
 * - Carried-over pending tasks from yesterday/someday never grant or penalize today's points.
 */
export function getTodayScoringCounts(todos: any[], now: Date = new Date()) {
  const scoredTodos = todos.filter((t) => isActiveTodoForView(t) && isAssignedTodayForPoints(t, now));
  const completed = scoredTodos.filter((t) => t.completed).length;
  const total = scoredTodos.length;
  const progress = total > 0 ? (completed / total) * 100 : 0;
  return { scoredTodos, completed, total, progress };
}
