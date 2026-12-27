import ImagesView from './views/ImagesView';
import DownloadView from './views/DownloadView';
import SearchView from './views/SearchView';
import SelectAllCheckBoxView from './views/SelectAllCheckBoxView';
import { initState, getState, setState, getAppliedFiltersForPage, saveAppliedFiltersForPage, buildAppliedFiltersState, saveAutoScrollState, getAutoScrollState, clearAutoScrollState, notifyPopupOverlayState } from './model';
import { dump } from './helpers';
import { autoDetectPages } from '../../utils/autoDetectPages';

/** Persist current filters and image selection for the current page */
const persistAppliedFilters = async () => {
	const pageUrl = getState('currentPageUrl');
	if (!pageUrl) return;
	const data = buildAppliedFiltersState();
	await saveAppliedFiltersForPage(pageUrl, data);
};

/** Key for an image in the list (src|type). */
const imageKey = (img) => `${img.src}|${img.type || (img.src && img.src.startsWith('data') ? 'data' : 'url')}`;

let isAutoScrolling = false;
let activeAutoScrollListener = null;

const syncActionOverlay = (active, progress = null, label = '') => {
	notifyPopupOverlayState(getState('currentTabId'), active, progress, label);
};

const applyAutoDetectSelection = (filteredImages) => {
	const result = autoDetectPages(filteredImages);
	setState('autoDetectLastResult', result);

	const selectedKeysForLog = new Set(result.selected.map(imageKey));
	console.log('--- AUTO-DETECT RESULTS FOR LOADED IMAGES ---');
	filteredImages.forEach(img => {
		const isSelected = selectedKeysForLog.has(imageKey(img));
		console.log(`Image: ${img.src} | Dimensions: ${img.width}x${img.height} | Selected: ${isSelected}`);
	});
	console.log(`[autoDetectPages] best group ${result.debug?.winningGroupKey} count=${result.debug?.winningCount} confidence=${result.confidence.toFixed(2)} cohesion=${result.debug?.winningUrlCohesion} postPassRan=${result.debug?.postPassRan} spreadIncluded=${result.spreadIncludedCount}`);
	console.log('---------------------------------------------');

	const conf = result.confidence;
	const shouldPreselect = conf >= 0.45;
	const showLowConfidenceHint = conf >= 0.45 && conf < 0.70;

	let updated = filteredImages;
	if (shouldPreselect && result.selected && result.selected.length > 0) {
		const selectedKeys = new Set(result.selected.map(imageKey));
		updated = filteredImages.map((img) => ({
			...img,
			checked: selectedKeys.has(imageKey(img)),
		}));
		setState('filteredImages', updated);
		persistAppliedFilters();
	}

	const hintEl = document.getElementById('autoDetectHint');
	if (hintEl) {
		if (showLowConfidenceHint) {
			hintEl.textContent = 'Low confidence — check selection.';
			hintEl.style.display = '';
		} else {
			hintEl.textContent = '';
			hintEl.style.display = 'none';
		}
	}

	if (result.reason) console.log('[autoDetectPages]', result.reason);
	return updated;
};

/**
 * Run auto-detect on current filteredImages and apply preselection by confidence.
 * confidence >= 0.70: preselect detected pages, no hint.
 * 0.45 <= confidence < 0.70: preselect and show "Low confidence" hint.
 * confidence < 0.45: do not preselect; leave selection as-is (manual).
 * @param {boolean} force - If true, run even when auto-detect toggle is OFF (e.g. Rescan button).
 */
