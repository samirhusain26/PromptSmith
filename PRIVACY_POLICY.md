# Privacy Policy for PromptSmith

**Last Updated:** December 6, 2026

## Overview

PromptSmith is a Chrome extension that enhances your prompts on AI chat platforms (ChatGPT, Claude, and Gemini). We are committed to protecting your privacy and being transparent about our data practices.

## Data Collection

**PromptSmith does NOT collect, transmit, or store any personal data on external servers.**

All data remains on your local device.

## Data Storage

The extension stores the following data **locally in your browser** using Chrome's storage API:

| Data Type | Purpose | Storage Location |
|-----------|---------|------------------|
| API Key (optional) | To use Gemini or Groq API for prompt enhancement | Chrome extension storage (`chrome.storage.sync`) |
| User Preferences | Site toggles, selected persona, AI mode, model, history on/off | Chrome extension storage (`chrome.storage.sync`) |
| Custom Personas | User-edited persona prompts | Chrome extension storage (`chrome.storage.sync`) |
| Prompt History (optional) | Your last 10 polished prompts, shown in Settings | Local to this browser (`chrome.storage.local`) |
| Button Position | Where you dragged the on-page button, per site | Local to this browser |

**Prompt history** can be turned off in Settings (on by default); when off, nothing is saved. You can clear it at any time.

If you use Chrome Sync, Chrome may sync `chrome.storage.sync` data (including your API key and preferences) across your signed-in devices under Google's own policies. Prompt history and button position are not synced.

## AI Processing Modes

PromptSmith offers two AI processing modes:

1. **Gemini Nano (On-Device)** - All processing happens locally in your browser. No data leaves your device.

2. **Cloud API (Gemini or Groq)** - Only when you select it and provide your own API key. Your prompt text is sent over HTTPS directly from your browser to `generativelanguage.googleapis.com` (Gemini) or `api.groq.com` (Groq). The Gemini key is sent in the `x-goog-api-key` request header, not in the URL. We never see your prompt or key.

The extension does not make background network requests, and it holds no persistent connection to keep itself alive.

## Permissions Explained

| Permission | Why We Need It |
|------------|----------------|
| `activeTab` | To act on the current tab when you use the keyboard shortcut or toolbar button |
| `offscreen` | To run Gemini Nano (on-device) in a hidden extension page, since the service worker can't access it |
| `storage` | To save your preferences, API key, personas, and (optionally) history |
| Host permissions: `chatgpt.com`, `chat.openai.com`, `claude.ai`, `gemini.google.com` | To show the button and read/replace the text of your prompt box on those sites only |
| Host permissions: `generativelanguage.googleapis.com`, `api.groq.com` | To send prompts to the cloud provider you choose |

## Third-Party Services

- **Google Generative Language API**: Only used if you choose Gemini as your cloud provider and provide your own API key. Subject to [Google's Privacy Policy](https://policies.google.com/privacy).
- **Groq API**: Only used if you choose Groq as your cloud provider and provide your own API key. Subject to [Groq's Privacy Policy](https://groq.com/privacy-policy/).

## Data Sharing

We do **NOT**:
- Sell your data
- Share your data with third parties
- Track your browsing activity
- Collect analytics or usage statistics

## Data Security

- All local data is stored using Chrome's secure storage APIs
- API keys are used only to call the provider you selected and are never transmitted to us (we have no servers)
- Prompt text and keys are never written to logs
- No external connections are made except when using cloud AI features

## Your Rights

You can:
- **Delete all data**: Uninstall the extension to remove all stored data
- **Clear settings**: Use the extension's settings page to reset preferences
- **Turn off history / clear it**: In Settings
- **Disable cloud features**: Use only on-device AI processing

## Children's Privacy

PromptSmith does not knowingly collect any information from children under 13 years of age.

## Changes to This Policy

We may update this privacy policy from time to time. Any changes will be reflected in the "Last Updated" date above.

## Contact

If you have questions about this privacy policy, please open an issue on our GitHub repository.

---

**Summary**: PromptSmith processes everything locally by default. If you choose to use cloud mode (Gemini or Groq), your prompts are sent to the respective provider's servers for processing.
