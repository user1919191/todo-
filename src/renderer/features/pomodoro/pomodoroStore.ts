import { create } from 'zustand';
import { createJSONStorage, persist } from 'zustand/middleware';

type PomodoroPhase = 'work' | 'shortBreak' | 'longBreak';
type PomodoroStatus = 'idle' | 'running' | 'paused';
interface PomodoroSettings {
  workDuration: number; shortBreakDuration: number; longBreakDuration: number;
  longBreakInterval: number; autoStartBreaks: boolean; autoStartWork: boolean;
}
interface PomodoroState {
  lastError: string | null;
  status: PomodoroStatus; phase: PomodoroPhase; timeRemaining: number;
  deadline: number | null; sessionDuration: number; currentTaskId: string | null;
  showPauseConfirm: boolean; completedPomodoros: number; totalWorkTime: number;
  todayPomodoros: number; todayWorkTime: number; lastResetDate: string;
  settings: PomodoroSettings;
  start: () => void; pause: () => void; resume: () => void; reset: () => void;
  skip: () => void; tick: () => void; setTaskId: (id: string | null) => void;
  updateSettings: (settings: Partial<PomodoroSettings>) => void;
  confirmPause: () => void; dismissPauseConfirm: () => void;
}
const DEFAULT_SETTINGS: PomodoroSettings = {
  workDuration: 25, shortBreakDuration: 5, longBreakDuration: 15,
  longBreakInterval: 4, autoStartBreaks: false, autoStartWork: false,
};
function duration(phase: PomodoroPhase, settings: PomodoroSettings) {
  return (phase === 'work' ? settings.workDuration : phase === 'shortBreak' ? settings.shortBreakDuration : settings.longBreakDuration) * 60;
}
function normalizeSettings(settings: Partial<PomodoroSettings>) {
  const result = { ...DEFAULT_SETTINGS, ...settings };
  for (const key of ['workDuration', 'shortBreakDuration', 'longBreakDuration', 'longBreakInterval'] as const) {
    const value = result[key];
    result[key] = Number.isFinite(value) ? Math.max(1, Math.min(key === 'longBreakInterval' ? 12 : 150, Math.round(value))) : DEFAULT_SETTINGS[key];
  }
  return result;
}
function dailyStats(state: PomodoroState) {
  const today = new Date().toDateString();
  return state.lastResetDate === today ? {} : { todayPomodoros: 0, todayWorkTime: 0, lastResetDate: today };
}
const persistedValues = new Map<string, string | null>();
export const usePomodoroStore = create<PomodoroState>()(persist((set, get) => ({
  lastError: null,
  status: 'idle', phase: 'work', timeRemaining: 1500, sessionDuration: 1500, deadline: null,
  currentTaskId: null, showPauseConfirm: false, completedPomodoros: 0, totalWorkTime: 0,
  todayPomodoros: 0, todayWorkTime: 0, lastResetDate: new Date().toDateString(), settings: DEFAULT_SETTINGS,
  start: () => {
    const state = get();
    if (state.status === 'running') return;
    set({ ...dailyStats(state), status: 'running', deadline: Date.now() + state.timeRemaining * 1000, showPauseConfirm: false });
  },
  pause: () => {
    if (get().status !== 'running') return;
    get().tick();
    const state = get();
    if (state.status === 'running') set({ status: 'paused', deadline: null, showPauseConfirm: !!state.currentTaskId });
  },
  resume: () => get().start(),
  confirmPause: () => set({ showPauseConfirm: false }),
  dismissPauseConfirm: () => set({ showPauseConfirm: false }),
  reset: () => {
    const seconds = duration('work', get().settings);
    set({ status: 'idle', phase: 'work', timeRemaining: seconds, sessionDuration: seconds, deadline: null, showPauseConfirm: false });
  },
  skip: () => {
    const state = get();
    const phase = state.phase === 'work' ? 'shortBreak' : 'work';
    const seconds = duration(phase, state.settings);
    set({ phase, timeRemaining: seconds, sessionDuration: seconds, status: 'idle', deadline: null, showPauseConfirm: false });
  },
  tick: () => {
    let state = get();
    const daily = dailyStats(state);
    if (Object.keys(daily).length) { set(daily); state = get(); }
    if (state.status !== 'running' || state.deadline === null) return;
    const remaining = Math.max(0, Math.ceil((state.deadline - Date.now()) / 1000));
    if (remaining > 0) { if (remaining !== state.timeRemaining) set({ timeRemaining: remaining }); return; }
    const completedWork = state.phase === 'work';
    const count = state.completedPomodoros + (completedWork ? 1 : 0);
    const phase: PomodoroPhase = !completedWork ? 'work' : count % state.settings.longBreakInterval === 0 ? 'longBreak' : 'shortBreak';
    const seconds = duration(phase, state.settings);
    const autoStart = phase === 'work' ? state.settings.autoStartWork : state.settings.autoStartBreaks;
    // On wake, finish the elapsed phase once; don't invent unattended work sessions.
    set({
      phase, timeRemaining: seconds, sessionDuration: seconds,
      status: autoStart ? 'running' : 'idle', deadline: autoStart ? Date.now() + seconds * 1000 : null,
      completedPomodoros: count, totalWorkTime: state.totalWorkTime + (completedWork ? state.sessionDuration : 0),
      todayPomodoros: state.todayPomodoros + (completedWork ? 1 : 0),
      todayWorkTime: state.todayWorkTime + (completedWork ? state.sessionDuration : 0),
    });
  },
  setTaskId: currentTaskId => set({ currentTaskId }),
  updateSettings: input => {
    const state = get(), settings = normalizeSettings({ ...state.settings, ...input });
    const seconds = duration(state.phase, settings);
    set({ settings, ...(state.status === 'idle' ? { timeRemaining: seconds, sessionDuration: seconds } : {}) });
  },
}), {
  name: 'dolist-pomodoro-storage',
  storage: createJSONStorage(() => ({
    getItem: key => { const value = localStorage.getItem(key); persistedValues.set(key, value); return value; },
    setItem: (key, value) => { if (persistedValues.get(key) !== value) { localStorage.setItem(key, value); persistedValues.set(key, value); } },
    removeItem: key => { localStorage.removeItem(key); persistedValues.delete(key); },
  })),
  partialize: state => ({
    completedPomodoros: state.completedPomodoros, totalWorkTime: state.totalWorkTime,
    todayPomodoros: state.todayPomodoros, todayWorkTime: state.todayWorkTime,
    lastResetDate: state.lastResetDate, settings: state.settings,
  }),
  merge: (persisted, current) => {
    const saved = persisted as Partial<PomodoroState>;
    const settings = normalizeSettings(saved.settings ?? {});
    const state = { ...current, ...saved, settings, timeRemaining: duration('work', settings), sessionDuration: duration('work', settings) };
    return { ...state, ...dailyStats(state) };
  },
}));

