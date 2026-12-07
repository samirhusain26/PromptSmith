/**
 * PromptSmith - Content Script (FAB Edition)
 *
 * Injects a draggable floating polish button (plus persona menu chevron) into
 * ChatGPT, Claude, and Gemini. Styles live in styles.css. Never logs prompt text.
 */

(function () {
    'use strict';

    const CHEVRON_SVG = '<svg width="10" height="10" viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M6 15L12 9L18 15" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"/></svg>';

    let PERSONAS = null;

    async function loadPersonas() {
        try {
            PERSONAS = (await import(chrome.runtime.getURL('prompts.js'))).PERSONAS;
        } catch (error) {
            console.error('[PromptSmith] Failed to load personas; using fallback.');
            const broken = 'Error: Could not load personas. Please reload the page.';
            PERSONAS = {
                editor: { icon: '✨', label: 'Editor', description: 'Clarity, structure, and professional tone using CO-STAR.', instruction: broken },
                brainstormer: { icon: '🗣️', label: 'Brainstormer', description: 'Divergent ideation, role-storming, and ranked evaluation.', instruction: broken },
                developer: { icon: '💻', label: 'Developer', description: 'Structured code prompts with XML tags and examples.', instruction: broken },
                thinker: { icon: '🧠', label: 'Thinker', description: 'Deep reasoning, Chain of Thought, and evidence standards.', instruction: broken },
                custom: { icon: '⚙️', label: 'Custom', description: 'Write your own instructions.', instruction: '[CUSTOM_PROMPT_PLACEHOLDER]' },
            };
        }
    }

    const CONFIG = {
        MARKER_ATTR: 'data-lpp-injected',
        DEBOUNCE_DELAY: 300,
        FAB_OFFSET: 8, // px gap from the input box
        DRAG_MAX_DISTANCE: 240, // px: a dragged spot further than this from the composer is ignored
        UNDO_MS: 6000,
    };

    // Selectors are scoped to each site's composer; never match arbitrary contenteditables.
    // containerSelector: the composer's visible rounded box, which the button attaches to.
    const SITE_CONFIGS = {
        chatgpt: {
            label: 'ChatGPT',
            hostname: ['chat.openai.com', 'chatgpt.com'],
            inputSelectors: [
                'div#prompt-textarea[contenteditable="true"]', // ProseMirror composer (signed in)
                'textarea#prompt-textarea',
                'form textarea#mobile-composer-prompt', // seen Dec 2026, signed out, all widths
                'form[data-type="unified-composer"] textarea',
            ],
            containerSelector: 'form',
        },
        claude: {
            label: 'Claude',
            hostname: ['claude.ai'],
            inputSelectors: [
                'div[contenteditable="true"][enterkeyhint="enter"]',
                'fieldset div.ProseMirror[contenteditable="true"]',
                'fieldset div[contenteditable="true"]',
            ],
            containerSelector: 'fieldset, form',
        },
        gemini: {
            label: 'Gemini',
            hostname: ['gemini.google.com'],
            inputSelectors: [
                'rich-textarea div[contenteditable="true"]',
                'rich-textarea .ql-editor',
            ],
            containerSelector: '.text-input-field, fieldset.input-area-fieldset', // seen Dec 2026
        },
    };

    // ============================================================
    // STATE
    // ============================================================

    let currentSite = null;
    let currentPersona = 'editor';
    let customPersonaPrompts = {};
    let debounceTimer = null;
    let busy = false;
    let activeRequestId = null; // the in-flight polish; a response for any other id is ignored
    let hintSeen = true;        // storage.local hintSeen, loaded in init()

    let rootElement = null;   // .lpp-root: holds fab, menu, status
    let fabElement = null;    // .lpp-fab wrapper
    let mainButton = null;
    let moreButton = null;
    let closeButton = null;
    let hiddenOnTab = false;  // × clicked: hidden until reload or the keyboard shortcut
    let siteDisabled = false; // "Hide on this site" (enabledSites[site] === false)
    let lastFabRect = null;   // where the button last was, for toasts shown after it hides
    let menuElement = null;
    let statusElement = null;
    let tipElement = null;    // persona-name tooltip (hover/focus), needed when the label collapses
    let hintElement = null;   // first-use callout

    let lastInputElement = null;
    let fabResizeObserver = null;
    let trackerHandler = null;
    let fabDragOffset = null; // { left, top } once the user dragged; persisted per site
    let isDragging = false;

    const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
    const darkScheme = window.matchMedia('(prefers-color-scheme: dark)');

    // ============================================================
    // INPUT HELPERS
    // ============================================================

    function detectSite() {
        const hostname = window.location.hostname;
        for (const [siteName, config] of Object.entries(SITE_CONFIGS)) {
            if (config.hostname.some(h => hostname === h || hostname.endsWith('.' + h))) return siteName;
        }
        return null;
    }

    function findInputElement() {
        if (!currentSite) return null;
        for (const selector of SITE_CONFIGS[currentSite].inputSelectors) {
            const element = document.querySelector(selector);
            if (element && isElementVisible(element)) return element;
        }
        return null;
    }

    function isElementVisible(element) {
        const style = window.getComputedStyle(element);
        const rect = element.getBoundingClientRect();
        return style.display !== 'none' && style.visibility !== 'hidden' && rect.width > 0 && rect.height > 0;
    }

    function getInputText(input) {
        if (input.tagName === 'TEXTAREA') return input.value;
        return input.innerText || input.textContent || '';
    }

    /** The user's non-empty selection inside the input, with a function to re-select it. */
    function getSelectionTarget(input) {
        if (input.tagName === 'TEXTAREA') {
            const start = input.selectionStart;
            const end = input.selectionEnd;
            if (end <= start) return null;
            const text = input.value.slice(start, end);
            return { text, select: () => (input.value.slice(start, end) === text ? (input.setSelectionRange(start, end), true) : false) };
        }
        const sel = window.getSelection();
        if (!sel.rangeCount || sel.isCollapsed) return null;
        const range = sel.getRangeAt(0).cloneRange();
        if (!input.contains(range.commonAncestorContainer)) return null;
        const text = range.toString();
        return {
            text,
            // Editors may re-render nodes; refuse to write if the saved range no longer holds the same text.
            select: () => {
                if (range.toString() !== text) return false;
                sel.removeAllRanges();
                sel.addRange(range);
                return true;
            },
        };
    }

    function selectAll(input) {
        if (input.tagName === 'TEXTAREA') {
            input.select();
        } else {
            const range = document.createRange();
            range.selectNodeContents(input);
            const sel = window.getSelection();
            sel.removeAllRanges();
            sel.addRange(range);
        }
        return true;
    }

    /** Replace the current selection (default: all input text) with newText, via undo-friendly insertText. */
    function setInputText(input, newText, select = selectAll) {
        try {
            input.focus();
            if (!select(input)) return false;
            if (document.execCommand('insertText', false, newText)) return true;
            if (input.tagName === 'TEXTAREA') {
                input.setRangeText(newText, input.selectionStart, input.selectionEnd, 'end');
            } else {
                const range = window.getSelection().getRangeAt(0);
                range.deleteContents();
                range.insertNode(document.createTextNode(newText));
            }
            input.dispatchEvent(new Event('input', { bubbles: true }));
            return true;
        } catch (error) {
            console.error('[PromptSmith] Could not update the input field.');
            return false;
        }
    }

    // ============================================================
    // THEME (follow the host page, else the OS)
    // ============================================================

    function hostTheme() {
        const html = document.documentElement;
        const body = document.body;
        if (html.classList.contains('dark') || html.dataset.mode === 'dark' || body.classList.contains('dark-theme')) return 'dark';
        if (html.classList.contains('light') || html.dataset.mode === 'light' || body.classList.contains('light-theme')) return 'light';
        const scheme = getComputedStyle(html).colorScheme;
        if (scheme === 'dark' || scheme === 'light') return scheme;
        return darkScheme.matches ? 'dark' : 'light';
    }

    function applyTheme() {
        if (rootElement) rootElement.dataset.lppTheme = hostTheme();
    }

    // ============================================================
    // FAB, MENU, STATUS
    // ============================================================

    function persona() {
        return PERSONAS[currentPersona] || PERSONAS.editor;
    }

    function updatePersonaUI() {
        if (!mainButton) return;
        const p = persona();
        mainButton.querySelector('.lpp-fab-icon').textContent = p.icon;
        mainButton.querySelector('.lpp-fab-label').textContent = busy ? 'Cancel' : p.label;
        mainButton.setAttribute('aria-label', busy ? 'Cancel polishing' : `Polish prompt with ${p.label}`);
        tipElement.textContent = busy ? 'Cancel (Esc)' : `Polish with ${p.label} · right-click or ▴ for personas`;
        if (lastInputElement) positionFAB(lastInputElement); // width changes with the label
    }

    // ── First-use hint ──

    function showHint() {
        if (hintSeen || fabElement.hidden || hintElement.matches(':popover-open')) return;
        hintElement.showPopover({ source: fabElement });
    }

    function dismissHint() {
        if (hintElement?.matches(':popover-open')) hintElement.hidePopover();
        if (hintSeen) return;
        hintSeen = true;
        chrome.storage.local.set({ hintSeen: true }).catch(() => {});
    }

    function createUI() {
        rootElement = document.createElement('div');
        rootElement.className = 'lpp-root';
        rootElement.setAttribute(CONFIG.MARKER_ATTR, 'true');
        rootElement.dataset.lppSite = currentSite;

        fabElement = document.createElement('div');
        fabElement.className = 'lpp-fab';
        fabElement.hidden = true; // shown once attached to a visible composer

        mainButton = document.createElement('button');
        mainButton.type = 'button';
        mainButton.className = 'lpp-fab-main';
        mainButton.innerHTML = '<span class="lpp-fab-icon" aria-hidden="true"></span><span class="lpp-fab-label" aria-hidden="true"></span>';

        // Persona name on hover/focus; the visible label collapses to icon-only at narrow widths.
        tipElement = document.createElement('div');
        tipElement.className = 'lpp-tip';
        tipElement.id = 'lpp-tip';
        tipElement.setAttribute('popover', 'hint');
        tipElement.setAttribute('role', 'tooltip');
        // The first-use hint already says it all; don't stack the tooltip on it.
        tipElement.addEventListener('beforetoggle', (e) => {
            if (e.newState === 'open' && hintElement.matches(':popover-open')) e.preventDefault();
        });
        if ('interestForElement' in HTMLButtonElement.prototype) {
            mainButton.setAttribute('interestfor', 'lpp-tip');
            mainButton.setAttribute('aria-describedby', 'lpp-tip');
        } else {
            // shortcut: no interestfor (Chrome < 149) falls back to a title tooltip, not shown on focus.
            new MutationObserver(() => { mainButton.title = tipElement.textContent; }).observe(tipElement, { childList: true });
        }

        hintElement = document.createElement('div');
        hintElement.className = 'lpp-hint';
        hintElement.setAttribute('popover', 'manual');
        hintElement.setAttribute('role', 'note');
        hintElement.innerHTML = '<span>Click to polish · ▴ personas · × hide · Alt+Shift+P</span><button type="button" class="lpp-hint-close" aria-label="Dismiss tip"><span aria-hidden="true">×</span></button>';
        hintElement.addEventListener('mousedown', e => e.preventDefault());
        hintElement.addEventListener('click', (e) => {
            e.stopPropagation();
            dismissHint();
        });

        moreButton = document.createElement('button');
        moreButton.type = 'button';
        moreButton.className = 'lpp-fab-more';
        moreButton.id = 'lpp-menu-trigger';
        moreButton.setAttribute('aria-label', 'Choose persona');
        moreButton.setAttribute('aria-haspopup', 'menu');
        moreButton.setAttribute('aria-expanded', 'false');
        moreButton.setAttribute('aria-controls', 'lpp-menu');
        moreButton.innerHTML = CHEVRON_SVG;

        closeButton = document.createElement('button');
        closeButton.type = 'button';
        closeButton.className = 'lpp-fab-close';
        closeButton.setAttribute('aria-label', 'Hide PromptSmith on this tab');
        closeButton.title = 'Hide until reload (Alt+Shift+P brings it back)';
        closeButton.innerHTML = '<span aria-hidden="true">×</span>';
        closeButton.addEventListener('click', (e) => {
            e.preventDefault();
            e.stopPropagation();
            hiddenOnTab = true;
            hideStatus();
            refreshVisibility();
            returnFocus();
        });

        // Keep focus and the text selection in the chat input when clicked with a mouse.
        for (const b of [mainButton, moreButton, closeButton]) b.addEventListener('mousedown', e => e.preventDefault());

        mainButton.addEventListener('click', (e) => {
            e.preventDefault();
            e.stopPropagation();
            if (isDragging) return; // click right after a drag
            if (busy) cancelPolish();
            else polishCurrentInput();
        });
        mainButton.addEventListener('contextmenu', (e) => {
            e.preventDefault();
            e.stopPropagation();
            // On macOS contextmenu fires before mouseup, and that mouseup would light-dismiss the menu.
            if (e.buttons) window.addEventListener('pointerup', () => setTimeout(() => toggleMenu(mainButton)), { once: true, capture: true });
            else toggleMenu(mainButton);
        });
        mainButton.addEventListener('pointerdown', onDragStart);

        moreButton.addEventListener('click', (e) => {
            e.preventDefault();
            e.stopPropagation();
            toggleMenu(moreButton);
        });
        moreButton.addEventListener('keydown', (e) => {
            if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
                e.preventDefault();
                if (!menuElement.matches(':popover-open')) toggleMenu(moreButton);
                focusMenuItem(e.key === 'ArrowUp' ? -1 : 0);
            }
        });

        fabElement.append(mainButton, moreButton, closeButton);
        // Escape hands focus back to the composer (the menu handles its own Escape first).
        fabElement.addEventListener('keydown', (e) => {
            if (e.key === 'Escape') returnFocus();
        });

        menuElement = document.createElement('div');
        menuElement.className = 'lpp-menu';
        menuElement.id = 'lpp-menu';
        menuElement.popover = 'auto';
        menuElement.setAttribute('role', 'menu');
        menuElement.setAttribute('aria-labelledby', 'lpp-menu-trigger');
        menuElement.addEventListener('keydown', onMenuKeydown);
        menuElement.addEventListener('toggle', (e) => {
            moreButton.setAttribute('aria-expanded', String(e.newState === 'open'));
            if (e.newState === 'open') {
                const items = menuItems();
                (items.find(i => i.getAttribute('aria-checked') === 'true') || items[0]).focus({ preventScroll: true });
            }
        });

        // Persistent live region so screen readers hear status updates.
        statusElement = document.createElement('div');
        statusElement.className = 'lpp-status';
        statusElement.setAttribute('role', 'status');

        rootElement.append(fabElement, menuElement, statusElement, tipElement, hintElement);
        document.body.appendChild(rootElement);
        applyTheme();
        updatePersonaUI();
    }

    function menuItems() {
        return [...menuElement.querySelectorAll('[role^="menuitem"]')];
    }

    function focusMenuItem(index) {
        const items = menuItems();
        items.at(index % items.length)?.focus();
    }

    function buildMenu() {
        menuElement.replaceChildren();
        for (const [key, p] of Object.entries(PERSONAS)) {
            const item = document.createElement('button');
            item.type = 'button';
            item.tabIndex = -1;
            item.className = 'lpp-menu-item';
            item.setAttribute('role', 'menuitemradio');
            item.setAttribute('aria-checked', String(key === currentPersona));
            item.innerHTML = '<span class="lpp-item-icon" aria-hidden="true"></span><span class="lpp-item-text"><span class="lpp-item-label"></span><span class="lpp-item-desc"></span></span>';
            item.querySelector('.lpp-item-icon').textContent = p.icon;
            item.querySelector('.lpp-item-label').textContent = p.label;
            item.querySelector('.lpp-item-desc').textContent = p.description || '';
            item.addEventListener('click', () => {
                currentPersona = key;
                chrome.storage.sync.set({ activePersona: key }).catch(() => {});
                updatePersonaUI();
                closeMenu();
            });
            menuElement.appendChild(item);
        }

        const sep = document.createElement('div');
        sep.className = 'lpp-menu-sep';
        sep.setAttribute('role', 'separator');
        menuElement.appendChild(sep);

        const reset = document.createElement('button');
        reset.type = 'button';
        reset.tabIndex = -1;
        reset.className = 'lpp-menu-item lpp-menu-reset';
        reset.setAttribute('role', 'menuitem');
        reset.textContent = 'Reset position';
        reset.addEventListener('click', () => {
            fabDragOffset = null;
            savePosition();
            if (lastInputElement) positionFAB(lastInputElement);
            closeMenu();
        });
        menuElement.appendChild(reset);

        const hideSite = document.createElement('button');
        hideSite.type = 'button';
        hideSite.tabIndex = -1;
        hideSite.className = 'lpp-menu-item lpp-menu-reset';
        hideSite.setAttribute('role', 'menuitem');
        hideSite.textContent = 'Hide on this site';
        hideSite.addEventListener('click', hideOnSite);
        menuElement.appendChild(hideSite);
    }

    async function hideOnSite() {
        if (menuElement.matches(':popover-open')) menuElement.hidePopover();
        siteDisabled = true;
        refreshVisibility();
        returnFocus();
        showStatus(`Hidden on ${SITE_CONFIGS[currentSite].label}. Turn back on in Settings`, 'success', { label: 'Open settings', onClick: () => openSettings('#sites') });
        try {
            const { enabledSites = { chatgpt: true, claude: true, gemini: true } } = await chrome.storage.sync.get('enabledSites');
            await chrome.storage.sync.set({ enabledSites: { ...enabledSites, [currentSite]: false } });
        } catch (e) { /* extension reloaded; hidden for this page only */ }
    }

    function returnFocus() {
        const input = lastInputElement?.isConnected ? lastInputElement : null;
        if (input) input.focus({ preventScroll: true });
        else document.activeElement?.blur();
    }

    function toggleMenu(source) {
        if (menuElement.matches(':popover-open')) {
            closeMenu();
            return;
        }
        buildMenu();
        // `source` sets the implicit anchor (CSS anchor positioning) and light-dismiss group.
        menuElement.showPopover({ source });
    }

    function closeMenu() {
        if (menuElement.matches(':popover-open')) menuElement.hidePopover();
        moreButton.focus({ preventScroll: true });
    }

    function onMenuKeydown(e) {
        const items = menuItems();
        const i = items.indexOf(document.activeElement);
        if (e.key === 'ArrowDown') focusMenuItem(i + 1);
        else if (e.key === 'ArrowUp') focusMenuItem(i - 1);
        else if (e.key === 'Home') focusMenuItem(0);
        else if (e.key === 'End') focusMenuItem(-1);
        else if (e.key === 'Escape') closeMenu();
        else if (e.key === 'Tab') { closeMenu(); return; } // let Tab move on from the trigger
        else return; // Enter/Space activate the focused <button> natively
        e.preventDefault();
        e.stopPropagation();
    }

    // ── Drag (pointer events cover mouse + touch) ──

    function onDragStart(e) {
        if (e.button !== 0) return;
        const startX = e.clientX;
        const startY = e.clientY;
        const rect = fabElement.getBoundingClientRect();
        const grabX = startX - rect.left;
        const grabY = startY - rect.top;
        isDragging = false;
        mainButton.setPointerCapture(e.pointerId);

        const onMove = (ev) => {
            if (!isDragging && Math.hypot(ev.clientX - startX, ev.clientY - startY) > 4) {
                isDragging = true;
                fabElement.classList.add('lpp-dragging');
            }
            if (!isDragging) return;
            fabDragOffset = { left: ev.clientX - grabX, top: ev.clientY - grabY };
            positionFAB(lastInputElement);
        };
        const onEnd = () => {
            mainButton.removeEventListener('pointermove', onMove);
            mainButton.removeEventListener('pointerup', onEnd);
            mainButton.removeEventListener('pointercancel', onEnd);
            fabElement.classList.remove('lpp-dragging');
            if (isDragging) {
                savePosition();
                setTimeout(() => { isDragging = false; }, 50); // swallow the click that follows
            }
        };
        mainButton.addEventListener('pointermove', onMove);
        mainButton.addEventListener('pointerup', onEnd);
        mainButton.addEventListener('pointercancel', onEnd);
    }

    async function savePosition() {
        try {
            const { fabPositions = {} } = await chrome.storage.local.get('fabPositions');
            if (fabDragOffset) fabPositions[currentSite] = fabDragOffset;
            else delete fabPositions[currentSite];
            await chrome.storage.local.set({ fabPositions });
        } catch (e) { /* extension reloaded; position just won't persist */ }
    }

    // ── Positioning ──

    function findInputContainer(input) {
        return input.closest(SITE_CONFIGS[currentSite].containerSelector) || input.parentElement;
    }

    /** The composer is on screen and not covered by a modal, sidebar or overlay. */
    function isComposerUsable(input, container) {
        if (!input?.isConnected || !isElementVisible(input)) return false;
        const r = input.getBoundingClientRect();
        const x = Math.min(Math.max(r.left + Math.min(r.width / 2, 40), 0), window.innerWidth - 1);
        const y = Math.min(Math.max(r.top + r.height / 2, 0), window.innerHeight - 1);
        if (r.bottom <= 0 || r.top >= window.innerHeight || r.right <= 0 || r.left >= window.innerWidth) return false;
        const top = document.elementFromPoint(x, y);
        return !top || container.contains(top) || rootElement.contains(top);
    }

    function shouldShow() {
        return !hiddenOnTab && !siteDisabled;
    }

    function refreshVisibility() {
        positionFAB(lastInputElement);
    }

    function setFabHidden(hidden) {
        if (fabElement.hidden === hidden) return;
        fabElement.hidden = hidden;
        if (hidden) {
            if (menuElement.matches(':popover-open')) menuElement.hidePopover();
            if (hintElement.matches(':popover-open')) hintElement.hidePopover();
        } else {
            showHint();
        }
    }

    function positionFAB(input) {
        if (!fabElement) return;
        const container = input && findInputContainer(input);
        if (!shouldShow() || !container || !isComposerUsable(input, container)) {
            setFabHidden(true);
            return;
        }
        setFabHidden(false);
        const width = fabElement.offsetWidth;
        const height = fabElement.offsetHeight;
        const rect = container.getBoundingClientRect();
        // Attach to the composer's right edge: below a centered composer, above one docked at the
        // bottom (the strip under it holds the site's disclaimer text).
        let left = rect.right - width - 12;
        const fitsBelow = window.innerHeight - rect.bottom >= Math.max(height + CONFIG.FAB_OFFSET + 10, window.innerHeight * 0.25);
        let top = fitsBelow ? rect.bottom + CONFIG.FAB_OFFSET : rect.top - height - CONFIG.FAB_OFFSET;

        if (fabDragOffset) {
            // A dragged spot wins while it stays near the composer (layouts move it between views).
            const dx = Math.max(rect.left - (fabDragOffset.left + width), 0, fabDragOffset.left - rect.right);
            const dy = Math.max(rect.top - (fabDragOffset.top + height), 0, fabDragOffset.top - rect.bottom);
            if (isDragging || Math.hypot(dx, dy) <= CONFIG.DRAG_MAX_DISTANCE) ({ left, top } = fabDragOffset);
        }

        left = Math.max(10, Math.min(window.innerWidth - width - 10, left));
        top = Math.max(10, Math.min(window.innerHeight - height - 10, top));
        fabElement.style.left = `${left}px`;
        fabElement.style.top = `${top}px`;
        // Tooltip and hint open on the side away from the composer so they never cover it.
        fabElement.dataset.lppSide = top >= rect.top + rect.height / 2 ? 'below' : 'above';
        lastFabRect = { left, top, width, height };
        if (statusElement.classList.contains('lpp-visible')) placeStatus();
    }

    /** Track the input box with ResizeObserver + one scroll/resize listener pair (one update per frame). */
    function attachTracker(input) {
        lastInputElement = input;
        if (fabResizeObserver) fabResizeObserver.disconnect();
        if (trackerHandler) {
            window.removeEventListener('resize', trackerHandler);
            window.removeEventListener('scroll', trackerHandler, true);
        }
        let frame = 0;
        trackerHandler = () => {
            if (!frame) frame = requestAnimationFrame(() => { frame = 0; positionFAB(input); });
        };
        fabResizeObserver = new ResizeObserver(trackerHandler);
        fabResizeObserver.observe(input);
        fabResizeObserver.observe(findInputContainer(input));
        window.addEventListener('resize', trackerHandler);
        window.addEventListener('scroll', trackerHandler, true); // capture for nested scrollers
        positionFAB(input);
    }

    // ── Status toast ──

    let statusTimer = null;

    function placeStatus() {
        const r = lastFabRect;
        if (!r) {
            // Never attached (e.g. shortcut with no composer): bottom-right corner.
            statusElement.style.top = `${window.innerHeight - 40}px`;
            statusElement.style.right = '16px';
            return;
        }
        statusElement.style.top = `${r.top + r.height / 2}px`;
        statusElement.style.right = `${window.innerWidth - r.left + 8}px`;
    }

    /** action: optional { label, onClick } rendered as a real button (toast is clickable). */
    function showStatus(message, type = 'info', action = null) {
        clearTimeout(statusTimer);
        const text = document.createElement('span');
        text.textContent = message;
        statusElement.replaceChildren(text);
        if (action) {
            const btn = document.createElement('button');
            btn.type = 'button';
            btn.className = 'lpp-status-action';
            btn.textContent = action.label;
            btn.addEventListener('mousedown', e => e.preventDefault());
            btn.addEventListener('click', (e) => {
                e.preventDefault();
                e.stopPropagation();
                hideStatus();
                action.onClick();
            });
            statusElement.appendChild(btn);
        }
        statusElement.className = `lpp-status lpp-${type} lpp-visible`;
        placeStatus();

        const duration = type === 'info' ? 60000 : action ? (type === 'success' ? CONFIG.UNDO_MS : 10000) : 3000;
        statusTimer = setTimeout(hideStatus, duration);
    }

    function hideStatus() {
        clearTimeout(statusTimer);
        statusElement.classList.remove('lpp-visible');
    }

    function playSparkle() {
        if (reducedMotion.matches) return;
        const rect = mainButton.getBoundingClientRect();
        const cx = rect.left + rect.width / 2;
        const cy = rect.top + rect.height / 2;
        const particles = ['✨', '⭐', '💫', '✦'];
        mainButton.classList.remove('lpp-sparkle');
        void mainButton.offsetWidth; // restart animation
        mainButton.classList.add('lpp-sparkle');
        for (let i = 0; i < 6; i++) {
            const p = document.createElement('span');
            p.className = 'lpp-sparkle-particle';
            p.setAttribute('aria-hidden', 'true');
            p.textContent = particles[i % particles.length];
            const angle = (Math.PI * 2 / 6) * i;
            const dist = 25 + Math.random() * 15;
            p.style.left = `${cx}px`;
            p.style.top = `${cy}px`;
            p.style.setProperty('--dx', `${Math.cos(angle) * dist}px`);
            p.style.setProperty('--dy', `${Math.sin(angle) * dist}px`);
            rootElement.appendChild(p);
            setTimeout(() => p.remove(), 700);
        }
        setTimeout(() => mainButton.classList.remove('lpp-sparkle'), 500);
    }

    // ============================================================
    // POLISH
    // ============================================================

    function openSettings(section = '#provider') {
        try {
            chrome.runtime.sendMessage({ type: 'OPEN_OPTIONS', section }, () => void chrome.runtime.lastError);
        } catch (e) {
            showStatus('Extension updated · reload this page', 'error');
        }
    }

    const SETTINGS_ACTION = { label: 'Open settings', onClick: () => openSettings() };

    /** Map the contract errorCode to an actionable message. */
    function describeError(res) {
        switch (res?.errorCode) {
            case 'NO_KEY':
            case 'INVALID_KEY':
                return ['Add an API key', SETTINGS_ACTION];
            case 'RATE_LIMIT':
                return [res.retryAfter ? `Rate limited, retry in ${Math.ceil(res.retryAfter)}s` : 'Rate limited, retry shortly'];
            case 'NANO_DOWNLOADABLE':
            case 'NANO_DOWNLOADING':
                return ['Local model not ready', SETTINGS_ACTION];
            case 'NANO_UNAVAILABLE':
                return ['Local model unavailable', SETTINGS_ACTION];
            case 'NETWORK':
                return ['Offline or provider unreachable'];
            case 'EMPTY':
                return ['Provider returned no text'];
            default:
                return [res?.error || 'Failed to polish'];
        }
    }

    function sendPolish(text, systemPrompt, requestId) {
        return new Promise((resolve) => {
            try {
                chrome.runtime.sendMessage({ type: 'POLISH_TEXT', text, systemPrompt, requestId }, (response) => {
                    if (chrome.runtime.lastError) resolve({ success: false, error: 'PromptSmith unavailable · reload this page' });
                    else resolve(response);
                });
            } catch (e) {
                resolve({ success: false, error: 'Extension updated · reload this page' });
            }
        });
    }

    function polishCurrentInput() {
        const input = findInputElement() || lastInputElement;
        if (!input || !input.isConnected) {
            showStatus('Input not found', 'error');
            return;
        }
        handlePolish(input);
    }

    async function handlePolish(input) {
        if (busy) return;
        const fullOriginal = getInputText(input);
        const selection = getSelectionTarget(input);
        const sourceText = selection ? selection.text : fullOriginal;

        if (!sourceText.trim()) {
            showStatus('No text to polish', 'error');
            return;
        }

        let systemPrompt = customPersonaPrompts[currentPersona] || persona().instruction;
        if (currentPersona === 'custom') {
            const custom = customPersonaPrompts.custom;
            if (!custom || !custom.trim() || custom === '[CUSTOM_PROMPT_PLACEHOLDER]' || custom.startsWith('[Enter your custom system prompt here]')) {
                showStatus('Set a custom prompt', 'error', SETTINGS_ACTION);
                return;
            }
            systemPrompt = custom;
        }

        dismissHint();
        const requestId = crypto.randomUUID();
        activeRequestId = requestId;
        setBusy(true);
        showStatus(selection ? 'Polishing selection…' : 'Polishing… · Esc to cancel', 'info');

        const response = await sendPolish(sourceText, systemPrompt, requestId);
        if (activeRequestId !== requestId) return; // cancelled: already back to idle, input untouched
        activeRequestId = null;
        setBusy(false);

        if (response?.errorCode === 'CANCELLED') {
            hideStatus();
            return;
        }
        if (!response || !response.success) {
            console.warn('[PromptSmith] Polish failed:', response?.errorCode || 'UNKNOWN');
            const [message, action] = describeError(response);
            showStatus(message, 'error', action);
            return;
        }

        // Don't clobber edits the user made while waiting.
        if (!input.isConnected || getInputText(input) !== fullOriginal) {
            showStatus('Input changed · polish discarded', 'error');
            return;
        }

        const ok = selection ? setInputText(input, response.text, selection.select) : setInputText(input, response.text);
        if (!ok) {
            showStatus('Could not update the input', 'error');
            return;
        }

        playSparkle();
        showStatus('Done', 'success', {
            label: 'Undo',
            onClick: () => {
                if (setInputText(input, fullOriginal)) showStatus('Restored', 'success');
            },
        });
    }

    function setBusy(on) {
        busy = on;
        fabElement.classList.toggle('lpp-loading', on);
        mainButton.toggleAttribute('aria-busy', on);
        updatePersonaUI();
    }

    /** Abort the in-flight polish: idle at once; the late CANCELLED (or result) is ignored. */
    function cancelPolish() {
        if (!activeRequestId) return;
        try {
            chrome.runtime.sendMessage({ type: 'CANCEL_POLISH', requestId: activeRequestId }, () => void chrome.runtime.lastError);
        } catch (e) { /* extension reloaded; nothing left to cancel */ }
        activeRequestId = null;
        setBusy(false);
        hideStatus();
    }

    // ============================================================
    // INITIALIZATION
    // ============================================================

    function ensureFAB() {
        // Re-inject if our UI was wiped by a hard SPA re-render
        if (!rootElement || !document.body.contains(rootElement)) createUI();

        const input = findInputElement();
        if (input && input !== lastInputElement) attachTracker(input);
        else positionFAB(input || lastInputElement);
    }

    async function init() {
        currentSite = detectSite();
        if (!currentSite) return;

        await loadPersonas();

        const storage = await chrome.storage.sync.get(['enabledSites', 'activePersona', 'customPersonaPrompts']);
        const enabledSites = storage.enabledSites || { chatgpt: true, claude: true, gemini: true };
        if (enabledSites[currentSite] === false) return;

        customPersonaPrompts = storage.customPersonaPrompts || {};
        if (PERSONAS[storage.activePersona]) currentPersona = storage.activePersona;

        const local = await chrome.storage.local.get(['fabPositions', 'hintSeen']);
        fabDragOffset = local.fabPositions?.[currentSite] || null;
        hintSeen = !!local.hintSeen;

        // Escape cancels a running polish, or dismisses the first-use hint.
        document.addEventListener('keydown', (e) => {
            if (e.key !== 'Escape') return;
            if (busy) cancelPolish();
            else if (hintElement?.matches(':popover-open')) dismissHint();
        }, true);

        const observer = new MutationObserver(() => {
            clearTimeout(debounceTimer);
            debounceTimer = setTimeout(ensureFAB, CONFIG.DEBOUNCE_DELAY);
        });
        observer.observe(document.body, { childList: true, subtree: true });

        // Follow the host page's light/dark scheme.
        const themeObserver = new MutationObserver(applyTheme);
        themeObserver.observe(document.documentElement, { attributes: true, attributeFilter: ['class', 'data-mode', 'style'] });
        themeObserver.observe(document.body, { attributes: true, attributeFilter: ['class'] });
        darkScheme.addEventListener('change', applyTheme);

        // Initial injection with slight delay for SPA hydration
        setTimeout(ensureFAB, 1000);

        chrome.runtime.onMessage.addListener((message) => {
            if (message?.type === 'POLISH_SHORTCUT') {
                if (siteDisabled) return;
                hiddenOnTab = false; // the shortcut brings a closed button back
                ensureFAB();
                polishCurrentInput();
            }
        });

        chrome.storage.onChanged.addListener((changes, namespace) => {
            if (namespace !== 'sync') return;
            if (changes.enabledSites) {
                siteDisabled = changes.enabledSites.newValue?.[currentSite] === false;
                if (rootElement) refreshVisibility();
            }
            if (changes.customPersonaPrompts) customPersonaPrompts = changes.customPersonaPrompts.newValue || {};
            const next = changes.activePersona?.newValue;
            if (next && PERSONAS[next]) {
                currentPersona = next;
                updatePersonaUI();
            }
        });
    }

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', init);
    } else {
        init();
    }

})();
