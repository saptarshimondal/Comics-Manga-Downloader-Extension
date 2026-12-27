import { init, restoreAutoScrollOverlayFromStorage, clearIdleAutoScrollUi, resumeAutoScrollTracking, consumeFinishedAutoScrollStatus } from './controller';
import { setState, getState, notifyPopupOverlayState } from './model';
import DownloadView from './views/DownloadView';

(async function () {
	try {
		const tabs = await browser.tabs.query({ active: true, currentWindow: true });
		if (!tabs.length) return;
		const tabId = tabs[0].id;
		const pageUrl = tabs[0].url || '';
		// Set current tab so download state and progress are scoped to this tab only
		setState('currentTabId', tabId);

		// Register open popup port so background knows when popup closes
		if (browser.runtime && typeof browser.runtime.connect === 'function') {
			try {
				const popupPort = browser.runtime.connect({ name: 'popup' });
				popupPort.postMessage({ type: 'initPopupPort', tabId });
			} catch {}
		}

		// Restore download overlay only if this tab had an active download
		const restoredDownload = await DownloadView.restoreDownloadState(tabId);
		// Immediately restore auto-scroll progress overlay if active in storage
		const restoredFromStorage = await restoreAutoScrollOverlayFromStorage(tabId);
		if (!restoredDownload && !restoredFromStorage) {
			notifyPopupOverlayState(tabId, true, null, 'Scanning pages...');
		}

		// Inject content script using Manifest V3 API
		await browser.scripting.executeScript({
			target: { tabId },
			files: ['./content.bundle.js']
		});

		let scrollStatus = null;
		try {
			scrollStatus = await browser.tabs.sendMessage(tabId, { method: 'getAutoScrollStatus' });
		} catch {}

		let images;
		let title;
		if (scrollStatus && scrollStatus.inProgress) {
			resumeAutoScrollTracking(tabId, scrollStatus);
			images = [];
			title = await browser.tabs.sendMessage(tabId, { method: 'fetchTitle' });
		} else {
			if (restoredFromStorage) {
				clearIdleAutoScrollUi();
			}
			if (
				scrollStatus &&
				scrollStatus.lastResult &&
				!scrollStatus.lastResult.cancelled &&
				Array.isArray(scrollStatus.lastResult.images) &&
				scrollStatus.lastResult.images.length > 0
			) {
				images = scrollStatus.lastResult.images;
				title = scrollStatus.lastResult.title || await browser.tabs.sendMessage(tabId, { method: 'fetchTitle' });
			} else {
				images = await browser.tabs.sendMessage(tabId, { method: 'fetchImages' });
				title = await browser.tabs.sendMessage(tabId, { method: 'fetchTitle' });
			}
		}

		await init({ images, title, pageUrl });
		if (!scrollStatus || !scrollStatus.inProgress) {
			await consumeFinishedAutoScrollStatus(tabId);
		}
	} catch (e) {
		console.error(e.message);
		notifyPopupOverlayState(getState('currentTabId'), false);
	}
})();