export const runAutoDetectAndApply = (force = false) => {
	const enabled = getState('autoDetectEnabled');
	if (!force && enabled === false) return;

	let filteredImages = getState('filteredImages') || [];
	if (!filteredImages.length) return;

	const rescanBtn = document.getElementById('autoDetectRescan');
	const overlay = document.querySelector('#downloading_overlay');
	const overlayTitle = document.querySelector('#download_overlay_title');
	const progressFill = document.querySelector('#download_progress_fill');
	const progressText = document.querySelector('#download_progress_text');
	const errorMsg = document.querySelector('#download_error_message');
	const closeBtn = document.querySelector('#download_overlay_close');

	if (rescanBtn) {
		rescanBtn.disabled = true;
		rescanBtn.textContent = 'Scanning...';
	}
	if (overlay && overlayTitle && progressText) {
		overlayTitle.textContent = 'Scanning pages...';
		progressText.textContent = 'Auto-detecting the pages...';
		if (progressFill) progressFill.style.width = '100%';
		if (errorMsg) {
			errorMsg.textContent = '';
			errorMsg.classList.remove('show');
		}
		if (closeBtn) closeBtn.style.display = 'none';
		overlay.classList.add('show');
		overlay.style.display = 'flex';
		syncActionOverlay(true, null, 'Scanning pages...');
	}

	setTimeout(() => {
		filteredImages = applyAutoDetectSelection(filteredImages);

		SelectAllCheckBoxView.render(filteredImages);
		ImagesView.render(filteredImages);
		DownloadView.render(filteredImages);

		if (rescanBtn) {
			rescanBtn.disabled = false;
			rescanBtn.textContent = 'Rescan';
		}
		if (overlay && !DownloadView.isDownloading && !isAutoScrolling) {
			overlay.classList.remove('show');
			overlay.style.display = 'none';
			syncActionOverlay(false);
		}
	}, 50);
};

/**
 * Set all filtered images to selected (checked) and re-render. Used when auto-detect is turned OFF.
 */
export const setAllSelectedAndRender = () => {
	let filteredImages = getState('filteredImages') || [];
	if (!filteredImages.length) return;
	filteredImages = filteredImages.map((img) => ({ ...img, checked: true }));
	setState('filteredImages', filteredImages);
	persistAppliedFilters();
	const hintEl = document.getElementById('autoDetectHint');
	if (hintEl) {
		hintEl.textContent = '';
		hintEl.style.display = 'none';
	}
	SelectAllCheckBoxView.render(filteredImages);
	ImagesView.render(filteredImages);
	DownloadView.render(filteredImages);
};

const imagesController = async function () {

	ImagesView.showLoader();

	const response = getState('filteredImages');

	if(!response){
		ImagesView.showError();
	}
	else if(!response.length){
		ImagesView.showError("No images found on this page!");
	}
	else{
		const images = response.filter(i => i.src !== "")
		SelectAllCheckBoxView.render(images)
		ImagesView.render(images);
		DownloadView.render(images);
	}
};


const imagesSelectionController = function (id, checkVal) {

	const images = getState('filteredImages');

	images[id].checked = checkVal;	

	setState('filteredImages', images);
	persistAppliedFilters();
	SelectAllCheckBoxView.render(images);
	DownloadView.render(images);
};


export const selectAllController = function (checkVal) {

	let images = getState('filteredImages');
	// Preserve all fields including optimization data
	images = images.map((img) => {
		const {src, type, originalSrc, width, height} = img;
		const result = {
			'src': src, 
			'type': type, 
			'checked': checkVal
		};
		// Preserve optimization data if available
		if (originalSrc) result.originalSrc = originalSrc;
		if (width) result.width = width;
		if (height) result.height = height;
		return result;
	})

	setState('filteredImages', images);

	persistAppliedFilters();
	SelectAllCheckBoxView.render(images);
	ImagesView.render(images);
	DownloadView.render(images);
}