let activeFocusSession: string | null = null;
let focusWrite = Promise.resolve();
let scheduledId: string | undefined;
let reminderWrite = Promise.resolve();
usePomodoroStore.subscribe((next,previous) => {
  if (typeof window !== 'undefined' && window.agentAPI) return;
  if (typeof window !== 'undefined' && window.electronAPI?.reminders?.pomodoro &&
      (next.deadline !== previous.deadline || next.status !== previous.status)) {
    // Elapsed jobs remain in the main-process wheel until its minute tick delivers them.
    const cancelId = previous.deadline !== null && previous.deadline > Date.now() ? scheduledId : undefined;
    const job = next.status === 'running' && next.deadline !== null ? {
      id: `pomodoro:${crypto.randomUUID()}`, dueAt: next.deadline, taskId: next.currentTaskId,
      phase: next.phase, durationMinutes: Math.ceil(next.sessionDuration / 60),
    } : null;
    scheduledId = job?.id;
    reminderWrite = reminderWrite.then(() => window.electronAPI.reminders.pomodoro(job, cancelId))
      .catch(error => console.error('番茄钟提醒调度失败', error));
  }
  if (typeof window === 'undefined' || !window.electronAPI?.features) return;
  const wasWorking = previous.status === 'running' && previous.phase === 'work';
  const isWorking = next.status === 'running' && next.phase === 'work';
  if (!wasWorking && isWorking) {
    const id = crypto.randomUUID(); activeFocusSession = id;
    focusWrite = focusWrite.then(() => window.electronAPI.features.focus({ action: 'start', sessionId: id, taskId: next.currentTaskId, targetSeconds: next.sessionDuration })).catch(error => console.error('专注开始记录失败', error));
  } else if (wasWorking && !isWorking && activeFocusSession) {
    const id = activeFocusSession; activeFocusSession = null;
    focusWrite = focusWrite.then(() => window.electronAPI.features.focus({ action: 'finish', sessionId: id })).catch(error => console.error('专注结束记录失败', error));
  }
});

// Desktop rendering is a projection of the main-process clock. The standalone reducer
// above remains useful for deterministic tests and migration of old saved preferences.
if (typeof window !== 'undefined' && window.agentAPI) {
  const api = window.agentAPI;
  const apply = (state: any) => usePomodoroStore.setState(state);
  const command = (action: string, input?: any) => { usePomodoroStore.setState({lastError:null});void api.pomodoro(action,input).then(apply).catch(error => usePomodoroStore.setState({lastError:error.message})); };
  api.onPomodoro(apply);
  const previous=usePomodoroStore.getState();
  void api.pomodoro('migrate',{settings:previous.settings,completedPomodoros:previous.completedPomodoros,totalWorkTime:previous.totalWorkTime,todayPomodoros:previous.todayPomodoros,todayWorkTime:previous.todayWorkTime,lastResetDate:previous.lastResetDate}).then(apply).catch(error=>usePomodoroStore.setState({lastError:error.message}));
  const methods: any = {};
  for (const action of ['start','pause','resume','reset','skip','setTaskId','updateSettings','confirmPause','dismissPauseConfirm']) methods[action] = (input: any) => command(action, action === 'setTaskId' || action === 'updateSettings' ? input : undefined);
  methods.tick = () => { const state=usePomodoroStore.getState(); if(state.status==='running' && state.deadline!==null) usePomodoroStore.setState({timeRemaining:Math.max(0,Math.ceil((state.deadline-Date.now())/1000))}); };
  usePomodoroStore.setState(methods);
}
