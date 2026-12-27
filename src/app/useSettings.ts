import { useEffect, useState } from 'react';
import { getSettings, subscribe } from '../data';

/** Current settings, kept fresh when this or another tab changes them. */
export function useSettings() {
  const [settings, setSettings] = useState(getSettings);
  useEffect(() => subscribe(() => setSettings(getSettings())), []);
  return settings;
}
