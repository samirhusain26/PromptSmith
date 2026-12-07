# Changelog

## 2.2

### Added
- Toolbar pop-up: status, persona, Cloud/Local, on/off for the current site, shortcut, link to all settings.
- On-page button: × to hide it on the tab (Alt+Shift+P brings it back), "Hide on this site" in the persona menu.
- Cancel a running polish (click the busy button or press Escape).
- Persona name shown on the button (icon only on narrow screens); one-time first-use hint.
- Settings: persona cards with "Edit prompt", sticky section menu, brand accent colour.

### Fixed
- Button appeared in random places: it now waits for the composer, anchors to its edge and hides when it's covered or missing. Updated ChatGPT and Gemini composer selectors for their current layouts.
- New installs default to Local only when the on-device model is ready.
- Status no longer shows two error indicators or repeats the same message.
- Editing a persona's prompt no longer switches the active persona.

## 2.1

### Added
- Keyboard shortcut `Alt+Shift+P` (`polish-prompt` command) to polish the active prompt box.
- Polish selection: with text selected, only the selection is polished and replaced.
- Undo to restore the text from before a polish.
- Persona chevron on the on-page button.
- Settings: download the local Gemini Nano model with progress; no more `chrome://flags` setup.
- Settings: history on/off toggle (`historyEnabled`, default on).
- Actionable error messages with error codes (missing/invalid key, rate limit with retry time, model needs download/downloading/unavailable, network).
- Settings: Test connection button, clear history, keyboard-shortcut link; deep links like `options.html#provider`; shorter onboarding (the demo video step was removed).
- Draggable on-page button; position is remembered per site, with Reset position in its menu.
- `scripts/package.sh` builds a runtime-only `dist/PromptSmith-<version>.zip`.

### Changed
- Gemini API key is sent in the `x-goog-api-key` header instead of the URL.
- No service-worker keep-alive port.
- Cloud model lists refreshed: Gemini 3.5 Flash-Lite / 3.6 Flash / 3.8 Flash and Groq GPT-OSS 20B / 120B; stale or unavailable saved models fall back to the provider default.
- Local Gemini Nano now runs in an offscreen document (new `offscreen` permission); minimum Chrome 138.
- Docs rewritten and shortened; privacy policy updated.

### Removed
- `GET_SETTINGS` message.
- Tracked build artifacts (zip, `.DS_Store`, empty sqlite db) are now git-ignored.
