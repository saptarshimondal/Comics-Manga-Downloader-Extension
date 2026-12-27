import { normalizeImageUrl, srcType } from '../popup/js/helpers';

const SHIELD_ID = 'cmd-spoiler-shield';
const SHIELD_STYLE_ID = 'cmd-spoiler-shield-style';

const DEFAULT_OPTIONS = {
  stepRatio: 0.75,
  minStepPx: 300,
  stepDelayMs: 200,
  settleQuietMs: 1100,
  maxSettleWaitMs: 3000,
  imageLoadWaitMs: 2500,
  maxDurationMs: 120000,
  maxSteps: 400,
  restoreScroll: true,
};

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const applyImportantStyles = (el, styles) => {
  if (!el || !el.style) return;
  for (const [prop, value] of Object.entries(styles)) {
    if (typeof el.style.setProperty === 'function') {
      el.style.setProperty(prop, value, 'important');
    } else {
      const camel = prop.replace(/-([a-z])/g, (_, c) => c.toUpperCase());
      el.style[camel] = value;
    }
  }
};

/**
 * Create and inject an opaque full-screen Spoiler Shield overlay with a pure CSS spinner.
 * Uses no <img> or <canvas> elements so image extraction never picks up the shield UI.
 */
export const createSpoilerShield = ({ onCancel } = {}) => {
  removeExistingShield();

  const parent = document.documentElement || document.body;
  if (!parent) {
    return {
      element: null,
      updateStatus: () => {},
      remove: () => {},
    };
  }

  let styleEl = null;
  if (typeof document.createElement === 'function') {
    styleEl = document.createElement('style');
    styleEl.id = SHIELD_STYLE_ID;
    styleEl.textContent = `
      @keyframes cmdSpoilerSpin {
        0% { transform: rotate(0deg); }
        100% { transform: rotate(360deg); }
      }
      #${SHIELD_ID}-spinner {
        width: 44px;
        height: 44px;
        border: 4px solid rgba(255, 255, 255, 0.2);
        border-top-color: #3b82f6;
        border-radius: 50%;
        animation: cmdSpoilerSpin 0.85s linear infinite;
      }
      #${SHIELD_ID},
      #${SHIELD_ID} * {
        cursor: default !important;
      }
      #${SHIELD_ID} #${SHIELD_ID}-cancel {
        cursor: pointer !important;
      }
      #${SHIELD_ID}-cancel:hover {
        background: rgba(255, 255, 255, 0.16) !important;
      }
    `;
    (document.head || parent).appendChild(styleEl);
  }

  const shield = document.createElement('div');
  shield.id = SHIELD_ID;
  if (shield.dataset) shield.dataset.cmdSpoilerShield = 'true';
  shield.setAttribute?.('role', 'status');
  shield.setAttribute?.('aria-live', 'polite');
  applyImportantStyles(shield, {
    position: 'fixed',
    top: '0',
    left: '0',
    right: '0',
    bottom: '0',
    width: '100vw',
    height: '100vh',
    'z-index': '2147483647',
    'background-color': '#0f1117',
    opacity: '1',
    visibility: 'visible',
    display: 'flex',
    'flex-direction': 'column',
    'align-items': 'center',
    'justify-content': 'center',
    gap: '14px',
    margin: '0',
    padding: '24px',
    'box-sizing': 'border-box',
    'pointer-events': 'auto',
    cursor: 'default',
    color: '#f3f4f6',
    'font-family': 'system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif',
    'text-align': 'center',
  });

  const spinner = document.createElement('div');
  spinner.id = `${SHIELD_ID}-spinner`;
  applyImportantStyles(spinner, {
    width: '44px',
    height: '44px',
    'border-radius': '50%',
    border: '4px solid rgba(255, 255, 255, 0.2)',
    'border-top-color': '#3b82f6',
    'box-sizing': 'border-box',
    cursor: 'default',
  });

  const titleEl = document.createElement('div');
  titleEl.id = `${SHIELD_ID}-title`;
  titleEl.textContent = 'Spoiler Shield Active';
  applyImportantStyles(titleEl, {
    'font-size': '18px',
    'font-weight': '600',
    color: '#ffffff',
    cursor: 'default',
  });

  const statusEl = document.createElement('div');
  statusEl.id = `${SHIELD_ID}-status`;
  statusEl.textContent = 'Auto-scrolling to load all images safely...';
  applyImportantStyles(statusEl, {
    'font-size': '14px',
    color: '#cbd5e1',
    'max-width': '420px',
    cursor: 'default',
  });

  const cancelBtn = document.createElement('button');
  cancelBtn.id = `${SHIELD_ID}-cancel`;
  cancelBtn.type = 'button';
  cancelBtn.textContent = 'Cancel';
  applyImportantStyles(cancelBtn, {
    'margin-top': '8px',
    padding: '8px 18px',
    'font-size': '13px',
    'font-weight': '500',
    color: '#f3f4f6',
    'background-color': 'rgba(255, 255, 255, 0.1)',
    border: '1px solid rgba(255, 255, 255, 0.25)',
    'border-radius': '6px',
    cursor: 'pointer',
  });

  if (typeof onCancel === 'function' && typeof cancelBtn.addEventListener === 'function') {
    cancelBtn.addEventListener('click', () => onCancel());
  }

  shield.appendChild(spinner);
  shield.appendChild(titleEl);
  shield.appendChild(statusEl);
  shield.appendChild(cancelBtn);
  parent.appendChild(shield);

  return {
    element: shield,
    updateStatus: (text) => {
      if (text != null) statusEl.textContent = String(text);
    },
    remove: () => {
      if (shield.parentNode) shield.parentNode.removeChild(shield);
      if (styleEl && styleEl.parentNode) styleEl.parentNode.removeChild(styleEl);
    },
  };
};

