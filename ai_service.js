/**
 * PromptSmith - Unified AI Service
 *
 * Mode 1: Cloud (Gemini or Groq) - requires an API key, calls the provider directly.
 * Mode 2: Local (Gemini Nano via the `LanguageModel` Prompt API).
 *
 * The Prompt API is not documented for workers, so when `LanguageModel` is missing in the
 * service worker, local calls are proxied to an offscreen document that runs this same code.
 */

import { GEMINI_API_BASE_URL, GROQ_API_ENDPOINT, resolveCloudModel } from './constants.js';
import { META_PROMPT } from './prompts.js';

const LM_OPTIONS = {
    expectedInputs: [{ type: 'text', languages: ['en'] }],
    expectedOutputs: [{ type: 'text', languages: ['en'] }]
};

const hasLanguageModel = () => typeof LanguageModel !== 'undefined';
const canUseOffscreen = () => typeof chrome !== 'undefined' && !!chrome.offscreen;

const wrapUserInput = (text) => `--- USER INPUT TO REWRITE ---\n${text}\n--- END USER INPUT ---`;
const fullInstruction = (systemInstruction) => `${systemInstruction}\n${META_PROMPT}`;
const cancelled = () => ({ success: false, error: 'Cancelled', errorCode: 'CANCELLED' });

// ============================================================
// OFFSCREEN PROXY (service worker only)
// ============================================================

let offscreenCreating = null;

async function ensureOffscreen() {
    const url = chrome.runtime.getURL('offscreen.html');
    const existing = await chrome.runtime.getContexts({ contextTypes: ['OFFSCREEN_DOCUMENT'], documentUrls: [url] });
    if (existing.length) return;
    offscreenCreating ??= chrome.offscreen.createDocument({
        url: 'offscreen.html',
        reasons: ['WORKERS'],
        justification: 'Run Chrome built-in on-device AI (Prompt API), which is not exposed to service workers.'
    }).finally(() => { offscreenCreating = null; });
    await offscreenCreating;
}

async function callOffscreen(type, payload = {}) {
    await ensureOffscreen();
    return chrome.runtime.sendMessage({ target: 'offscreen', type, ...payload });
}

// ============================================================
// LOCAL AI (Gemini Nano)
// ============================================================

/**
 * @returns {Promise<{available: boolean, state: 'available'|'downloadable'|'downloading'|'unavailable'|'unsupported', reason?: string}>}
 */
async function checkLocalAIAvailability() {
    if (!hasLanguageModel()) {
        if (canUseOffscreen()) {
            try {
                return await callOffscreen('LOCAL_AVAILABILITY');
            } catch (error) {
                return { available: false, state: 'unsupported', reason: 'On-device AI could not be started.' };
            }
        }
        return {
            available: false,
            state: 'unsupported',
            reason: 'Chrome built-in AI (Prompt API) is not available in this browser.'
        };
    }
    try {
        const state = await LanguageModel.availability(LM_OPTIONS);
        if (state === 'available') return { available: true, state };
        const reasons = {
            downloadable: 'Gemini Nano needs to be downloaded.',
            downloading: 'Gemini Nano is downloading.',
            unavailable: 'This device does not support Gemini Nano.'
        };
        return { available: false, state, reason: reasons[state] || `Model status: ${state}` };
    } catch (error) {
        return { available: false, state: 'unavailable', reason: error.message };
    }
}

/**
 * Download Gemini Nano. Must be called from a user gesture in an extension page.
 * @param {(fraction: number) => void} [onProgress]
 */
async function downloadLocalModel(onProgress) {
    if (!hasLanguageModel()) throw new Error('Chrome built-in AI (Prompt API) is not available in this browser.');
    const session = await LanguageModel.create({
        ...LM_OPTIONS,
        monitor(m) {
            m.addEventListener('downloadprogress', (e) => onProgress?.(e.loaded));
        }
    });
    session.destroy();
}

// One base session per system prompt; each polish runs in a clone so context never accumulates.
let baseSession = null;
let baseSessionPrompt = null;

async function getBaseSession(instruction) {
    if (baseSession && baseSessionPrompt === instruction) return baseSession;
    baseSession?.destroy();
    baseSession = null;
    const session = await LanguageModel.create({
        ...LM_OPTIONS,
        initialPrompts: [{ role: 'system', content: instruction }]
    });
    baseSession = session;
    baseSessionPrompt = instruction;
    return session;
}