const downloaderController = async function (baseName, downloadType, downloadFormat, progressCallback = ()=>{}) {

	try {
		const images = getState('filteredImages').filter(img => img.checked);
		const totalImages = images.length;

		if (totalImages === 0) {
			throw new Error('No images selected');
		}

		const [tab] = await browser.tabs.query({active: true, currentWindow: true});

		progressCallback(10, 'Injecting content script...');
		await browser.scripting.executeScript({
			target: { tabId: tab.id },
			files: ['./content.bundle.js']
		});

		progressCallback(20, 'Preparing images...');

		if (downloadType === 'browser') {
			// Browser download - PDF only (CBZ/ZIP use Direct download only)
			progressCallback(50, 'Opening print dialog...');
			await browser.tabs.sendMessage(tab.id, {
				"method": "generatePDF",
				"fileName": baseName,
				"downloadType": downloadType,
				"downloadFormat": "pdf",
				"images": images
			});
			progressCallback(100, 'Print dialog opened!');
		} else if (downloadFormat === 'cbz' || downloadFormat === 'zip') {
			// Archive (CBZ/ZIP) - always Direct download, content script builds zip
			progressCallback(5, 'Preparing to build archive...');
			await browser.tabs.sendMessage(tab.id, {
				"method": "generateArchive",
				"fileName": baseName,
				"downloadFormat": downloadFormat,
				"images": images
			}).then((response) => {
				console.log('Archive generation response:', response);
			}).catch((error) => {
				console.error('Error generating archive:', error);
				throw new Error(error.message || 'Unknown error');
			});
		} else {
			// PDF via JSPDF (Direct download)
			progressCallback(5, 'Preparing to process images...');
			browser.tabs.sendMessage(tab.id, {
				"method": "generatePDF",
				"fileName": baseName,
				"downloadType": downloadType,
				"downloadFormat": "pdf",
				"images": images
			}).then((response) => {
				console.log('PDF generation response:', response);
			}).catch((error) => {
				console.error('Error generating PDF:', error);
				throw new Error('Failed to generate PDF: ' + (error.message || 'Unknown error'));
			});
		}

	} catch(e) {
		console.error('Download error:', e);
		throw e;
	}

};


const applyFilters = function () {
	const query = getState('query') || '';
	const selectedDimensions = getState('selectedDimensionFilters') || [];
	const images = getState('images') || [];
	const imageDimensions = getState('imageDimensions') || {};

	// Apply query filter
	let filteredImages = images.filter(({src, type}) => {
		if(type === 'url'){
			return src.startsWith(query)
		}
		if(type === 'data'){
			return src;
		}
	});

	// Apply dimension filter (multiple dimensions)
	if (selectedDimensions.length > 0) {
		filteredImages = filteredImages.filter((img) => {
			// Use unique key (src|type) to look up dimension
			const imageKey = `${img.src}|${img.type}`;
			const dim = imageDimensions[imageKey];
			// Check if the dimension matches any of the selected dimensions
			// If dimension is not yet loaded (undefined), exclude it from filtered results
			return dim && selectedDimensions.includes(dim);
		});
	}

	// Preserve checked state from current filteredImages if they exist
	const currentFilteredImages = getState('filteredImages') || [];
	const checkedStateMap = new Map();
	currentFilteredImages.forEach(img => {
		checkedStateMap.set(`${img.src}|${img.type}`, img.checked);
	});

	// Map to filteredImages format with checked state (preserve existing checked state)
	// Also preserve originalSrc, width, height if they exist (optimization data from content script)
	filteredImages = filteredImages.map((img) => {
		const {src, type, originalSrc, width, height} = img;
		const key = `${src}|${type}`;
		const wasChecked = checkedStateMap.has(key) ? checkedStateMap.get(key) : true;
		const result = {'src': src, 'type': type, 'checked': wasChecked};
		// Preserve optimization data if available
		if (originalSrc) result.originalSrc = originalSrc;
		if (width) result.width = width;
		if (height) result.height = height;
		return result;
	});

	setState('filteredImages', filteredImages);
	ImagesView.render(filteredImages);
	SelectAllCheckBoxView.render(filteredImages);
	DownloadView.render(filteredImages);
}

export const searchController = function (e) {
	setState('query', e.target.value);
	applyFilters();
	persistAppliedFilters();
}

export const clearSearchController = function (){
	setState('query', '');
}

export const dimensionFilterController = function (selectedDimensions) {
	setState('selectedDimensionFilters', selectedDimensions);
	applyFilters();
	persistAppliedFilters();
}


export const downloadSingleImageController = async function (url) {

	const image = await fetch(url)
  	const imageBlob = await image.blob()
  	const imageURL = URL.createObjectURL(imageBlob)

  	const title = getState('title');

  	return {title, imageURL};
}