export const removeExistingShield = () => {
  if (typeof document === 'undefined' || typeof document.getElementById !== 'function') return;
  const existing = document.getElementById(SHIELD_ID);
  if (existing && existing.parentNode) existing.parentNode.removeChild(existing);
  const existingStyle = document.getElementById(SHIELD_STYLE_ID);
  if (existingStyle && existingStyle.parentNode) existingStyle.parentNode.removeChild(existingStyle);
};

const getComputedOverflowY = (el) => {
  if (typeof window !== 'undefined' && typeof window.getComputedStyle === 'function') {
    try {
      return window.getComputedStyle(el).overflowY || '';
    } catch {
      return '';
    }
  }
  return el?.style?.overflowY || '';
};

/**
 * Find an inner scrollable container when the document root cannot scroll (common in SPA readers).
 */
export const findScrollableContainer = () => {
  if (typeof document === 'undefined' || typeof document.querySelectorAll !== 'function') {
    return null;
  }
  const candidates = document.querySelectorAll('*');
  let best = null;
  let bestDelta = 0;

  for (const el of candidates) {
    if (!el || el.id === SHIELD_ID || el === document.documentElement || el === document.body) {
      continue;
    }
    const clientHeight = Number(el.clientHeight) || 0;
    const scrollHeight = Number(el.scrollHeight) || 0;
    const delta = scrollHeight - clientHeight;
    if (clientHeight < 150 || delta <= 20) continue;

    const overflowY = getComputedOverflowY(el);
    if (overflowY === 'auto' || overflowY === 'scroll' || overflowY === 'overlay') {
      if (delta > bestDelta) {
        bestDelta = delta;
        best = el;
      }
    }
  }

  return best;
};

/**
 * Determine the active scroll target: window (default) or a scrollable inner container.
 */
