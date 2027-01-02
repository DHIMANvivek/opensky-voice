Say or type what you want, and Aviator clicks and types for you, with the AI you choose.

| Desktop | File |
| --- | --- |
| Mac · macOS 13 or later, Apple silicon | `Aviator-…-mac-arm64.dmg` |
| Windows · 10 or 11, 64-bit | `Aviator-…-win-x64-Setup.exe` |
| Linux · x64, Hyprland or X11 | `Aviator-…-linux-x64.AppImage` or `.tar.gz` |

**Before you start**

- **Aviator clicks and types without asking.** To approve each step, turn on **Settings → Preferences → Ask before clicking and typing**.
- **Mac and Windows warn you at the first start,** because Aviator has no paid certificate. Here is what to do on a [Mac](https://github.com/DHIMANvivek/opensky-voice/blob/main/docs/mac.md#or-download-it) and on [Windows](https://github.com/DHIMANvivek/opensky-voice/blob/main/docs/windows.md#1-install-it). Windows computers with Smart App Control turned on block it.
- **The AI you choose receives pictures of your screen.** If it doesn’t answer, a backup gets the request instead. [What leaves your computer?](https://github.com/DHIMANvivek/opensky-voice/blob/main/SECURITY.md)

**New in 0.8.4**

- **Aviator can react in about a tenth of a second,** for example in a game where targets pop up. The AI says where to watch, and Aviator clicks whatever appears there without asking the AI each time. Esc stops it. Not on Hyprland yet.
- **Aviator can wait for something:** “Press Skip when it appears.”
- **Photo and video:** under **Settings → Preferences → What the AI sees**, ChatGPT, Claude, OpenRouter, Vercel and custom APIs can also get small pictures of the last seconds when something moves. It uses more of your plan, so it’s off at first.

**New in 0.8.3**

- **Long jobs on busy pages go on** on a Mac and on Windows. “Paused · The target changed. Ask again.” ended the whole request as soon as a page moved, a video played or a button lit up. Now the AI looks at the screen again and carries on. The same goes for “Couldn’t confirm this button” and “That action had no visible effect”.
- With **Ask before clicking and typing** turned on, Aviator still stops and asks you, as before.

**New in 0.8.2**

- **Aviator starts Whisper by itself** when you want to speak, and stops it when you quit. You no longer see “Start whisper-server…”. It finds Whisper in the folders from the guides for [Mac](https://github.com/DHIMANvivek/opensky-voice/blob/main/docs/mac.md#3-set-up-local-whisper) and [Windows](https://github.com/DHIMANvivek/opensky-voice/blob/main/docs/windows.md#3-set-up-local-whisper).
- **Clear messages on a Mac** when a permission is missing, instead of “Invalid capture constraints”.

**New in 0.8.1**

- **No more “Paused · You took control” by itself on a Mac.** Aviator took its own typing for yours. You can also keep using the mouse now while it works; Esc and Stop still stop it.
- **A click on the glasses opens and folds the bar** on Mac and Windows. Before, only the microphone reacted.
- **On a Mac, the microphone stays on** until you click it again or say “stop listening”. While a video plays or Aviator works, begin with its name: “Aviator, pause the video.”
- **Opened from the Dock,** Aviator hands the keyboard back to your app before it types.

To update on a Mac, replace Aviator in Applications and open it. macOS asks for your permission once more, because the app isn’t signed: [what to do](https://github.com/DHIMANvivek/opensky-voice/blob/main/docs/mac.md#or-download-it).

**New in 0.8.0**

- Hold to talk on Windows: hold right Ctrl, speak, and let go. Windows support is new, so please [report what doesn’t work](https://github.com/DHIMANvivek/opensky-voice/issues/new?template=bug.yml).
- Aviator finds Claude Code on Windows when npm installed it, and can open Chrome there.
- Aviator looks for its own updates.
- Updated Electron and other parts with known security problems.

Aviator is based on [Opensky](https://github.com/saadkamal/opensky) by Saad Kamal and contributors, under the MIT License.
