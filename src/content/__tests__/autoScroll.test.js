/**
 * Unit tests for autoScroll.js: Spoiler Shield overlay, dynamic window.scrollBy,
 * nested scroll container fallback, MutationObserver + scrollHeight bottom detection,
 * scroll restoration, and cancellation/error cleanup.
 */

import { autoScrollPage, createSpoilerShield, removeExistingShield } from '../autoScroll';

function createMockElement(tagName, ownerDoc) {
  const styleStore = {};
  const listeners = {};
  const el = {
    tagName: tagName.toUpperCase(),
    id: '',
    textContent: '',
    dataset: {},
    children: [],
    parentNode: null,
    clientHeight: 0,
    scrollHeight: 0,
    scrollTop: 0,
    scrollLeft: 0,
    style: {
      setProperty: (k, v) => {
        styleStore[k] = v;
      },
      getPropertyValue: (k) => styleStore[k] || '',
      _store: styleStore,
    },
    setAttribute: jest.fn(),
    addEventListener: (ev, cb) => {
      listeners[ev] = listeners[ev] || [];
      listeners[ev].push(cb);
    },
    trigger: (ev) => {
      (listeners[ev] || []).forEach((cb) => cb());
    },
    appendChild: (child) => {
      child.parentNode = el;
      el.children.push(child);
      if (child.id) ownerDoc._byId.set(child.id, child);
      return child;
    },
    removeChild: (child) => {
      const idx = el.children.indexOf(child);
      if (idx >= 0) el.children.splice(idx, 1);
      child.parentNode = null;
      if (child.id) ownerDoc._byId.delete(child.id);
    },
    contains: (node) => node === el || el.children.some((c) => c === node || (c.contains && c.contains(node))),
  };
  return el;
}

function setupMockDom({
  scrollHeight = 1800,
  innerHeight = 600,
  initialScrollY = 120,
  rootOverflowY = 'auto',
  innerContainer = null,
  imgs = [],
} = {}) {
  const byId = new Map();
  const doc = {
    _byId: byId,
    head: null,
    body: null,
    documentElement: null,
    scrollingElement: null,
    createElement: (tag) => createMockElement(tag, doc),
    getElementById: (id) => byId.get(id) || null,
    querySelectorAll: (sel) => {
      if (sel === 'img') return imgs;
      if (sel === '*') {
        return [doc.documentElement, doc.body, ...(innerContainer ? [innerContainer] : [])].filter(Boolean);
      }
      return [];
    },
  };

  doc.documentElement = createMockElement('html', doc);
  doc.documentElement.clientHeight = innerHeight;
  doc.documentElement.scrollHeight = scrollHeight;
  doc.documentElement.style.setProperty('overflow-y', rootOverflowY);
  doc.documentElement.style.overflowY = rootOverflowY;

  doc.head = createMockElement('head', doc);
  doc.body = createMockElement('body', doc);
  doc.body.scrollHeight = scrollHeight;
  doc.body.style.overflowY = rootOverflowY;
  doc.scrollingElement = doc.documentElement;

  const win = {
    innerHeight,
    scrollY: initialScrollY,
    scrollX: 0,
    getComputedStyle: (el) => ({
      overflowY: el?.style?.getPropertyValue?.('overflow-y') || el?.style?.overflowY || 'visible',
    }),
    scrollBy: jest.fn((x, y) => {
      const dy = typeof x === 'object' ? (x.top || 0) : y;
      if (rootOverflowY === 'hidden') return;
      const maxTop = Math.max(0, doc.documentElement.scrollHeight - win.innerHeight);
      win.scrollY = Math.min(maxTop, Math.max(0, win.scrollY + dy));
      doc.documentElement.scrollTop = win.scrollY;
    }),
    scrollTo: jest.fn((x, y) => {
      const nextY = typeof x === 'object' ? (x.top || 0) : y;
      win.scrollY = nextY;
      doc.documentElement.scrollTop = nextY;
    }),
  };

  let observerCallback = null;
  const mockObserverInstance = {
    observe: jest.fn(),
    disconnect: jest.fn(),
  };
  const MockMutationObserver = jest.fn((cb) => {
    observerCallback = cb;
    return mockObserverInstance;
  });

  global.document = doc;
  global.window = win;
  global.location = { href: 'https://example.com/chapter-1' };
  global.MutationObserver = MockMutationObserver;

  return {
    doc,
    win,
    mockObserverInstance,
    emitMutation: (target = doc.body) => {
      if (observerCallback) observerCallback([{ target }]);
    },
  };
}