const setAutoFetchStatus = (type, message) => {
	const statusEl = document.getElementById('autoFetchStatus');
	if (!statusEl) return;
	if (!type) {
		statusEl.textContent = '';
		statusEl.className = 'auto-fetch-status';
		statusEl.style.display = 'none';
		return;
	}
	statusEl.textContent = message;
	statusEl.className = `auto-fetch-status ${type}`;
	statusEl.style.display = 'block';
};

const showAutoScrollOverlay = (progress = 5, text = 'Scrolling page behind spoiler shield...') => {
	const autoFetchBtn = document.getElementById('autoFetchScroll');
	const rescanBtn = document.getElementById('autoDetectRescan');
	const overlay = document.querySelector('#downloading_overlay');
	const overlayTitle = document.querySelector('#download_overlay_title');
	const progressFill = document.querySelector('#download_progress_fill');
	const progressText = document.querySelector('#download_progress_text');
	const errorMsg = document.querySelector('#download_error_message');
	const closeBtn = document.querySelector('#download_overlay_close');

	if (autoFetchBtn) {
		autoFetchBtn.disabled = true;
		autoFetchBtn.textContent = 'Auto-Scrolling...';
	}
	if (rescanBtn) rescanBtn.disabled = true;

	if (overlay && overlayTitle && progressText) {
		overlayTitle.textContent = 'Auto-Fetching Pages...';
		progressText.textContent = text || 'Scrolling page behind spoiler shield...';
		if (progressFill) progressFill.style.width = `${progress ?? 5}%`;
		if (errorMsg) {
			errorMsg.textContent = '';
			errorMsg.classList.remove('show');
		}
		if (closeBtn) closeBtn.style.display = 'none';
		overlay.classList.add('show');
		overlay.style.display = 'flex';
		syncActionOverlay(true, progress ?? 5, text || 'Auto-Fetching Pages...');
	}
};

const detachAutoScrollListener = () => {
	if (activeAutoScrollListener && typeof browser !== 'undefined' && browser.runtime && browser.runtime.onMessage) {
		browser.runtime.onMessage.removeListener(activeAutoScrollListener);
	}
	activeAutoScrollListener = null;
};

const resetAutoScrollControls = () => {
	isAutoScrolling = false;
	const autoFetchBtn = document.getElementById('autoFetchScroll');
	const rescanBtn = document.getElementById('autoDetectRescan');
	if (autoFetchBtn) {
		autoFetchBtn.disabled = false;
		autoFetchBtn.textContent = 'Auto-Fetch / Auto-Scroll';
	}
	if (rescanBtn) rescanBtn.disabled = false;
};

const hideAutoScrollOverlayIfIdle = () => {
	const overlay = document.querySelector('#downloading_overlay');
	if (overlay && !DownloadView.isDownloading && !isAutoScrolling) {
		overlay.classList.remove('show');
		overlay.style.display = 'none';
		syncActionOverlay(false);
	}
};

const showAutoScrollErrorOverlay = (errorMessage) => {
	syncActionOverlay(false);
	const overlay = document.querySelector('#downloading_overlay');
	const overlayTitle = document.querySelector('#download_overlay_title');
	const progressText = document.querySelector('#download_progress_text');
	const errorMsg = document.querySelector('#download_error_message');
	const closeBtn = document.querySelector('#download_overlay_close');
	if (overlay && errorMsg && progressText) {
		if (overlayTitle) overlayTitle.textContent = 'Auto-Fetch Failed';
		progressText.textContent = 'Could not complete auto-scroll.';
		errorMsg.textContent = errorMessage || 'Please scroll manually and click Rescan.';
		errorMsg.classList.add('show');
		if (closeBtn) closeBtn.style.display = 'inline-block';
		overlay.classList.add('show', 'show-close');
		overlay.style.display = 'flex';
	}
};

