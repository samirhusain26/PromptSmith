/**
 * PromptSmith - Offscreen document
 * Hosts Gemini Nano (Prompt API) for the service worker, where `LanguageModel` is not exposed.
 */
import { AIService } from './ai_service.js';

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
    if (message?.target !== 'offscreen' || sender.id !== chrome.runtime.id) return;

    if (message.type === 'LOCAL_AVAILABILITY') {
        AIService.checkLocalAIAvailability().then(sendResponse);
        return true;
    }
    if (message.type === 'LOCAL_PROMPT') {
        AIService.generateWithLocalAI(message.userPrompt, message.systemInstruction).then(sendResponse);
        return true;
    }
});
