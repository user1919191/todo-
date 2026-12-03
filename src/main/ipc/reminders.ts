import { safeIpc as ipcMain } from './validated-ipc';
import { schedulePomodoro } from '../scheduler';

import { reminderRepo } from '../db/repositories';
import { IPC_CHANNELS } from '../../../types/ipc';
import type { CreateReminderDto } from '../../../types/models';

export function registerReminderHandlers(): void {
  ipcMain.handle('reminders:pomodoro', (_, job, cancelId) => schedulePomodoro(job, cancelId));
  ipcMain.handle(IPC_CHANNELS.REMINDERS_CREATE, (_, data: CreateReminderDto) => {
    return reminderRepo.create(data);
  });

  ipcMain.handle(IPC_CHANNELS.REMINDERS_DELETE, (_, id: string) => {
    reminderRepo.delete(id);
  });
}
