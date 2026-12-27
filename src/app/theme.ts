import { getSettings, saveSettings, type Settings } from '../data';

export const themes: { value: Settings['theme']; label: string; note: string }[] = [
  { value: 'paper', label: 'Paper', note: 'Warm and light, for daytime' },
  { value: 'night', label: 'Night Desk', note: 'Dark and low-glare, for evenings' },
];

export function applyTheme() {
  document.documentElement.dataset.theme = getSettings().theme;
}

export function setTheme(theme: Settings['theme']) {
  saveSettings({ theme });
  applyTheme();
}
