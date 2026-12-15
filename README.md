# ✨ PromptSmith v2.2

> **Privacy-first prompt refinement for Chrome.** Polish your prompt before you send it to ChatGPT, Claude or Gemini.

PromptSmith runs either **on-device** (Gemini Nano, built into Chrome) or **directly against a cloud API with your own key** (Gemini or Groq). There is no PromptSmith server and no analytics.

**Project page:** [PromptSmith on samirhusain.info](https://www.samirhusain.info/artifacts/promptsmith)

![PromptSmith](assets/store/store-1-hero.png)

| On the page | Toolbar pop-up | Settings |
|---|---|---|
| ![On the page](assets/store/store-2-on-page.png) | ![Toolbar pop-up](assets/store/store-3-popup.png) | ![Settings](assets/store/store-4-settings.png) |

## Features

- **Polish button** on ChatGPT, Claude and Gemini, with a chevron menu to switch persona. It sits at the edge of the prompt box and hides when the box is covered or gone. It is draggable near the prompt box (position is remembered per site; the menu has **Reset position**). Hover it and click **×** to hide it on this tab until reload (`Alt+Shift+P` brings it back), or choose **Hide on this site** in the menu (turn it back on in Settings → Sites).
- **Toolbar pop-up**: click the PromptSmith icon to see status and switch persona, Cloud/Local, or turn it on/off for the current site. **All settings** opens the full page.
- **Cancel and persona label**: the button shows the current persona (icon only on narrow screens); while polishing it turns into **Cancel** (or press Escape).
- **Keyboard shortcut**: `Alt+Shift+P` polishes the prompt box (Settings → Keyboard shortcut opens `chrome://extensions/shortcuts` to change it).
- **Polish selection**: select part of your prompt and polish just that part; only the selection is replaced.
- **Undo**: after each polish a "Done" toast offers **Undo** for about 6 seconds to restore your original text.
- **Personas**: Editor, Brainstormer, Developer, Thinker, or your own Custom prompt. All editable in Settings. See [PERSONAS.md](PERSONAS.md).
- **History**: the last 10 polished prompts, stored locally. Turn it off in Settings → History and nothing is saved; you can also clear it there.
- **Actionable errors**: a missing or invalid key, a rate limit, or a model that still needs downloading each tell you what to do next, with an **Open settings** button that jumps to the right section.

## Install

1. Clone or download this repo.
2. Open `chrome://extensions` and enable **Developer mode**.
3. **Load unpacked** and select the `PromptSmith` folder.
4. Onboarding (Welcome → Cloud key or Local download → Done, skippable) opens in Settings; pick a provider below.

To build a store-ready zip: `bash scripts/package.sh` (writes `dist/PromptSmith-<version>.zip`).

## Choose a provider

| | Cloud (Gemini / Groq) | Local (Gemini Nano) |
|---|---|---|
| Setup | Paste your API key in Settings | Click **Download local model** in Settings |
| Speed | ~1s | ~3-8s |
| Privacy | Prompt is sent to the provider | Never leaves your device |
| Needs | Internet | Desktop Chrome 138+ with the Prompt API, ~2GB free disk |

**Local model:** no `chrome://flags` steps. In Settings → Provider, choose **Local (on device)** and click **Download local model**; a progress bar shows the download. If the model is unavailable, Settings says why (unsupported Chrome/hardware, or low disk space). Use **Test connection** to check any provider.

**Cloud keys:** get a free key from [Google AI Studio](https://aistudio.google.com/app/apikey) or the [Groq Console](https://console.groq.com/keys). Keys are stored in `chrome.storage.sync`.

### Models

- **Gemini:** Gemini 3.5 Flash-Lite (default), Gemini 3.6 Flash, Gemini 3.8 Flash
- **Groq:** GPT-OSS 20B (default), GPT-OSS 120B

(The list in Settings is authoritative: `constants.js` → `CLOUD_MODELS`.)

## Troubleshooting

- **No button:** refresh the tab and check the site is enabled in Settings → Sites.
- **"Add an API key" / "Invalid key":** open Settings → Provider and paste a valid key.
- **"Rate limited":** wait the suggested seconds, or switch model or provider.
- **"Model needs download" / "Downloading":** open Settings and download the local model, or wait for it to finish.
- **"Local model unavailable":** your Chrome or hardware can't run Gemini Nano; use a cloud provider.

## More

[PERSONAS.md](PERSONAS.md) · [PROMPTING_FLOW.md](PROMPTING_FLOW.md) · [PRIVACY_POLICY.md](PRIVACY_POLICY.md) · [CHANGELOG.md](CHANGELOG.md)

## License

MIT
