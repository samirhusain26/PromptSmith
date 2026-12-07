# Changelog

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
