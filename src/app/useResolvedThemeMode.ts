import { useEffect, useState } from 'react';
import { useUiStore } from '../stores/ui';

/** 跟随系统主题时监听 prefers-color-scheme 变化 */
export function useResolvedThemeMode(): 'light' | 'dark' {
  const mode = useUiStore((s) => s.themeMode);
  const [systemDark, setSystemDark] = useState(() => window.matchMedia?.('(prefers-color-scheme: dark)').matches ?? false);
  useEffect(() => {
    const media = window.matchMedia?.('(prefers-color-scheme: dark)');
    if (!media) return undefined;
    const onChange = (event: MediaQueryListEvent) => setSystemDark(event.matches);
    media.addEventListener('change', onChange);
    return () => media.removeEventListener('change', onChange);
  }, []);
  return mode === 'system' ? (systemDark ? 'dark' : 'light') : mode;
}
