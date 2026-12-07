import type { SoundMode } from '../../main/reminders/sound';
export type ReminderAudioData = { mime: string; base64: string } | null;
let stopPlayback: (() => void) | undefined;

async function playDefault(mode: SoundMode, volume: number): Promise<void> {
  const context = new AudioContext();
  stopPlayback = () => { if (context.state !== 'closed') void context.close(); };
  await context.resume();
  const start = context.currentTime;
  const notes = mode === 'doorbell'
    ? [{ time: 0, frequency: 880, duration: 1.3 }, { time: 1.3, frequency: 660, duration: 1.7 }]
    : [0, 1, 2].map(time => ({ time, frequency: mode === 'beep' ? 1046 : 1318, duration: mode === 'beep' ? 0.28 : 1 }));
  for (const note of notes) {
  for (const [index, ratio] of (mode === 'beep' ? [1] : [1, 2.76, 4.07]).entries()) {
  const oscillator = context.createOscillator();
  const gain = context.createGain();
  oscillator.type = 'sine';
  const at = start + note.time;
  oscillator.frequency.value = note.frequency * ratio;
  gain.gain.setValueAtTime(0, at);
  gain.gain.linearRampToValueAtTime(volume * 0.22 / (index + 1), at + 0.008);
  gain.gain.exponentialRampToValueAtTime(0.0001, at + note.duration);
  oscillator.connect(gain); gain.connect(context.destination);
  oscillator.start(at); oscillator.stop(at + note.duration);
  }
  }
  window.setTimeout(() => { if (context.state !== 'closed') void context.close(); }, 3100);
}

export async function playReminderSound(mode: SoundMode, audio: ReminderAudioData, volume = 0.8): Promise<SoundMode> {
  stopPlayback?.(); stopPlayback = undefined;
  volume = Number.isFinite(volume) ? Math.max(0, Math.min(1, volume)) : 0.8;
  if (mode === 'off') return 'off';
  if (mode === 'custom' && audio) {
    try {
      const player = new Audio(`data:${audio.mime};base64,${audio.base64}`);
      stopPlayback = () => { player.pause(); player.src = ''; };
      player.volume = volume;
      await player.play();
      return 'custom';
    } catch { /* Damaged audio or OS restriction: fall back to default sound. */ }
  }
  const builtin = mode === 'custom' ? 'default' : mode;
  try { await playDefault(builtin, volume); } catch { /* The visual reminder still works. */ }
  return builtin;
}