const applyAutoScrollStatusBanner = (totalCount, loadedCount, selectedCount) => {
	if (totalCount === 0 || loadedCount === 0) {
		setAutoFetchStatus('error', `Auto-Fetch failed: loaded ${loadedCount}/${totalCount} images.`);
	} else if (loadedCount < totalCount) {
		setAutoFetchStatus('warning', `Loaded ${loadedCount}/${totalCount} images (${selectedCount} selected).`);
	} else {
		setAutoFetchStatus('success', `Loaded ${loadedCount}/${totalCount} images (${selectedCount} selected).`);
	}
};

const applyAutoScrollResult = async (response) => {
	if (!response || response.busy) {
		isAutoScrolling = false;
		hideAutoScrollOverlayIfIdle();
		return;
	}

	if (response.error) {
		setAutoFetchStatus('error', `Auto-Fetch failed: ${response.error} (loaded 0/0 images).`);
		isAutoScrolling = false;
		showAutoScrollErrorOverlay(response.error);
		return;
	}

	if (response.cancelled) {
		setAutoFetchStatus('warning', 'Auto-Fetch cancelled.');
		isAutoScrolling = false;
		hideAutoScrollOverlayIfIdle();
		return;
	}

	const freshImages = Array.isArray(response.images) ? response.images : [];
	const freshTitle = response.title != null ? response.title : getState('title');
	const savedQuery = getState('query') || '';
	const savedDimensions = getState('selectedDimensionFilters') || [];

	initState({ images: freshImages, title: freshTitle });
	setState('query', savedQuery);
	setState('selectedDimensionFilters', savedDimensions);
	setState('filteredImages', []); // Ensure newly discovered images default to checked on applyFilters

	applyFilters();

	let filteredImages = getState('filteredImages') || [];
	if (getState('autoDetectEnabled') !== false && filteredImages.length > 0) {
		filteredImages = applyAutoDetectSelection(filteredImages);
	} else {
		persistAppliedFilters();
	}

	SelectAllCheckBoxView.render(filteredImages);
	ImagesView.render(filteredImages);
	DownloadView.render(filteredImages);

	if (!filteredImages.length) {
		await imagesController();
	}

	const totalCount = freshImages.length;
	const loadedCount = freshImages.filter((img) => Number(img.width) > 0 && Number(img.height) > 0).length;
	const selectedCount = filteredImages.filter((img) => img.checked).length;
	applyAutoScrollStatusBanner(totalCount, loadedCount, selectedCount);

	isAutoScrolling = false;
	hideAutoScrollOverlayIfIdle();
};

const attachAutoScrollMessageListener = (tabId, { onComplete } = {}) => {
	detachAutoScrollListener();
	if (typeof browser === 'undefined' || !browser.runtime || !browser.runtime.onMessage) return;

	const progressFill = document.querySelector('#download_progress_fill');
	const progressText = document.querySelector('#download_progress_text');

	activeAutoScrollListener = (message, sender) => {
		const senderTabId = sender && sender.tab ? sender.tab.id : null;
		if (senderTabId != null && senderTabId !== tabId) return false;
		if (message && message.type === 'autoScrollProgress') {
			if (progressFill && message.progress != null) {
				progressFill.style.width = `${message.progress}%`;
			}
			if (progressText && message.text) {
				progressText.textContent = message.text;
			}
			syncActionOverlay(true, message.progress ?? null, message.text || 'Auto-Fetching Pages...');
		} else if (message && message.type === 'autoScrollComplete' && typeof onComplete === 'function') {
			onComplete(message);
		}
		return false;
	};
	browser.runtime.onMessage.addListener(activeAutoScrollListener);
};

/**
 * Restore the auto-scroll overlay immediately from persisted storage before content script queries.
 */
export const restoreAutoScrollOverlayFromStorage = async (tabId) => {
	if (tabId == null) return false;
	const saved = await getAutoScrollState(tabId);
	if (saved && saved.inProgress) {
		isAutoScrolling = true;
		showAutoScrollOverlay(saved.progress ?? 5, saved.text || 'Scrolling page behind spoiler shield...');
		return true;
	}
	return false;
};

/**
 * Clear in-progress popup UI state if storage showed inProgress but the tab already finished.
 */
export const clearIdleAutoScrollUi = () => {
	detachAutoScrollListener();
	resetAutoScrollControls();
};

