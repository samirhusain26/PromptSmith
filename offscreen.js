/**
 * PromptSmith - Offscreen document
 * Hosts Gemini Nano (Prompt API) for the service worker, where `LanguageModel` is not exposed.
 */
import { AIService } from './ai_service.js';

const inflight = new Map(); // LOCAL_PROMPT id -> AbortController

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
    if (message?.target !== 'offscreen' || sender.id !== chrome.runtime.id) return;

    if (message.type === 'LOCAL_AVAILABILITY') {
        AIService.checkLocalAIAvailability().then(sendResponse);
        return true;
    }
    if (message.type === 'LOCAL_PROMPT') {
        const controller = new AbortController();
        inflight.set(message.id, controller);
        AIService.generateWithLocalAI(message.userPrompt, message.systemInstruction, controller.signal)
            .then(sendResponse)
            .finally(() => inflight.delete(message.id));
        return true;
    }
    if (message.type === 'LOCAL_CANCEL') {
        inflight.get(message.id)?.abort();
    }
});
