<p align="center">
  <a href="https://www.webutilspro.com/aviator"><img src="docs/aviator.png" width="100%" alt="Aviator — Your computer, by voice. With your own AI. Free and open source, for Mac, Windows and Linux."></a>
</p>

<p align="center">
  <a href="https://www.webutilspro.com"><img alt="Made by WebUtilsPro" src="https://img.shields.io/badge/made_by-WebUtilsPro-ffcc1a?labelColor=0f5147"></a>
  <a href="https://github.com/DHIMANvivek/opensky-voice/releases/latest"><img alt="Newest release" src="https://img.shields.io/github/v/release/DHIMANvivek/opensky-voice?color=118c55&amp;label=download&amp;labelColor=04170f"></a>
  <a href="https://github.com/DHIMANvivek/opensky-voice/actions/workflows/mac.yml"><img alt="Mac build and test" src="https://github.com/DHIMANvivek/opensky-voice/actions/workflows/mac.yml/badge.svg?branch=main"></a>
  <a href="https://github.com/DHIMANvivek/opensky-voice/actions/workflows/windows.yml"><img alt="Windows build and test" src="https://github.com/DHIMANvivek/opensky-voice/actions/workflows/windows.yml/badge.svg?branch=main"></a>
  <a href="LICENSE"><img alt="MIT license" src="https://img.shields.io/badge/license-MIT-eeb13f?labelColor=04170f"></a>
  <a href="CONTRIBUTING.md"><img alt="Contributions welcome" src="https://img.shields.io/badge/contributions-welcome-118c55?labelColor=04170f"></a>
</p>

<p align="center">
  <a href="#download"><strong>Download</strong></a> ·
  <a href="#quick-start">Quick start</a> ·
  <a href="#hold-a-key-and-talk">Hold to talk</a> ·
  <a href="#photo-video-and-quick-reactions">Video</a> ·
  <a href="#see-it">Screenshots</a> ·
  <a href="#choose-a-connection">Your AI</a> ·
  <a href="#what-does-it-cost">Costs</a> ·
  <a href="#local-commands">Commands</a> ·
  <a href="https://www.webutilspro.com/aviator">WebUtilsPro</a> ·
  <a href="CONTRIBUTING.md">Contribute</a>
</p>

# Talk to your computer, and it does the work

