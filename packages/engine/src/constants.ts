export const APP_NAME = 'Generals';

export const PRESET_EMOTES = [
  { id: 'gl', text: 'Good luck!' },
  { id: 'nice', text: 'Nice move!' },
  { id: 'wp', text: 'Well played!' },
  { id: 'gg', text: 'Good game!' },
  { id: 'ty', text: 'Thanks!' },
] as const;

export type EmoteId = (typeof PRESET_EMOTES)[number]['id'];

const EMOTE_SET = new Set<string>(PRESET_EMOTES.map((e) => e.id));

export const EMOTE_TEXT: Record<EmoteId, string> = Object.fromEntries(
  PRESET_EMOTES.map((e) => [e.id, e.text]),
) as Record<EmoteId, string>;

export function isEmoteId(value: unknown): value is EmoteId {
  return typeof value === 'string' && EMOTE_SET.has(value);
}

export const FLAG_OPTIONS = [
  { id: 'ph', name: 'Philippines' },
  { id: 'ca', name: 'Canada' },
  { id: 'us', name: 'United States' },
  { id: 'jp', name: 'Japan' },
  { id: 'kr', name: 'South Korea' },
  { id: 'gb', name: 'United Kingdom' },
  { id: 'au', name: 'Australia' },
  { id: 'fr', name: 'France' },
  { id: 'de', name: 'Germany' },
  { id: 'br', name: 'Brazil' },
  { id: 'mx', name: 'Mexico' },
  { id: 'crest', name: 'Generals Crest' },
] as const;

export type FlagId = (typeof FLAG_OPTIONS)[number]['id'];

export const DEFAULT_FLAGS: [FlagId, FlagId] = ['ph', 'ca'];

const FLAG_SET = new Set<string>(FLAG_OPTIONS.map((f) => f.id));

export const FLAG_NAMES: Record<FlagId, string> = Object.fromEntries(
  FLAG_OPTIONS.map((f) => [f.id, f.name]),
) as Record<FlagId, string>;

export function isFlagId(value: unknown): value is FlagId {
  return typeof value === 'string' && FLAG_SET.has(value);
}

export const COLOR_OPTIONS = [
  { id: 'cobalt', name: 'Navy Blue', hex: '#2a5bd7', dim: '#1f45ab' },
  { id: 'crimson', name: 'Crimson Red', hex: '#c9461d', dim: '#9e3514' },
  { id: 'olive', name: 'Army Olive', hex: '#5a6322', dim: '#444b18' },
  { id: 'charcoal', name: 'Stealth Black', hex: '#273038', dim: '#171d22' },
  { id: 'purple', name: 'Royal Purple', hex: '#6d38b8', dim: '#532891' },
  { id: 'teal', name: 'Marine Teal', hex: '#0f766e', dim: '#0b5751' },
  { id: 'bronze', name: 'Desert Bronze', hex: '#9a5b13', dim: '#78450b' },
  { id: 'magenta', name: 'Vanguard Rose', hex: '#b52b65', dim: '#8c1f4d' },
] as const;

export type ColorId = (typeof COLOR_OPTIONS)[number]['id'];
export type ColorOption = (typeof COLOR_OPTIONS)[number];

export const DEFAULT_COLORS: [ColorId, ColorId] = ['cobalt', 'crimson'];

const COLOR_SET = new Set<string>(COLOR_OPTIONS.map((c) => c.id));

export const COLOR_INFO: Record<ColorId, ColorOption> = Object.fromEntries(
  COLOR_OPTIONS.map((c) => [c.id, c]),
) as Record<ColorId, ColorOption>;

export function isColorId(value: unknown): value is ColorId {
  return typeof value === 'string' && COLOR_SET.has(value);
}

export function pickDistinctColor(preferred: ColorId, taken: ColorId): ColorId {
  if (preferred !== taken) return preferred;
  return COLOR_OPTIONS.find((c) => c.id !== taken)?.id ?? DEFAULT_COLORS[1];
}

export const TURN_TIMER_OPTIONS = [30, 60, 90, 0] as const;
export type TurnTimerOption = (typeof TURN_TIMER_OPTIONS)[number];
export const DEFAULT_TURN_SECONDS: TurnTimerOption = 60;

export const REJOIN_WINDOW_MS = 120_000;
export const EMOTE_COOLDOWN_MS = 3_000;
