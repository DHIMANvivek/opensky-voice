[← Opensky](../README.md) · [Language guides](languages/README.md) · [Local voice setup](local.md#add-voice-with-whisper)

# Local desktop commands

For a first test, choose **Skip for now**, type `label Hello` in the bar and press Enter. A label appears for a few seconds. You can do this without an account, API key or installed model.

Try the following in an empty browser window. Submit each line separately.

```text
open a new tab
zoom in
reset zoom
open downloads
```

For all the English commands below, use [Opensky 0.7.0](../README.md#download) or a [source build](../README.md#build-from-source).

## What runs locally?

- **Typed commands.** Opensky checks the whole phrase before asking a model. Matching commands run directly. For a strict offline test, use **Skip for now** with no provider configured. With a provider connected, a phrase that doesn't match can go to the model. Use **Stop** to end any live sharing session first.
- **Voice with local Whisper.** With Ollama, MonstarX Studio, Vercel AI Gateway or an OpenAI-compatible API, Opensky checks the local transcript before requesting a screenshot or asking the vision model. Other requests go to the selected model or gateway. Check [Whisper setup](local.md#add-voice-with-whisper) for supported languages.
- **ChatGPT with local Whisper.** [Opensky 0.7.0](fast-voice.md) handles exact scrolls, opening known apps and folders, and common navigation shortcuts locally. Try “go to the next tab” or “zoom in”. Other requests, including clicks and typing, send the transcript and a screenshot to ChatGPT.
- **Other voice connections** process audio through the selected connection. Gemini Live and MiniCPM Live keep receiving audio and screen updates during a session. The latter runs locally. [Privacy details](../SECURITY.md)

Spoken English can include “Hey Opensky”, “Can you”, “Could you” and “please”. For example, try “Hey Opensky, can you open Chrome?” The greeting is optional. It won't turn the microphone on. For other languages, see the [exact local phrases](../app/phrases.json) or choose a [translated README](languages/README.md).

## Open an app or a folder

| Type | Result |
| --- | --- |
| `open browser` · `open chrome` · `open files` | Launch the configured browser, Chrome or the file manager. Linux uses Chromium for `open chrome`. |
| `open calculator` · `open calendar` · `open notes` | Open the corresponding app if installed. See the [Mac and Windows list](../app/commands.js) or [Linux list](../app/linux.js). |
| `open downloads` · `open my pictures folder` | Open a standard folder in the system file manager. Desktop, Documents and Videos also work. The command accepts only these five folder names. |

## Move around

| Type | What happens |
| --- | --- |
| `scroll down` · `scroll up 400` | Scroll under the pointer. The default amount is 600. Accepts integers up to 3000. Actual distance depends on the system. |
| `scroll down a bit` · `scroll up a little` | A smaller scroll of 200. |
| `a little more` · `a bit more` | Scroll another 200 in the same direction within 15 seconds of a successful local scroll. An intervening command or **Stop** clears the direction. |
| `scroll to the top` · `scroll to the bottom` | Jump to the beginning or end in the focused app. |
| `page up` · `page down` · `press the left arrow key` | Send a page or arrow key. All four arrows work. |
| `click` · `double click` · `right click` | Click at the current pointer. Place the pointer first, then submit with Enter. |
| `switch apps` | Send Command+Tab on Mac or Alt+Tab on Windows and Linux. |

## Work in a browser

| Type | What happens |
| --- | --- |
| `new tab` · `reopen closed tab` | Open a tab or restore the most recently closed one. |
| `next tab` · `previous tab` · `switch to tab 3` · `last tab` | Change tabs. Numbers 1–8 select a position. Most browsers use 9 for the last tab. |
| `go back` · `go forward` | Use the browser history. |
| `address bar` · `find on page` | Focus the location field or search within the page. |
| `zoom in` · `zoom out` · `reset zoom` | Change the page scale or return to the default. |

## Work with text

Focus a scratch document before testing. Commands use the active application's keyboard shortcuts, so a browser can interpret `underline the selection` differently from a word processor.

| Type | What happens |
| --- | --- |
| `start of line` · `end of line` | Move the caret. |
| `select previous word` · `select next word` | Extend the selection by a word. |
| `select to the start of the line` · `select to the end of the line` | Select from the cursor to the chosen end. |
| `select all` · `copy selection` | Select everything or copy the selection to the clipboard. |
| `bold the selection` · `italicize the selection` · `underline the selection` | Toggle formatting in a compatible editor. |
| `type Hello, world!` | Type the text after the first space. Start the command with `type` to preserve its content. |
| `press primary+a` | Send Command+A on Mac or Ctrl+A on Windows and Linux. Other modifiers include `ctrl`, `alt`, `shift` and `meta`. |

## Gamepads and pointer drift

If Opensky says “Paused · You took control” while your hands are off the stick, open **Settings → Preferences → Pointer tolerance**. Changes apply immediately, even if you skipped connection setup. This setting is available in [Opensky 0.7.0](../README.md#download) on all three desktops.

| Setting | When to use it |
| --- | --- |
| Sensitive | The original behavior on Mac and Linux. Pauses beyond 5 logical pixels during actions or 6 while waiting for a model. |
| Standard | The Windows default. Allows up to 10 logical pixels of movement. |
| Controller | Allows up to 16 logical pixels during an action. While waiting for a model, it also follows slow drift up to 25 pixels per second, with a hard stop beyond 64 pixels from the starting point. |

Try `scroll down` on a long page with the stick at rest. Then try a voice command. A larger movement or focusing the bar still pauses work. Use **Stop** in the tray to end a session. Windows ignores gamepad button states when checking for typing. If a controller profile holds down a keyboard key, that still counts as keyboard input.

## Capture the screen

| Type | Result |
| --- | --- |
| `label Look here` | Show a temporary overlay. The text after `label` is literal. |
| `screenshot` · `take a screenshot` | Copy a primary-screen image to the clipboard, replacing the previous contents. |
| `record 3` | Save a silent WebM to Movies or Videos. Choose 1–15 seconds. |

If input goes to the wrong window, use **Stop**, refocus the app and try a single shortcut. Check **Settings → Permissions** for screen capture and desktop control. On Windows, keep the target at normal privileges. On Linux, check [desktop tools and Hyprland bindings](linux.md).

[All supported phrases](../app/shortcuts.js) · [Matching and limits](../app/commands.js) · [Tests](../test/shortcuts.test.js)

## How Opensky checks a target

In Opensky 0.7.0, open a window with a visible Search button and type **point to the Search button**. If Opensky finds a single matching control and can verify its location, it marks it locally. An exact match also works with local Whisper on supported connections. If the lookup fails, your configured model can still receive a screenshot to help locate it. Use **Stop** first to end any live stream.

- **Mac** uses Accessibility. Make sure Opensky is enabled in **Privacy & Security → Accessibility**.
- **Windows** uses the built-in Windows PowerShell and UI Automation. Restricted systems, elevated windows and slow applications can prevent a match.
- **Linux** uses AT-SPI on X11 at normal display scaling. It needs system Python 3 with the D-Bus and Xlib modules. On Debian or Ubuntu the packages are `python3-dbus` and `python3-xlib`. Hyprland keeps the existing screenshot and pointer path.

When the model clicks the center of a supported button in the active window, Opensky can invoke the button directly. The pointer stays where you left it. Changing windows or moving a control can cancel the action. This does not let Opensky drive an unrelated app in the background.

### Reviewing an action

If a review appears, check the proposed input and the active app. **Allow once** applies to that action alone. The keyboard shortcut on the panel works only while it is visible. **Cancel**, **Stop** or waiting for the panel to close cancels the proposed action. On desktops that support global shortcuts, **Esc** cancels too. After an uncertain native button press, Opensky stops to avoid clicking twice.

After an input that should affect the screen, Opensky checks for a visible response. If the screen stays the same it samples again, skips dependent steps and asks the model to inspect the new image. A changed image alone cannot prove that a payment, save or other operation succeeded. Check the result in the app.

**Share control names with the model** in **Settings → Preferences** is optional. It can help distinguish similar targets. Check [what gets shared](../SECURITY.md#active-window-controls) before turning it on.
