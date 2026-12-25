import type { Theme } from './palette.js';

/**
 * The house theme, and the default: the olive-grey of a painted ammunition crate, with bone for the
 * things a person presses.
 *
 * Nothing in the chrome is coloured. In this game blue, purple, pink, red and gold already say how
 * rare a thing is, and green and red say whether it made money, so a hue anywhere else would be a
 * word with no meaning. The accent is therefore a lightness and not a hue.
 */
export const depot: Theme = {
  id: 'depot',
  label: 'Depot',
  description: 'Painted steel and bone. Colour is kept for rarity, wear and money',
  scheme: 'dark',
  palette: {
    '--cs-backdrop': '#1A1D1A',
    '--cs-bg': '#1A1D1A',
    '--cs-surface': '#222622',
    '--cs-surface-raised': '#2A2F2A',
    '--cs-surface-inset': '#161916',
    '--cs-field': '#151815',
    '--cs-titlebar-bg': '#161916',
    '--cs-titlebar-text': '#A3AB9D',
    '--cs-border': 'rgba(234, 230, 214, 0.12)',
    '--cs-border-subtle': 'rgba(234, 230, 214, 0.09)',
    '--cs-border-faint': 'rgba(234, 230, 214, 0.065)',
    '--cs-border-strong': 'rgba(234, 230, 214, 0.22)',
    '--cs-hover': 'rgba(234, 230, 214, 0.06)',
    '--cs-wash': 'rgba(234, 230, 214, 0.03)',
    '--cs-text': '#DDE0D4',
    '--cs-text-muted': '#A3AB9D',
    '--cs-text-faint': '#868E81',
    '--cs-text-strong': '#F6F3E9',
    '--cs-text-on-accent': '#1A1D1A',
    '--cs-knob': '#F6F3E9',
    '--cs-accent': '#EAE6D6',
    '--cs-accent-hover': '#FFFDF4',
    '--cs-accent-ink': '#EAE6D6',
    '--cs-accent-border': 'rgba(234, 230, 214, 0.34)',
    '--cs-accent-wash': 'rgba(234, 230, 214, 0.10)',
    '--cs-accent-text': '#F6F3E9',
    '--cs-positive': '#72CF90',
    '--cs-positive-border': 'rgba(114, 207, 144, 0.32)',
    '--cs-positive-wash': 'rgba(114, 207, 144, 0.09)',
    '--cs-negative': '#F0806F',
    '--cs-negative-border': 'rgba(240, 128, 111, 0.36)',
    '--cs-negative-wash': 'rgba(240, 128, 111, 0.09)',
    '--cs-art-glow': 'rgba(8, 10, 8, 0.62)',
    '--cs-scrim': 'rgba(12, 14, 12, 0.74)',
    '--cs-shadow-modal': '0 24px 48px -12px rgba(6, 8, 6, 0.6)',
    '--cs-shadow-pop': '0 10px 28px -8px rgba(6, 8, 6, 0.55)',
    '--cs-panel-glow': 'none',
    '--wear-fn': '#62B8E8',
    '--wear-mw': '#74CFA8',
    '--wear-ft': '#C9BB90',
    '--wear-ww': '#D99263',
    '--wear-bs': '#CC6A62',
    '--cs-hold-wallet': '#338CED',
    '--cs-hold-csfloat': '#E76624',
    '--cs-hold-inventory': '#00A888',
    '--cs-hold-listed': '#9887EF',
    '--cs-hold-hatch': 'rgba(255, 255, 255, 0.45)',
    '--cs-series-1': '#338CED',
    '--cs-series-2': '#E76624',
    '--cs-series-3': '#00A888',
    '--cs-series-4': '#D28E05',
    '--cs-series-5': '#E24D8B',
    '--cs-series-6': '#0AAC23',
    '--cs-series-7': '#9887EF',
    '--cs-series-8': '#EB6263',
    '--cs-avatar-bg-sl': '14% 27%',
    '--cs-avatar-ring-sl': '16% 42%',
    '--cs-avatar-text-sl': '28% 86%'
  }
};