export const resolveScrollTarget = () => {
  const root = document.scrollingElement || document.documentElement || document.body;
  const body = document.body;
  const rootClientH = (typeof window !== 'undefined' && Number(window.innerHeight)) || Number(root?.clientHeight) || 0;
  const rootScrollH = Math.max(Number(root?.scrollHeight) || 0, Number(body?.scrollHeight) || 0);
  const rootOverflowY = getComputedOverflowY(document.documentElement);
  const bodyOverflowY = body ? getComputedOverflowY(body) : '';
  const rootLocked = rootOverflowY === 'hidden' && (!body || bodyOverflowY === 'hidden');

  if (!rootLocked && rootScrollH > rootClientH + 2) {
    return { type: 'window', element: root };
  }

  const inner = findScrollableContainer();
  if (inner) {
    return { type: 'element', element: inner };
  }

  return { type: 'window', element: root };
};

export const getScrollMetrics = (target) => {
  if (target && target.type === 'element' && target.element) {
    const el = target.element;
    return {
      scrollTop: Number(el.scrollTop) || 0,
      scrollLeft: Number(el.scrollLeft) || 0,
      clientHeight: Number(el.clientHeight) || 0,
      scrollHeight: Number(el.scrollHeight) || 0,
    };
  }
  const root = (target && target.element) || document.scrollingElement || document.documentElement || document.body;
  const body = document.body;
  const scrollTop =
    (typeof window !== 'undefined' && (window.scrollY ?? window.pageYOffset)) ??
    Number(root?.scrollTop) ??
    0;
  const scrollLeft =
    (typeof window !== 'undefined' && (window.scrollX ?? window.pageXOffset)) ??
    Number(root?.scrollLeft) ??
    0;
  const clientHeight =
    (typeof window !== 'undefined' && Number(window.innerHeight)) ||
    Number(root?.clientHeight) ||
    0;
  const scrollHeight = Math.max(
    Number(root?.scrollHeight) || 0,
    Number(body?.scrollHeight) || 0
  );
  return {
    scrollTop: Number(scrollTop) || 0,
    scrollLeft: Number(scrollLeft) || 0,
    clientHeight: Number(clientHeight) || 0,
    scrollHeight: Number(scrollHeight) || 0,
  };
};

export const performScrollStep = (target, stepPx) => {
  if (target && target.type === 'element' && target.element) {
    if (typeof target.element.scrollBy === 'function') {
      target.element.scrollBy(0, stepPx);
    } else {
      target.element.scrollTop = (Number(target.element.scrollTop) || 0) + stepPx;
    }
    return;
  }
  if (typeof window !== 'undefined' && typeof window.scrollBy === 'function') {
    window.scrollBy(0, stepPx);
  } else if (target && target.element) {
    target.element.scrollTop = (Number(target.element.scrollTop) || 0) + stepPx;
  }
};

export const restoreScrollPosition = (target, initialPos) => {
  if (!initialPos) return;
  if (target && target.type === 'element' && target.element) {
    if (typeof target.element.scrollTo === 'function') {
      target.element.scrollTo(initialPos.scrollLeft || 0, initialPos.scrollTop || 0);
    } else {
      target.element.scrollTop = initialPos.scrollTop || 0;
      target.element.scrollLeft = initialPos.scrollLeft || 0;
    }
    return;
  }
  if (typeof window !== 'undefined' && typeof window.scrollTo === 'function') {
    window.scrollTo(initialPos.scrollLeft || 0, initialPos.scrollTop || 0);
  } else if (target && target.element) {
    target.element.scrollTop = initialPos.scrollTop || 0;
  }
};

/**
 * Snapshot visible/DOM image URLs along the scroll path so virtualized readers
 * that unmount off-screen images do not lose previously loaded pages.
 */
const captureImageSnapshot = (snapshotMap) => {
  if (typeof document === 'undefined' || typeof document.querySelectorAll !== 'function') return 0;
  const baseHref = typeof location !== 'undefined' ? location.href : '';
  const imgs = document.querySelectorAll('img');
  imgs.forEach((img) => {
    const rawSrc = img.currentSrc || img.src;
    const normalized = normalizeImageUrl(rawSrc, baseHref);
    if (!normalized) return;
    const width = img.complete ? (Number(img.naturalWidth) || Number(img.width) || 0) : (Number(img.width) || 0);
    const height = img.complete ? (Number(img.naturalHeight) || Number(img.height) || 0) : (Number(img.height) || 0);
    const prev = snapshotMap.get(normalized);
    if (!prev || (width > 0 && height > 0 && (!prev.width || !prev.height))) {
      snapshotMap.set(normalized, {
        src: rawSrc,
        type: srcType(rawSrc),
        width,
        height,
        originalSrc: rawSrc,
      });
    }
  });
  return snapshotMap.size;
};

