import { useMemo, useSyncExternalStore } from 'react';
import { useTaskStore } from './store';
import { useUIStore } from '../settings/uiStore';
import { useListStore } from '../navigation/listStore';
import { localDay, selectScope } from './task-selectors';

// 所有视图共用一个日期 ticker，避免每个组件各自起定时器和焦点监听。
let currentDay = localDay();
const listeners = new Set<() => void>();
let ticker: ReturnType<typeof setInterval> | null = null;
function refreshDay() {
  const next = localDay();
  if (next === currentDay) return;
  currentDay = next;
  listeners.forEach(listener => listener());
}
function subscribeDay(listener: () => void) {
  listeners.add(listener);
  if (!ticker) {
    ticker = setInterval(refreshDay, 30000);
    window.addEventListener('focus', refreshDay);
  }
  return () => {
    listeners.delete(listener);
    if (!listeners.size && ticker) {
      clearInterval(ticker);
      ticker = null;
      window.removeEventListener('focus', refreshDay);
    }
  };
}
export function useLocalDay() {
  return useSyncExternalStore(subscribeDay, () => currentDay);
}
export function useWorkspaceTasks() {
  const tasks = useTaskStore(s => s.tasks);
  const view = useUIStore(s => s.currentView);
  const listId = useListStore(s => s.activeListId);
  const today = useLocalDay();
  return useMemo(() => selectScope(tasks, view, listId, today), [tasks, view, listId, today]);
}
