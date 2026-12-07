/**
 * PromptSmith - Options page.
 * Sections: Status, Provider (cloud/local), Personas, Sites, Shortcut, History, Privacy.
 * Never logs prompt text or keys.
 */

import { CLOUD_MODELS, DEFAULT_CLOUD_PROVIDER, DEFAULT_PERSONA, DEFAULT_CLOUD_MODELS as DEFAULT_MODEL, resolveCloudModel } from './constants.js';
import { PERSONAS, PRESETS } from './prompts.js';
import { AIService } from './ai_service.js';

const $ = (id) => document.getElementById(id);
const sync = chrome.storage.sync;

const KEY_FIELD = { gemini: 'geminiApiKey', groq: 'groqApiKey' };
const KEY_LINK = {
    gemini: ['https://aistudio.google.com/app/apikey', 'aistudio.google.com'],
    groq: ['https://console.groq.com/keys', 'console.groq.com']
};
const CUSTOM_PLACEHOLDER = '[Enter your custom system prompt here]\n\nTips:\n- Define the AI\'s role and task clearly\n- Add constraints (what NOT to do)\n- Specify the output format you want';
const ERROR_TEXT = {
    NO_KEY: 'No API key saved for this provider.',
    INVALID_KEY: 'The provider rejected this API key.',
    RATE_LIMIT: 'Rate limited by the provider. Try again shortly.',
    NANO_DOWNLOADABLE: 'The local model needs to be downloaded first.',
    NANO_DOWNLOADING: 'The local model is still downloading.',
    NANO_UNAVAILABLE: 'The local model is not available in this browser.',
    NETWORK: 'Network error. Check your connection.',
    EMPTY: 'The provider returned an empty response.',
    UNKNOWN: 'Something went wrong.'
};
const LOCAL_TEXT = {
    available: 'The on-device model is ready. Prompts never leave this device.',
    downloadable: 'Chrome can download its on-device model (about 2 GB, one time). Polishing then runs fully offline.',
    downloading: 'The on-device model is downloading…',
    unavailable: 'The on-device model is not available right now (for example, not enough free disk space). Try again later.',
    unsupported: 'This device or Chrome version cannot run the on-device model. It needs a recent desktop Chrome (138+) with enough RAM/GPU and free disk space. Use Cloud instead.'
};

function setMsg(el, text, kind = '') {
    el.textContent = text;
    el.className = `msg ${kind}`;
}

// ---------------- Status ----------------

async function refreshStatus() {
    const dot = $('statusDot');
    try {
        const { mode, status, details } = await AIService.getAIMode();
        $('statusTitle').textContent = status;
        $('statusDetails').textContent = details || '';
        dot.className = `dot ${mode === 'none' ? 'err' : 'ok'}`;
    } catch {
        $('statusTitle').textContent = 'Could not read status';
        dot.className = 'dot warn';
    }
}

// ---------------- Provider ----------------

function fillModels(provider, selected) {
    const select = $('cloudModel');
    select.replaceChildren(...(CLOUD_MODELS[provider] || []).map(m => new Option(m.label, m.value)));
    select.value = resolveCloudModel(provider, selected);
}

async function showProvider(provider, model) {
    $('cloudProvider').value = provider;
    fillModels(provider, model);
    const [href, text] = KEY_LINK[provider];
    $('keyLink').href = href;
    $('keyLink').textContent = text;
    const stored = await sync.get(KEY_FIELD[provider]);
    $('apiKey').value = stored[KEY_FIELD[provider]] || '';
}

function showMode(mode) {
    document.querySelector(`input[name="aiMode"][value="${mode}"]`).checked = true;
    $('cloudPanel').hidden = mode !== 'cloud';
    $('local').hidden = mode !== 'local';
    if (mode === 'local') refreshLocal();
}