/** @returns {Promise<{success: boolean, text?: string, error?: string, errorCode?: string}>} */
async function generateWithLocalAI(userPrompt, systemInstruction, signal) {
    if (signal?.aborted) return cancelled();
    if (!hasLanguageModel() && canUseOffscreen()) {
        // AbortSignal can't cross runtime messaging; forward the abort as LOCAL_CANCEL instead.
        const id = crypto.randomUUID();
        const onAbort = () => chrome.runtime.sendMessage({ target: 'offscreen', type: 'LOCAL_CANCEL', id }).catch(() => {});
        signal?.addEventListener('abort', onAbort, { once: true });
        try {
            return await callOffscreen('LOCAL_PROMPT', { userPrompt, systemInstruction, id });
        } catch (error) {
            return { success: false, error: 'On-device AI could not be started.', errorCode: 'NANO_UNAVAILABLE' };
        } finally {
            signal?.removeEventListener('abort', onAbort);
        }
    }
    let session;
    try {
        const base = await getBaseSession(fullInstruction(systemInstruction));
        session = await base.clone({ signal });
        const text = await session.prompt(wrapUserInput(userPrompt), { signal });
        return text ? { success: true, text } : { success: false, error: 'Empty response from Gemini Nano', errorCode: 'EMPTY' };
    } catch (error) {
        if (signal?.aborted) return cancelled();
        return { success: false, error: `Gemini Nano error: ${error.name || 'Error'}`, errorCode: 'UNKNOWN' };
    } finally {
        session?.destroy();
    }
}

// ============================================================
// CLOUD AI (Gemini & Groq)
// ============================================================

function parseRetryAfter(response, errorData) {
    const header = response.headers.get('retry-after');
    if (header) {
        const secs = Number(header);
        if (Number.isFinite(secs)) return Math.ceil(secs);
        const date = Date.parse(header);
        if (!Number.isNaN(date)) return Math.max(0, Math.ceil((date - Date.now()) / 1000));
    }
    // Gemini: error.details[] contains google.rpc.RetryInfo { retryDelay: "12s" }
    const retryInfo = errorData?.error?.details?.find(d => d['@type']?.endsWith('RetryInfo'));
    const secs = parseFloat(retryInfo?.retryDelay);
    return Number.isFinite(secs) ? Math.ceil(secs) : undefined;
}

async function httpError(response, providerName) {
    const errorData = await response.json().catch(() => ({}));
    const status = response.status;
    if (status === 401 || status === 403) {
        return { success: false, error: `${providerName} rejected the API key.`, errorCode: 'INVALID_KEY' };
    }
    if (status === 429) {
        return { success: false, error: `${providerName} rate limit reached.`, errorCode: 'RATE_LIMIT', retryAfter: parseRetryAfter(response, errorData) };
    }
    const detail = String(errorData?.error?.message || response.statusText || '').slice(0, 200);
    return { success: false, error: `${providerName} error (HTTP ${status})${detail ? `: ${detail}` : ''}`, errorCode: 'UNKNOWN' };
}

async function postJson(url, headers, body, providerName, signal) {
    let response;
    try {
        response = await fetch(url, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', ...headers },
            body: JSON.stringify(body),
            signal
        });
    } catch (error) {
        if (signal?.aborted) return { error: cancelled() };
        return { error: { success: false, error: `Could not reach ${providerName}. Check your connection.`, errorCode: 'NETWORK' } };
    }
    if (!response.ok) return { error: await httpError(response, providerName) };
    try {
        return { data: await response.json() };
    } catch (error) {
        if (signal?.aborted) return { error: cancelled() };
        return { error: { success: false, error: `Invalid response from ${providerName}.`, errorCode: 'UNKNOWN' } };
    }
}

async function generateWithGemini(userPrompt, systemInstruction, apiKey, model, signal) {
    const { data, error } = await postJson(
        `${GEMINI_API_BASE_URL}/${model}:generateContent`,
        { 'x-goog-api-key': apiKey },
        {
            contents: [{ role: 'user', parts: [{ text: wrapUserInput(userPrompt) }] }],
            systemInstruction: { parts: [{ text: fullInstruction(systemInstruction) }] },
            generationConfig: { temperature: 0.7, maxOutputTokens: 2048 }
        },
        'Gemini',
        signal
    );
    if (error) return error;
    const text = data.candidates?.[0]?.content?.parts?.map(p => p.text || '').join('');
    return text ? { success: true, text } : { success: false, error: 'Empty response from Gemini', errorCode: 'EMPTY' };
}

