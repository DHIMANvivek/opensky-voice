# Linux and Omarchy

The Linux x64 build works with **X11** and has experimental support for **Omarchy with Hyprland**. On Hyprland with several displays, Opensky works on the one you’re using. Opensky can’t control other Wayland desktops yet. Run it as your regular user. Don’t grant root or raw input device access.

## 1. Install the desktop tools

**On Omarchy**, check the [wlrctl AUR package](https://aur.archlinux.org/packages/wlrctl) before installing it. You may already have some of these tools.

```sh
sudo pacman -S --needed grim wtype xorg-xwayland
yay -S --needed wlrctl
```

**On X11**, install `xdotool` instead.

For the tray icon, your desktop needs a status notifier host. To save an API key, unlock Secret Service or KWallet.

## 2. Install Aviator

Download the Linux x64 AppImage or tar.gz archive and `SHA256SUMS` from the [release page](https://github.com/DHIMANvivek/opensky-voice/releases/latest). From your downloads folder, verify the file you downloaded.

```sh
sha256sum --check --ignore-missing SHA256SUMS
```

Check that the exact filename you downloaded shows `OK`. Choose one installation method below.

### AppImage with in-app updates

Keep the AppImage in a writable directory. Run these commands from that directory.

```sh
chmod +x Aviator-0.8.2-linux-x64.AppImage
./Aviator-0.8.2-linux-x64.AppImage
```

Choose **Check for Updates** in the tray or **Settings → Preferences**. You can opt into daily checks on GitHub. Opensky asks before downloading and before restarting. For the Omarchy bindings below, use the full path to the AppImage in place of `opensky`.

### tar.gz with manual updates

If your distribution can’t run AppImages, unpack the archive and link the executable. For each update, download the new archive and repeat the verification step. If `~/.local/bin/opensky` already exists, check where it points before updating it.

```sh
mkdir -p ~/.local/opt ~/.local/bin
tar -xzf Aviator-0.8.2-linux-x64.tar.gz -C ~/.local/opt
ln -s ~/.local/opt/Aviator-0.8.2-linux-x64/opensky ~/.local/bin/opensky
~/.local/bin/opensky
```

Keep the executable and its resources together. Add `~/.local/bin` to your desktop session’s `PATH` if needed. To build from source, run `npm ci && npm run dist:linux` in the repository.

## 3. Set up shortcuts on Omarchy

Hyprland can intercept Ctrl + Space and Esc. Run `omarchy menu keybindings --print` to check for conflicts, then copy the [Opensky shortcuts and window rules](../packaging/omarchy/opensky.lua) into `~/.config/hypr/bindings.lua`. These rules use Omarchy’s Lua configuration and keep the bar floating.

| Shortcut | Terminal command | What it does |
| --- | --- | --- |
| Super + Alt + O | `opensky` | Open Opensky or bring the bar back. |
| Super + Alt + Esc | `opensky --stop` | End the session and hide the bar. |

Drag the Opensky logo to move the bar, also to another display. Super + dragging with the left mouse button works too. Opensky reopens the bar in the same place on whichever display you’re using.

Say or type `open` and the name of any app in your launcher, such as `open tweaks`. Opensky includes those app names when it sends a request to your AI provider.

If Opensky is outside your `PATH`, use the absolute path in both bindings. Try the stop shortcut before asking a model to control your desktop.

## 4. Check your setup

Close private windows and open a blank document. Try these commands in the Opensky bar.

| Type in the bar | What to check |
| --- | --- |
| `label Hello` | A temporary label appears on the desktop. |
| `screenshot` | Paste the captured image into a local image editor. |
| `type Hello` | The word “Hello” appears in the document when focus returns. |
| `scroll down` | Point at a scrollable page and check that it moves. |

If you use display scaling, check that the pointer lands where you expect. **Stop if a click is off target.** On Linux, Opensky can detect pointer movement during a task but can’t reliably detect when you start typing.

## If something doesn’t work

- **The bar or pointer is misplaced.** The bar uses XWayland for positioning. On Hyprland, Opensky reads the display size and cursor position with `hyprctl` and moves the pointer with the Lua dispatcher. See [Omarchy bindings](https://github.com/basecamp/omarchy/blob/master/config/hypr/bindings.lua) and [Hyprland dispatchers](https://wiki.hypr.land/configuring/core/dispatchers/).
- **Typing, clicking or capture fails.** On Hyprland, `wtype` sends keystrokes, `wlrctl` handles clicks and scrolling, and `grim` captures screenshots. Screen recording uses Electron and may require desktop portal support.
- **An app won’t open.** Check the [app mappings](../app/linux.js). For example, `open files` uses `xdg-open`, `open calculator` needs `gnome-calculator` and `open notes` needs Obsidian.

## Hold to talk, permissions and backups on Hyprland

These apply to this version.

- **Tap Left Alt** to open Opensky. **Hold it, speak, and let go** to send. Or **click the microphone** and speak: it sends when you pause, or when you click again. The microphone opens as the key goes down, so the first word is not lost; after a tap, what it heard is thrown away. After you let go it listens until you finish your word, at most 1.6 seconds. It also opens after Opensky answers a spoken request with a question. Then just answer: it sends after a one-second pause, and the microphone closes after 9 seconds without speech. Press Esc to close it sooner. Speech is written down by a local Whisper server on port 8178. Start it with `--vad --vad-model ggml-silero-v5.1.2.bin`: Whisper invents sentences for background noise, and this stops it. `ggml-large-v3-q5_0.bin` understood quiet and accented speech best. The window title and the last question are given to this local server as hints for names; a mail window's title is not. The bar shows what it heard as "You: …". When it is not sure, it asks "Did you say …?": answer yes, or say it again. Noise is ignored. The shortcut is in [opensky.lua](../packaging/omarchy/opensky.lua).
- **Typing.** The text area grows with what you write. Enter sends and Shift + Enter starts a new line. Edit, or the up arrow in an empty text area, brings back your last request to change and send again.
- **Long answers.** Tables, lists and links are shown as such. Expand makes the window larger, and Copy copies the answer.
- **Small at rest.** Only the logo and the microphone are shown. Click the logo, tap Alt or type to open the rest, and click the logo again to fold it. It closes again when it is not in use, and a short notice goes away after 30 seconds.
- **Choosing the AI.** Click the line that names it on the bar and pick a model. It is used from the next request on.
- **Fewer pictures.** With ChatGPT and Claude no video is sent, only one picture per step. Opening things and general questions start without one; the AI asks for a picture when it needs it, and cannot click or type before it has seen one.
- **Microphone.** A connected Bluetooth microphone is used first, then the built-in one, then the system's default. A headset takes a second or more to leave music mode, so the built-in microphone listens too, and the two recordings are joined where they overlap. Set your language in Settings if automatic detection gets short sentences wrong.
- **Permissions.** Opensky acts without asking. There are two exceptions. Any use of mail, such as Gmail, needs a yes for each request, and mail windows are blacked out in screenshots until then. This is checked in code by window title, window class and web address. The model is also told to ask before payments, permanent deletion of important data, security changes and shutting down. Typed commands that can't be undone, such as `rm -rf`, always ask. To review every click and keystroke instead, turn on **Ask before clicking and typing**.
- **Drawing.** On Hyprland, Opensky can hold the left button and drag, to draw, move sliders or select. Press Esc to stop; the button is always released. It uses the compositor’s virtual pointer, so nothing extra is installed.
- **Mouse.** You can keep using the mouse while Opensky works. Press Esc to stop it. Choose another **Pointer tolerance** in Settings to pause on movement.
- **Backups.** If a model is rate limited, signed out or silent, the request moves to the next one: your other ChatGPT models, then Claude through Claude Code, then connections with a saved API key. Those services then receive your request and screenshots.
