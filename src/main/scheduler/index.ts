import { powerMonitor } from 'electron';
import { checkPopupReminders,stopPopupReminders } from '../reminders/popup';

let schedulerInterval: NodeJS.Timeout | null = null;

export function startScheduler(): void {
  schedulerInterval = setInterval(checkReminders, 30000);
  checkReminders();
  powerMonitor.on('resume', checkReminders);
}

export function stopScheduler(): void {
  powerMonitor.removeListener('resume', checkReminders);
  stopPopupReminders();
  if (schedulerInterval) {
    clearInterval(schedulerInterval);
    schedulerInterval = null;
  }
}

function checkReminders(): void { try { checkPopupReminders(); } catch(error) { console.error('Error checking reminders:',error); } }
