export type ReminderAudioData = { mime: string; base64: string } | null;

function playDefault(): void {
  const context = new AudioContext();
  const oscillator = context.createOscillator();
  const gain = context.createGain();
  oscillator.type = 'sine';
  oscillator.frequency.setValueAtTime(740, context.currentTime);
  oscillator.frequency.exponentialRampToValueAtTime(990, context.currentTime + 0.18);
  gain.gain.setValueAtTime(0.065, context.currentTime);
  gain.gain.exponentialRampToValueAtTime(0.001, context.currentTime + 0.4);
  oscillator.connect(gain); gain.connect(context.destination);
  oscillator.start(); oscillator.stop(context.currentTime + 0.4);
  oscillator.onended = () => void context.close();
}

export async function playReminderSound(mode: 'default' | 'custom' | 'off', audio: ReminderAudioData): Promise<'custom' | 'default' | 'off'> {
  if (mode === 'off') return 'off';
  if (mode === 'custom' && audio) {
    try {
      const player = new Audio(`data:${audio.mime};base64,${audio.base64}`);
      player.volume = 0.8;
      await player.play();
      return 'custom';
    } catch { /* Damaged audio or OS restriction: fall back to default sound. */ }
  }
  try { playDefault(); } catch { /* The visual reminder still works. */ }
  return 'default';
}