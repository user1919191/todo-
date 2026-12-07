import { create } from 'zustand';
import { persist } from 'zustand/middleware';

export const paletteOptions = [
  { id: 'default', name: '默认', hue: 228, saturation: 77, lightness: 48, preview: 'linear-gradient(135deg,#efb333,#00ad95,#4379ee,#ae68de)' },
  { id: 'anthropic', name: 'Anthropic', hue: 19, saturation: 48, lightness: 39, preview: 'linear-gradient(135deg,#f3dfd2,#cc785c)' },
  { id: 'minimal', name: '超大字体简易', hue: 0, saturation: 0, lightness: 24, preview: 'linear-gradient(135deg,#171717,#e8e8e8)' },
  { id: 'night', name: '暗夜', hue: 160, saturation: 23, lightness: 33, preview: 'linear-gradient(135deg,#507864,#8d6982)' },
  { id: 'rose', name: '玫瑰花园', hue: 337, saturation: 82, lightness: 41, preview: 'linear-gradient(135deg,#d90c60,#ffa0ba)' },
  { id: 'lake', name: '湖光', hue: 170, saturation: 85, lightness: 27, preview: 'linear-gradient(135deg,#00c7a2,#078b91)' },
  { id: 'sunset', name: '日落霞光', hue: 9, saturation: 70, lightness: 40, preview: 'linear-gradient(135deg,#df343e,#ff9b74)' },
  { id: 'forest', name: '森林低语', hue: 182, saturation: 51, lightness: 29, preview: 'linear-gradient(135deg,#00877f,#56718d)' },
  { id: 'ocean', name: '海风', hue: 225, saturation: 79, lightness: 48, preview: 'linear-gradient(135deg,#3264ee,#6655ed)' },
  { id: 'lavender', name: '薰衣草梦', hue: 269, saturation: 44, lightness: 41, preview: 'linear-gradient(135deg,#9b5ce0,#99cfc5)' },
] as const;

export interface Appearance {
  palette: typeof paletteOptions[number]['id'];
  font: 'auto' | 'sans' | 'serif';
  radius: 'auto' | '0' | '0.3' | '0.5' | '0.75' | '1.0';
  density: 'compact' | 'default' | 'comfortable' | 'large';
  sidebar: 'embedded' | 'floating' | 'tinted';
  layout: 'standard' | 'wide';
}
export const defaultAppearance: Appearance = { palette: 'default', font: 'auto', radius: 'auto', density: 'default', sidebar: 'embedded', layout: 'standard' };
export const densityRowHeights = { compact: 50, default: 62, comfortable: 74, large: 86 };
const choices: { [K in keyof Appearance]: readonly Appearance[K][] } = {
  palette: paletteOptions.map(option => option.id), font: ['auto', 'sans', 'serif'], radius: ['auto', '0', '0.3', '0.5', '0.75', '1.0'],
  density: ['compact', 'default', 'comfortable', 'large'], sidebar: ['embedded', 'floating', 'tinted'], layout: ['standard', 'wide'],
};
export function normalizeAppearance(value: unknown): Appearance {
  const result = { ...defaultAppearance };
  if (!value || typeof value !== 'object') return result;
  for (const key of Object.keys(choices) as (keyof Appearance)[]) {
    const option = (value as Record<string, unknown>)[key];
    if ((choices[key] as readonly unknown[]).includes(option)) Object.assign(result, { [key]: option });
  }
  return result;
}
export const useAppearanceStore = create<{ appearance: Appearance; update: (patch: Partial<Appearance>) => void; reset: () => void }>()(persist(
  set => ({ appearance: { ...defaultAppearance },
    update: patch => set(state => ({ appearance: normalizeAppearance({ ...state.appearance, ...patch }) })),
    reset: () => set({ appearance: { ...defaultAppearance } }),
  }),
  { name: 'dolist-appearance-storage', partialize: state => ({ appearance: state.appearance }),
    merge: (saved, current) => ({ ...current, appearance: normalizeAppearance((saved as { appearance?: unknown } | undefined)?.appearance) }),
  },
));

const colorTokens = ['primary', 'primary-foreground', 'accent', 'accent-foreground', 'ring', 'background', 'foreground', 'card', 'card-foreground', 'popover', 'popover-foreground', 'sidebar', 'muted', 'muted-foreground', 'border', 'input', 'secondary', 'secondary-foreground'];
export function applyAppearance(root: HTMLElement, appearance: Appearance, dark: boolean) {
  colorTokens.forEach(token => root.style.removeProperty('--' + token));
  const palette = paletteOptions.find(option => option.id === appearance.palette)!;
  const set = (key: string, value: string) => root.style.setProperty('--' + key, value);
  if (palette.id !== 'default') {
    const { hue: h, saturation: s, lightness: l } = palette;
    set('primary', `${h} ${dark ? Math.min(s, 65) : s}% ${dark ? 76 : l}%`);
    set('primary-foreground', dark ? `${h} 20% 10%` : '0 0% 100%');
    set('accent', `${h} ${Math.min(s, 40)}% ${dark ? 23 : 95}%`);
    set('accent-foreground', `${h} ${Math.min(s, 65)}% ${dark ? 86 : Math.min(l, 32)}%`);
    set('ring', `${h} ${s}% ${dark ? 76 : l}%`);
    set('sidebar', `${h} ${Math.min(s, 18)}% ${dark ? 12 : 96}%`);
    if (palette.id === 'anthropic' || palette.id === 'night' || palette.id === 'minimal') {
      set('background', `${h} ${Math.min(s, 15)}% ${dark ? 10 : 98}%`);
      set('card', `${h} ${Math.min(s, 10)}% ${dark ? 14 : 100}%`);
      set('popover', `${h} ${Math.min(s, 10)}% ${dark ? 16 : 100}%`);
      set('muted', `${h} ${Math.min(s, 12)}% ${dark ? 18 : 94}%`);
    }
  }
  root.dataset.appearanceFont = appearance.font;
  root.dataset.appearanceRadius = appearance.radius;
  root.dataset.appearanceDensity = appearance.density;
  root.dataset.appearanceSidebar = appearance.sidebar;
  root.dataset.appearanceLayout = appearance.layout;
  set('appearance-row-height', densityRowHeights[appearance.density] + 'px');
  if (appearance.radius === 'auto') { root.style.removeProperty('--radius'); root.style.removeProperty('--appearance-radius'); }
  else { set('radius', appearance.radius + 'rem'); set('appearance-radius', appearance.radius + 'rem'); }
}