async function generateWithGroq(userPrompt, systemInstruction, apiKey, model, signal) {
    const { data, error } = await postJson(
        GROQ_API_ENDPOINT,
        { Authorization: `Bearer ${apiKey}` },
        {
            messages: [
                { role: 'system', content: fullInstruction(systemInstruction) },
                { role: 'user', content: wrapUserInput(userPrompt) }
            ],
            model,
            temperature: 0.7,
            max_tokens: 2048
        },
        'Groq',
        signal
    );
    if (error) return error;
    const text = data.choices?.[0]?.message?.content;
    return text ? { success: true, text } : { success: false, error: 'Empty response from Groq', errorCode: 'EMPTY' };
}

// ============================================================
// UNIFIED API
// ============================================================

const NANO_ERROR_CODES = { downloadable: 'NANO_DOWNLOADABLE', downloading: 'NANO_DOWNLOADING' };

/** @returns {Promise<{mode: string, status: string, details: string}>} */
async function getAIMode() {
    const storage = await chrome.storage.sync.get(['aiMode', 'cloudProvider', 'geminiApiKey', 'groqApiKey']).catch(() => ({}));
    const preferredMode = storage.aiMode || 'cloud';

    if (preferredMode === 'local') {
        const local = await checkLocalAIAvailability();
        if (local.available) {
            return { mode: 'local', status: '⚡ Local Only', details: 'Using on-device Chrome AI.' };
        }
        return { mode: 'none', status: '❌ Local AI Unavailable', details: local.reason || 'Browser does not support Gemini Nano.' };
    }

    if (storage.cloudProvider === 'groq') {
        return storage.groqApiKey?.trim()
            ? { mode: 'cloud', status: '☁️ Cloud Only (Groq)', details: 'Using Groq API.' }
            : { mode: 'none', status: '❌ Groq Key Required', details: 'Please enter your Groq API Key.' };
    }
    return storage.geminiApiKey?.trim()
        ? { mode: 'cloud', status: '☁️ Cloud Only (Gemini)', details: 'Using Google Gemini API.' }
        : { mode: 'none', status: '❌ Gemini Key Required', details: 'Please enter your Gemini API Key.' };
}

const cleanAIResponse = (text) => {
    const match = text.match(/<result>([\s\S]*?)<\/result>/i);
    return (match ? match[1] : text).trim();
};

/**
 * @returns {Promise<{success: boolean, text?: string, error?: string, errorCode?: string, retryAfter?: number, mode: string}>}
 */
async function generatePolishedText(userPrompt, systemInstruction, signal) {
    let storage;
    try {
        storage = await chrome.storage.sync.get(['geminiApiKey', 'groqApiKey', 'cloudModel', 'aiMode', 'cloudProvider']);
    } catch (error) {
        return { success: false, error: 'Storage access failed', errorCode: 'UNKNOWN', mode: 'none' };
    }

    const finish = (result, mode) => result.success
        ? { success: true, text: cleanAIResponse(result.text), mode }
        : { ...result, mode };

    if (storage.aiMode === 'local') {
        const avail = await checkLocalAIAvailability();
        if (!avail.available) {
            return {
                success: false,
                error: `Gemini Nano unavailable: ${avail.reason}`,
                errorCode: NANO_ERROR_CODES[avail.state] || 'NANO_UNAVAILABLE',
                mode: 'local'
            };
        }
        return finish(await generateWithLocalAI(userPrompt, systemInstruction, signal), 'local');
    }

    const provider = storage.cloudProvider === 'groq' ? 'groq' : 'gemini';
    const model = resolveCloudModel(provider, storage.cloudModel);
    const apiKey = (provider === 'groq' ? storage.groqApiKey : storage.geminiApiKey)?.trim();
    if (!apiKey) {
        return { success: false, error: `${provider === 'groq' ? 'Groq' : 'Gemini'} API key missing`, errorCode: 'NO_KEY', mode: 'cloud' };
    }
    const result = provider === 'groq'
        ? await generateWithGroq(userPrompt, systemInstruction, apiKey, model, signal)
        : await generateWithGemini(userPrompt, systemInstruction, apiKey, model, signal);
    return finish(result, result.success ? `cloud-${provider}` : 'cloud');
}

export const AIService = {
    generatePolishedText,
    checkLocalAIAvailability,
    downloadLocalModel,
    getAIMode,
    generateWithLocalAI
};
