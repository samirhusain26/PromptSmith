/**
 * PromptSmith - Toolbar pop-up. Writes the same sync keys as the options page
 * (aiMode, activePersona, enabledSites) so content scripts react live.
 */
import { DEFAULT_PERSONA } from './constants.js';
import { PERSONAS } from './prompts.js';
import { AIService } from './ai_service.js';

const $ = (id) => document.getElementById(id);
const sync = chrome.storage.sync;

// Mirrors content.js site hostnames.
const SITES = {
    chatgpt: { name: 'ChatGPT', hosts: ['chat.openai.com', 'chatgpt.com'] },
    claude: { name: 'Claude', hosts: ['claude.ai'] },
    gemini: { name: 'Gemini', hosts: ['gemini.google.com'] }
};
const LOCAL_WHY = {
    downloadable: 'Local needs a one-time model download in settings.',
    downloading: 'Local model is still downloading.',
    unavailable: 'Local model is not available on this device right now.',
    unsupported: 'This Chrome or device cannot run the local model.'
};

async function refreshStatus() {
    try {
        const { mode, status } = await AIService.getAIMode();
        // One indicator: the dot. Drop the emoji getAIMode prefixes.
        $('statusText').textContent = status.replace(/^[^\p{L}\p{N}]+/u, '');
        $('dot').className = `dot ${mode === 'none' ? 'err' : 'ok'}`;
    } catch {
        $('statusText').textContent = 'Could not read status';
        $('dot').className = 'dot warn';
    }
}

async function setupMode(aiMode) {
    let state = 'unsupported';
    try { ({ state } = await AIService.checkLocalAIAvailability()); } catch { /* unsupported */ }
    const localOk = state === 'available';
    // Saved mode wins; otherwise Local only when ready (contract v2.2).
    const mode = aiMode ? (aiMode === 'local' ? 'local' : 'cloud') : (localOk ? 'local' : 'cloud');
    const radios = document.querySelectorAll('input[name="aiMode"]');
    radios.forEach(r => {
        r.checked = r.value === mode;
        r.addEventListener('change', async () => {
            await sync.set({ aiMode: r.value });
            refreshStatus();
        });
    });
    const local = document.querySelector('input[value="local"]');
    // Leave it enabled if already selected so the user can see and switch away.
    local.disabled = !localOk && mode !== 'local';
    $('localWhy').hidden = localOk;
    $('localWhy').textContent = LOCAL_WHY[state] || LOCAL_WHY.unsupported;
}

function setupPersonas(active) {
    $('personas').replaceChildren(...Object.entries(PERSONAS).map(([id, p]) => {
        const label = document.createElement('label');
        label.title = p.description;
        const radio = Object.assign(document.createElement('input'), { type: 'radio', name: 'persona', value: id, checked: id === active });
        radio.addEventListener('change', () => sync.set({ activePersona: id }));
        const icon = Object.assign(document.createElement('span'), { className: 'icon', textContent: p.icon });
        icon.setAttribute('aria-hidden', 'true');
        label.append(radio, icon, Object.assign(document.createElement('span'), { textContent: p.label }));
        return label;
    }));
}

async function setupSite(enabledSites = {}) {
    let site = null;
    try {
        const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
        const host = tab?.url ? new URL(tab.url).hostname : '';
        site = Object.keys(SITES).find(k => SITES[k].hosts.some(h => host === h || host.endsWith('.' + h)));
    } catch { /* no tab URL: treat as unsupported */ }
    $('siteToggle').hidden = !site;
    $('siteNone').hidden = !!site;
    if (!site) return;
    $('siteName').textContent = SITES[site].name;
    $('siteOn').checked = enabledSites[site] !== false;
    $('siteOn').addEventListener('change', async () => {
        const { enabledSites: cur = {} } = await sync.get('enabledSites');
        await sync.set({ enabledSites: { chatgpt: true, claude: true, gemini: true, ...cur, [site]: $('siteOn').checked } });
    });
}

async function showShortcut() {
    try {
        const cmd = (await chrome.commands.getAll()).find(c => c.name === 'polish-prompt');
        $('shortcut').textContent = cmd?.shortcut || 'Not set';
    } catch { /* keep "Not set" */ }
}

async function init() {
    const s = await sync.get(['aiMode', 'activePersona', 'enabledSites']);
    setupPersonas(PERSONAS[s.activePersona] ? s.activePersona : DEFAULT_PERSONA);
    $('settings').addEventListener('click', () => { chrome.runtime.openOptionsPage(); window.close(); });
    await Promise.all([setupMode(s.aiMode), setupSite(s.enabledSites), showShortcut(), refreshStatus()]);
}

init();
