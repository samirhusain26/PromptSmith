/**
 * PromptSmith - Background Service Worker
 *
 * - Install defaults and one-time settings migration on update
 * - Opens the options page (action click, OPEN_OPTIONS)
 * - Routes POLISH_TEXT / GET_AI_MODE to the AI service
 * - Forwards the `polish-prompt` keyboard command to the active tab
 */

import { AIService } from './ai_service.js';
import { DEFAULT_SYSTEM_PROMPT, DEFAULT_PERSONA, DEFAULT_CLOUD_PROVIDER, DEFAULT_GEMINI_MODEL, resolveCloudModel } from './constants.js';
import { PERSONAS } from './prompts.js';

const MAX_HISTORY_ENTRIES = 10;

async function saveToPromptHistory(entry) {
  try {
    const { historyEnabled = true } = await chrome.storage.sync.get('historyEnabled');
    if (!historyEnabled) return;
    const { promptHistory = [] } = await chrome.storage.local.get('promptHistory');
    promptHistory.unshift({ timestamp: Date.now(), ...entry });
    promptHistory.length = Math.min(promptHistory.length, MAX_HISTORY_ENTRIES);
    await chrome.storage.local.set({ promptHistory });
  } catch (error) {
    console.error('[PromptSmith] Could not save history:', error.name);
  }
}

// ============================================================
// INSTALLATION & LIFECYCLE
// ============================================================

chrome.runtime.onInstalled.addListener(async (details) => {
  if (details.reason === 'install') {
    await chrome.storage.sync.set({
      aiMode: 'cloud',
      cloudProvider: DEFAULT_CLOUD_PROVIDER,
      cloudModel: DEFAULT_GEMINI_MODEL,
      historyEnabled: true,
      hasCompletedOnboarding: false
    });
    chrome.runtime.openOptionsPage();
  }

  if (details.reason === 'update') {
    const s = await chrome.storage.sync.get(['aiMode', 'cloudProvider', 'cloudModel']);
    const updates = {};
    // Legacy 'auto'/'hybrid' modes were removed; they always behaved as cloud.
    if (s.aiMode === 'auto' || s.aiMode === 'hybrid') updates.aiMode = 'cloud';
    const provider = s.cloudProvider === 'groq' ? 'groq' : 'gemini';
    const model = resolveCloudModel(provider, s.cloudModel);
    if (model !== s.cloudModel) updates.cloudModel = model;
    if (Object.keys(updates).length) await chrome.storage.sync.set(updates);
  }
});

chrome.action.onClicked.addListener(() => chrome.runtime.openOptionsPage());

chrome.commands.onCommand.addListener(async (command) => {
  if (command !== 'polish-prompt') return;
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (!tab?.id) return;
  // Rejects when the tab has no content script (unsupported site); nothing to do there.
  chrome.tabs.sendMessage(tab.id, { type: 'POLISH_SHORTCUT' }).catch(() => {});
});

// ============================================================
// MESSAGE HANDLERS
// ============================================================

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (sender.id !== chrome.runtime.id || message?.target === 'offscreen') return;

  if (message.type === 'GET_AI_MODE') {
    AIService.getAIMode()
      .then(sendResponse)
      .catch((error) => sendResponse({ mode: 'error', status: '❌ Error', details: error.message }));
    return true;
  }

  if (message.type === 'POLISH_TEXT') {
    handlePolishText(message).then(sendResponse);
    return true;
  }

  if (message.type === 'OPEN_OPTIONS') {
    // openOptionsPage() drops the hash, so open the page directly to keep the section.
    const section = typeof message.section === 'string' && message.section.startsWith('#') ? message.section : '';
    chrome.tabs.create({ url: chrome.runtime.getURL('options.html' + section) });
  }
});

async function resolveSystemPrompt() {
  const { activePersona, customPersonaPrompts = {} } = await chrome.storage.sync.get(['activePersona', 'customPersonaPrompts']);
  const persona = activePersona || DEFAULT_PERSONA;
  return customPersonaPrompts[persona] || PERSONAS[persona]?.instruction || DEFAULT_SYSTEM_PROMPT;
}

async function handlePolishText({ text, systemPrompt, test }) {
  try {
    if (typeof text !== 'string' || !text.trim()) {
      return { success: false, error: 'Nothing to polish.', errorCode: 'EMPTY', mode: 'none' };
    }
    const instruction = systemPrompt || await resolveSystemPrompt();
    const result = await AIService.generatePolishedText(text, instruction);
    // Settings "Test connection" requests are not user prompts; keep them out of history.
    if (result.success && !test) {
      await saveToPromptHistory({
        userInput: text,
        systemPrompt: instruction,
        mode: result.mode,
        polishedOutput: result.text
      });
    }
    return result;
  } catch (error) {
    console.error('[PromptSmith] Polish failed:', error.name);
    return { success: false, error: 'Unexpected error while polishing.', errorCode: 'UNKNOWN', mode: 'error' };
  }
}
