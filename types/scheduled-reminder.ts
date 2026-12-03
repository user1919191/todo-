export interface PomodoroReminder {
  id: string;
  dueAt: number;
  taskId: string | null;
  phase: 'work' | 'shortBreak' | 'longBreak';
  durationMinutes: number;
}

export interface ScheduledReminder {
  id: string;
  dueAt: number;
  kind: 'task' | 'pomodoro';
  taskId: string | null;
  title?: string;
  estimatedMinutes?: number | null;
}
