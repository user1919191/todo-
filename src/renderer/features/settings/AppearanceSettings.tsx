import { Check, Monitor, Moon, RotateCcw, Sun } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { paletteOptions, useAppearanceStore, type Appearance } from './appearanceStore';
import { useUIStore } from './uiStore';
import './appearance.css';

function Option({ selected, label, children, onClick, className = '' }: {
  selected: boolean; label: string; children: ReactNode; onClick: () => void; className?: string;
}) {
  return <button type="button" className={'appearance-option ' + className + (selected ? ' is-selected' : '')} aria-label={label} aria-pressed={selected} onClick={onClick}>
    <span className="appearance-option-preview">{children}</span><span className="appearance-option-label">{label}</span>
    {selected && <span className="appearance-selected" aria-hidden="true"><Check size={11} strokeWidth={3} /></span>}
  </button>;
}
function Section({ title, reset, children }: { title: string; reset?: () => void; children: ReactNode }) {
  return <fieldset className="appearance-section"><legend>{title}{reset && <button type="button" className="appearance-section-reset" aria-label={'重置' + title} title={'重置' + title} onClick={reset}><RotateCcw size={13} /></button>}</legend>{children}</fieldset>;
}

export function AppearanceSettings() {
  const appearance = useAppearanceStore(state => state.appearance);
  const update = useAppearanceStore(state => state.update);
  const theme = useUIStore(state => state.theme);
  const setTheme = useUIStore(state => state.setTheme);
  const [notice, setNotice] = useState('');
  const choose = (patch: Partial<Appearance>) => { update(patch); setNotice('外观已保存'); };
  return <section className="appearance-settings" aria-label="外观设置">
    <div className="appearance-heading"><h3>外观</h3><p>调整外观和布局以适应您的偏好，即时生效并自动保存。</p></div>
    <Section title="主题"><div className="appearance-grid is-three">
      {([{ id: 'system', name: '跟随系统', icon: Monitor }, { id: 'light', name: '浅色', icon: Sun }, { id: 'dark', name: '深色', icon: Moon }] as const).map(option =>
        <Option key={option.id} selected={theme === option.id} label={option.name} className="theme-option" onClick={() => { setTheme(option.id); setNotice('外观已保存'); }}>
          <span className={'appearance-window theme-preview-' + option.id} aria-hidden="true"><span className="appearance-mini-sidebar"><i /><i /><i /></span><span className="appearance-mini-main"><i /><i /><i /></span><option.icon size={13} /></span>
        </Option>)}
    </div></Section>
    <Section title="颜色预设" reset={() => choose({ palette: 'default' })}><div className="appearance-grid is-palettes">
      {paletteOptions.map(option => <Option key={option.id} selected={appearance.palette === option.id} label={option.name} onClick={() => choose(option.id === 'minimal' ? { palette: option.id, density: 'large', font: 'sans' } : { palette: option.id })}>
        <span className="appearance-palette" style={{ background: option.preview }} aria-hidden="true" />
      </Option>)}
    </div></Section>
    <Section title="字体"><div className="appearance-grid is-three">
      {([{ id: 'auto', name: 'Auto' }, { id: 'sans', name: 'Sans' }, { id: 'serif', name: 'Serif' }] as const).map(option =>
        <Option key={option.id} selected={appearance.font === option.id} label={option.name} onClick={() => choose({ font: option.id })}><span className={'appearance-font font-' + option.id} aria-hidden="true">Aa <small>文字</small></span></Option>)}
    </div></Section>
    <Section title="圆角"><div className="appearance-grid is-radius">
      {(['auto', '0', '0.3', '0.5', '0.75', '1.0'] as const).map(radius => <Option key={radius} selected={appearance.radius === radius} label={radius === 'auto' ? 'Auto' : radius} onClick={() => choose({ radius })}>
        <span className="appearance-corner" style={{ borderTopLeftRadius: radius === 'auto' ? 12 : Number(radius) * 16 }} aria-hidden="true" />
      </Option>)}
    </div></Section>
    <Section title="密度"><div className="appearance-grid is-four">
      {([{ id: 'compact', name: '紧凑', gap: 3, count: 4 }, { id: 'default', name: '默认', gap: 5, count: 3 }, { id: 'comfortable', name: '宽松', gap: 9, count: 2 }, { id: 'large', name: '超大', gap: 12, count: 1 }] as const).map(option =>
        <Option key={option.id} selected={appearance.density === option.id} label={option.name} onClick={() => choose({ density: option.id })}>
          <span className="appearance-density" style={{ gap: option.gap }} aria-hidden="true">{Array.from({ length: option.count }, (_, index) => <i key={index} />)}</span>
        </Option>)}
    </div></Section>
    <Section title="侧边栏" reset={() => choose({ sidebar: 'embedded' })}><div className="appearance-grid is-three">
      {([{ id: 'embedded', name: '内嵌' }, { id: 'floating', name: '浮动' }, { id: 'tinted', name: '侧边栏' }] as const).map(option =>
        <Option key={option.id} selected={appearance.sidebar === option.id} label={option.name} onClick={() => choose({ sidebar: option.id })}>
          <span className={'appearance-window sidebar-preview-' + option.id} aria-hidden="true"><span className="appearance-mini-sidebar"><i /><i /><i /></span><span className="appearance-mini-main"><i /><i /><i /></span></span>
        </Option>)}
    </div><p className="appearance-help">「侧边栏」样式使用当前配色强调导航区域。</p></Section>
    <Section title="布局"><div className="appearance-grid is-two">
      {([{ id: 'standard', name: '标准' }, { id: 'wide', name: '宽屏' }] as const).map(option =>
        <Option key={option.id} selected={appearance.layout === option.id} label={option.name} onClick={() => choose({ layout: option.id })}>
          <span className={'appearance-layout layout-' + option.id} aria-hidden="true"><i /><i /><i /></span>
        </Option>)}
    </div></Section>
    <footer className="appearance-footer"><span role="status">{notice || '设置仅保存在本机'}</span><button type="button" onClick={() => { useAppearanceStore.getState().reset(); setTheme('system'); setNotice('已恢复默认外观'); }}><RotateCcw size={13} aria-hidden="true" />重置</button></footer>
  </section>;
}
