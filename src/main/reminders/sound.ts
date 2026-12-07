import { app, BrowserWindow, dialog } from 'electron';
import fs from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { dbGet } from '../db/client';

const MAX_SOUND_BYTES = 1024 * 1024;
export type SoundMode = 'default' | 'beep' | 'doorbell' | 'custom' | 'off';
type EnabledMode = Exclude<SoundMode, 'off'>;
const enabledModes: EnabledMode[] = ['default', 'beep', 'doorbell', 'custom'];
const normalizeVolume = (value: unknown): number => typeof value === 'number' && Number.isFinite(value) ? Math.max(0, Math.min(1, value)) : 0.8;
type SoundFile = { file: string; name: string; bytes: number; mime: string };
type Preferences = { mode: SoundMode; file: SoundFile | null; volume?: number; lastEnabledMode?: EnabledMode };
export type SoundSettings = { mode: SoundMode; name: string | null; bytes: number | null; available: boolean; volume: number };
export type SoundData = { mime: string; base64: string };
const folder = () => path.join(app.getPath('userData'), 'reminder-sounds');
const preferencesPath = () => path.join(folder(), 'preferences.json');
function validFile(file: unknown): file is SoundFile {
  if (!file || typeof file !== 'object') return false;
  const item = file as SoundFile;
  return /^[a-f0-9-]{36}\.(mp3|wav|ogg)$/.test(item.file) && typeof item.name === 'string' && item.name.length <= 1024 && typeof item.mime === 'string' && Number.isSafeInteger(item.bytes) && item.bytes >= 1 && item.bytes <= MAX_SOUND_BYTES;
}
function legacyPreferences(): Preferences {
  const metadata = (key: string) => dbGet('SELECT value FROM app_metadata WHERE key=?', [key])?.value ?? null;
  let file: SoundFile | null = null;
  try { const previous = JSON.parse(metadata('reminderSoundFile') || 'null'); if (validFile(previous)) file = previous; } catch { /* Old data is optional. */ }
  const mode = metadata('reminderSound') === 'off' ? 'off' : metadata('reminderSoundChoice') === 'custom' && file ? 'custom' : 'default';
  return { mode, file, lastEnabledMode: file ? 'custom' : 'default' };
}
function readPreferences(): Preferences {
  try {
    const value = JSON.parse(fs.readFileSync(preferencesPath(), 'utf8')) as Preferences;
    if (!['default', 'beep', 'doorbell', 'custom', 'off'].includes(value.mode)) throw new Error('Invalid sound preference');
    return { mode: value.mode, file: validFile(value.file) ? value.file : null, volume: normalizeVolume(value.volume), lastEnabledMode: enabledModes.includes(value.lastEnabledMode!) ? value.lastEnabledMode : 'default' };
  } catch {
    return legacyPreferences();
  }
}
function writePreferences(value: Preferences): void {
  fs.mkdirSync(folder(), { recursive: true });
  const temporary = path.join(folder(), randomUUID() + '.tmp');
  try { fs.writeFileSync(temporary, JSON.stringify(value), { flag: 'wx' }); fs.renameSync(temporary, preferencesPath()); }
  finally { try { fs.unlinkSync(temporary); } catch { /* Already renamed. */ } }
}
function usable(file: SoundFile | null): file is SoundFile {
  if (!file) return false;
  try { const stat = fs.statSync(path.join(folder(), file.file)); return stat.isFile() && stat.size === file.bytes; }
  catch { return false; }
}
export function getReminderSoundSettings(): SoundSettings {
  const preference = readPreferences();
  return { mode: preference.mode, name: preference.file?.name ?? null, bytes: preference.file?.bytes ?? null, available: usable(preference.file), volume: normalizeVolume(preference.volume) };
}
export function setReminderSoundMode(mode: SoundMode): SoundSettings {
  if (!['default', 'beep', 'doorbell', 'custom', 'off'].includes(mode)) throw new Error('提示音模式无效');
  const previous = readPreferences();
  if (mode === 'custom' && !usable(previous.file)) throw new Error('自定义提示音文件不可用，请重新选择');
  writePreferences({ ...previous, mode, lastEnabledMode: mode === 'off' ? previous.mode === 'off' ? previous.lastEnabledMode : previous.mode : mode });
  return getReminderSoundSettings();
}
export function setReminderSoundVolume(volume: number): SoundSettings {
  if (typeof volume !== 'number' || !Number.isFinite(volume) || volume < 0 || volume > 1) throw new Error('音量须在 0 至 100% 之间');
  writePreferences({ ...readPreferences(), volume });
  return getReminderSoundSettings();
}
export function setLegacyReminderSound(enabled: boolean): void {
  if (!enabled) { setReminderSoundMode('off'); return; }
  const preference = readPreferences();
  const mode = preference.lastEnabledMode ?? 'default';
  setReminderSoundMode(mode === 'custom' && !usable(preference.file) ? 'default' : mode);
}
function inspect(bytes: Buffer, ext: string): string {
  if (!bytes.length || bytes.length > MAX_SOUND_BYTES) throw new Error('提示音文件必须为 1 字节至 1 MiB');
  if (ext === '.wav' && bytes.length >= 12 && bytes.toString('ascii', 0, 4) === 'RIFF' && bytes.toString('ascii', 8, 12) === 'WAVE') return 'audio/wav';
  if (ext === '.ogg' && bytes.length >= 4 && bytes.toString('ascii', 0, 4) === 'OggS') return 'audio/ogg';
  if (ext === '.mp3' && (bytes.toString('ascii', 0, 3) === 'ID3' || (bytes.length > 1 && bytes[0] === 0xff && (bytes[1] & 0xe0) === 0xe0))) return 'audio/mpeg';
  throw new Error('音频格式无效，请选择有效的 MP3、WAV 或 OGG 文件');
}
export async function pickReminderSound(window: BrowserWindow | null): Promise<SoundSettings | null> {
  const options: Electron.OpenDialogOptions = { properties: ['openFile'], filters: [{ name: '提示音（最多 1 MiB）', extensions: ['mp3','wav','ogg'] }] };
  const selected = window ? await dialog.showOpenDialog(window, options) : await dialog.showOpenDialog(options);
  if (selected.canceled || !selected.filePaths[0]) return null;
  const source = selected.filePaths[0];
  const ext = path.extname(source).toLowerCase();
  if (!['.mp3', '.wav', '.ogg'].includes(ext)) throw new Error('请选择 MP3、WAV 或 OGG 音频');
  const stat = fs.statSync(source);
  if (!stat.isFile() || stat.size < 1 || stat.size > MAX_SOUND_BYTES) throw new Error('提示音文件须为不超过 1 MiB 的普通文件');
  const bytes = fs.readFileSync(source);
  const mime = inspect(bytes, ext);
  const directory = folder(); fs.mkdirSync(directory, { recursive: true });
  const name = randomUUID() + ext;
  const target = path.join(directory, name);
  const temporary = target + '.tmp';
  const previous = readPreferences();
  try {
    fs.writeFileSync(temporary, bytes, { flag: 'wx' });
    fs.renameSync(temporary, target);
    writePreferences({ ...previous, mode: 'custom', file: { file: name, name: path.basename(source), bytes: bytes.length, mime }, lastEnabledMode: 'custom' });
  } catch (error) {
    try { fs.unlinkSync(temporary); } catch { /* Not created. */ }
    try { fs.unlinkSync(target); } catch { /* Not created. */ }
    throw error;
  }
  if (previous.file) { try { fs.unlinkSync(path.join(directory, previous.file.file)); } catch { /* Old preference file can be cleaned later. */ } }
  return getReminderSoundSettings();
}
export function getReminderSoundData(): SoundData | null {
  const preference = readPreferences();
  const file = preference.file;
  if (preference.mode !== 'custom' || !usable(file)) return null;
  try {
    const bytes = fs.readFileSync(path.join(folder(), file.file));
    if (inspect(bytes, path.extname(file.file)) !== file.mime || bytes.length !== file.bytes) return null;
    return { mime: file.mime, base64: bytes.toString('base64') };
  } catch { return null; }
}
