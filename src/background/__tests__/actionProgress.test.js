/**
 * Unit tests for actionProgress.js: toolbar badge, title, OffscreenCanvas progress icon rendering,
 * fallback without OffscreenCanvas, and resetTabActionIcon.
 */

import {
  DEFAULT_ICON_PATHS,
  formatActionBadgeText,
  setTabActionProgress,
  resetTabActionIcon,
  clearActionProgressCache,
} from '../actionProgress';

describe('actionProgress', () => {
  let mockAction;

  beforeEach(() => {
    clearActionProgressCache();
    mockAction = {
      setBadgeText: jest.fn().mockResolvedValue(undefined),
      setBadgeBackgroundColor: jest.fn().mockResolvedValue(undefined),
      setBadgeTextColor: jest.fn().mockResolvedValue(undefined),
      setTitle: jest.fn().mockResolvedValue(undefined),
      setIcon: jest.fn().mockResolvedValue(undefined),
    };
    global.browser = {
      action: mockAction,
      runtime: {
        getURL: jest.fn((p) => `chrome-extension://id/${p}`),
      },
    };
    delete global.OffscreenCanvas;
  });

  afterEach(() => {
    clearActionProgressCache();
    delete global.OffscreenCanvas;
    jest.restoreAllMocks();
  });

  it('formats badge text for determinate and indeterminate progress', () => {
    expect(formatActionBadgeText(null)).toBe('...');
    expect(formatActionBadgeText(undefined)).toBe('...');
    expect(formatActionBadgeText(42.6)).toBe('43%');
    expect(formatActionBadgeText(150)).toBe('100%');
    expect(formatActionBadgeText(-5)).toBe('0%');
  });

  it('updates badge and title even when OffscreenCanvas is unavailable', async () => {
    await setTabActionProgress(12, { progress: 45, label: 'Auto-Fetching Pages...' });

    expect(mockAction.setBadgeBackgroundColor).toHaveBeenCalledWith({ tabId: 12, color: '#2563eb' });
    expect(mockAction.setBadgeTextColor).toHaveBeenCalledWith({ tabId: 12, color: '#ffffff' });
    expect(mockAction.setBadgeText).toHaveBeenCalledWith({ tabId: 12, text: '45%' });
    expect(mockAction.setTitle).toHaveBeenCalledWith({
      tabId: 12,
      title: 'Comics / Manga Downloader — Auto-Fetching Pages... (45%)',
    });
    expect(mockAction.setIcon).not.toHaveBeenCalled();
  });

  it('draws dynamic progress ring icon imageData when OffscreenCanvas is available', async () => {
    const fakeCtx = {
      clearRect: jest.fn(),
      drawImage: jest.fn(),
      beginPath: jest.fn(),
      arc: jest.fn(),
      fill: jest.fn(),
      stroke: jest.fn(),
      getImageData: jest.fn((x, y, w, h) => ({ width: w, height: h, data: new Uint8ClampedArray(w * h * 4) })),
    };
    global.OffscreenCanvas = jest.fn((w, h) => ({
      width: w,
      height: h,
      getContext: () => fakeCtx,
    }));

    await setTabActionProgress(9, { progress: null, label: 'Scanning pages...' });

    expect(mockAction.setBadgeText).toHaveBeenCalledWith({ tabId: 9, text: '...' });
    expect(mockAction.setIcon).toHaveBeenCalledWith({
      tabId: 9,
      imageData: expect.objectContaining({
        16: expect.objectContaining({ width: 16, height: 16 }),
        32: expect.objectContaining({ width: 32, height: 32 }),
      }),
    });
  });

  it('resets badge, title, and default icon paths on resetTabActionIcon', () => {
    resetTabActionIcon(12);

    expect(mockAction.setBadgeText).toHaveBeenCalledWith({ tabId: 12, text: '' });
    expect(mockAction.setTitle).toHaveBeenCalledWith({ tabId: 12, title: '' });
    expect(mockAction.setIcon).toHaveBeenCalledWith({ tabId: 12, path: DEFAULT_ICON_PATHS });
  });
});
