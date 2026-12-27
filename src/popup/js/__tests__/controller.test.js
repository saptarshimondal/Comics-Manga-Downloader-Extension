/**
 * Controller tests for auto-detect toggle: default-on, persistence, OFF => no scan + all selected,
 * Rescan runs auto-detect even when OFF, toggling updates selection.
 */

const mockState = {};
const mockGetElementById = jest.fn().mockReturnValue({ textContent: '', style: { display: '' } });
const mockQuerySelector = jest.fn().mockReturnValue({ classList: { add: jest.fn(), remove: jest.fn() }, style: { display: '' } });
if (typeof global.document === 'undefined') {
	global.document = { getElementById: mockGetElementById, querySelector: mockQuerySelector };
}
const mockAutoDetectPages = jest.fn().mockReturnValue({
	confidence: 0.8,
	selected: [],
	reason: null,
});

const mockSaveAutoScrollState = jest.fn().mockResolvedValue(undefined);
const mockGetAutoScrollState = jest.fn().mockResolvedValue(null);
const mockClearAutoScrollState = jest.fn().mockResolvedValue(undefined);
const mockNotifyPopupOverlayState = jest.fn();

jest.mock('../model', () => ({
	getState: (key) => mockState[key],
	setState: (key, value) => {
		mockState[key] = value;
	},
	initState: jest.fn(({ images, title }) => {
		mockState.title = title;
		mockState.images = images || [];
		mockState.filteredImages = (images || []).map((img) => ({ ...img, checked: true }));
	}),
	getAppliedFiltersForPage: jest.fn(),
	saveAppliedFiltersForPage: jest.fn(),
	buildAppliedFiltersState: jest.fn(),
	saveAutoScrollState: (...a) => mockSaveAutoScrollState(...a),
	getAutoScrollState: (...a) => mockGetAutoScrollState(...a),
	clearAutoScrollState: (...a) => mockClearAutoScrollState(...a),
	notifyPopupOverlayState: (...a) => mockNotifyPopupOverlayState(...a),
}));

jest.mock('../../../utils/autoDetectPages', () => ({
	autoDetectPages: (...args) => mockAutoDetectPages(...args),
}));

const mockImagesRender = jest.fn();
const mockSelectAllRender = jest.fn();
const mockDownloadRender = jest.fn();

jest.mock('../views/ImagesView', () => ({ __esModule: true, default: { render: (...a) => mockImagesRender(...a), showLoader: jest.fn(), showError: jest.fn(), setSelectedDimensions: jest.fn(), addHandlerSelection: jest.fn(), addHandlerDownloadSingleImage: jest.fn(), addHandlerDimensionFilter: jest.fn() }, render: (...a) => mockImagesRender(...a) }));
jest.mock('../views/SelectAllCheckBoxView', () => ({ __esModule: true, default: { render: (...a) => mockSelectAllRender(...a), addHandlerSelectAll: jest.fn() }, render: (...a) => mockSelectAllRender(...a) }));
jest.mock('../views/DownloadView', () => ({
	__esModule: true,
	default: {
		render: (...a) => mockDownloadRender(...a),
		isDownloading: false,
		restoreDownloadState: jest.fn(),
		restorePreferredFormat: jest.fn(),
		addHandlerDownloader: jest.fn(),
	},
	render: (...a) => mockDownloadRender(...a),
}));
jest.mock('../views/SearchView', () => ({ __esModule: true, default: { addHandlerSearch: jest.fn(), addHandlerClearSearch: jest.fn() } }));

import {
	runAutoDetectAndApply,
	setAllSelectedAndRender,
	autoFetchAndScrollController,
	init,
	restoreAutoScrollOverlayFromStorage,
	clearIdleAutoScrollUi,
	resumeAutoScrollTracking,
} from '../controller';