async function saveKey() {
    const provider = $('cloudProvider').value;
    const key = $('apiKey').value.trim();
    if (!key) return setMsg($('cloudMsg'), 'Enter an API key first.', 'err');
    await sync.set({ [KEY_FIELD[provider]]: key, cloudProvider: provider, cloudModel: $('cloudModel').value, aiMode: 'cloud' });
    setMsg($('cloudMsg'), 'Saved.', 'ok');
    refreshStatus();
}

async function removeKey() {
    const provider = $('cloudProvider').value;
    await sync.remove(KEY_FIELD[provider]);
    $('apiKey').value = '';
    setMsg($('cloudMsg'), 'Key removed.', 'ok');
    refreshStatus();
}

async function testConnection(btn, msgEl) {
    btn.disabled = true;
    setMsg(msgEl, 'Testing…');
    try {
        // test:true asks background not to save this to history.
        const res = await chrome.runtime.sendMessage({ type: 'POLISH_TEXT', text: 'Say hi.', systemPrompt: 'Reply with one word.', test: true });
        if (res?.success) {
            setMsg(msgEl, `Works (${res.mode}).`, 'ok');
        } else {
            let text = ERROR_TEXT[res?.errorCode] || res?.error || ERROR_TEXT.UNKNOWN;
            if (res?.retryAfter) text += ` (retry in ${res.retryAfter}s)`;
            setMsg(msgEl, `${res?.errorCode || 'UNKNOWN'}: ${text}`, 'err');
        }
    } catch {
        setMsg(msgEl, 'Could not reach the extension background.', 'err');
    } finally {
        btn.disabled = false;
    }
}

// ---------------- Local model ----------------

// Drives a state text + download button + progress bar; used by the Provider section and onboarding.
async function renderLocal(stateEl, btn, bar) {
    let state = 'unsupported';
    try {
        ({ state } = await AIService.checkLocalAIAvailability());
    } catch { /* treat as unsupported */ }
    stateEl.textContent = LOCAL_TEXT[state] || LOCAL_TEXT.unsupported;
    btn.hidden = state !== 'downloadable';
    bar.hidden = state !== 'downloading';
    if (state === 'downloading') bar.removeAttribute('value'); // indeterminate until we get progress
    return state;
}

async function downloadLocal(stateEl, btn, bar, msgEl) {
    if (typeof AIService.downloadLocalModel !== 'function') {
        return setMsg(msgEl, 'Download is not supported by this build.', 'err');
    }
    btn.disabled = true;
    bar.hidden = false;
    bar.value = 0;
    stateEl.textContent = LOCAL_TEXT.downloading;
    try {
        await AIService.downloadLocalModel((fraction) => { bar.value = fraction; });
        setMsg(msgEl, 'Download complete.', 'ok');
    } catch {
        setMsg(msgEl, 'Download failed. Check disk space and connection, then try again.', 'err');
    } finally {
        btn.disabled = false;
        await renderLocal(stateEl, btn, bar);
        refreshStatus();
    }
}

const refreshLocal = () => renderLocal($('localState'), $('downloadBtn'), $('downloadProgress'));

// ---------------- Personas ----------------

let customPrompts = {};

function promptFor(persona) {
    return customPrompts[persona] || (persona === 'custom' ? CUSTOM_PLACEHOLDER : PRESETS[persona]);
}

function showPersona(persona) {
    $('personaSelect').value = persona;
    $('personaDesc').textContent = PERSONAS[persona]?.description || '';
    $('systemPrompt').value = promptFor(persona);
}

async function savePrompt() {
    const persona = $('personaSelect').value;
    const text = $('systemPrompt').value.trim();
    if (!text) return setMsg($('personaMsg'), 'The prompt cannot be empty.', 'err');
    customPrompts[persona] = text;
    await sync.set({ activePersona: persona, customPersonaPrompts: customPrompts });
    setMsg($('personaMsg'), `Saved ${PERSONAS[persona].label} prompt.`, 'ok');
}

