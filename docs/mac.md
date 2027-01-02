# Aviator on a Mac

Aviator runs on macOS 13 or later, on Apple silicon and Intel Macs. Everything from Opensky works as before, and this version adds hold to talk with local Whisper, the small bar and the AI picker. Drawing with the mouse button held and the `window` commands are only on Hyprland.

## 1. Run it

You need [Node.js](https://nodejs.org/) 24 and Git. From a terminal:

```sh
git clone https://github.com/DHIMANvivek/opensky-voice.git
cd opensky-voice
npm ci
npm start
```

Started this way, macOS gives the permissions below to the app you started it from, such as Terminal or iTerm.

To have an app of its own instead, build it on your Mac:

```sh
npm run dist:mac
```

Move `dist/mac-arm64/Aviator.app` (`dist/mac/Aviator.app` on an Intel Mac) to Applications and open it. The build is signed for this Mac only, so macOS asks for the permissions again after every new build. If a switch in Privacy & Security is on but doesn’t work, remove the old Aviator or Opensky entry with **−** and allow it again.

### Or download it

On Apple silicon you can skip the steps above. Get the `.dmg` from the [release page](https://github.com/DHIMANvivek/opensky-voice/releases/latest), open it and drag Aviator to Applications.

The download isn’t notarized by Apple, so macOS blocks it the first time. Open **System Settings → Privacy & Security**, scroll down to **Security** and choose **Open Anyway** next to Aviator. Only do this with a file from the release page. To be sure that it is complete and unchanged, compare it with `SHA256SUMS`:

```sh
shasum -a 256 ~/Downloads/Aviator-*.dmg
```

## 2. Allow access

Open **Settings → Permissions → Check all permissions** in the bar.

| Permission | Why |
| --- | --- |
| Accessibility | Clicking and typing for you. |
| Screen Recording | Pictures of the screen for the AI. Quit and reopen after allowing it. |
| Microphone | Speaking. macOS asks the first time you hold the key or click the microphone. |

## 3. Start local Whisper

Hold to talk writes down speech with a Whisper server on this Mac, on port 8178, like on Linux. Homebrew’s whisper.cpp leaves the server out, so build it once. Install the Xcode command line tools (`xcode-select --install`) and [Homebrew](https://brew.sh/) first if you don’t have them.

```sh
brew install cmake
git clone https://github.com/ggml-org/whisper.cpp ~/whisper.cpp
cd ~/whisper.cpp
cmake -B build
cmake --build build -j --config Release
sh ./models/download-ggml-model.sh large-v3-q5_0
sh ./models/download-vad-model.sh silero-v5.1.2
```

Then start it, and leave it running while you use Aviator:

```sh
~/whisper.cpp/build/bin/whisper-server --port 8178 -m ~/whisper.cpp/models/ggml-large-v3-q5_0.bin --vad --vad-model ~/whisper.cpp/models/ggml-silero-v5.1.2.bin
```

`large-v3-q5_0` is about 1 GB and understood quiet and accented speech best. On a Mac with little memory, use `small` or `base` in both commands instead. On Apple silicon Whisper uses the GPU, and nothing you say leaves the computer.

## 4. Hold to talk

- **Tap right Option** to open Aviator. **Hold it, speak, and let go** to send. Or click the microphone and speak: it sends when you pause, or when you click again.
- Option shortcuts still work. If you press another key, mouse button or modifier with it, such as Option + arrow or Option + click, Aviator forgets the press and nothing is sent.
- When Aviator answers with a question, just answer: the microphone opens by itself and closes after 9 seconds without speech. Press Esc to close it sooner.
- **AirPods and other Bluetooth microphones** are used first, then the built-in one. The built-in microphone also listens while a headset is still starting, so the first word isn’t lost.
- **Another key.** Quit Aviator and add `"talkKey": "left-option"` or `"talkKey": "right-command"` to `~/Library/Application Support/Opensky/preferences.json`. Left Option also moves by word and types accents, so tapping it opens the microphone briefly; macOS then shows its orange dot.
- **Showing the bar.** **Settings → Preferences** shows the shortcut Aviator got, usually <kbd>Ctrl</kbd> + <kbd>Space</kbd>. On many Macs that also switches input sources. If the bar doesn’t open, use the menu bar icon or change the input source shortcut in **System Settings → Keyboard → Keyboard Shortcuts**.

## If something doesn’t work

- **Holding the key does nothing.** Allow Aviator, or your terminal when you run it from source, in **Privacy & Security → Accessibility** and **Input Monitoring**, then quit and reopen it. The microphone button works either way.
- **“Local Whisper disconnected.”** Start `whisper-server` as shown above. Check that nothing else uses port 8178, or set `OPENSKY_WHISPER_PORT`.
- **It hears you but gets words wrong.** Set your language in **Settings → Connection → Language**, and use the large model.
- **Check this Mac.** `npm run check:mac` checks that macOS answers what hold to talk asks. After `npm run dist:mac`, `npm run check:mac -- dist/mac-arm64/Aviator.app` also starts the app and checks that it keeps running.
