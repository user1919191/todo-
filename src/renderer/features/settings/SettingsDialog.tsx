import { AgentModelSettings } from './AgentModelSettings';
import { AgentHistorySettings } from './AgentHistorySettings';
import { FeishuWebhookSettings } from './FeishuWebhookSettings';
import DataExportSettings from './DataExportSettings';
import { MaintenanceSettings } from './MaintenanceSettings';
import { BackupSettings } from './BackupSettings';
import { ReminderSoundSettings } from './ReminderSoundSettings';
import { useEffect, useState } from 'react';
import { BellRing, DatabaseBackup, ExternalLink, Github, Info, Monitor, Moon, Palette, ShieldCheck, Sun, FileDown, History } from 'lucide-react';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { useUIStore } from './uiStore';

const REPOSITORY_URL = 'https://github.com/sanqixy-sudo/DoList';
type Page = 'agent-history' | 'agent' | 'feishu' | 'appearance' | 'sound' | 'backup' | 'export' | 'maintenance' | 'about';
const pages = [
  { id: 'appearance', name: '外观', icon: Palette },
  { id: 'sound', name: '提醒与声音', icon: BellRing },
  { id: 'agent', name: 'TodoAgent 与模型', icon: Monitor },
  { id: 'agent-history', name: '对话记录', icon: History },
  { id: 'feishu', name: '飞书群提醒', icon: BellRing },
  { id: 'backup', name: '备份与恢复', icon: DatabaseBackup },
  { id: 'export', name: '数据导出', icon: FileDown },
  { id: 'maintenance', name: '维护', icon: ShieldCheck },
  { id: 'about', name: '关于', icon: Info },
] as const;
export function SettingsDialog() {
  const { isSettingsOpen, toggleSettings, theme, setTheme } = useUIStore();
  const [page, setPage] = useState<Page>('appearance');
  const [appVersion, setAppVersion] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => { let live = true; void window.electronAPI.app.getVersion().then(version => { if (live) setAppVersion(version); }); return () => { live = false; }; }, []);
  const requestedPage=useUIStore(s=>s.requestedSettingsPage);
  useEffect(() => { if (isSettingsOpen) setPage(pages.some(p=>p.id===requestedPage)?requestedPage as Page:'appearance'); }, [isSettingsOpen,requestedPage]);
  return <Dialog open={isSettingsOpen} onOpenChange={() => { if (!busy) toggleSettings(); }}>
    <DialogContent aria-describedby={undefined} className="settings-dialog" onEscapeKeyDown={event => { if (busy) event.preventDefault(); }} onPointerDownOutside={event => { if (busy) event.preventDefault(); }}>
      <DialogHeader className="settings-header"><span className="settings-kicker">PREFERENCES · YOUR SPACE</span><DialogTitle>偏好设置</DialogTitle><p>把工作空间调整成你喜欢的样子。</p></DialogHeader>
      <div className="settings-layout">
        <nav className="settings-nav" aria-label="设置分类">{pages.map(item => <button key={item.id} type="button" className={'settings-nav-item'+(page===item.id?' is-active':'')} aria-current={page===item.id?'page':undefined} disabled={busy && page!==item.id} onClick={() => setPage(item.id)}><item.icon size={17}/><span>{item.name}</span></button>)}</nav>
        <div className="settings-pane" key={page}>
          {page === 'appearance' && <section><div className="settings-section-heading"><span className="settings-section-icon"><Palette size={20}/></span><div><h3>外观</h3><p>舒适、安静的界面，让重要任务一眼可见。</p></div></div><div className="theme-options">{([{ id:'light',name:'浅色',icon:Sun },{ id:'dark',name:'深色',icon:Moon },{ id:'system',name:'跟随系统',icon:Monitor }] as const).map(option => <button key={option.id} type="button" className={'theme-option'+(theme===option.id?' is-selected':'')} aria-pressed={theme===option.id} onClick={() => setTheme(option.id)}><span className={'theme-sample theme-sample-'+option.id}><span/><i/><i/></span><span className="theme-option-label"><option.icon size={16}/>{option.name}</span></button>)}</div><p className="settings-helper">跟随系统会在操作系统切换浅色或深色模式时自动更新。</p></section>}
          {page === 'agent' && <AgentModelSettings />}
          {page === 'agent-history' && <AgentHistorySettings />}
          {page === 'feishu' && <FeishuWebhookSettings />}
          {page === 'sound' && <ReminderSoundSettings />}
          {page === 'backup' && <><div className="settings-pane-title"><h3>备份与恢复</h3><p>为任务数据留一份安心的副本。</p></div><BackupSettings onBusy={setBusy}/></>}
          {page === 'export' && <><div className="settings-pane-title"><h3>数据导出</h3><p>把 Todo 数据保存为易于阅读的文件。</p></div><DataExportSettings /></>}
          {page === 'maintenance' && <><div className="settings-pane-title"><h3>维护</h3><p>定期清理不再需要的本地附件。</p></div><MaintenanceSettings onBusy={setBusy}/></>}
          {page === 'about' && <section><div className="settings-section-heading"><span className="settings-section-icon"><Info size={20}/></span><div><h3>关于 DoList</h3><p>为你专注当下而做的任务空间。</p></div></div><div className="settings-about-card"><span>当前版本</span><strong>{appVersion ? `v${appVersion}` : '读取中…'}</strong></div><div className="settings-about-card"><div><div className="flex items-center gap-2 font-semibold"><Github size={17}/>开源项目</div><p>查看项目仓库、版本更新和源代码。</p></div><Button variant="outline" size="sm" onClick={() => void window.electronAPI.app.openExternal(REPOSITORY_URL)}><ExternalLink size={15} className="mr-1"/>打开</Button></div></section>}
        </div>
      </div>
    </DialogContent>
  </Dialog>;
}