/**
 * Wait until DOM mutations and scrollHeight stop changing at the bottom.
 */
export const waitForDomSettle = async ({
  getScrollHeight,
  getLastMutationAt,
  settleQuietMs = 1100,
  maxWaitMs = 3000,
  pollIntervalMs = 180,
  isCancelled = () => false,
}) => {
  const start = Date.now();
  let lastHeight = getScrollHeight();
  let stableHeightCount = 0;

  while (!isCancelled() && (Date.now() - start) < maxWaitMs) {
    await wait(pollIntervalMs);
    if (isCancelled()) return false;

    const currentHeight = getScrollHeight();
    if (currentHeight > lastHeight + 2) {
      // Height grew while waiting — caller should resume scrolling immediately
      return false;
    }
    if (Math.abs(currentHeight - lastHeight) <= 2) {
      stableHeightCount++;
    } else {
      stableHeightCount = 0;
      lastHeight = currentHeight;
    }

    const quietElapsed = Date.now() - getLastMutationAt();
    if (stableHeightCount >= 2 && quietElapsed >= settleQuietMs) {
      return true;
    }
  }

  return !isCancelled();
};

/**
 * Wait briefly for lazy-loaded <img> elements to finish decoding so dimensions are populated.
 */
const waitForPendingImages = async (maxWaitMs, isCancelled) => {
  if (typeof document === 'undefined' || typeof document.querySelectorAll !== 'function' || maxWaitMs <= 0) {
    return;
  }
  const imgs = Array.from(document.querySelectorAll('img')).filter((img) => {
    const src = img.getAttribute?.('src') || img.src;
    return src && !img.complete;
  });
  if (!imgs.length) return;

  await new Promise((resolve) => {
    let settled = false;
    let remaining = imgs.length;
    const finish = () => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve();
    };
    const onDone = () => {
      remaining--;
      if (remaining <= 0 || isCancelled()) finish();
    };
    const timer = setTimeout(finish, maxWaitMs);
    for (const img of imgs) {
      if (typeof img.addEventListener === 'function') {
        img.addEventListener('load', onDone, { once: true });
        img.addEventListener('error', onDone, { once: true });
      } else {
        onDone();
      }
    }
  });
};

/**
 * Dynamically auto-scroll the active page behind a full-screen opaque Spoiler Shield
 * until the bottom stabilizes, then clean up the shield.
 */
