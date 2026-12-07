import './style.css';
import { playReminderSound, type ReminderAudioData } from './audio';

type ReminderInfo = { title: string; kind: 'task' | 'pomodoro'; estimatedMinutes: number | null; mode: import('../../main/reminders/sound').SoundMode; volume: number; audio: ReminderAudioData };
declare global { interface Window { reminderAPI: { current: () => Promise<ReminderInfo>; acknowledge: () => Promise<void>; dismiss: () => Promise<void>; openTask: () => Promise<void> }; } }
async function start() {
  const { title, kind, estimatedMinutes, mode, audio, volume } = await window.reminderAPI.current();
  const root = document.querySelector('#reminder')!;
  const header = document.createElement('div'); header.className = 'reminder-header';
  const label = document.createElement('span'); label.className = 'reminder-label'; label.textContent = kind === 'pomodoro' ? '●  番茄钟提醒' : '●  任务提醒';
  const clock = document.createElement('time'); clock.className = 'reminder-clock'; clock.setAttribute('aria-label', '当前时间');
  const showTime = () => { clock.textContent = new Intl.DateTimeFormat('zh-CN', { hour: '2-digit', minute: '2-digit', hour12: false }).format(new Date()); };
  showTime(); const timer = window.setInterval(showTime, 60000);
  header.append(label, clock);
  const name = document.createElement('button'); name.className = 'reminder-title'; name.type = 'button'; name.textContent = title; name.title = title; name.setAttribute('aria-label', '打开并确认任务：' + title);
  name.onclick = () => void window.reminderAPI.openTask();
  const footer = document.createElement('div'); footer.className = 'reminder-footer';
  const estimate = document.createElement('span'); estimate.className = 'reminder-estimate'; estimate.textContent = estimatedMinutes == null ? '预计耗时未设置' : `预计 ${estimatedMinutes} 分钟`;
  if (kind === 'pomodoro') estimate.textContent = `本次 ${estimatedMinutes} 分钟`;
  const done = document.createElement('button'); done.className = 'reminder-confirm'; done.type = 'button'; done.textContent = '✓  确认'; done.setAttribute('aria-label', '确认提醒'); done.onclick = () => void window.reminderAPI.acknowledge();
  footer.append(estimate, done); root.append(header, name, footer);
  root.classList.add('is-alerting');
  window.setTimeout(() => root.classList.remove('is-alerting'), 2000);
  window.addEventListener('pagehide', () => clearInterval(timer), { once: true });
  void playReminderSound(mode, audio, volume);
}
void start().catch(() => { document.querySelector('#reminder')!.textContent = '提醒暂时无法显示，请打开主窗口查看任务。'; });
