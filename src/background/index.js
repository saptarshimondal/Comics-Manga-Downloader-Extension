import { getBase64ImageMime } from '../popup/js/helpers';
import { fetchImageWithRetry, DEFAULT_TIMEOUT_MS, DEFAULT_MAX_ATTEMPTS } from './imageFetch.js';
import { setTabActionProgress, resetTabActionIcon } from './actionProgress.js';

const getImagesData = async (images, progressCallback) => {
  let image = undefined,
      mime = undefined;
  
  // Only count checked images for progress tracking
  const checkedImages = images.filter(img => img.checked);
  const total = checkedImages.length;
  let processed = 0;

  const promises = images.map(async ({src, type, checked}, index) => {

    if(type === 'url'){

      // Only process checked images
      if (!checked) {
        return null;
      }
      
      try {
        image = await fetchImageInBackground(src);
      } catch (err) {
        console.error(`Error fetching image ${src} in background:`, err);
        processed++;
        if (progressCallback && total > 0) {
          const progress = Math.round((processed / total) * 100);
          progressCallback(progress, `Processing image ${processed} of ${total}...`);
        }
        return null;
      }
      
      // Ensure we have valid image data
      if (!image || !image.data) {
        console.warn(`Skipping image: invalid image data`);
        processed++;
        if (progressCallback && total > 0) {
          const progress = Math.round((processed / total) * 100);
          progressCallback(progress, `Processing image ${processed} of ${total}...`);
        }
        return null;
      }
      
      // Ensure valid mime type, default to jpeg if missing or unknown
      let mime = image.mime;
      if (!mime || mime === 'UNKNOWN' || mime === null) {
        // Try to extract from data URI
        const mimeMatch = image.data.match(/data:image\/([^;]+)/);
        if (mimeMatch && mimeMatch[1]) {
          mime = mimeMatch[1].toLowerCase();
          if (mime === 'jpg') mime = 'jpeg';
        } else {
          // Default to jpeg if we can't determine
          mime = 'jpeg';
          // Update the data URI to include the mime type
          image.data = image.data.replace(/data:image\/[^;]+/, `data:image/${mime}`);
        }
      }
      
      processed++;
      if (progressCallback && total > 0) {
        const progress = Math.round((processed / total) * 100);
        progressCallback(progress, `Processing image ${processed} of ${total}...`);
      }
      
      return {
        'src': image.data,
        'mime': mime,
        'type': type,
        'checked': checked
      }
    }
    else{ 
      // Only process checked images
      if (!checked) {
        return null;
      }
      
      mime = getBase64ImageMime(src);
      
      // If mime type detection failed, try to extract from data URI or default to jpeg
      if (!mime || mime === 'UNKNOWN' || mime === null) {
        const mimeMatch = src.match(/data:image\/([^;]+)/);
        if (mimeMatch && mimeMatch[1]) {
          mime = mimeMatch[1].toLowerCase();
          if (mime === 'jpg') mime = 'jpeg';
        } else {
          // Default to jpeg if we can't determine
          mime = 'jpeg';
        }
      }
      
      processed++;
      if (progressCallback && total > 0) {
        const progress = Math.round((processed / total) * 100);
        progressCallback(progress, `Processing image ${processed} of ${total}...`);
      }
      
      return {src, mime, type, checked};
    }
  });

  const results = await Promise.all(promises);
  // Filter out null values (unchecked or invalid images)
  return results.filter(img => img !== null);
}


// Single fetch path: robust fetch with retry, timeout, and validation (non-empty + signature).
// Only returns when body is non-empty and passes validation; logs success only then.
const fetchImageInBackground = async (srcUrl, opts = {}) => {
  return fetchImageWithRetry(srcUrl, {
    timeoutMs: opts.timeoutMs ?? DEFAULT_TIMEOUT_MS,
    maxAttempts: opts.maxAttempts ?? DEFAULT_MAX_ATTEMPTS,
    signal: opts.signal
  });
};

// Concurrency cap for fetchImage message handlers (avoids CDN throttling / partial responses)
const MAX_CONCURRENT_FETCHES = 6;
let activeFetches = 0;
const fetchQueue = [];

function runWithConcurrencyLimit(fn) {
  return new Promise((resolve, reject) => {
    const run = () => {
      activeFetches++;
      fn()
        .then(resolve, reject)
        .finally(() => {
          activeFetches--;
          if (fetchQueue.length > 0) fetchQueue.shift()();
        });
    };
    if (activeFetches < MAX_CONCURRENT_FETCHES) run();
    else fetchQueue.push(run);
  });
}

