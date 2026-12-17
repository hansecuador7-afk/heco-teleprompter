import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { loadSettings, saveSettings, type AppSettings, type PrompterStyle, type StudioPrefs } from '../lib/settings';

interface SettingsApi {
  settings: AppSettings;
  update: (patch: Partial<AppSettings>) => void;
  setPrompter: (patch: Partial<PrompterStyle>) => void;
  setStudio: (patch: Partial<StudioPrefs>) => void;
}

const SettingsContext = createContext<SettingsApi | null>(null);

export function SettingsProvider({ children }: { children: ReactNode }) {
  const [settings, setSettings] = useState<AppSettings>(loadSettings);

  useEffect(() => {
    saveSettings(settings);
    document.documentElement.dataset.theme = settings.theme;
    document.querySelector('meta[name="theme-color"]')?.setAttribute('content', settings.theme === 'dark' ? '#0b0d10' : '#f4f5f7');
  }, [settings]);

  const update = useCallback((patch: Partial<AppSettings>) => setSettings((s) => ({ ...s, ...patch })), []);
  const setPrompter = useCallback(
    (patch: Partial<PrompterStyle>) => setSettings((s) => ({ ...s, prompter: { ...s.prompter, ...patch } })),
    [],
  );
  const setStudio = useCallback(
    (patch: Partial<StudioPrefs>) => setSettings((s) => ({ ...s, studio: { ...s.studio, ...patch } })),
    [],
  );

  const api = useMemo(() => ({ settings, update, setPrompter, setStudio }), [settings, update, setPrompter, setStudio]);
  return <SettingsContext.Provider value={api}>{children}</SettingsContext.Provider>;
}

export function useSettings(): SettingsApi {
  const ctx = useContext(SettingsContext);
  if (!ctx) throw new Error('useSettings debe usarse dentro de SettingsProvider');
  return ctx;
}