/**
 * Re-attach live progress and completion tracking when popup reopens mid-scroll.
 */
export const resumeAutoScrollTracking = (tabId, status = {}) => {
	isAutoScrolling = true;
	setAutoFetchStatus(null);
	showAutoScrollOverlay(status.progress ?? 5, status.text || 'Scrolling page behind spoiler shield...');

	attachAutoScrollMessageListener(tabId, {
		onComplete: async (completionMsg) => {
			detachAutoScrollListener();
			try {
				await clearAutoScrollState(tabId);
				if (completionMsg && completionMsg.error) {
					await applyAutoScrollResult({ error: completionMsg.error });
					return;
				}
				if (completionMsg && completionMsg.cancelled) {
					await applyAutoScrollResult({ cancelled: true });
					return;
				}
				let result = null;
				try {
					const statusRes = await browser.tabs.sendMessage(tabId, { method: 'getAutoScrollStatus' });
					if (statusRes && statusRes.lastResult) {
						result = statusRes.lastResult;
					}
				} catch {}
				if (!result) {
					const images = await browser.tabs.sendMessage(tabId, { method: 'fetchImages' });
					const title = await browser.tabs.sendMessage(tabId, { method: 'fetchTitle' });
					result = { cancelled: false, images, title };
				}
				await applyAutoScrollResult(result);
			} catch (err) {
				setAutoFetchStatus('error', `Auto-Fetch failed: ${err.message || 'Could not complete auto-scroll'} (loaded 0/0 images).`);
				isAutoScrolling = false;
				showAutoScrollErrorOverlay(err.message);
			} finally {
				resetAutoScrollControls();
			}
		},
	});
};

/**
 * If auto-scroll completed while the popup was closed, show the status banner once and clear storage.
 */
export const consumeFinishedAutoScrollStatus = async (tabId) => {
	if (tabId == null || isAutoScrolling) return;
	const saved = await getAutoScrollState(tabId);
	if (!saved || saved.inProgress || !saved.status) return;
	await clearAutoScrollState(tabId);

	if (saved.status === 'cancelled') {
		setAutoFetchStatus('warning', 'Auto-Fetch cancelled.');
		return;
	}
	if (saved.status === 'error') {
		setAutoFetchStatus('error', `Auto-Fetch failed: ${saved.error || 'Could not complete auto-scroll'} (loaded 0/0 images).`);
		return;
	}
	if (saved.status === 'completed') {
		const filteredImages = getState('filteredImages') || [];
		const selectedCount = filteredImages.filter((img) => img.checked).length;
		applyAutoScrollStatusBanner(saved.totalCount ?? 0, saved.loadedCount ?? 0, selectedCount);
	}
};

/**
 * Auto-scroll the active tab behind a Spoiler Shield to trigger lazy-loaded images,
 * refresh the popup image list + auto-detect, and show a loaded x/x status banner
 * so the user can review and manually click Download.
 */
export const autoFetchAndScrollController = async () => {
	if (isAutoScrolling || DownloadView.isDownloading) return;
	isAutoScrolling = true;

	setAutoFetchStatus(null);
	showAutoScrollOverlay(5, 'Scrolling page behind spoiler shield...');

	let tabId = getState('currentTabId');

	try {
		if (tabId == null) {
			const tabs = await browser.tabs.query({ active: true, currentWindow: true });
			if (!tabs || !tabs.length) throw new Error('No active tab found');
			tabId = tabs[0].id;
			setState('currentTabId', tabId);
		}

		await saveAutoScrollState(tabId, {
			inProgress: true,
			progress: 5,
			text: 'Scrolling page behind spoiler shield...',
			imageCount: 0,
		});

		attachAutoScrollMessageListener(tabId);

		await browser.scripting.executeScript({
			target: { tabId },
			files: ['./content.bundle.js'],
		});

		const response = await browser.tabs.sendMessage(tabId, {
			method: 'autoScrollAndFetch',
		});

		await clearAutoScrollState(tabId);
		await applyAutoScrollResult(response);
	} catch (error) {
		console.error('Auto-Fetch / Auto-Scroll failed:', error);
		if (tabId != null) await clearAutoScrollState(tabId);
		setAutoFetchStatus('error', `Auto-Fetch failed: ${error.message || 'Could not complete auto-scroll'} (loaded 0/0 images).`);
		isAutoScrolling = false;
		showAutoScrollErrorOverlay(error.message);
	} finally {
		detachAutoScrollListener();
		resetAutoScrollControls();
	}
};

