import { useEffect, useRef, useState } from 'react';
import { doc, onSnapshot } from 'firebase/firestore';
import { db } from './firebase';
import { DailyScoreScope, updateDailyScore } from './daily-score';

type Pending = Record<string, { value: number | boolean; token: number }>;

/** Keep local inputs responsive while saving only the field that changed. */
export function useDailyScoreEditor(scope: DailyScoreScope | null, readOnly: boolean) {
  const key = scope ? `${scope.roomId}/${scope.uid}/${scope.date}` : '';
  const [saved, setSaved] = useState<{ key: string; record: Record<string, any> }>({ key: '', record: {} });
  const [pending, setPending] = useState<{ key: string; fields: Pending }>({ key: '', fields: {} });
  const tokenRef = useRef(0);
  useEffect(() => {
    if (!scope) return;
    const { roomId, uid, date } = scope;
    return onSnapshot(doc(db, 'rooms', roomId, 'users', uid, 'dailyStats', date), snap => {
      setSaved({ key, record: snap.data() || {} });
    }, err => console.warn('[DailyScore] Stats subscription failed:', err));
  }, [key]);

  const fields = pending.key === key ? pending.fields : {};
  const statsRecord = { ...(saved.key === key ? saved.record : {}) };
  Object.entries(fields).forEach(([field, edit]) => { statsRecord[field] = edit.value; });

  const changeMetric = async (field: string, value: number | boolean) => {
    if (!scope || readOnly) return;
    const token = ++tokenRef.current;
    setPending(prev => ({ key, fields: { ...(prev.key === key ? prev.fields : {}), [field]: { value, token } } }));
    try {
      await updateDailyScore(scope, { [field]: value });
    } finally {
      setPending(prev => {
        if (prev.key !== key || prev.fields[field]?.token !== token) return prev;
        const next = { ...prev.fields };
        delete next[field];
        return { key, fields: next };
      });
    }
  };

  const saveNow = async () => {
    if (!scope || readOnly) return;
    await updateDailyScore(scope);
  };

  return { statsRecord, changeMetric, saveNow, isBackgroundSaving: Object.keys(fields).length > 0 };
}