async function resetPrompt() {
    const persona = $('personaSelect').value;
    delete customPrompts[persona];
    await sync.set({ customPersonaPrompts: customPrompts });
    showPersona(persona);
    setMsg($('personaMsg'), `Reset ${PERSONAS[persona].label} to default.`, 'ok');
}

// ---------------- Shortcut ----------------

async function showShortcut() {
    try {
        const commands = await chrome.commands.getAll();
        const cmd = commands.find(c => c.name === 'polish-prompt');
        $('shortcutKey').textContent = cmd?.shortcut || 'Not set';
    } catch {
        $('shortcutKey').textContent = 'Not set';
    }
}

// ---------------- History ----------------

function formatTime(ts) {
    return new Date(ts).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
}

function historySection(label, text, open = false) {
    const details = document.createElement('details');
    details.open = open;
    const summary = document.createElement('summary');
    summary.textContent = label;
    const pre = document.createElement('pre');
    pre.textContent = text;
    const copy = document.createElement('button');
    copy.type = 'button';
    copy.textContent = `Copy ${label.toLowerCase()}`;
    copy.addEventListener('click', async () => {
        try {
            await navigator.clipboard.writeText(text);
            copy.textContent = 'Copied';
        } catch {
            copy.textContent = 'Copy failed';
        }
        setTimeout(() => { copy.textContent = `Copy ${label.toLowerCase()}`; }, 1500);
    });
    details.append(summary, pre, copy);
    return details;
}

async function renderHistory() {
    const { promptHistory = [] } = await chrome.storage.local.get('promptHistory');
    const items = promptHistory.map(entry => {
        const li = document.createElement('li');
        const meta = document.createElement('p');
        meta.className = 'meta';
        meta.textContent = `${formatTime(entry.timestamp)} · ${entry.mode === 'local' ? 'Local' : 'Cloud'}`;
        li.append(meta);
        if (entry.polishedOutput) li.append(historySection('Polished', entry.polishedOutput, true));
        li.append(historySection('Original', entry.userInput || ''));
        return li;
    });
    $('historyList').replaceChildren(...items);
    $('historyEmpty').hidden = items.length > 0;
    $('clearHistory').hidden = items.length === 0;
}

// ---------------- Onboarding ----------------

function obStep(name) {
    const dialog = $('onboarding');
    dialog.querySelectorAll('[data-step]').forEach(s => { s.hidden = s.dataset.step !== name; });
    dialog.querySelector(`[data-step="${name}"] :is(input, button)`)?.focus();
    if (name === 'local') renderLocal($('obLocalState'), $('obDownload'), $('obProgress'));
}

function setupOnboarding() {
    const dialog = $('onboarding');
    dialog.addEventListener('click', async (e) => {
        const t = e.target.closest('button');
        if (!t) return;
        if (t.dataset.choose) {
            await sync.set({ aiMode: t.dataset.choose });
            showMode(t.dataset.choose);
            obStep(t.dataset.choose);
        } else if (t.dataset.next) obStep(t.dataset.next);
        else if ('back' in t.dataset) obStep('welcome');
        else if ('skip' in t.dataset) dialog.close();
    });
    $('obSaveKey').addEventListener('click', async () => {
        const provider = $('obProvider').value;
        const key = $('obKey').value.trim();
        if (!key) return setMsg($('obMsg'), 'Enter an API key, or go back and choose Local.', 'err');
        await sync.set({ [KEY_FIELD[provider]]: key, cloudProvider: provider, cloudModel: DEFAULT_MODEL[provider], aiMode: 'cloud' });
        $('obKey').value = '';
        await showProvider(provider, DEFAULT_MODEL[provider]);
        obStep('done');
    });
    $('obDownload').addEventListener('click', () =>
        downloadLocal($('obLocalState'), $('obDownload'), $('obProgress'), $('obLocalState')));
    dialog.addEventListener('close', async () => {
        await sync.set({ hasCompletedOnboarding: true });
        refreshStatus();
    });
}

// ---------------- Deep links ----------------