export const init = async function ({ images, title, pageUrl }) {
	setState('currentPageUrl', pageUrl || '');

	initState({ images, title });

	const saved = pageUrl ? await getAppliedFiltersForPage(pageUrl) : null;
	if (saved) {
		setState('query', saved.query || '');
		setState('selectedDimensionFilters', Array.isArray(saved.selectedDimensionFilters) ? saved.selectedDimensionFilters : []);
		setState('autoDetectEnabled', saved.autoDetectEnabled !== false);
	} else {
		setState('autoDetectEnabled', true);
	}

	applyFilters();

	let autoDetectRan = false;
	if (saved && saved.imageSelection && typeof saved.imageSelection === 'object') {
		let filteredImages = getState('filteredImages') || [];
		filteredImages = filteredImages.map((img) => {
			const key = `${img.src}|${img.type || (img.src.startsWith('data') ? 'data' : 'url')}`;
			if (Object.prototype.hasOwnProperty.call(saved.imageSelection, key)) {
				return { ...img, checked: !!saved.imageSelection[key] };
			}
			return img;
		});
		setState('filteredImages', filteredImages);
	} else if (!isAutoScrolling && getState('autoDetectEnabled') !== false) {
		runAutoDetectAndApply();
		autoDetectRan = true;
	}

	// Restore download state first, before rendering
	await DownloadView.restoreDownloadState();
	// Restore user's preferred "Download as" format (CBZ/PDF/ZIP) from storage; skip if dropdown disabled (download in progress)
	await DownloadView.restorePreferredFormat();

	if (!autoDetectRan && !DownloadView.isDownloading && !isAutoScrolling) {
		const overlay = document.querySelector('#downloading_overlay');
		if (overlay) {
			overlay.classList.remove('show');
			overlay.style.display = 'none';
		}
		syncActionOverlay(false);
	}

	// Sync URL filter input and dimension filter UI from state
	const queryInput = document.querySelector('#query');
	if (queryInput) queryInput.value = getState('query') || '';
	ImagesView.setSelectedDimensions(getState('selectedDimensionFilters') || []);

	// Sync auto-detect toggle and wire handlers: persist on change; toggle OFF => all selected, toggle ON => run auto-detect once
	const autoDetectToggle = document.getElementById('autoDetectToggle');
	if (autoDetectToggle) {
		autoDetectToggle.checked = getState('autoDetectEnabled') !== false;
		autoDetectToggle.addEventListener('change', () => {
			const enabled = autoDetectToggle.checked;
			setState('autoDetectEnabled', enabled);
			persistAppliedFilters();
			if (enabled) {
				runAutoDetectAndApply();
			} else {
				setAllSelectedAndRender();
			}
		});
	}
	const autoDetectRescan = document.getElementById('autoDetectRescan');
	if (autoDetectRescan) {
		autoDetectRescan.addEventListener('click', () => runAutoDetectAndApply(true));
	}
	const autoFetchScrollBtn = document.getElementById('autoFetchScroll');
	if (autoFetchScrollBtn) {
		autoFetchScrollBtn.addEventListener('click', () => autoFetchAndScrollController());
	}

	imagesController();
	ImagesView.addHandlerSelection(imagesSelectionController);
	ImagesView.addHandlerDownloadSingleImage(downloadSingleImageController);
	ImagesView.addHandlerDimensionFilter(dimensionFilterController);
	SelectAllCheckBoxView.addHandlerSelectAll(selectAllController);
	DownloadView.addHandlerDownloader(downloaderController);
	SearchView.addHandlerSearch(searchController);
	SearchView.addHandlerClearSearch(clearSearchController);
};