// 顏色：背景色、格線色，以及「換底色時筆色自動調整」。
import type { BgColor } from './types';

export const BG_COLORS: Record<BgColor, string> = {
  white: '#ffffff',
  black: '#1c1d21',
  green: '#1f3a2c',
};

export const BG_LABELS: Record<BgColor, string> = {
  white: '白',
  black: '黑',
  green: '墨綠',
};

export function isDarkBg(bg: BgColor): boolean {
  return bg !== 'white';
}

export function gridColor(bg: BgColor): string {
  return isDarkBg(bg) ? 'rgba(255,255,255,0.14)' : 'rgba(40,60,100,0.13)';
}

/** 筆的顏色選擇 */
export const PEN_COLORS = ['#1d1d1f', '#ffffff', '#e53935', '#fb8c00', '#fdd835', '#43a047', '#1e63d6', '#8e24aa'];
export const HIGHLIGHTER_COLORS = ['#ffd400', '#7cff5b', '#ff7ad9', '#5bd7ff', '#ffa040'];

function luminance(hex: string): number {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex);
  if (!m) return 0.5;
  const n = parseInt(m[1], 16);
  const ch = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((v) => {
    const c = v / 255;
    return c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
  });
  return 0.2126 * ch[0] + 0.7152 * ch[1] + 0.0722 * ch[2];
}

/**
 * 實際畫出來的顏色：深色底上的黑筆變白、白底上的白筆變黑，
 * 其他顏色維持原樣。存檔仍保留原本顏色，所以換回底色時會恢復。
 */
export function displayColor(color: string, dark: boolean): string {
  const l = luminance(color);
  if (dark && l < 0.03) return '#f2f2f2';
  if (!dark && l > 0.85) return '#1d1d1f';
  return color;
}