describe('autoScroll & Spoiler Shield', () => {
  afterEach(() => {
    removeExistingShield();
    jest.restoreAllMocks();
  });

  it('creates an opaque full-screen Spoiler Shield div with no <img>/<canvas> and cleans up on remove()', () => {
    const { doc } = setupMockDom();
    const shield = createSpoilerShield();

    const shieldEl = doc.getElementById('cmd-spoiler-shield');
    const styleEl = doc.getElementById('cmd-spoiler-shield-style');
    const spinnerEl = doc.getElementById('cmd-spoiler-shield-spinner');
    const titleEl = doc.getElementById('cmd-spoiler-shield-title');
    const statusEl = doc.getElementById('cmd-spoiler-shield-status');
    const cancelEl = doc.getElementById('cmd-spoiler-shield-cancel');

    expect(shieldEl).not.toBeNull();
    expect(shieldEl.tagName).toBe('DIV');
    expect(shieldEl.style.getPropertyValue('position')).toBe('fixed');
    expect(shieldEl.style.getPropertyValue('opacity')).toBe('1');
    expect(shieldEl.style.getPropertyValue('z-index')).toBe('2147483647');
    expect(shieldEl.style.getPropertyValue('pointer-events')).toBe('auto');
    expect(shieldEl.style.getPropertyValue('cursor')).toBe('default');
    expect(spinnerEl.style.getPropertyValue('cursor')).toBe('default');
    expect(titleEl.style.getPropertyValue('cursor')).toBe('default');
    expect(statusEl.style.getPropertyValue('cursor')).toBe('default');
    expect(cancelEl.style.getPropertyValue('cursor')).toBe('pointer');
    expect(styleEl.textContent).toContain('cursor: default !important');
    expect(styleEl.textContent).toContain('cursor: pointer !important');
    expect(shieldEl.children.some((c) => c.tagName === 'IMG' || c.tagName === 'CANVAS')).toBe(false);

    shield.updateStatus('Testing status');
    expect(statusEl.textContent).toBe('Testing status');

    shield.remove();
    expect(doc.getElementById('cmd-spoiler-shield')).toBeNull();
  });

  it('scrolls dynamically using window.scrollBy until bottom, restores scroll position, and removes shield', async () => {
    const imgs = [
      { src: 'https://cdn.example.com/1.jpg', complete: true, naturalWidth: 800, naturalHeight: 1200 },
      { src: 'https://cdn.example.com/2.jpg', complete: true, naturalWidth: 800, naturalHeight: 1200 },
    ];
    const { doc, win } = setupMockDom({
      scrollHeight: 1800,
      innerHeight: 600,
      initialScrollY: 50,
      imgs,
    });

    const result = await autoScrollPage({
      stepDelayMs: 5,
      settleQuietMs: 20,
      maxSettleWaitMs: 80,
      imageLoadWaitMs: 10,
    });

    expect(result.cancelled).toBe(false);
    expect(win.scrollBy).toHaveBeenCalled();
    expect(result.imageCount).toBe(2);
    // Restored to initial Y before/on exit
    expect(win.scrollTo).toHaveBeenCalledWith(0, 50);
    // Shield removed cleanly
    expect(doc.getElementById('cmd-spoiler-shield')).toBeNull();
  });

  it('resumes scrolling when MutationObserver & scrollHeight indicate newly loaded content at bottom', async () => {
    const { doc, win, emitMutation } = setupMockDom({
      scrollHeight: 1200,
      innerHeight: 600,
      initialScrollY: 0,
    });

    let expanded = false;
    win.scrollBy.mockImplementation((x, y) => {
      const maxTop = Math.max(0, doc.documentElement.scrollHeight - win.innerHeight);
      win.scrollY = Math.min(maxTop, win.scrollY + y);
      doc.documentElement.scrollTop = win.scrollY;
      // Simulate lazy-load expanding document height once first bottom is reached
      if (!expanded && win.scrollY >= 600) {
        expanded = true;
        setTimeout(() => {
          doc.documentElement.scrollHeight = 2000;
          doc.body.scrollHeight = 2000;
          emitMutation(doc.body);
        }, 10);
      }
    });

    const result = await autoScrollPage({
      stepDelayMs: 5,
      settleQuietMs: 30,
      maxSettleWaitMs: 120,
      imageLoadWaitMs: 5,
    });

    expect(result.cancelled).toBe(false);
    expect(expanded).toBe(true);
    expect(win.scrollBy.mock.calls.length).toBeGreaterThanOrEqual(3);
    expect(doc.getElementById('cmd-spoiler-shield')).toBeNull();
  });

  it('falls back to nested scrollable container when document root has overflow hidden', async () => {
    const inner = {
      id: 'reader-scroll',
      clientHeight: 600,
      scrollHeight: 1500,
      scrollTop: 0,
      scrollLeft: 0,
      style: {
        overflowY: 'auto',
        getPropertyValue: (k) => (k === 'overflow-y' ? 'auto' : ''),
      },
      scrollBy: jest.fn((x, y) => {
        inner.scrollTop = Math.min(900, inner.scrollTop + y);
      }),
      scrollTo: jest.fn((x, y) => {
        inner.scrollTop = y;
      }),
    };

    const { doc } = setupMockDom({
      scrollHeight: 600,
      innerHeight: 600,
      initialScrollY: 0,
      rootOverflowY: 'hidden',
      innerContainer: inner,
    });

    const result = await autoScrollPage({
      stepDelayMs: 5,
      settleQuietMs: 20,
      maxSettleWaitMs: 80,
      imageLoadWaitMs: 5,
    });

    expect(result.cancelled).toBe(false);
    expect(inner.scrollBy).toHaveBeenCalled();
    expect(inner.scrollTo).toHaveBeenCalledWith(0, 0);
    expect(doc.getElementById('cmd-spoiler-shield')).toBeNull();
  });

  it('removes Spoiler Shield and aborts when cancelled via Cancel button', async () => {
    const { doc, win } = setupMockDom({
      scrollHeight: 5000,
      innerHeight: 600,
      initialScrollY: 0,
    });

    win.scrollBy.mockImplementation((x, y) => {
      win.scrollY += y;
      const cancelBtn = doc.getElementById('cmd-spoiler-shield-cancel');
      if (cancelBtn) cancelBtn.trigger('click');
    });

    const result = await autoScrollPage({
      stepDelayMs: 5,
      settleQuietMs: 20,
      maxSettleWaitMs: 80,
      imageLoadWaitMs: 5,
    });

    expect(result.cancelled).toBe(true);
    expect(doc.getElementById('cmd-spoiler-shield')).toBeNull();
    expect(win.scrollTo).toHaveBeenCalledWith(0, 0);
  });
});
