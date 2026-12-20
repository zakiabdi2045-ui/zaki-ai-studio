import { RelightPresetId } from '../types/studio';

export type RelightCategory = 'Facial' | 'Ambient' | 'Creative';

export interface RelightPreset {
  id: RelightPresetId;
  label: string;
  category: RelightCategory;
  swatchGradient: string;
  overlayGradient: string;
  blendMode: 'screen' | 'soft-light' | 'overlay' | 'color-dodge';
  baseOpacity: number;
}

export const RELIGHT_PRESETS: RelightPreset[] = [
  {
    id: 'none',
    label: 'None',
    category: 'Facial',
    swatchGradient: 'linear-gradient(135deg, #27272a, #18181b)',
    overlayGradient: 'none',
    blendMode: 'screen',
    baseOpacity: 0,
  },
  {
    id: 'neon_bicolor',
    label: 'Neon Bicolor',
    category: 'Ambient',
    swatchGradient: 'linear-gradient(135deg, #38bdf8 0%, #c084fc 55%, #f472b6 100%)',
    overlayGradient:
      'radial-gradient(circle at 18% 28%, rgba(56,189,248,0.85) 0%, transparent 55%), radial-gradient(circle at 86% 72%, rgba(232,121,249,0.85) 0%, transparent 58%)',
    blendMode: 'screen',
    baseOpacity: 0.48,
  },
  {
    id: 'yellow_bicolor',
    label: 'Yellow Bicolor',
    category: 'Ambient',
    swatchGradient: 'linear-gradient(135deg, #fde047 0%, #fb923c 50%, #f43f5e 100%)',
    overlayGradient:
      'radial-gradient(circle at 20% 25%, rgba(253,224,71,0.8) 0%, transparent 56%), radial-gradient(circle at 82% 75%, rgba(244,63,94,0.65) 0%, transparent 55%)',
    blendMode: 'soft-light',
    baseOpacity: 0.65,
  },
  {
    id: 'teal_backlight',
    label: 'Teal Backlight',
    category: 'Ambient',
    swatchGradient: 'linear-gradient(135deg, #f97316 0%, #2dd4bf 55%, #0f766e 100%)',
    overlayGradient:
      'radial-gradient(circle at 14% 30%, rgba(251,146,60,0.7) 0%, transparent 50%), radial-gradient(circle at 85% 45%, rgba(20,184,166,0.9) 0%, transparent 60%)',
    blendMode: 'screen',
    baseOpacity: 0.44,
  },
  {
    id: 'blue_spotlight',
    label: 'Blue Spotlight',
    category: 'Facial',
    swatchGradient: 'linear-gradient(135deg, #0ea5e9 0%, #38bdf8 45%, #1e3a8a 100%)',
    overlayGradient:
      'radial-gradient(circle at 50% 20%, rgba(125,211,252,0.85) 0%, rgba(14,165,233,0.25) 48%, transparent 78%)',
    blendMode: 'screen',
    baseOpacity: 0.46,
  },
  {
    id: 'green_sunlight',
    label: 'Green Sunlight',
    category: 'Facial',
    swatchGradient: 'linear-gradient(135deg, #a3e635 0%, #4ade80 50%, #15803d 100%)',
    overlayGradient:
      'radial-gradient(circle at 75% 15%, rgba(217,249,157,0.85) 0%, rgba(74,222,128,0.4) 45%, transparent 75%)',
    blendMode: 'soft-light',
    baseOpacity: 0.62,
  },
  {
    id: 'red_pink_stroke',
    label: 'Red-Pink',
    category: 'Creative',
    swatchGradient: 'linear-gradient(135deg, #ef4444 0%, #ec4899 55%, #fda4af 100%)',
    overlayGradient:
      'linear-gradient(110deg, rgba(239,68,68,0.65) 0%, transparent 32%, transparent 68%, rgba(236,72,153,0.75) 100%)',
    blendMode: 'screen',
    baseOpacity: 0.5,
  },
  {
    id: 'mystic_purple',
    label: 'Mystic Purple',
    category: 'Creative',
    swatchGradient: 'linear-gradient(135deg, #6366f1 0%, #a855f7 52%, #3b0764 100%)',
    overlayGradient:
      'radial-gradient(circle at 30% 20%, rgba(167,139,250,0.85) 0%, transparent 55%), radial-gradient(circle at 80% 80%, rgba(99,102,241,0.75) 0%, transparent 60%)',
    blendMode: 'screen',
    baseOpacity: 0.52,
  },
];

export function getRelightPreset(id?: RelightPresetId): RelightPreset {
  return RELIGHT_PRESETS.find((p) => p.id === id) || RELIGHT_PRESETS[0];
}