**Aviator clicks, types and opens apps for you, on Mac, Windows and Linux.** Hold a key and say what you want, or type it. It runs on the AI you already have: your ChatGPT or Claude plan, an API key, or a model on your own computer. Aviator itself is free, and it has no account. It’s made by [WebUtilsPro](https://www.webutilspro.com), home of 60 free online tools for developers.

- “Point to the mute button.”
- “What does this error message mean?”
- “Open the calculator and work out 18% of 2,450.”

Some commands, such as `scroll down` and `open downloads`, [work without any AI](#local-commands).

<p align="center">
  <a href="https://www.webutilspro.com/aviator#film"><img src="docs/film.gif" width="100%" alt="Three scenes: Aviator finds the cheapest flight from a typed request, sets a spoken reminder, and puts a label on the button that exports a PDF"></a><br>
  <a href="https://www.webutilspro.com/aviator#film"><strong>▶ Watch the whole film with sound</strong></a> · 88 seconds, with the setup on a Mac. The screens are re-created, and the waiting times are shorter than in real use.
</p>

**Aviator uses [Opensky](https://github.com/saadkamal/opensky)** by Saad Kamal and contributors, under the [MIT License](LICENSE). We added hold to talk on Mac, Windows and Hyprland, backup models, a smaller bar and its own look. [More about Opensky](#built-on-opensky).

> [!WARNING]
> **Aviator clicks, types and runs commands without asking.** To approve each step instead, turn on **Settings → Preferences → Ask before clicking and typing**. Close private windows first: the AI you choose receives pictures of your screen. [What leaves your computer?](SECURITY.md)

## Download

Get the newest version from the [release page](https://github.com/DHIMANvivek/opensky-voice/releases/latest). `SHA256SUMS`, next to the files, lets you check your download.

| Your computer | File | First start |
| --- | --- | --- |
| **Mac** · Apple silicon, macOS 13 or later | `Aviator-…-mac-arm64.dmg` | Drag Aviator to Applications. macOS blocks it once, because Apple hasn’t notarized it: [what to do](docs/mac.md#or-download-it). |
| **Windows** 10 or 11 · x64 | `Aviator-…-win-x64-Setup.exe` or `.zip` | New in 0.8.0. Windows warns you, because the app isn’t signed: [what to do](docs/windows.md#1-install-it). |
| **Linux** · x64, Hyprland or X11 | `Aviator-…-linux-x64.AppImage` or `.tar.gz` | Install the [desktop tools](docs/linux.md) first. |
| **Mac** · Intel | – | [Run it from source](docs/mac.md). |

Aviator keeps its settings in the same folder as Opensky, so the two can’t run at the same time. On Linux, the command is still `opensky`.

### Updates

Choose **Check for Updates** in the tray or in **Settings → Preferences**. To hear about new versions automatically, turn on **Check GitHub daily for updates**. Aviator asks before it downloads something and before it restarts.

- **Windows installer and Linux AppImage:** Aviator installs the update. Keep the AppImage in a folder you can write to.
- **Mac, Linux archive and source:** the release page opens, and you replace the app yourself.
- **Windows ZIP:** the update installs Aviator the way Setup does.

## Quick start

**Try it without an AI first.** Choose **Skip for now**, type `label Hello` and press Enter. A label appears on your screen.

Then connect your AI:

1. **Choose a connection.** Open **Settings → Connection**. **Help me choose** suggests one. The quickest start is **Gemini Live** with a [key from Google AI Studio](https://aistudio.google.com/apikey), because voice is included. [All connections](#choose-a-connection)
2. **Allow access.** Press **Check all permissions**. A Mac asks for Accessibility and Screen Recording. Quit Aviator and open it again afterwards. For voice, also allow the microphone.
3. **Start.** Choose **Start listening** or **Use text only**.

<kbd>Ctrl</kbd> + <kbd>Space</kbd> shows the bar, and so does **Show Aviator** in the tray. If another app already uses that shortcut, **Preferences** shows which one Aviator got. Drag the logo to move the bar.

**To stop it,** press <kbd>Esc</kbd>, or **Stop** in the bar or tray. On Windows, moving the mouse pauses it too. On a Mac you can keep using the mouse; to pause on movement there as well, choose another **Pointer tolerance** in **Settings → Preferences**. On Hyprland, use the [stop shortcut](packaging/omarchy/opensky.lua) or run `opensky --stop`. If a gamepad keeps pausing it, [change the pointer tolerance](docs/commands.md#gamepads-and-pointer-drift).

> [!IMPORTANT]
> **Gemini Live and MiniCPM Live receive your microphone and your main screen the whole time they listen, also when you say nothing.** MiniCPM does this on your own computer. With **Listen automatically on launch**, it starts as soon as you open Aviator.

## Photo, video and quick reactions

Most AIs look at single pictures of your screen, and each look takes them a few seconds. Aviator helps in three ways, on Mac, Windows and Linux with X11:

- **Photo and video.** Choose it under **Settings → Preferences → What the AI sees**. When something moves, ChatGPT, Claude, OpenRouter, Vercel and custom APIs also get small pictures of the last seconds. This uses more of your plan, so **Photo** is the default. **Gemini Live** and **MiniCPM Live** always get a steady stream, about one picture a second.
- **Catch what pops up.** “Play this game: click every mole that pops up.” The AI says where and for how long, and Aviator itself clicks whatever appears there, in about a tenth of a second. It stops after 20 seconds at most, and <kbd>Esc</kbd> stops it at once.
- **Wait for a change.** “Press Skip when it appears.” Aviator watches the screen on your computer for up to 20 seconds at a time, and the AI looks again when something changes.

## Hold a key and talk

Hold the key, speak, and let go. A tap opens the bar.

| | Key | Guide |
| --- | --- | --- |
| Mac | Right <kbd>Option</kbd> | [Mac](docs/mac.md#4-hold-to-talk) |
| Windows | Right <kbd>Ctrl</kbd> | [Windows](docs/windows.md#4-hold-to-talk) |
| Linux with Hyprland | Left <kbd>Alt</kbd> | [Linux](docs/linux.md#hold-to-talk-permissions-and-backups-on-hyprland) |

**On a Mac, a click on the microphone keeps it on** until you click again or say “stop listening”. While a video plays or Aviator works, begin with its name: “Aviator, pause the video.”

Whisper turns your words into text, on your own computer. You set it up once: [on a Mac](docs/mac.md#3-set-up-local-whisper), [on Windows](docs/windows.md#3-set-up-local-whisper) or [on Linux](docs/local.md#add-voice-with-whisper).

**In your language.** Whisper and most models understand more than English. Leave **Settings → Connection → Language** on **Automatic**, or choose yours if short sentences come out wrong. Short commands work in many languages too: try `Desplázate hacia abajo`, `مرر للأسفل`, `Sogeza chini` or `向下滚动`. The app’s own menus are in English and Korean.

## See it

<table>
<tr><td width="50%"><img src="docs/screenshots/listening.png" alt="Dark bar that says Speak now, with an earlier answer below"></td><td width="50%"><img src="docs/screenshots/answered.png" alt="Dark bar with the question When’s my design review? and the answer Thursday at 2 pm"></td></tr>
<tr><td align="center">Hold the key and speak</td><td align="center">Read the answer</td></tr>
<tr><td><img src="docs/screenshots/connect.png" alt="Settings with the ChatGPT subscription connected and a model for voice"></td><td><img src="docs/screenshots/permissions.png" alt="Settings with the permissions for input, screen and microphone"></td></tr>
<tr><td align="center">Choose your AI</td><td align="center">See what it may use</td></tr>
</table>

<details>
<summary>More screenshots</summary>

<table>
<tr><td width="50%"><img src="docs/screenshots/command.png" alt="Light bar with a typed question"></td><td width="50%"><img src="docs/screenshots/preferences.png" alt="Preferences for the shortcut, instructions of your own and the speed of the mouse"></td></tr>
<tr><td align="center">Type instead</td><td align="center">Make it yours</td></tr>
<tr><td><img src="docs/screenshots/gemini.png" alt="Gemini Live connection with a model and a note about sharing the screen"></td><td><img src="docs/screenshots/openrouter-neon.png" alt="OpenRouter connection with a key and a model"></td></tr>
<tr><td align="center">Gemini Live</td><td align="center">OpenRouter</td></tr>
<tr><td><img src="docs/screenshots/studio.png" alt="MonstarX Studio with a local model, and Whisper ready"></td><td><img src="docs/screenshots/minicpm.png" alt="MiniCPM Live with a note about the local server"></td></tr>
<tr><td align="center">A model on your computer</td><td align="center">MiniCPM Live, offline</td></tr>
</table>

</details>

The screenshots show Aviator on a Mac, with sample data.

## Choose a connection

Choose one in **Settings → Connection**. You can change it at any time.

| Connection | How it works | What you need |
| --- | --- | --- |
| **ChatGPT subscription** · Codex | Sends your request and a picture of the screen when it needs one. Counts toward the limits of your plan. | [Codex CLI](https://developers.openai.com/codex/cli/), signed in with ChatGPT. For voice, a model marked **Voice** or [local Whisper](docs/local.md#using-whisper-with-a-chatgpt-subscription). |
| **Claude subscription** · Claude Code | The same, with Claude. Counts toward the limits of your plan. [Read this first](#with-your-claude-plan). | [Claude Code](https://code.claude.com/docs/en/setup), signed in. For voice, [local Whisper](docs/local.md#add-voice-with-whisper). |
| **Gemini Live** · Google AI Studio | Streams your voice and your screen. Starts with `gemini-4-live`. | [Google Gemini API key](https://aistudio.google.com/apikey) |
| **Gemini Live** · OpenRouter | Streams to `google/gemini-3.8-live`. | [OpenRouter key](https://openrouter.ai/settings/keys) with access to realtime (alpha) |
| **OpenAI API** · Realtime | Streams your voice and sends pictures of the screen while you speak. Starts with `gpt-realtime-2.1`. | OpenAI API key with access to Realtime. This isn’t part of a ChatGPT plan. |
| **OpenRouter API** | Sends your request with a picture of the screen. Starts with `google/gemini-4-neon` if it’s available. | [OpenRouter key](https://openrouter.ai/settings/keys) and a [model](https://openrouter.ai/models) for images and tools |
| **Vercel AI Gateway** | The same. Starts with `google/gemini-4-neon-fast`. | [AI Gateway key](https://vercel.com/d?to=%2F%5Bteam%5D%2F%7E%2Fai-gateway%2Fapi-keys). For voice, [local Whisper](docs/local.md#add-voice-with-whisper). |
| **OpenAI-compatible API** | Sends text and pictures to a server you choose. | Its address, a model for images and tools, and a key if it asks for one. For voice, [local Whisper](docs/local.md#add-voice-with-whisper). |
| **Ollama** | Runs on your computer. | [Ollama](https://ollama.com/) with `qwen3-vl:2b-instruct` or another model for images. For voice, [local Whisper](docs/local.md#add-voice-with-whisper). |
| **MonstarX Studio** | Runs on your computer, with the model you opened in [Studio](https://github.com/saadkamal/monstarx-studio). | Its [local API](docs/local.md#monstarx-studio). For voice, [local Whisper](docs/local.md#add-voice-with-whisper). |
| **MiniCPM Live** · experimental | Runs on your computer. Hears you, sees the screen and answers in text. | [Studio’s MiniCPM server](docs/local.md#minicpm-live) |

**If your AI doesn’t answer, Aviator asks the next one.** It sends the same request and a picture of your screen to ChatGPT or Claude, if you are signed in to Codex or Claude Code, and then to services whose key you saved. This also happens if you chose a model on your own computer. To keep everything there, sign out of both and save no keys.

### With your Claude plan

Anthropic [doesn’t permit other apps](https://code.claude.com/docs/en/legal-and-compliance) to send requests through your plan. Aviator starts the Claude Code that you installed yourself, and the rules don’t clearly say whether that is fine. Decide for yourself, or use another connection.

<details>
<summary>Signing in, changing models and tuning the speed</summary>

- **ChatGPT.** Select **Sign in** or run `codex login`. Aviator keeps Codex ready between requests. On supported models such as [GPT-6.3 Astra](https://developers.openai.com/api/docs/models/gpt-6.3-astra), choosing **Fast** or **Ultrafast** also shortens the pause that ends a command from 360 to 260 ms. Both can use more of your allowance. If you pause mid-sentence, stick with **Use Codex settings**. A failed request never switches you to API billing.
- **Gemini Live.** Use the mic to start sharing. **Stop** ends both streams. In text-only mode, Aviator sends images on demand. Replies appear as text in the bar.
- **OpenAI Realtime.** Try [GPT-Realtime-2.1 mini](https://developers.openai.com/api/docs/models/gpt-realtime-2.1-mini) for short commands. Aviator uploads a screenshot when you start speaking and sends a fresh one if the screen has changed by the time you pause. Select a model or enter its ID. A saved choice overrides `OPENSKY_MODEL`.
- **OpenAI-compatible API.** Open [Settings → Connection](docs/screenshots/custom.png) and enter the model ID your gateway uses. With `https://gateway.example.com/v1` as the base URL, Aviator sends requests to `/v1/chat/completions`. For a server on this computer, you can use an address like `http://127.0.0.1:8080/v1`. Leave the key blank for a server that accepts anonymous requests. For voice, start [local Whisper](docs/local.md#add-voice-with-whisper) and click **Refresh**. [What the server receives and how to set an environment key](SECURITY.md#custom-gateways).
- **Vercel AI Gateway.** In **Settings → Connection**, choose **Vercel AI Gateway**, paste your gateway key and [pick a model](docs/screenshots/vercel.png). The default is [Gemini 4 Neon Fast](https://vercel.com/ai-gateway/models/google/gemini-4-neon-fast). It uses a higher-priced tier. For continuous voice and video, use **Gemini Live · Google AI Studio** with a Google key. The list shows models that advertise image input and tool calls. You can also enter a custom `provider/model` ID. For voice, start [Whisper](docs/local.md#add-voice-with-whisper) and click **Refresh**. Audio stays on your computer. Vercel and the model provider receive the transcript and screen images when you need the model.
- **API keys.** Paste your key in Settings or set `GEMINI_API_KEY`, `OPENROUTER_API_KEY`, `AI_GATEWAY_API_KEY` or `OPENAI_API_KEY` before launch. Both OpenRouter options share one key. Switching providers turns off automatic listening until you enable it again.
- **Ollama.** Start Ollama, run `ollama pull qwen3-vl:2b-instruct` and select the model in Settings. Aviator connects to `127.0.0.1:11434`. Disable Ollama’s cloud features for offline use.

</details>

## What does it cost?

Aviator is free. Built-in commands and [models on your computer](docs/local.md) cost nothing per request. ChatGPT and Claude use up the limits of your plan.

For paid APIs, this is an estimate by the Opensky project in US dollars: 30 voice commands of six seconds per hour, each with one action and one more request, and a new session after every three.

| Connection | 1 hour | 5 hours | 8 hours |
| --- | ---: | ---: | ---: |
| OpenAI · GPT-Realtime-2.1 mini | $0.22 | $1.10 | $1.76 |
| OpenAI · GPT-Realtime-2.1 | $1.33 | $6.63 | $10.61 |
| Vercel AI Gateway · Gemini 4 Neon Fast | $0.92 | $4.58 | $7.34 |
| OpenRouter · Gemini 4 Neon | $0.55 | $2.76 | $4.41 |
| Gemini Live · 10 min of sharing per hour | $0.63 | $3.15 | $5.04 |
| Gemini Live · 60 min of sharing per hour | $3.08 | $15.39 | $24.63 |

Both rows for Gemini Live have the same 30 commands. The difference is how long you leave it listening in between. [See the prices behind this](docs/costs.md).

## Local commands

These work without an AI. Type one at a time. If Aviator is listening, press **Stop** first.

| Type this | What happens |
| --- | --- |
| `open calculator` · `open files` · `open browser` | Open an app. The available apps depend on your desktop. |
| `scroll down` · `scroll up 400` | Scroll under the pointer. |
| `click` | Click at the pointer. Submit with Enter. |
| `type Hello` | Type `Hello` into the active app. |
| `press primary+a` | Send Command+A on Mac or Ctrl+A on Windows and Linux. |
| `label Look here` | Show a temporary label on the screen. |
| `screenshot` | Copy the screen to the clipboard, replacing its contents. |
| `record 3` | Save a silent WebM in Movies or Videos. Choose 1–15 seconds. |

Also try `next tab`, `zoom in`, `double click` and `bold the selection`. After `scroll down a bit`, `a little more` works for 15 seconds. With local Whisper, you can say the same commands.

[All commands, and what stays on your computer](docs/commands.md)

## How fast is it?

Simple commands don’t wait for an AI, so they feel immediate. The Opensky project measured this on a Mac with an M3 Max chip and a generated voice. We haven’t repeated it with Aviator.

| What | Time |
| --- | ---: |
| Say “scroll down” with local Whisper, until the page moves | **266 ms** |
| Ask Gemini 4 Live for a label, until it is ready to act | **1.31 s** |
| Ask a small model on the same Mac to point at a button | **1.14 s** |

These are three different tasks, so don’t compare them with each other. [How it was measured](docs/latency.md) · [Set up fast voice](docs/fast-voice.md) · [Raw data](docs/benchmarks/README.md)

**How does it compare with Skydive, Claude’s computer use and Gemini?** We [compared them](https://www.webutilspro.com/guides/ai-computer-control), and we also say when you should take one of them instead.

## Build from source

You need Node.js 24 and npm. On Linux, install the [desktop tools](docs/linux.md) first.

```sh
git clone https://github.com/DHIMANvivek/opensky-voice.git
cd opensky-voice
npm ci
npm start
```

| Command | Purpose |
| --- | --- |
| `npm run check` | Check formatting and run the offline tests. |
| `npm run audit:deps` | [Check dependencies](SECURITY.md#dependency-checks) for known vulnerabilities and verify registry signatures. Requires internet access. |
| `npm run test:scroll` | Time a spoken scroll in an isolated window with [local Whisper](docs/fast-voice.md#run-the-test). |
| `npm run test:gemini` | Time a [Gemini Live request](docs/latency.md#run-it-yourself) with a simulated desktop. API charges may apply. |
| `npm run smoke` | Launch an isolated graphical test with synthetic screen data. |
| `npm run pack` | Build and inspect an unpacked app for this OS. |
| `npm run dist` | Build installers and archives for your platform. |
| `npm run test:local -- ollama` | [Test a local model](docs/latency.md#local-models) on the sample screenshots. |

## Help us make it better

Aviator is open source, and everybody can add to it. Tried it on a new desktop? [Tell us](https://github.com/DHIMANvivek/opensky-voice/issues/new?template=bug.yml) which keys worked and whether the clicks landed where you expected. Want to change something? [Find your way around the code](CONTRIBUTING.md).

## More from WebUtilsPro

[**WebUtilsPro**](https://www.webutilspro.com) is our website with 60 free tools for developers. Paste some JSON, a token, an error or a date, see what it is, and open it in the right tool. There is no account and nothing to install.

- [All tools](https://www.webutilspro.com/#tools), such as [JSON Repair](https://www.webutilspro.com/tools/json-repair), [Regex Tester](https://www.webutilspro.com/tools/regex-tester) and [Redact Secrets](https://www.webutilspro.com/tools/redact-text), which hides keys and emails before you paste a log into an AI
- [Guides](https://www.webutilspro.com/guides) with our own measurements, including [Aviator compared with Skydive, Claude and Gemini](https://www.webutilspro.com/guides/ai-computer-control)

It’s open source too, and [anyone can add a tool](https://github.com/DHIMANvivek/webutilspro-frontend/blob/main/CONTRIBUTING.md).

## Built on Opensky

Aviator started as a copy of [Opensky](https://github.com/saadkamal/opensky), by Saad Kamal and contributors. Their work is the base of this app, and most of the code is theirs. They share it under the MIT License, and their copyright notice stays in our [LICENSE](LICENSE).

To see the original, visit [Opensky’s own website](https://saadkamal.github.io/opensky/), with its videos and [how it works inside](https://saadkamal.github.io/opensky/inside-opensky/). [Opensky’s guide in 74 languages](docs/languages/README.md)

<details>
<summary>Download the original Opensky instead</summary>

These are Saad Kamal’s downloads, without our changes. The Opensky project signed them for Mac and Windows.

[Opensky 0.7.0](https://github.com/saadkamal/opensky/releases/tag/v0.7.0) · [SHA-256 checksums](https://github.com/saadkamal/opensky/releases/download/v0.7.0/SHA256SUMS)

| Desktop | Download | First launch |
| --- | --- | --- |
| macOS · Apple Silicon | [**Mac installer (.dmg)**](https://github.com/saadkamal/opensky/releases/download/v0.7.0/Opensky-0.7.0-mac-arm64.dmg) · [ZIP](https://github.com/saadkamal/opensky/releases/download/v0.7.0/Opensky-0.7.0-mac-arm64.zip) | Open the DMG and drag Opensky to Applications. |
| Windows · x64 | [**Windows installer (.exe)**](https://github.com/saadkamal/opensky/releases/download/v0.7.0/Opensky-0.7.0-win-x64-Setup.exe) · [ZIP](https://github.com/saadkamal/opensky/releases/download/v0.7.0/Opensky-0.7.0-win-x64.zip) | Run Setup. For the ZIP, extract the whole folder and open `Opensky.exe`. |
| Linux · x64 | [**AppImage**](https://github.com/saadkamal/opensky/releases/download/v0.7.0/Opensky-0.7.0-linux-x64.AppImage) · [tar.gz](https://github.com/saadkamal/opensky/releases/download/v0.7.0/Opensky-0.7.0-linux-x64.tar.gz) | Install the [desktop tools](docs/linux.md) and make the AppImage executable. For tar.gz, extract it and run `./opensky`. |

</details>

## License

[MIT](LICENSE). You can use, change and share Aviator. Copyright 2026 Saad Kamal and Opensky contributors, with changes by [Vivek Dhiman](https://github.com/DHIMANvivek) and contributors. Other tools, models and services have their own terms. [Credits for the speed tests](demo/README.md#credits)

Aviator is an independent project. It isn’t affiliated with Opensky, OpenAI, Anthropic, Google or Microsoft.