const DOWNLOAD_STATE_BY_TAB_KEY = 'downloadStateByTab';
const AUTO_SCROLL_STATE_BY_TAB_KEY = 'autoScrollStateByTab';
const openPopupCountByTab = new Map();

const hasOpenPopupForTab = (tabId) => (openPopupCountByTab.get(tabId) || 0) > 0;

const saveTabStorageState = (storageKey, tabId, value) => {
  if (tabId == null) return;
  browser.storage.local.get(storageKey).then((result) => {
    const byTab = result[storageKey] || {};
    byTab[tabId] = value;
    return browser.storage.local.set({ [storageKey]: byTab });
  }).catch(() => {});
};

const clearTabStorageState = (storageKey, tabId) => {
  if (tabId == null) return;
  browser.storage.local.get(storageKey).then((result) => {
    const byTab = result[storageKey] || {};
    delete byTab[tabId];
    return browser.storage.local.set({ [storageKey]: byTab });
  }).catch(() => {});
};

// Clear a tab's download state in storage (so reopening that tab's popup won't show stale overlay)
const clearDownloadStateForTab = (tabId) => clearTabStorageState(DOWNLOAD_STATE_BY_TAB_KEY, tabId);
const clearAutoScrollStateForTab = (tabId) => clearTabStorageState(AUTO_SCROLL_STATE_BY_TAB_KEY, tabId);

// Handle individual image fetch requests (for CORS bypass)
browser.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (message.type === 'popupOverlayState') {
    if (message.tabId != null) {
      if (message.active) {
        setTabActionProgress(message.tabId, {
          progress: message.progress ?? null,
          label: message.label || 'Working...',
        });
      } else {
        resetTabActionIcon(message.tabId);
      }
    }
    return false;
  }

  if (message.type === 'autoScrollProgress') {
    const senderTabId = sender && sender.tab ? sender.tab.id : null;
    if (senderTabId != null) {
      const progress = message.progress ?? 5;
      const text = message.text || 'Scrolling page behind spoiler shield...';
      saveTabStorageState(AUTO_SCROLL_STATE_BY_TAB_KEY, senderTabId, {
        inProgress: true,
        progress,
        text,
        imageCount: message.imageCount || 0,
      });
      setTabActionProgress(senderTabId, { progress, label: 'Auto-Fetching Pages...' });
    }
    return false;
  }

  if (message.type === 'autoScrollComplete') {
    const senderTabId = sender && sender.tab ? sender.tab.id : null;
    if (senderTabId != null) {
      const status = message.error ? 'error' : (message.cancelled ? 'cancelled' : 'completed');
      saveTabStorageState(AUTO_SCROLL_STATE_BY_TAB_KEY, senderTabId, {
        inProgress: false,
        status,
        totalCount: message.totalCount ?? 0,
        loadedCount: message.loadedCount ?? 0,
        error: message.error || null,
      });
      if (!hasOpenPopupForTab(senderTabId)) {
        resetTabActionIcon(senderTabId);
      }
    }
    return false;
  }

  // Forward progress messages from content script to popup
  if (message.type === 'downloadProgress') {
    const senderTabId = sender && sender.tab ? sender.tab.id : null;
    // When download completed or error, clear that tab's state so reopening that tab's popup won't show overlay
    if (senderTabId != null) {
      if (message.progress >= 100 || message.error) {
        clearDownloadStateForTab(senderTabId);
        if (hasOpenPopupForTab(senderTabId) && message.progress >= 100 && !message.error) {
          setTabActionProgress(senderTabId, { progress: 100, label: message.text || 'Download complete!' });
        } else {
          resetTabActionIcon(senderTabId);
        }
      } else {
        setTabActionProgress(senderTabId, {
          progress: message.progress ?? 0,
          label: message.text || 'Downloading...',
        });
      }
    }
    // Explicitly forward to popup by sending a new message
    browser.runtime.sendMessage({
      type: 'downloadProgress',
      progress: message.progress,
      text: message.text,
      error: message.error
    }).catch(err => {
      console.warn('Background script: Could not forward progress message (popup might be closed):', err);
    });
    return false;
  }
  
  if (message.method === 'fetchImage') {
    const url = message.src;
    const index = message.index;
    (async () => {
      let responseSent = false;
      const safeSendResponse = (response) => {
        if (!responseSent) {
          responseSent = true;
          try {
            sendResponse(response);
          } catch (e) {
            console.error('Background script: Error sending response:', e);
          }
        }
      };

      try {
        const image = await runWithConcurrencyLimit(() => fetchImageInBackground(url));
        if (!image || !image.data) {
          safeSendResponse({ error: 'Invalid image data', errorDetail: { url, index } });
          return;
        }
        let mime = image.mime;
        if (!mime || mime === 'UNKNOWN' || mime === null) {
          const mimeMatch = image.data.match(/data:image\/([^;]+)/);
          if (mimeMatch && mimeMatch[1]) {
            mime = mimeMatch[1].toLowerCase();
            if (mime === 'jpg') mime = 'jpeg';
          } else {
            mime = 'jpeg';
            image.data = image.data.replace(/data:image\/[^;]+/, `data:image/${mime}`);
          }
        }
        console.log('Background script: Image fetched successfully, mime:', mime);
        safeSendResponse({ data: image.data, mime: mime });
      } catch (error) {
        const detail = error.detail || {};
        const indexLabel = index != null ? `image ${index + 1}` : 'image';
        const sizeInfo = detail.byteLength != null ? ` (${detail.byteLength} bytes)` : '';
        const attemptInfo = detail.attempt != null ? ` after ${detail.attempt} attempt(s)` : '';
        const errMsg = `${indexLabel}: ${error.message}${sizeInfo}${attemptInfo}`;
        console.error('Background script: Error fetching image', url, error.message, detail);
        safeSendResponse({
          error: errMsg,
          errorDetail: { url, index, byteLength: detail.byteLength, attempt: detail.attempt, reason: detail.reason }
        });
      }
    })();
    return true;
  }
  // Return false if we don't handle the message
  return false;
});

