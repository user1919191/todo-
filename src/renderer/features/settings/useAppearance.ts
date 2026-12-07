import { useLayoutEffect } from 'react';
import { applyAppearance, useAppearanceStore } from './appearanceStore';

export function useAppearance(theme: 'system' | 'light' | 'dark') {
  const appearance = useAppearanceStore(state => state.appearance);
  useLayoutEffect(() => {
    const media = matchMedia('(prefers-color-scheme: dark)');
    const apply = () => applyAppearance(document.documentElement, appearance, theme === 'dark' || theme === 'system' && media.matches);
    apply(); media.addEventListener('change', apply);
    return () => media.removeEventListener('change', apply);
  }, [theme, appearance]);
}