describe('auto-detect controller', () => {
	const twoImages = [
		{ src: 'https://a.com/1.jpg', type: 'url', checked: true },
		{ src: 'https://a.com/2.jpg', type: 'url', checked: false },
	];

	beforeEach(() => {
		jest.clearAllMocks();
		Object.keys(mockState).forEach((k) => delete mockState[k]);
		mockState.filteredImages = [...twoImages];
		if (global.document) {
			global.document.getElementById = mockGetElementById;
			global.document.querySelector = mockQuerySelector;
		}
	});

	it('OFF => no auto scan: runAutoDetectAndApply(false) when autoDetectEnabled is false does not call autoDetectPages', () => {
		mockState.autoDetectEnabled = false;
		runAutoDetectAndApply(false);
		expect(mockAutoDetectPages).not.toHaveBeenCalled();
	});

	it('Rescan runs auto-detect even when OFF: runAutoDetectAndApply(true) when autoDetectEnabled is false calls autoDetectPages', () => {
		jest.useFakeTimers();
		mockState.autoDetectEnabled = false;
		runAutoDetectAndApply(true);
		jest.runAllTimers();
		expect(mockAutoDetectPages).toHaveBeenCalledWith(mockState.filteredImages);
		jest.useRealTimers();
	});

	it('When auto-detect ON, runAutoDetectAndApply(false) runs autoDetectPages', () => {
		jest.useFakeTimers();
		mockState.autoDetectEnabled = true;
		runAutoDetectAndApply(false);
		jest.runAllTimers();
		expect(mockAutoDetectPages).toHaveBeenCalledWith(mockState.filteredImages);
		jest.useRealTimers();
	});

	it('setAllSelectedAndRender sets all filteredImages to checked and persists', () => {
		mockState.currentPageUrl = 'https://example.com';
		setAllSelectedAndRender();
		const updated = mockState.filteredImages;
		expect(updated).toHaveLength(2);
		expect(updated.every((img) => img.checked === true)).toBe(true);
	});

	it('runAutoDetectAndApply with no filteredImages does not call autoDetectPages', () => {
		jest.useFakeTimers();
		mockState.filteredImages = [];
		mockState.autoDetectEnabled = true;
		runAutoDetectAndApply(false);
		jest.runAllTimers();
		expect(mockAutoDetectPages).not.toHaveBeenCalled();
		jest.useRealTimers();
	});
});