export const autoScrollPage = async (userOptions = {}) => {
  const options = { ...DEFAULT_OPTIONS, ...userOptions };
  const onProgress = typeof options.onProgress === 'function' ? options.onProgress : () => {};
  const externalIsCancelled = typeof options.isCancelled === 'function' ? options.isCancelled : () => false;

  let localCancelled = false;
  const isCancelled = () => localCancelled || externalIsCancelled();
  const cancel = () => {
    localCancelled = true;
  };

  let target = resolveScrollTarget();
  const initialPos = getScrollMetrics(target);
  const snapshotMap = new Map();
  let lastMutationAt = Date.now();
  let observer = null;

  const shield = createSpoilerShield({ onCancel: cancel });

  try {
    const observeRoot = document.body || document.documentElement;
    if (typeof MutationObserver !== 'undefined' && observeRoot) {
      observer = new MutationObserver((mutations) => {
        for (const m of mutations) {
          if (shield.element && m.target && (m.target === shield.element || shield.element.contains?.(m.target))) {
            continue;
          }
          lastMutationAt = Date.now();
          break;
        }
      });
      observer.observe(observeRoot, {
        childList: true,
        subtree: true,
        attributes: true,
        attributeFilter: ['src', 'data-src', 'srcset', 'data-lazy-src', 'style', 'class'],
      });
    }

    const startTime = Date.now();
    let steps = 0;
    let stuckTicks = 0;
    let prevScrollTop = initialPos.scrollTop;
    let prevScrollHeight = initialPos.scrollHeight;

    captureImageSnapshot(snapshotMap);
    onProgress(5, 'Scrolling page behind spoiler shield...', snapshotMap.size);

    while (!isCancelled() && steps < options.maxSteps && (Date.now() - startTime) < options.maxDurationMs) {
      steps++;
      const beforeMetrics = getScrollMetrics(target);
      const stepPx = Math.max(options.minStepPx, Math.round((beforeMetrics.clientHeight || 600) * options.stepRatio));

      performScrollStep(target, stepPx);
      await wait(options.stepDelayMs);
      if (isCancelled()) break;

      let metrics = getScrollMetrics(target);

      // If window.scrollBy did not move and root isn't at bottom, check for an inner SPA scroll container
      if (
        steps === 1 &&
        target.type === 'window' &&
        metrics.scrollTop === beforeMetrics.scrollTop
      ) {
        const inner = findScrollableContainer();
        if (inner) {
          target = { type: 'element', element: inner };
          performScrollStep(target, stepPx);
          await wait(options.stepDelayMs);
          if (isCancelled()) break;
          metrics = getScrollMetrics(target);
        }
      }

      const imageCount = captureImageSnapshot(snapshotMap);
      const denom = Math.max(1, metrics.scrollHeight - metrics.clientHeight);
      const ratio = Math.min(0.9, Math.max(0.05, metrics.scrollTop / denom));
      const pct = Math.round(ratio * 100);
      const statusText = `Loading pages safely… (${imageCount} image${imageCount === 1 ? '' : 's'} detected)`;
      shield.updateStatus(statusText);
      onProgress(pct, statusText, imageCount);

      const atBottom = metrics.scrollTop + metrics.clientHeight >= metrics.scrollHeight - 2;
      if (Math.abs(metrics.scrollTop - prevScrollTop) <= 1 && Math.abs(metrics.scrollHeight - prevScrollHeight) <= 2) {
        stuckTicks++;
      } else {
        stuckTicks = 0;
      }
      prevScrollTop = metrics.scrollTop;
      prevScrollHeight = metrics.scrollHeight;

      if (atBottom || stuckTicks >= 3) {
        shield.updateStatus('Reached bottom, waiting for remaining images…');
        onProgress(92, 'Reached bottom, verifying remaining images…', imageCount);

        await waitForDomSettle({
          getScrollHeight: () => getScrollMetrics(target).scrollHeight,
          getLastMutationAt: () => lastMutationAt,
          settleQuietMs: options.settleQuietMs,
          maxWaitMs: options.maxSettleWaitMs,
          isCancelled,
        });
        if (isCancelled()) break;

        const afterSettle = getScrollMetrics(target);
        captureImageSnapshot(snapshotMap);

        if (
          afterSettle.scrollHeight > metrics.scrollHeight + 2 ||
          afterSettle.scrollTop + afterSettle.clientHeight < afterSettle.scrollHeight - 2
        ) {
          stuckTicks = 0;
          continue;
        }
        break;
      }
    }

    if (!isCancelled()) {
      shield.updateStatus('Finalizing extracted images…');
      onProgress(96, 'Finalizing extracted images…', snapshotMap.size);
      await waitForPendingImages(options.imageLoadWaitMs, isCancelled);
      captureImageSnapshot(snapshotMap);
    }

    return {
      cancelled: isCancelled(),
      steps,
      imageCount: snapshotMap.size,
      snapshots: Array.from(snapshotMap.values()),
    };
  } finally {
    if (observer) {
      try {
        observer.disconnect();
      } catch {}
    }
    if (options.restoreScroll) {
      try {
        restoreScrollPosition(target, initialPos);
      } catch {}
    }
    shield.remove();
  }
};
