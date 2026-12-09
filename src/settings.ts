// 使用者偏好：常用筆、橡皮擦模式、工具列位置…（存在 localStorage）
import type { Background } from './types';

export interface PenPreset {
  kind: 'pen' | 'highlighter';
  color: string;
  /** 螢幕像素的筆寬（畫的當下依縮放換算成世界座標） */
  size: number;
}

export interface Settings {
  presets: PenPreset[];
  activePreset: number;
  eraserMode: 'stroke' | 'partial';
  toolbar: { x: number; y: number; collapsed: boolean };
  lastBg: Background;
  /** 圖形辨識：畫完停住多久（毫秒）才變整齊 */
  holdToSnapMs: number;
  /** 多久沒用筆之後，手指可以畫（毫秒） */
  fingerIdleMs: number;
}

export const PEN_SIZES = [2, 4, 7, 12];
export const HIGHLIGHTER_SIZES = [14, 22, 34];

const DEFAULTS: Settings = {
  presets: [
    { kind: 'pen', color: '#1d1d1f', size: 4 },
    { kind: 'pen', color: '#e53935', size: 4 },
    { kind: 'pen', color: '#1e63d6', size: 4 },
    { kind: 'highlighter', color: '#ffd400', size: 22 },
  ],
  activePreset: 0,
  eraserMode: 'partial',
  toolbar: { x: 12, y: -1, collapsed: false },
  lastBg: { color: 'white', grid: 'none' },
  holdToSnapMs: 500,
  fingerIdleMs: 10000,
};

const KEY = 'wb.settings.v1';

export function loadSettings(): Settings {
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) return { ...structuredClone(DEFAULTS), ...JSON.parse(raw) };
  } catch {
    /* 設定壞掉就用預設值 */
  }
  return structuredClone(DEFAULTS);
}

let saveTimer = 0;
export function saveSettings(s: Settings) {
  clearTimeout(saveTimer);
  saveTimer = window.setTimeout(() => localStorage.setItem(KEY, JSON.stringify(s)), 200);
}
