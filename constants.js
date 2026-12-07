/**
 * PromptSmith - Shared Constants
 *
 * Centralized constants used across multiple files to ensure consistency.
 */

// Default system prompt - single source of truth
export const DEFAULT_SYSTEM_PROMPT = 'Rewrite this prompt to be clear, concise, and professional. Fix any grammar errors.';

// Gemini API endpoint (base URL - model will be injected dynamically)
export const GEMINI_API_BASE_URL = 'https://generativelanguage.googleapis.com/v1beta/models';
export const DEFAULT_GEMINI_MODEL = 'gemini-3.5-flash-lite';

// Groq API constants
export const GROQ_API_ENDPOINT = 'https://api.groq.com/openai/v1/chat/completions';
export const DEFAULT_GROQ_MODEL = 'openai/gpt-oss-20b';

// Default Settings
export const DEFAULT_CLOUD_PROVIDER = 'gemini';
export const DEFAULT_PERSONA = 'editor';

// Cloud Provider Models (verified against official model/deprecation pages 2026-12-06)
export const CLOUD_MODELS = {
    gemini: [
        { value: 'gemini-3.5-flash-lite', label: '[Fast, Cheap] Gemini 3.5 Flash-Lite' },
        { value: 'gemini-3.6-flash', label: '[Balanced] Gemini 3.6 Flash' },
        { value: 'gemini-3.8-flash', label: '[Newest, Smartest] Gemini 3.8 Flash' }
    ],
    groq: [
        { value: 'openai/gpt-oss-20b', label: '[Fast, Efficient] GPT-OSS 20B' },
        { value: 'openai/gpt-oss-120b', label: '[Expert Logic, Slower] GPT-OSS 120B' }
    ]
};

export const DEFAULT_CLOUD_MODELS = { gemini: DEFAULT_GEMINI_MODEL, groq: DEFAULT_GROQ_MODEL };

/** Returns `model` if it is offered for `provider`, else that provider's default. */
export function resolveCloudModel(provider, model) {
    const p = CLOUD_MODELS[provider] ? provider : DEFAULT_CLOUD_PROVIDER;
    return CLOUD_MODELS[p].some(m => m.value === model) ? model : DEFAULT_CLOUD_MODELS[p];
}
