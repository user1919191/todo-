import { useEffect, useState } from 'react';
import { BellRing, FileAudio2, Headphones, RotateCcw, VolumeX } from 'lucide-react';
import { playReminderSound } from '../../reminder/audio';
import type { SoundSettings } from '../../../main/reminders/sound';

const choices = [
  { mode: 'default', title: '叮叮叮', text: '默认铃声 · 约 3 秒', icon: BellRing },
  { mode: 'beep', title: '嘀嘀嘀', text: '清晰的电子提示音', icon: BellRing },
  { mode: 'doorbell', title: '叮咚', text: '舒缓的双音门铃', icon: BellRing },
  { mode: 'custom', title: '我的音乐', text: '使用本地音频文件', icon: FileAudio2 },
  { mode: 'off', title: '静音', text: '只显示提醒卡片', icon: VolumeX },
] as const;
export function ReminderSoundSettings() {
  const [settings, setSettings] = useState<SoundSettings | null>(null);
  const [volume, setVolume] = useState(0.8);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  useEffect(() => { let live = true; void window.electronAPI.features.soundSettings().then(value => { if (live) { setSettings(value); setVolume(value.volume); } }).catch(() => { if (live) setError('无法加载声音设置。'); }); return () => { live = false; }; }, []);
  const run = async (action: () => Promise<SoundSettings | null>, success: string) => {
    setBusy(true); setError(''); setMessage('');
    try { const updated = await action(); if (updated) { setSettings(updated); setVolume(updated.volume); setMessage(success); } }
    catch (cause) { setError(String((cause as Error).message ?? cause)); }
    finally { setBusy(false); }
  };
  const preview = async () => {
    if (!settings) return;
    setError(''); setMessage('');
    try { const audio = await window.electronAPI.features.soundPreview(); const result = await playReminderSound(settings.mode, audio, volume); setMessage(settings.mode === 'custom' && result !== 'custom' ? '自定义音频不可播放，已尝试默认提示音。请重新选择文件。' : result === 'off' ? '当前是静音模式。' : '正在试听提示音。'); }
    catch { setError('试听失败，请检查系统音量或重新选择文件。'); }
  };
  const saveVolume = () => { if (settings && settings.volume !== volume) void run(() => window.electronAPI.features.soundVolume(volume), '已保存提醒音量。'); };
  return <section className="sound-settings" aria-label="提醒与声音">
    <div className="settings-section-heading"><span className="settings-section-icon"><BellRing size={20} /></span><div><h3>提醒与声音</h3><p>当任务到达提醒时间，让你及时看到最重要的事。</p></div></div>
    <div className="sound-options">{choices.map(choice => <button key={choice.mode} type="button" className={'sound-option'+(settings?.mode === choice.mode ? ' is-selected' : '')} aria-pressed={settings?.mode === choice.mode} disabled={busy || !settings || (choice.mode === 'custom' && !settings.available)} onClick={() => void run(() => window.electronAPI.features.soundMode(choice.mode), '已更新提醒声音。')}><choice.icon size={19}/><strong>{choice.title}</strong><small>{choice.text}</small></button>)}</div>
    <div className="sound-volume"><label htmlFor="reminder-volume">提醒音量 <output>{Math.round(volume * 100)}%</output></label><input id="reminder-volume" type="range" min="0" max="100" step="1" value={Math.round(volume * 100)} disabled={busy || !settings} onChange={event => setVolume(Number(event.target.value) / 100)} onPointerUp={saveVolume} onKeyUp={saveVolume} onBlur={saveVolume} aria-valuetext={`${Math.round(volume * 100)}%`} /><p className="settings-helper">调整后点击“试听”，可听到当前铃声和音量。</p></div>
    <div className="sound-file"><div><strong>自定义提示音</strong><p>支持 MP3、WAV、OGG，文件大小不超过 1 MiB。</p>{settings?.name && <p className="sound-file-name" title={settings.name}>{settings.name} · {settings.bytes ? (settings.bytes/1024).toFixed(0) : 0} KiB{!settings.available ? ' · 文件不可用，请重新选择' : ''}</p>}</div><div className="sound-file-actions"><button type="button" disabled={busy} onClick={() => void run(() => window.electronAPI.features.soundPick(), '已选择自定义提示音。')}><FileAudio2 size={15}/>选择音乐</button><button type="button" disabled={busy || !settings} onClick={() => void preview()}><Headphones size={15}/>试听</button>{settings?.name && <button type="button" disabled={busy} onClick={() => void run(() => window.electronAPI.features.soundMode('default'), '已恢复默认提示音。')}><RotateCcw size={15}/>恢复默认</button>}</div></div>
    {message && <p role="status" className="sound-message">{message}</p>}{error && <p role="alert" className="inline-error">{error}</p>}
  </section>;
}
