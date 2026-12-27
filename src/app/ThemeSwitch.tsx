import { setTheme, themes } from './theme';
import { useSettings } from './useSettings';

export function ThemeSwitch() {
  const { theme } = useSettings();
  return (
    <div className="theme-switch" role="group" aria-label="Theme">
      {themes.map((t) => (
        <button key={t.value} type="button" aria-pressed={theme === t.value} onClick={() => setTheme(t.value)}>{t.label}</button>
      ))}
    </div>
  );
}