describe('autoFetchAndScrollController', () => {
	let elementMap;
	let overlayMock;

	beforeEach(() => {
		jest.clearAllMocks();
		Object.keys(mockState).forEach((k) => delete mockState[k]);
		mockState.currentTabId = 42;
		mockState.autoDetectEnabled = true;

		elementMap = {
			autoFetchScroll: { disabled: false, textContent: 'Auto-Fetch / Auto-Scroll' },
			autoDetectRescan: { disabled: false },
			autoDetectHint: { textContent: '', style: { display: '' } },
			autoFetchStatus: { textContent: '', className: 'auto-fetch-status', style: { display: 'none' } },
		};
		overlayMock = {
			textContent: '',
			style: { width: '', display: '' },
			classList: { add: jest.fn(), remove: jest.fn() },
		};
		global.document = {
			getElementById: jest.fn((id) => elementMap[id] || null),
			querySelector: jest.fn(() => overlayMock),
		};

		global.browser = {
			tabs: {
				query: jest.fn().mockResolvedValue([{ id: 42 }]),
				sendMessage: jest.fn(),
			},
			scripting: {
				executeScript: jest.fn().mockResolvedValue([]),
			},
			runtime: {
				onMessage: {
					addListener: jest.fn(),
					removeListener: jest.fn(),
				},
			},
		};
	});

	it('loads images into popup views, shows loaded x/x success message, and does not auto-download', async () => {
		const fetched = [
			{ src: 'https://cdn.example.com/01.jpg', type: 'url', width: 800, height: 1200 },
			{ src: 'https://cdn.example.com/02.jpg', type: 'url', width: 800, height: 1200 },
		];
		global.browser.tabs.sendMessage.mockResolvedValue({
			cancelled: false,
			images: fetched,
			title: 'Chapter 1',
		});
		mockAutoDetectPages.mockReturnValue({
			confidence: 0.9,
			selected: fetched,
			reason: null,
		});

		await autoFetchAndScrollController();

		expect(global.browser.scripting.executeScript).toHaveBeenCalledWith({
			target: { tabId: 42 },
			files: ['./content.bundle.js'],
		});
		expect(global.browser.tabs.sendMessage).toHaveBeenCalledWith(42, {
			method: 'autoScrollAndFetch',
		});
		expect(mockAutoDetectPages).toHaveBeenCalled();
		expect(mockImagesRender).toHaveBeenCalled();
		expect(mockSelectAllRender).toHaveBeenCalled();
		expect(mockDownloadRender).toHaveBeenCalled();
		expect(elementMap.autoFetchStatus.className).toBe('auto-fetch-status success');
		expect(elementMap.autoFetchStatus.textContent).toBe('Loaded 2/2 images (2 selected).');
		expect(elementMap.autoFetchStatus.style.display).toBe('block');
		expect(overlayMock.style.display).toBe('none');
	});

	it('shows warning status with loaded x/x count when some images have zero dimensions', async () => {
		const fetched = [
			{ src: 'https://cdn.example.com/01.jpg', type: 'url', width: 800, height: 1200 },
			{ src: 'https://cdn.example.com/02.jpg', type: 'url', width: 0, height: 0 },
		];
		global.browser.tabs.sendMessage.mockResolvedValue({
			cancelled: false,
			images: fetched,
			title: 'Chapter 1',
		});
		mockAutoDetectPages.mockReturnValue({
			confidence: 0.85,
			selected: fetched,
			reason: null,
		});

		await autoFetchAndScrollController();

		expect(elementMap.autoFetchStatus.className).toBe('auto-fetch-status warning');
		expect(elementMap.autoFetchStatus.textContent).toBe('Loaded 1/2 images (2 selected).');
	});

	it('shows failure status when 0 images are loaded', async () => {
		global.browser.tabs.sendMessage.mockResolvedValue({
			cancelled: false,
			images: [],
			title: 'Chapter 1',
		});

		await autoFetchAndScrollController();

		expect(elementMap.autoFetchStatus.className).toBe('auto-fetch-status error');
		expect(elementMap.autoFetchStatus.textContent).toBe('Auto-Fetch failed: loaded 0/0 images.');
		expect(overlayMock.style.display).toBe('none');
	});

	it('shows cancelled status and leaves existing images untouched when cancelled', async () => {
		global.browser.tabs.sendMessage.mockResolvedValue({
			cancelled: true,
			images: [],
			title: 'Chapter 1',
		});

		await autoFetchAndScrollController();

		expect(mockImagesRender).not.toHaveBeenCalled();
		expect(elementMap.autoFetchStatus.className).toBe('auto-fetch-status warning');
		expect(elementMap.autoFetchStatus.textContent).toBe('Auto-Fetch cancelled.');
		expect(overlayMock.style.display).toBe('none');
	});
});

