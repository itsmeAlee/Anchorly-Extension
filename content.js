// Anchorly - Content Script
// Phase 2.5: Per-Chat Isolation + SPA Navigation Detection

(function () {
    'use strict';

    console.log("Anchorly: Initializing...");

    // --- Constants & Config ---
    const STORAGE_KEY_PREFIX = "anchorly_anchors_";
    const REHYDRATION_DELAY = 800;
    const URL_CHECK_INTERVAL = 500;
    const URL_CHANGE_DEBOUNCE = 300;

    // --- State ---
    let anchors = [];
    let currentPageKey = null;
    let lastUrl = location.href;
    let shadowRoot = null;
    let anchorlyTab = null;
    let anchorlyStream = null;
    let floatingLabel = null;
    let pinButton = null;
    let pinForm = null;
    let pinFormInput = null;
    let overlay = null;
    let currentSelectionRange = null;
    let pendingAnchor = null;
    let isStreamVisible = false;
    let hideStreamTimeout = null;
    let hideLabelTimeout = null;
    let mutationObserver = null;
    let rehydrationPending = false;
    let urlChangeDebounceTimeout = null;

    // --- Initialization ---
    function init() {
        createShadowDOM();

        // Set initial page key
        currentPageKey = getPageKey();
        console.log("Anchorly: Initial page key:", currentPageKey);

        // Initial load
        setTimeout(() => {
            loadAnchorsForCurrentPage();
        }, 1500);

        setupSelectionListener();
        setupSPANavigationDetection();
        setupMutationObserver();
        setupCrossTabSync();
    }

    // --- Shadow DOM Setup ---
    function createShadowDOM() {
        const host = document.createElement('div');
        host.id = 'anchorly-host';
        document.body.appendChild(host);

        shadowRoot = host.attachShadow({ mode: 'open' });

        // Inject Styles
        const styleLink = document.createElement('link');
        styleLink.rel = 'stylesheet';
        styleLink.href = chrome.runtime.getURL('styles.css');
        shadowRoot.appendChild(styleLink);

        // === OVERLAY ===
        overlay = document.createElement('div');
        overlay.className = 'anchorly-overlay';
        overlay.addEventListener('click', closePinForm);
        shadowRoot.appendChild(overlay);

        // === STATE 1: Idle Tab ===
        anchorlyTab = document.createElement('div');
        anchorlyTab.className = 'anchorly-tab';
        anchorlyTab.innerText = 'Anchorly';
        anchorlyTab.addEventListener('mouseenter', showStream);
        anchorlyTab.addEventListener('click', showStream);
        shadowRoot.appendChild(anchorlyTab);

        // === STATE 2: Blue Line Stream ===
        anchorlyStream = document.createElement('div');
        anchorlyStream.className = 'anchorly-stream';
        anchorlyStream.addEventListener('mouseenter', () => {
            clearTimeout(hideStreamTimeout);
        });
        anchorlyStream.addEventListener('mouseleave', scheduleHideStream);
        shadowRoot.appendChild(anchorlyStream);

        // === FLOATING LABEL ===
        floatingLabel = document.createElement('div');
        floatingLabel.className = 'anchorly-floating-label';
        floatingLabel.addEventListener('mouseenter', () => {
            clearTimeout(hideLabelTimeout);
        });
        floatingLabel.addEventListener('mouseleave', hideFloatingLabel);
        shadowRoot.appendChild(floatingLabel);

        // === Pin Button ===
        pinButton = document.createElement('button');
        pinButton.className = 'pin-button';
        pinButton.innerHTML = '📌 Pin';
        pinButton.addEventListener('mousedown', (e) => {
            e.preventDefault();
            e.stopPropagation();
        });
        pinButton.addEventListener('click', handlePinClick);
        shadowRoot.appendChild(pinButton);

        // === Pinning Form ===
        pinForm = document.createElement('div');
        pinForm.className = 'pin-form';
        pinForm.innerHTML = `
            <input type="text" class="pin-form-input" placeholder="Chapter Name..." maxlength="50" />
            <div class="pin-form-actions">
                <button class="pin-form-btn cancel">Cancel</button>
                <button class="pin-form-btn ok">OK</button>
            </div>
        `;
        pinFormInput = pinForm.querySelector('.pin-form-input');
        pinForm.querySelector('.cancel').addEventListener('click', closePinForm);
        pinForm.querySelector('.ok').addEventListener('click', confirmPin);
        pinFormInput.addEventListener('keydown', (e) => {
            if (e.key === 'Enter') {
                e.preventDefault();
                confirmPin();
            } else if (e.key === 'Escape') {
                closePinForm();
            }
        });
        pinForm.addEventListener('mousedown', (e) => e.stopPropagation());
        shadowRoot.appendChild(pinForm);
    }

    // --- SPA Navigation Detection ---
    function setupSPANavigationDetection() {
        // Method 1: Intercept History API (pushState, replaceState)
        const originalPushState = history.pushState;
        const originalReplaceState = history.replaceState;

        history.pushState = function (...args) {
            originalPushState.apply(this, args);
            onPossibleUrlChange('pushState');
        };

        history.replaceState = function (...args) {
            originalReplaceState.apply(this, args);
            onPossibleUrlChange('replaceState');
        };

        // Method 2: Listen for popstate (back/forward navigation)
        window.addEventListener('popstate', () => {
            onPossibleUrlChange('popstate');
        });

        // Method 3: Polling fallback for edge cases
        setInterval(() => {
            if (location.href !== lastUrl) {
                onPossibleUrlChange('polling');
            }
        }, URL_CHECK_INTERVAL);

        console.log("Anchorly: SPA navigation detection active");
    }

    function onPossibleUrlChange(source) {
        const newUrl = location.href;

        if (newUrl === lastUrl) return;

        // Debounce rapid changes
        clearTimeout(urlChangeDebounceTimeout);
        urlChangeDebounceTimeout = setTimeout(() => {
            handleUrlChange(newUrl, source);
        }, URL_CHANGE_DEBOUNCE);
    }

    function handleUrlChange(newUrl, source) {
        console.log("Anchorly: URL changed via", source);
        console.log("Anchorly: From:", lastUrl);
        console.log("Anchorly: To:", newUrl);

        lastUrl = newUrl;

        // Get new page key
        const newPageKey = getPageKey();

        // Check if this is actually a different "chat" or page
        if (newPageKey === currentPageKey) {
            console.log("Anchorly: Same page key, no action needed");
            return;
        }

        console.log("Anchorly: New page key:", newPageKey);
        currentPageKey = newPageKey;

        // Clear current state and load new
        handleChatSwitch();
    }

    function handleChatSwitch() {
        console.log("Anchorly: Switching chat context...");

        // 1. Clear current minimap
        clearMinimap();

        // 2. Close any open UI
        closePinForm();
        hideFloatingLabel();
        hideStream();

        // 3. Reset selection
        currentSelectionRange = null;
        if (pinButton) pinButton.classList.remove('visible');

        // 4. Load anchors for new page (with delay for SPA content to load)
        setTimeout(() => {
            loadAnchorsForCurrentPage();
        }, 1000);
    }

    function clearMinimap() {
        // Clear anchors array
        anchors = [];

        // Clear stream content
        if (anchorlyStream) {
            anchorlyStream.innerHTML = '';
            const empty = document.createElement('div');
            empty.className = 'anchorly-empty';
            empty.innerHTML = 'No<br>pins<br>yet';
            anchorlyStream.appendChild(empty);
        }

        // Remove any existing anchor spans from the page
        const existingAnchors = document.querySelectorAll('.vibe-anchor');
        existingAnchors.forEach(el => el.remove());

        console.log("Anchorly: Minimap cleared");
    }

    // --- Floating Label Logic ---
    function showFloatingLabel(anchor, markerElement) {
        if (!floatingLabel || !markerElement) return;

        clearTimeout(hideLabelTimeout);

        const markerRect = markerElement.getBoundingClientRect();

        floatingLabel.innerText = anchor.customLabel || anchor.textSnippet || 'Anchor ' + anchor.label;

        const top = markerRect.top + markerRect.height / 2;
        const right = window.innerWidth - markerRect.left + 8;

        floatingLabel.style.top = top + 'px';
        floatingLabel.style.right = right + 'px';
        floatingLabel.style.transform = 'translateY(-50%)';

        floatingLabel.classList.add('visible');
    }

    function hideFloatingLabel() {
        clearTimeout(hideLabelTimeout);
        hideLabelTimeout = setTimeout(() => {
            if (floatingLabel) {
                floatingLabel.classList.remove('visible');
            }
        }, 100);
    }

    // --- MutationObserver ---
    function setupMutationObserver() {
        mutationObserver = new MutationObserver((mutations) => {
            let hasSignificantChange = false;

            for (const mutation of mutations) {
                if (mutation.addedNodes.length > 0) {
                    for (const node of mutation.addedNodes) {
                        if (node.nodeType === Node.ELEMENT_NODE &&
                            !node.id?.includes('anchorly') &&
                            node.textContent?.trim().length > 20) {
                            hasSignificantChange = true;
                            break;
                        }
                    }
                }
                if (hasSignificantChange) break;
            }

            if (hasSignificantChange && !rehydrationPending && anchors.length > 0) {
                rehydrationPending = true;
                setTimeout(() => {
                    rehydrateAnchors();
                    rehydrationPending = false;
                }, REHYDRATION_DELAY);
            }
        });

        mutationObserver.observe(document.body, {
            childList: true,
            subtree: true
        });
    }

    // --- Cross-Tab Synchronization ---
    function setupCrossTabSync() {
        chrome.storage.onChanged.addListener((changes, areaName) => {
            // Only listen to local storage changes
            if (areaName !== 'local') return;

            // Get the storage key for current page
            const key = STORAGE_KEY_PREFIX + currentPageKey;

            // Check if our page's data changed
            if (!changes[key]) return;

            const { oldValue, newValue } = changes[key];

            // Skip if data hasn't actually changed (compare lengths as quick check)
            if (oldValue && newValue &&
                JSON.stringify(oldValue) === JSON.stringify(newValue)) {
                return;
            }

            console.log("Anchorly: Cross-tab sync detected change");

            // Update local anchors array
            if (newValue && Array.isArray(newValue)) {
                anchors = newValue.filter(a => a && a.id && a.label);
                console.log("Anchorly: Synced", anchors.length, "anchors from another tab");

                // Refresh UI
                rehydrateAnchors();
                renderMarkers();
            } else {
                // Data was cleared in another tab
                anchors = [];
                renderMarkers();
            }
        });

        console.log("Anchorly: Cross-tab sync listener active");
    }

    // --- Stream Visibility ---
    function showStream() {
        if (isStreamVisible) return;
        isStreamVisible = true;
        clearTimeout(hideStreamTimeout);

        anchorlyTab.classList.add('hidden');
        anchorlyStream.classList.add('visible');
    }

    function scheduleHideStream() {
        clearTimeout(hideStreamTimeout);
        hideStreamTimeout = setTimeout(() => {
            hideStream();
        }, 500);
    }

    function hideStream() {
        isStreamVisible = false;
        if (anchorlyStream) anchorlyStream.classList.remove('visible');
        if (anchorlyTab) anchorlyTab.classList.remove('hidden');
        hideFloatingLabel();
    }

    // --- Page Indexing ---
    function getPageKey() {
        const url = window.location.href;
        const pathname = window.location.pathname;

        // ChatGPT: /c/[conversation-id] or /g/[gpt-id]/c/[conversation-id]
        if (url.includes("chat.openai.com") || url.includes("chatgpt.com")) {
            const match = pathname.match(/\/c\/([a-zA-Z0-9-]+)/);
            if (match) {
                return "chatgpt_" + match[1];
            }
            return "chatgpt_new";
        }

        // Claude: /chat/[conversation-id]
        if (url.includes("claude.ai")) {
            const match = pathname.match(/\/chat\/([a-zA-Z0-9-]+)/);
            if (match) {
                return "claude_" + match[1];
            }
            return "claude_new";
        }

        // Gemini: Uses first user message hash
        if (url.includes("gemini.google.com/app")) {
            const userMessage = document.querySelector('div[data-message-author-role="user"]');
            if (userMessage) {
                const text = userMessage.textContent.substring(0, 30);
                let hash = 0;
                for (let i = 0; i < text.length; i++) {
                    hash = (hash << 5) - hash + text.charCodeAt(i);
                    hash |= 0;
                }
                return "gemini_" + Math.abs(hash);
            }
            // Check URL for conversation ID
            const match = pathname.match(/\/app\/([a-zA-Z0-9]+)/);
            if (match && match[1] !== 'app') {
                return "gemini_" + match[1];
            }
            return "gemini_new";
        }

        // Default: origin + pathname
        return location.origin + pathname;
    }

    // --- XPath ---
    function getXPath(element) {
        if (!element) return null;

        if (element.id && !element.id.includes('vibe-anchor')) {
            return `//*[@id="${element.id}"]`;
        }

        if (element === document.body) {
            return '/html/body';
        }

        let path = '';
        let current = element;

        while (current && current.nodeType === Node.ELEMENT_NODE) {
            let index = 1;
            let sibling = current.previousSibling;

            while (sibling) {
                if (sibling.nodeType === Node.ELEMENT_NODE &&
                    sibling.nodeName === current.nodeName) {
                    index++;
                }
                sibling = sibling.previousSibling;
            }

            const tagName = current.nodeName.toLowerCase();
            path = `/${tagName}[${index}]${path}`;
            current = current.parentNode;
        }

        return path;
    }

    function evaluateXPath(xpath) {
        if (!xpath) return null;

        try {
            const result = document.evaluate(
                xpath,
                document,
                null,
                XPathResult.FIRST_ORDERED_NODE_TYPE,
                null
            );
            return result.singleNodeValue;
        } catch (e) {
            return null;
        }
    }

    // --- Storage (Isolated by Page Key) ---
    function saveAnchorsForCurrentPage() {
        if (!currentPageKey) {
            currentPageKey = getPageKey();
        }

        const key = STORAGE_KEY_PREFIX + currentPageKey;
        const data = {};

        const validAnchors = anchors.filter(a => a && a.id && a.label);

        data[key] = validAnchors.map(a => ({
            id: a.id,
            label: a.label,
            textSnippet: a.textSnippet || '',
            customLabel: a.customLabel || null,
            xpath: a.xpath || null,
            textOffset: a.textOffset || 0,
            contextBefore: a.contextBefore || '',
            contextAfter: a.contextAfter || ''
        }));

        chrome.storage.local.set(data);
        console.log("Anchorly: Saved", validAnchors.length, "anchors for", currentPageKey);
    }

    function loadAnchorsForCurrentPage() {
        currentPageKey = getPageKey();
        const key = STORAGE_KEY_PREFIX + currentPageKey;

        console.log("Anchorly: Loading anchors for", currentPageKey);

        chrome.storage.local.get([key], (result) => {
            const saved = result[key];
            if (saved && Array.isArray(saved) && saved.length > 0) {
                anchors = saved.filter(a => a && a.id && a.label);
                console.log("Anchorly: Loaded", anchors.length, "anchors");

                if (anchors.length > 0) {
                    rehydrateAnchors();
                }
                renderMarkers();
            } else {
                console.log("Anchorly: No saved anchors for this chat");
                anchors = [];
                renderMarkers();
            }
        });
    }

    // --- Rehydration (with Context Validation) ---
    function rehydrateAnchors() {
        if (!anchors || anchors.length === 0) return;

        console.log("Anchorly: Rehydrating", anchors.length, "anchors...");

        let count = 0;

        anchors.forEach((anchor) => {
            if (!anchor || !anchor.id) return;

            // Already in DOM
            if (document.getElementById(anchor.id)) {
                anchor.restored = true;
                count++;
                return;
            }

            let targetNode = null;
            let validated = false;

            // Strategy 1: XPath with context validation
            if (anchor.xpath) {
                const xpathNode = evaluateXPath(anchor.xpath);
                if (xpathNode) {
                    // Validate: check if context matches
                    if (anchor.contextAfter) {
                        const nodeText = getTextContent(xpathNode);
                        if (nodeText && nodeText.includes(anchor.contextAfter.substring(0, 10))) {
                            targetNode = xpathNode;
                            validated = true;
                        }
                    } else {
                        // No context to validate, trust XPath
                        targetNode = xpathNode;
                    }
                }
            }

            // Strategy 2: Search by contextAfter (most precise for cross-tab)
            if (!targetNode && anchor.contextAfter && anchor.contextAfter.length >= 5) {
                targetNode = findTextInPage(anchor.contextAfter);
                if (targetNode) validated = true;
            }

            // Strategy 3: Fallback to textSnippet
            if (!targetNode && anchor.textSnippet) {
                targetNode = findTextInPage(anchor.textSnippet);
            }

            // Insert anchor span
            if (targetNode) {
                const span = createAnchorSpan(anchor.id);

                try {
                    if (targetNode.nodeType === Node.TEXT_NODE && targetNode.parentNode) {
                        targetNode.parentNode.insertBefore(span, targetNode);
                        anchor.element = span;
                        anchor.restored = true;
                        count++;
                    } else if (targetNode.nodeType === Node.ELEMENT_NODE) {
                        targetNode.insertBefore(span, targetNode.firstChild);
                        anchor.element = span;
                        anchor.restored = true;
                        count++;
                    }
                } catch (err) { }
            }
        });

        console.log("Anchorly: Rehydrated " + count + "/" + anchors.length);
    }

    // Helper: Get text content from a node
    function getTextContent(node) {
        if (!node) return '';
        if (node.nodeType === Node.TEXT_NODE) {
            return node.textContent || '';
        }
        return node.textContent || node.innerText || '';
    }

    function createAnchorSpan(id) {
        const span = document.createElement('span');
        span.className = 'vibe-anchor';
        span.dataset.vibeId = id;
        span.id = id;
        span.style.cssText = 'width:0;height:0;opacity:0;display:inline-block;position:relative;';
        return span;
    }

    function findTextInPage(searchText) {
        if (!searchText || searchText.length < 3) return null;

        const normalizedSearch = searchText.trim().toLowerCase().replace(/\s+/g, ' ').substring(0, 25);

        try {
            const walker = document.createTreeWalker(
                document.body,
                NodeFilter.SHOW_TEXT,
                {
                    acceptNode: (node) => {
                        const parent = node.parentElement;
                        if (!parent) return NodeFilter.FILTER_SKIP;
                        if (parent.id === 'anchorly-host') return NodeFilter.FILTER_REJECT;
                        if (parent.closest('#anchorly-host')) return NodeFilter.FILTER_REJECT;

                        const tag = parent.tagName;
                        if (tag === 'SCRIPT' || tag === 'STYLE' || tag === 'NOSCRIPT') {
                            return NodeFilter.FILTER_REJECT;
                        }
                        if (node.textContent && node.textContent.trim().length > 2) {
                            return NodeFilter.FILTER_ACCEPT;
                        }
                        return NodeFilter.FILTER_SKIP;
                    }
                }
            );

            let node;
            while ((node = walker.nextNode())) {
                const nodeText = node.textContent.toLowerCase().replace(/\s+/g, ' ');
                if (nodeText.includes(normalizedSearch)) {
                    return node;
                }
            }
        } catch (e) { }

        return null;
    }

    // --- Anchor Engine ---
    function handlePinClick(e) {
        if (!currentSelectionRange) return;

        const range = currentSelectionRange;
        const rect = range.getBoundingClientRect();

        const anchorId = "vibe-anchor-" + Date.now();
        const label = anchors.length + 1;
        const selectedText = range.toString();

        let xpath = null;
        const startContainer = range.startContainer;
        if (startContainer) {
            if (startContainer.nodeType === Node.TEXT_NODE && startContainer.parentElement) {
                xpath = getXPath(startContainer.parentElement);
            } else if (startContainer.nodeType === Node.ELEMENT_NODE) {
                xpath = getXPath(startContainer);
            }
        }

        // Capture context before and after the selection for precise rehydration
        let contextBefore = '';
        let contextAfter = '';

        try {
            if (startContainer && startContainer.nodeType === Node.TEXT_NODE) {
                const fullText = startContainer.textContent || '';
                const startOffset = range.startOffset;
                const endOffset = range.endOffset;

                // Get 10 chars before the selection
                contextBefore = fullText.substring(Math.max(0, startOffset - 10), startOffset);

                // Get 15 chars after the selection
                contextAfter = fullText.substring(endOffset, endOffset + 15);

                // If contextAfter is short, try to get more from next sibling
                if (contextAfter.length < 10 && startContainer.nextSibling) {
                    const nextText = startContainer.nextSibling.textContent || '';
                    contextAfter += nextText.substring(0, 15 - contextAfter.length);
                }
            }
        } catch (e) { }

        const span = createAnchorSpan(anchorId);

        pendingAnchor = {
            id: anchorId,
            label: label,
            element: span,
            textSnippet: selectedText.substring(0, 50),
            customLabel: null,
            range: range.cloneRange(),
            xpath: xpath,
            textOffset: range.startOffset,
            contextBefore: contextBefore.trim(),
            contextAfter: contextAfter.trim()
        };

        pinButton.classList.remove('visible');

        pinForm.style.top = (rect.top - 10) + 'px';
        pinForm.style.left = (rect.left + rect.width / 2) + 'px';
        pinForm.classList.add('visible');
        overlay.classList.add('active');

        setTimeout(() => {
            pinFormInput.value = '';
            pinFormInput.focus();
        }, 50);
    }

    function confirmPin() {
        if (!pendingAnchor) return;

        pendingAnchor.customLabel = pinFormInput.value.trim() || null;

        try {
            pendingAnchor.range.insertNode(pendingAnchor.element);
        } catch (err) {
            closePinForm();
            return;
        }

        anchors.push({
            id: pendingAnchor.id,
            label: pendingAnchor.label,
            element: pendingAnchor.element,
            textSnippet: pendingAnchor.textSnippet,
            customLabel: pendingAnchor.customLabel,
            xpath: pendingAnchor.xpath,
            textOffset: pendingAnchor.textOffset,
            contextBefore: pendingAnchor.contextBefore,
            contextAfter: pendingAnchor.contextAfter,
            restored: true
        });

        renderMarkers();
        saveAnchorsForCurrentPage(); // Save only to current page key
        closePinForm();

        window.getSelection().removeAllRanges();
        currentSelectionRange = null;

        showStream();
        console.log("Anchorly: Created anchor #" + pendingAnchor.label + " for", currentPageKey);
    }

    function closePinForm() {
        if (pinForm) pinForm.classList.remove('visible');
        if (overlay) overlay.classList.remove('active');
        pendingAnchor = null;
        if (pinFormInput) pinFormInput.value = '';
    }

    function renderMarkers() {
        if (!anchorlyStream) return;

        anchorlyStream.innerHTML = '';
        anchorlyStream.classList.remove('scrollable');

        if (!anchors || anchors.length === 0) {
            const empty = document.createElement('div');
            empty.className = 'anchorly-empty';
            empty.innerHTML = 'No<br>pins<br>yet';
            anchorlyStream.appendChild(empty);
            return;
        }

        anchors.forEach((anchor) => {
            if (!anchor || !anchor.label) return;

            const marker = document.createElement('div');
            marker.className = 'anchor-marker';
            marker.innerText = anchor.label;

            marker.addEventListener('mouseenter', () => {
                showFloatingLabel(anchor, marker);
            });

            marker.addEventListener('mouseleave', () => {
                hideLabelTimeout = setTimeout(hideFloatingLabel, 150);
            });

            marker.addEventListener('click', (e) => {
                e.stopPropagation();
                jumpToAnchor(anchor);
            });

            anchorlyStream.appendChild(marker);
        });

        // Check if scrolling is needed - if so, align to top instead of center
        requestAnimationFrame(() => {
            if (anchorlyStream.scrollHeight > anchorlyStream.clientHeight) {
                anchorlyStream.classList.add('scrollable');
            }
        });
    }

    function jumpToAnchor(anchor) {
        if (!anchor || !anchor.id) return;

        console.log("Anchorly: Jumping to #" + anchor.label);

        let element = document.getElementById(anchor.id);

        if (!element) {
            let targetNode = null;

            if (anchor.xpath) {
                targetNode = evaluateXPath(anchor.xpath);
            }

            if (!targetNode && anchor.textSnippet) {
                targetNode = findTextInPage(anchor.textSnippet);
            }

            if (targetNode) {
                const span = createAnchorSpan(anchor.id);
                try {
                    if (targetNode.nodeType === Node.TEXT_NODE && targetNode.parentNode) {
                        targetNode.parentNode.insertBefore(span, targetNode);
                    } else if (targetNode.nodeType === Node.ELEMENT_NODE) {
                        targetNode.insertBefore(span, targetNode.firstChild);
                    }
                    element = span;
                    anchor.element = span;
                    anchor.restored = true;
                } catch (err) { }
            }
        }

        if (element) {
            element.scrollIntoView({ behavior: "smooth", block: "center" });

            const parent = element.parentElement;
            if (parent) {
                const originalBg = parent.style.backgroundColor;
                parent.style.transition = 'background-color 0.3s ease';
                parent.style.backgroundColor = 'rgba(0, 191, 255, 0.3)';
                setTimeout(() => {
                    parent.style.backgroundColor = originalBg || '';
                }, 1500);
            }
        }
    }

    // --- Event Listeners ---
    function setupSelectionListener() {
        document.addEventListener('selectionchange', () => {
            if (!pinForm || !pinButton) return;
            if (pinForm.classList.contains('visible')) return;

            const selection = window.getSelection();
            if (selection && selection.toString().trim().length > 0 && selection.rangeCount > 0) {
                const range = selection.getRangeAt(0);
                currentSelectionRange = range;

                const rect = range.getBoundingClientRect();

                if (rect.width > 0 && rect.height > 0) {
                    pinButton.style.top = (rect.top - 8) + 'px';
                    pinButton.style.left = (rect.left + rect.width / 2) + 'px';
                    pinButton.classList.add('visible');
                }
            } else {
                pinButton.classList.remove('visible');
                currentSelectionRange = null;
            }
        });

        document.addEventListener('scroll', () => {
            if (!pinForm || !pinButton) return;

            if (pinForm.classList.contains('visible') && pendingAnchor && pendingAnchor.range) {
                try {
                    const rect = pendingAnchor.range.getBoundingClientRect();
                    pinForm.style.top = (rect.top - 10) + 'px';
                    pinForm.style.left = (rect.left + rect.width / 2) + 'px';
                } catch (e) { }
            } else if (currentSelectionRange && pinButton.classList.contains('visible')) {
                try {
                    const rect = currentSelectionRange.getBoundingClientRect();
                    pinButton.style.top = (rect.top - 8) + 'px';
                    pinButton.style.left = (rect.left + rect.width / 2) + 'px';
                } catch (e) { }
            }
        }, { passive: true });

        document.addEventListener('mousedown', (e) => {
            if (!pinForm || !pinButton) return;
            if (pinForm.classList.contains('visible')) return;

            if (!e.composedPath().some(el => el.id === 'anchorly-host')) {
                setTimeout(() => {
                    const selection = window.getSelection();
                    if (!selection || !selection.toString().trim()) {
                        pinButton.classList.remove('visible');
                    }
                }, 100);
            }
        });
    }

    // Start
    init();

})();
