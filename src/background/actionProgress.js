export const DEFAULT_ICON_PATHS = {
  16: './popup/icon/16.png',
  32: './popup/icon/32.png',
  64: './popup/icon/64.png',
};

const ICON_SIZES = [16, 32];
const BADGE_BG_COLOR = '#2563eb';
const BADGE_TEXT_COLOR = '#ffffff';
const DEFAULT_TITLE_PREFIX = 'Comics / Manga Downloader';

const baseBitmapCache = new Map();
const lastStateByTab = new Map();

const getActionApi = () => {
  if (typeof browser !== 'undefined' && browser.action) return browser.action;
  if (typeof chrome !== 'undefined' && chrome.action) return chrome.action;
  return null;
};

const getRuntimeApi = () => {
  if (typeof browser !== 'undefined' && browser.runtime) return browser.runtime;
  if (typeof chrome !== 'undefined' && chrome.runtime) return chrome.runtime;
  return null;
};

const safeCall = (fn) => {
  try {
    const res = fn();
    if (res && typeof res.catch === 'function') {
      res.catch(() => {});
    }
  } catch {}
};

const loadBaseIconBitmap = async (size) => {
  if (baseBitmapCache.has(size)) return baseBitmapCache.get(size);
  const runtime = getRuntimeApi();
  const path = DEFAULT_ICON_PATHS[size] || DEFAULT_ICON_PATHS[32];
  if (!runtime || typeof runtime.getURL !== 'function' || typeof fetch !== 'function' || typeof createImageBitmap !== 'function') {
    return null;
  }
  try {
    const url = runtime.getURL(path.replace(/^\.\//, ''));
    const response = await fetch(url);
    if (!response || !response.ok) return null;
    const blob = await response.blob();
    const bitmap = await createImageBitmap(blob);
    baseBitmapCache.set(size, bitmap);
    return bitmap;
  } catch {
    return null;
  }
};

const drawProgressIconImageData = async (progress) => {
  if (typeof OffscreenCanvas === 'undefined') return null;
  const result = {};

  for (const size of ICON_SIZES) {
    try {
      const canvas = new OffscreenCanvas(size, size);
      const ctx = canvas.getContext('2d');
      if (!ctx) continue;

      ctx.clearRect(0, 0, size, size);
      const bitmap = await loadBaseIconBitmap(size);
      const pad = size <= 16 ? 1 : 2;
      if (bitmap) {
        ctx.drawImage(bitmap, pad, pad, size - pad * 2, size - pad * 2);
      } else {
        ctx.fillStyle = '#1e293b';
        ctx.beginPath();
        ctx.arc(size / 2, size / 2, size / 2 - pad, 0, Math.PI * 2);
        ctx.fill();
      }

      const strokeWidth = size <= 16 ? 2.5 : 3.5;
      const radius = size / 2 - strokeWidth / 2;
      const cx = size / 2;
      const cy = size / 2;

      // Track ring
      ctx.beginPath();
      ctx.arc(cx, cy, radius, 0, Math.PI * 2);
      ctx.strokeStyle = 'rgba(15, 23, 42, 0.35)';
      ctx.lineWidth = strokeWidth;
      ctx.stroke();

      // Active progress arc (clockwise from 12 o'clock)
      const startAngle = -Math.PI / 2;
      const endAngle =
        progress == null
          ? startAngle + Math.PI * 0.85
          : startAngle + Math.max(0.06, Math.min(1, progress / 100)) * Math.PI * 2;

      ctx.beginPath();
      ctx.arc(cx, cy, radius, startAngle, endAngle);
      ctx.strokeStyle = '#3b82f6';
      ctx.lineWidth = strokeWidth;
      ctx.lineCap = 'round';
      ctx.stroke();

      result[size] = ctx.getImageData(0, 0, size, size);
    } catch {
      return null;
    }
  }

  return Object.keys(result).length > 0 ? result : null;
};

export const formatActionBadgeText = (progress) => {
  if (progress == null || Number.isNaN(Number(progress))) return '...';
  const clamped = Math.max(0, Math.min(100, Math.round(Number(progress))));
  return `${clamped}%`;
};

/**
 * Show active progress on the browser extension toolbar icon for the specified tab.
 */
export const setTabActionProgress = async (tabId, { progress = null, label = '' } = {}) => {
  if (tabId == null) return;
  const action = getActionApi();
  if (!action) return;

  const normalizedProgress =
    progress == null || Number.isNaN(Number(progress))
      ? null
      : Math.max(0, Math.min(100, Math.round(Number(progress))));
  const badgeText = formatActionBadgeText(normalizedProgress);
  const titleText = label
    ? `${DEFAULT_TITLE_PREFIX} — ${label}${normalizedProgress != null ? ` (${normalizedProgress}%)` : ''}`
    : `${DEFAULT_TITLE_PREFIX} — Working...`;

  const prev = lastStateByTab.get(tabId);
  lastStateByTab.set(tabId, { progress: normalizedProgress, label });

  if (typeof action.setBadgeBackgroundColor === 'function') {
    safeCall(() => action.setBadgeBackgroundColor({ tabId, color: BADGE_BG_COLOR }));
  }
  if (typeof action.setBadgeTextColor === 'function') {
    safeCall(() => action.setBadgeTextColor({ tabId, color: BADGE_TEXT_COLOR }));
  }
  if (typeof action.setBadgeText === 'function') {
    safeCall(() => action.setBadgeText({ tabId, text: badgeText }));
  }
  if (typeof action.setTitle === 'function') {
    safeCall(() => action.setTitle({ tabId, title: titleText }));
  }

  if (typeof action.setIcon === 'function' && (!prev || prev.progress !== normalizedProgress)) {
    const imageData = await drawProgressIconImageData(normalizedProgress);
    // Ensure tab was not reset while awaiting bitmap/canvas drawing
    if (imageData && lastStateByTab.has(tabId)) {
      safeCall(() => action.setIcon({ tabId, imageData }));
    }
  }
};

/**
 * Reset the browser extension toolbar icon, badge, and title for the specified tab.
 */
export const resetTabActionIcon = (tabId) => {
  if (tabId == null) return;
  lastStateByTab.delete(tabId);

  const action = getActionApi();
  if (!action) return;

  if (typeof action.setBadgeText === 'function') {
    safeCall(() => action.setBadgeText({ tabId, text: '' }));
  }
  if (typeof action.setTitle === 'function') {
    safeCall(() => action.setTitle({ tabId, title: '' }));
  }
  if (typeof action.setIcon === 'function') {
    safeCall(() => action.setIcon({ tabId, path: DEFAULT_ICON_PATHS }));
  }
};

export const clearActionProgressCache = () => {
  baseBitmapCache.clear();
  lastStateByTab.clear();
};
