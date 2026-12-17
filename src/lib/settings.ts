/** Ajustes de usuario. Son datos pequeños, por eso se guardan en localStorage (los guiones van a IndexedDB). */

export type ThemeMode = 'dark' | 'light';
export type TextAlign = 'left' | 'center' | 'right';
export type FontKey = 'sans' | 'serif' | 'mono' | 'arial' | 'verdana';
export type OverlayPosition = 'full' | 'top' | 'bottom';
export type PreviewMode = 'full' | 'pip';
export type Facing = 'user' | 'environment';
export type HeightPref = 1080 | 720;
export type FpsPref = 60 | 30;
export type FormatPref = 'auto' | 'webm' | 'mp4';

export const FONTS: Record<FontKey, { label: string; stack: string }> = {
  sans: { label: 'Sans moderna', stack: 'system-ui, -apple-system, "Segoe UI", Roboto, sans-serif' },
  serif: { label: 'Serif clásica', stack: 'Georgia, "Times New Roman", serif' },
  mono: { label: 'Monoespaciada', stack: 'ui-monospace, Menlo, Consolas, monospace' },
  arial: { label: 'Arial', stack: 'Arial, Helvetica, sans-serif' },
  verdana: { label: 'Verdana', stack: 'Verdana, Geneva, sans-serif' },
};

export interface PrompterStyle {
  font: FontKey;
  fontSize: number;
  fontWeight: number;
  lineHeight: number;
  width: number;
  align: TextAlign;
  textColor: string;
  bgColor: string;
  paragraphGap: number;
  margin: number;
  readPosition: number;
}

export interface StudioPrefs {
  deviceId: string;
  audioDeviceId: string;
  facing: Facing;
  height: HeightPref;
  fps: FpsPref;
  format: FormatPref;
  bitrateMbps: number;
  countdown: boolean;
  autoScroll: boolean;
  startDelay: number;
}

export interface AppSettings {
  theme: ThemeMode;
  prompter: PrompterStyle;
  speed: number;
  mirror: boolean;
  controlsOpacity: number;
  overlayPosition: OverlayPosition;
  overlayOpacity: number;
  previewMode: PreviewMode;
  showPreview: boolean;
  studio: StudioPrefs;
}

export const DEFAULT_PROMPTER: PrompterStyle = {
  font: 'sans',
  fontSize: 56,
  fontWeight: 500,
  lineHeight: 1.5,
  width: 80,
  align: 'center',
  textColor: '#ffffff',
  bgColor: '#000000',
  paragraphGap: 24,
  margin: 24,
  readPosition: 0.35,
};

export const PROMPTER_PRESETS: { id: string; label: string; style: PrompterStyle }[] = [
  { id: 'comfortable', label: 'Lectura cómoda', style: DEFAULT_PROMPTER },
  {
    id: 'large',
    label: 'Texto grande',
    style: { ...DEFAULT_PROMPTER, fontSize: 84, lineHeight: 1.4, width: 92, paragraphGap: 36 },
  },
  {
    id: 'compact',
    label: 'Compacto',
    style: { ...DEFAULT_PROMPTER, fontSize: 36, lineHeight: 1.6, width: 60, paragraphGap: 16 },
  },
  {
    id: 'contrast',
    label: 'Alto contraste',
    style: { ...DEFAULT_PROMPTER, fontSize: 64, fontWeight: 700, textColor: '#ffe600', bgColor: '#000000' },
  },
];

export const DEFAULT_SETTINGS: AppSettings = {
  theme: 'dark',
  prompter: DEFAULT_PROMPTER,
  speed: 40,
  mirror: false,
  controlsOpacity: 0.9,
  overlayPosition: 'full',
  overlayOpacity: 0.55,
  previewMode: 'full',
  showPreview: true,
  studio: {
    deviceId: '',
    audioDeviceId: '',
    facing: 'user',
    height: 1080,
    fps: 60,
    format: 'auto',
    bitrateMbps: 0,
    countdown: true,
    autoScroll: true,
    startDelay: 0,
  },
};

const STORAGE_KEY = 'heco-teleprompter:settings';

export function loadSettings(): AppSettings {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return DEFAULT_SETTINGS;
    const parsed = JSON.parse(raw) as Partial<AppSettings>;
    return {
      ...DEFAULT_SETTINGS,
      ...parsed,
      prompter: { ...DEFAULT_PROMPTER, ...parsed.prompter },
      studio: { ...DEFAULT_SETTINGS.studio, ...parsed.studio },
    };
  } catch {
    return DEFAULT_SETTINGS;
  }
}

export function saveSettings(settings: AppSettings): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(settings));
  } catch {
    /* almacenamiento lleno o bloqueado: los ajustes siguen vigentes en la sesión */
  }
}