describe('auto-scroll restoration across popup reopen', () => {
	let elementMap;
	let selectorMap;
	let registeredListener;

	beforeEach(() => {
		jest.clearAllMocks();
		Object.keys(mockState).forEach((k) => delete mockState[k]);
		clearIdleAutoScrollUi();
		mockState.currentTabId = 77;
		registeredListener = null;

		elementMap = {
			autoFetchScroll: { disabled: false, textContent: 'Auto-Fetch / Auto-Scroll', addEventListener: jest.fn() },
			autoDetectRescan: { disabled: false, addEventListener: jest.fn() },
			autoDetectToggle: { checked: true, addEventListener: jest.fn() },
			autoDetectHint: { textContent: '', style: { display: '' } },
			autoFetchStatus: { textContent: '', className: 'auto-fetch-status', style: { display: 'none' } },
		};
		selectorMap = {
			'#downloading_overlay': { style: { display: 'none' }, classList: { add: jest.fn(), remove: jest.fn() } },
			'#download_overlay_title': { textContent: '' },
			'#download_progress_fill': { style: { width: '0%' } },
			'#download_progress_text': { textContent: '' },
			'#download_error_message': { textContent: '', classList: { add: jest.fn(), remove: jest.fn() } },
			'#download_overlay_close': { style: { display: 'none' } },
			'#query': { value: '' },
		};
		global.document = {
			getElementById: jest.fn((id) => elementMap[id] || null),
			querySelector: jest.fn((sel) => selectorMap[sel] || null),
		};
		global.browser = {
			tabs: {
				sendMessage: jest.fn(),
			},
			runtime: {
				onMessage: {
					addListener: jest.fn((fn) => {
						registeredListener = fn;
					}),
					removeListener: jest.fn(),
				},
			},
		};
	});

	it('restores progress overlay from storage and keeps it visible during init() while auto-scrolling', async () => {
		mockGetAutoScrollState.mockResolvedValue({
			inProgress: true,
			progress: 48,
			text: 'Loading pages safely… (8 images detected)',
		});

		const restored = await restoreAutoScrollOverlayFromStorage(77);
		expect(restored).toBe(true);
		expect(selectorMap['#downloading_overlay'].style.display).toBe('flex');
		expect(selectorMap['#download_progress_fill'].style.width).toBe('48%');
		expect(selectorMap['#download_progress_text'].textContent).toBe('Loading pages safely… (8 images detected)');
		expect(elementMap.autoFetchScroll.disabled).toBe(true);

		await init({ images: [], title: 'Chapter 1', pageUrl: 'https://example.com/ch1' });

		// init() must keep the restored auto-scroll overlay visible and skip auto-detect
		expect(selectorMap['#downloading_overlay'].style.display).toBe('flex');
		expect(mockAutoDetectPages).not.toHaveBeenCalled();
	});

	it('updates live progress and populates images + status banner when reopened popup receives autoScrollComplete', async () => {
		const fetched = [
			{ src: 'https://cdn.example.com/01.jpg', type: 'url', width: 800, height: 1200 },
			{ src: 'https://cdn.example.com/02.jpg', type: 'url', width: 800, height: 1200 },
		];
		global.browser.tabs.sendMessage.mockResolvedValue({
			inProgress: false,
			lastResult: { cancelled: false, images: fetched, title: 'Chapter 1' },
		});
		mockAutoDetectPages.mockReturnValue({
			confidence: 0.92,
			selected: fetched,
			reason: null,
		});

		resumeAutoScrollTracking(77, { progress: 30, text: 'Scrolling...' });
		expect(selectorMap['#download_progress_fill'].style.width).toBe('30%');
		expect(typeof registeredListener).toBe('function');

		// Live progress update from content script
		registeredListener(
			{ type: 'autoScrollProgress', progress: 75, text: 'Loading pages safely… (2 images detected)' },
			{ tab: { id: 77 } }
		);
		expect(selectorMap['#download_progress_fill'].style.width).toBe('75%');
		expect(selectorMap['#download_progress_text'].textContent).toBe('Loading pages safely… (2 images detected)');

		// Completion event from content script
		await registeredListener(
			{ type: 'autoScrollComplete', cancelled: false, totalCount: 2, loadedCount: 2, error: null },
			{ tab: { id: 77 } }
		);
		// Flush async onComplete promise chain
		await new Promise((r) => setTimeout(r, 0));

		expect(mockClearAutoScrollState).toHaveBeenCalledWith(77);
		expect(mockImagesRender).toHaveBeenCalled();
		expect(elementMap.autoFetchStatus.className).toBe('auto-fetch-status success');
		expect(elementMap.autoFetchStatus.textContent).toBe('Loaded 2/2 images (2 selected).');
		expect(selectorMap['#downloading_overlay'].style.display).toBe('none');
		expect(elementMap.autoFetchScroll.disabled).toBe(false);
		expect(mockNotifyPopupOverlayState).toHaveBeenCalledWith(77, true, 30, 'Scrolling...');
		expect(mockNotifyPopupOverlayState).toHaveBeenCalledWith(77, true, 75, 'Loading pages safely… (2 images detected)');
		expect(mockNotifyPopupOverlayState).toHaveBeenCalledWith(77, false, null, '');
	});
});
