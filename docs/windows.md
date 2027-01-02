# Aviator on Windows

Aviator runs on 64-bit Windows 10 and 11. Windows support, with hold to talk, is new in 0.8.0. So far it has been checked by automatic tests, not by daily use, so please [report what doesn’t work](https://github.com/DHIMANvivek/opensky-voice/issues/new?template=bug.yml). Drawing with the mouse button held and the `window` commands are only on Hyprland.

## 1. Install it

Get `Aviator-…-win-x64-Setup.exe` from the [release page](https://github.com/DHIMANvivek/opensky-voice/releases/latest) and open it. It installs for your account only and doesn’t ask for an administrator.

The download isn’t signed with a paid certificate, so Windows warns you with **Windows protected your PC**. Choose **More info → Run anyway**. Only do this with a file from the release page. To be sure that it is complete and unchanged, compare it with `SHA256SUMS` in PowerShell:

```powershell
Get-FileHash $HOME\Downloads\Aviator-*-Setup.exe
```

If **Smart App Control** is on, Windows 11 blocks unsigned apps and doesn’t offer **Run anyway**. Then Aviator can’t run on that computer. We don’t suggest turning Smart App Control off for it.

The ZIP works without installing: extract the whole folder and open `Aviator.exe`. To run Aviator from source instead, you need [Node.js](https://nodejs.org/) 24 and Git:

```powershell
git clone https://github.com/DHIMANvivek/opensky-voice.git
cd opensky-voice
npm ci
npm start
```

## 2. Connect an AI

Open **Settings → Connection** in the bar and choose one. For a subscription, install its own program first, sign in there and check that it works in a terminal:

- **ChatGPT:** [Codex CLI](https://developers.openai.com/codex/cli)
- **Claude:** [Claude Code](https://code.claude.com/docs/en/setup)

Aviator finds both, whether you installed them with their own installer or with npm.

## 3. Set up local Whisper

Hold to talk writes down speech with a Whisper server on this computer, on port 8178. Without it you can still type. Whisper needs Microsoft’s [Visual C++ runtime](https://aka.ms/vs/17/release/vc_redist.x64.exe), which many computers already have. Then run this in PowerShell:

```powershell
mkdir $HOME\whisper
cd $HOME\whisper
curl.exe -L -o whisper.zip https://github.com/ggml-org/whisper.cpp/releases/download/b5907/whisper-bin-x64.zip
Expand-Archive whisper.zip .
curl.exe -L -O https://huggingface.co/ggerganov/whisper.cpp/resolve/main/ggml-small.bin
curl.exe -L -O https://huggingface.co/ggml-org/whisper-vad/resolve/main/ggml-silero-v5.1.2.bin
```

That’s all. Aviator starts it when you want to speak, and stops it when you quit. Before version 0.8.2, or if it is in another folder than `whisper` in your user folder, start it yourself and leave the window open:

```powershell
cd $HOME\whisper
.\Release\whisper-server.exe --port 8178 -m ggml-small.bin --vad --vad-model ggml-silero-v5.1.2.bin
```

`small` is about 490 MB and runs on the processor. `ggml-large-v3-q5_0.bin`, from the same place, is about 1.1 GB and understands quiet and accented speech better, but it is slow without a graphics card. With an NVIDIA card, use the `cuda` download from the [same release](https://github.com/ggml-org/whisper.cpp/releases/tag/b5907) instead. Nothing you say leaves the computer.

## 4. Hold to talk

- **Tap right Ctrl** to open Aviator. **Hold it, speak, and let go** to send. Or click the microphone and speak: it sends when you pause, or when you click again.
- Left Ctrl is left alone, and right Ctrl still works in shortcuts. If you press another key or mouse button with it, such as Ctrl + C or Ctrl + click, Aviator forgets the press and nothing is sent. It can’t see the mouse wheel, so zoom with left Ctrl + wheel.
- When Aviator answers with a question, just answer: the microphone opens by itself and closes after 9 seconds without speech. Press Esc to close it sooner.
- **Which microphone?** The one chosen in Windows under **Settings → System → Sound**.
- **Another key.** Some laptops have no right Ctrl. Quit Aviator and add `"talkKey": "right-alt"` to `%APPDATA%\Opensky\preferences.json`. Or hold the microphone button in the bar.
- **Showing the bar.** **Settings → Preferences** shows the shortcut Aviator got, usually <kbd>Ctrl</kbd> + <kbd>Space</kbd>.

To notice the key, Aviator asks Windows 40 times a second whether it is down. While you hold it, it also asks whether any other key is, to recognize shortcuts. It doesn’t store or send any of this.

## What is different on Windows

- **Administrator windows.** Windows doesn’t let Aviator click, type or notice the talk key in an app that runs as administrator. Don’t run Aviator as administrator to get around this.
- **Moving the mouse pauses Aviator.** So does pressing a key. Change how much movement is allowed in **Settings → Preferences → Pointer tolerance**.
- **Mail isn’t protected.** Hiding mail windows and always asking first works only on Hyprland. See [Security and privacy](../SECURITY.md).

## If something doesn’t work

- **“Windows is blocking the microphone.”** Open **Settings → Privacy & security → Microphone** and turn on microphone access, also for desktop apps.
- **“Local Whisper disconnected.”** Start `whisper-server` as shown above. Check that nothing else uses port 8178, or set `OPENSKY_WHISPER_PORT`.
- **`whisper-server` closes at once or names a missing DLL.** Install the Visual C++ runtime from step 3.
- **It hears you but gets words wrong.** Set your language in **Settings → Connection → Language**, or use the large model.
- **Check this computer.** In the source folder, `npm run check:windows` presses the talk key and checks that hold to talk notices. After `npm run dist:win`, `npm run check:windows -- dist\win-unpacked\Aviator.exe` also starts the app and opens its bar with the key. Leave the keyboard alone while it runs.