function followHash() {
    const target = document.getElementById(location.hash.slice(1));
    if (!target) return;
    // #local is inside the Provider card and hidden in cloud mode.
    (target.hidden ? $('provider') : target).scrollIntoView({ block: 'start' });
}

// ---------------- Init ----------------

async function init() {
    const s = await sync.get(['aiMode', 'cloudProvider', 'cloudModel', 'activePersona', 'customPersonaPrompts',
        'enabledSites', 'historyEnabled', 'hasCompletedOnboarding']);

    // Provider
    const provider = KEY_FIELD[s.cloudProvider] ? s.cloudProvider : DEFAULT_CLOUD_PROVIDER;
    await showProvider(provider, s.cloudModel);
    showMode(s.aiMode === 'local' ? 'local' : 'cloud');

    document.querySelectorAll('input[name="aiMode"]').forEach(r => r.addEventListener('change', async () => {
        await sync.set({ aiMode: r.value });
        showMode(r.value);
        refreshStatus();
    }));
    $('cloudProvider').addEventListener('change', async () => {
        const p = $('cloudProvider').value;
        await showProvider(p);
        await sync.set({ cloudProvider: p, cloudModel: $('cloudModel').value });
        setMsg($('cloudMsg'), '');
        refreshStatus();
    });
    $('cloudModel').addEventListener('change', () => sync.set({ cloudModel: $('cloudModel').value }));
    $('toggleKey').addEventListener('click', () => {
        const show = $('apiKey').type === 'password';
        $('apiKey').type = show ? 'text' : 'password';
        $('toggleKey').textContent = show ? 'Hide' : 'Show';
        $('toggleKey').setAttribute('aria-pressed', String(show));
    });
    $('saveKey').addEventListener('click', saveKey);
    $('removeKey').addEventListener('click', removeKey);
    $('testBtn').addEventListener('click', () => testConnection($('testBtn'), $('cloudMsg')));
    $('downloadBtn').addEventListener('click', () =>
        downloadLocal($('localState'), $('downloadBtn'), $('downloadProgress'), $('localMsg')));

    // Personas
    customPrompts = s.customPersonaPrompts || {};
    $('personaSelect').replaceChildren(...Object.entries(PERSONAS).map(([id, p]) => new Option(`${p.icon} ${p.label}`, id)));
    showPersona(PERSONAS[s.activePersona] ? s.activePersona : DEFAULT_PERSONA);
    $('personaSelect').addEventListener('change', () => {
        showPersona($('personaSelect').value);
        setMsg($('personaMsg'), '');
        sync.set({ activePersona: $('personaSelect').value });
    });
    $('savePrompt').addEventListener('click', savePrompt);
    $('resetPrompt').addEventListener('click', resetPrompt);

    // Sites
    const sites = s.enabledSites || {};
    const siteBoxes = document.querySelectorAll('input[name="enabledSites"]');
    siteBoxes.forEach(cb => {
        cb.checked = sites[cb.value] !== false;
        cb.addEventListener('change', () =>
            sync.set({ enabledSites: Object.fromEntries([...siteBoxes].map(b => [b.value, b.checked])) }));
    });

    // Shortcut
    showShortcut();
    $('shortcutBtn').addEventListener('click', () => chrome.tabs.create({ url: 'chrome://extensions/shortcuts' }));

    // History
    $('historyEnabled').checked = s.historyEnabled !== false;
    $('historyEnabled').addEventListener('change', () => sync.set({ historyEnabled: $('historyEnabled').checked }));
    $('clearHistory').addEventListener('click', async () => {
        if (!confirm('Clear all prompt history?')) return;
        await chrome.storage.local.set({ promptHistory: [] });
    });
    renderHistory();
    chrome.storage.onChanged.addListener((changes, area) => {
        if (area === 'local' && changes.promptHistory) renderHistory();
    });

    refreshStatus();
    window.addEventListener('hashchange', followHash);
    followHash();

    setupOnboarding();
    if (!s.hasCompletedOnboarding) $('onboarding').showModal();
}

init();