browser.runtime.onConnect.addListener(function(port) {
  if (port.name === 'popup') {
    let portTabId = null;
    port.onMessage.addListener((msg) => {
      if (msg && msg.type === 'initPopupPort' && msg.tabId != null && portTabId == null) {
        portTabId = msg.tabId;
        openPopupCountByTab.set(portTabId, (openPopupCountByTab.get(portTabId) || 0) + 1);
      }
    });
    port.onDisconnect.addListener(async () => {
      if (portTabId == null) return;
      const next = Math.max(0, (openPopupCountByTab.get(portTabId) || 1) - 1);
      if (next === 0) openPopupCountByTab.delete(portTabId);
      else openPopupCountByTab.set(portTabId, next);

      if (next === 0) {
        try {
          const [dlRes, scrollRes] = await Promise.all([
            browser.storage.local.get(DOWNLOAD_STATE_BY_TAB_KEY).catch(() => ({})),
            browser.storage.local.get(AUTO_SCROLL_STATE_BY_TAB_KEY).catch(() => ({})),
          ]);
          const dlActive = Boolean(dlRes?.[DOWNLOAD_STATE_BY_TAB_KEY]?.[portTabId]?.isDownloading);
          const scrollActive = Boolean(scrollRes?.[AUTO_SCROLL_STATE_BY_TAB_KEY]?.[portTabId]?.inProgress);
          if (!dlActive && !scrollActive) {
            resetTabActionIcon(portTabId);
          }
        } catch {
          resetTabActionIcon(portTabId);
        }
      }
    });
    return;
  }

  port.onMessage.addListener(async data => {
    
    if(data.method === 'getImagesData'){
      // Create progress callback that sends updates via port
      const progressCallback = (progress, text) => {
        port.postMessage({ 
          type: 'progress', 
          progress: progress,
          text: text 
        });
      };
      
      try {
        const images = await getImagesData(data.images, progressCallback);

        console.log('Sending Images data -')
        console.log(images)
        port.postMessage({ type: 'success', 'data': images });
      } catch (error) {
        console.error('Error processing images:', error);
        port.postMessage({ type: 'error', error: error.message });
      }
    }
  });
});

// Clear download and auto-scroll state if the user refreshes the page (navigates) or closes the tab
browser.tabs.onUpdated.addListener((tabId, changeInfo, tab) => {
  if (changeInfo.status === 'loading') {
    clearDownloadStateForTab(tabId);
    clearAutoScrollStateForTab(tabId);
    resetTabActionIcon(tabId);
  }
});

browser.tabs.onRemoved.addListener((tabId, removeInfo) => {
  clearDownloadStateForTab(tabId);
  clearAutoScrollStateForTab(tabId);
  openPopupCountByTab.delete(tabId);
  resetTabActionIcon(tabId);
});