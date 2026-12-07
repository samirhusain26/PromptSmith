# PromptSmith v2.1 shared contract (lead-owned; ask the lead thread before changing)

## Messages (content/options -> background)
- `POLISH_TEXT` `{type, text, systemPrompt?}` -> `{success, text?, mode, error?, errorCode?, retryAfter?}`
  - `errorCode`: `NO_KEY` | `INVALID_KEY` | `RATE_LIMIT` | `NANO_DOWNLOADABLE` | `NANO_DOWNLOADING` | `NANO_UNAVAILABLE` | `NETWORK` | `EMPTY` | `UNKNOWN`
  - `retryAfter`: seconds, when known (RATE_LIMIT).
  - `test: true` on the request (Settings "Test connection") -> background does not save it to history.
  - `error`: short human message, never containing prompt text or keys.
- `GET_AI_MODE` -> `{mode, status, details}` (unchanged shape).
- `OPEN_OPTIONS` `{type, section?}` -> background opens `chrome.tabs.create({url: chrome.runtime.getURL('options.html' + (section||''))})` (openOptionsPage drops the hash). Options page reads `location.hash` + `hashchange`.
- `GET_SETTINGS` is removed. No keep-alive port.

## Background -> content
- Keyboard command `polish-prompt` (manifest `commands`, suggested `Alt+Shift+P`): background sends `{type: 'POLISH_SHORTCUT'}` to the active tab via `chrome.tabs.sendMessage`; content polishes the focused/known input (selection if any).

## Storage
- sync: `aiMode` ('cloud'|'local'), `cloudProvider`, `cloudModel`, `geminiApiKey`, `groqApiKey`, `activePersona`, `customPersonaPrompts`, `enabledSites`, `hasCompletedOnboarding`, NEW `historyEnabled` (default true; background skips saving when false).
- local: `promptHistory` (max 10), NEW `fabPositions` `{[site]: {left, top}}` (content only).

## ai_service.js exports (used by options page)
- `AIService.checkLocalAIAvailability()` -> `{available: boolean, state: 'available'|'downloadable'|'downloading'|'unavailable'|'unsupported', reason?}`
- `AIService.downloadLocalModel(onProgress)` -> Promise<void>; must be called from a user click in the options page; `onProgress(fraction 0..1)`.
- `AIService.getAIMode()`, `AIService.generatePolishedText()` as before.

## Privacy rules
Never log prompt text or keys. No new hosts beyond Gemini/Groq APIs. Polishing selection replaces only the selection.
