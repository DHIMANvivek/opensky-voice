const {
  app,
  BrowserWindow,
  globalShortcut,
  dialog,
  Notification,
  ipcMain,
  screen,
  desktopCapturer,
  session,
  systemPreferences,
  safeStorage,
  clipboard,
  ClipboardItem,
  nativeImage,
  shell,
  powerMonitor,
  Menu,
  Tray,
} = require("electron");
const fs = require("node:fs");
const path = require("node:path");
const { execFile } = require("node:child_process");
const { promisify } = require("node:util");
const { setTimeout: delay } = require("node:timers/promises");
const {
  languageCatalog,
  languageCode,
  languageInstructions,
  whisperLanguage,
} = require("./languages");
const {
  LocalCommands,
  folders,
  programs,
  validate,
  windowsProgram,
} = require("./commands");
const Live = require("./realtime");
const { Gemini } = require("./gemini");
const LocalVision = require("./local-vision");
const MiniCPM = require("./minicpm");
const { Vercel, CustomGateway, gatewayModels } = require("./vercel");
const { ready, discover, localSetup, recognize } = require("./local-services");
const { Subscription, Server } = require("./codex");
const { Claude, Session } = require("./claude");
const { OpenRouter, catalog } = require("./openrouter");
const {
  availableKey,
  modelSettings,
  credentials,
  readKey,
  saveConfig,
  codexModels,
  liveModels,
  defaults,
} = require("./providers");
const { Updates } = require("./updates");
const {
  permissions,
  requestMicrophone,
  screenHelp,
  inputHelp,
} = require("./permissions");
const { compact, BarBounds } = require("./bar-bounds");
const { BarHome } = require("./bar-home");
const { microphones, macMicrophones } = require("./microphone");
const macKeys = require("./mac-keys");
const winKeys = require("./win-keys");
const { watchSound } = require("./mac-sound");
const mail = require("./mail");
const { strokes } = require("./pointer");
const {
  Fallback,
  choices,
  key: choiceKey,
  unavailable,
} = require("./fallback");
const { Talk } = require("./talk");
const { OpenMic, understand } = require("./open-mic");
const { Whisper } = require("./whisper");
const runFile = require("node:util").promisify(
  require("node:child_process").execFile,
);
const { Visibility, watchActiveWindow } = require("./visibility");
const { Guard, Moved, needsReview } = require("./controls/guard");
const { platformAccess } = require("./controls/platform");
const { pointTarget } = require("./controls/map");
const {
  approve,
  patchMatches,
  reviewing,
  reviewCount,
} = require("./controls/review");
const {
  pointerMode,
  movedDuringAction,
  watchMovement,
  alignWindowsPointer,
} = require("./input-guard");
const { language, translate } = require("./i18n");
let locale = "en";
const tr = (text) => translate(locale, text);
let visibility;
let home;
const provider = () => config.provider || availableKey(config) || "chatgpt";
let auth;
async function account(login) {
  auth?.close("Sign-in cancelled.");
  const client = (auth = new Server());
  try {
    const list = async () =>
      codexModels((await client.request("model/list")).data);
    if (await client.account()) return await list();
    if (!login) return [];
    const { authUrl, loginId } = await client.request("account/login/start", {
      type: "chatgpt",
    });
    const url = new URL(authUrl);
    if (url.origin !== "https://auth.openai.com")
      throw Error("Unexpected sign-in location.");
    await new Promise((resolve, reject) => {
      const timer = setTimeout(
        () => reject(Error("Sign-in timed out. Try again.")),
        180000,
      );
      client.onError = (message) => {
        clearTimeout(timer);
        reject(Error(message));
      };
      client.onEvent = ({ method, params }) => {
        if (method !== "account/login/completed" || params.loginId !== loginId)
          return;
        clearTimeout(timer);
        if (params.success) resolve(true);
        else reject(Error("Sign-in was cancelled."));
      };
      shell.openExternal(authUrl).catch((e) => {
        clearTimeout(timer);
        reject(e);
      });
    });
    return await list();
  } finally {
    client.close();
    if (auth === client) auth = null;
  }
}
// Signing in happens in a terminal. This only reads the account and models.
async function claudeAccount() {
  auth?.close("Sign-in cancelled.");
  const client = (auth = new Session());
  try {
    return (await client.account()) ? await client.models() : [];
  } finally {
    client.close();
    if (auth === client) auth = null;
  }
}
// Both command-line subscriptions can start while someone is still typing.
const subscribed = () => ["chatgpt", "claude"].includes(provider());
const needsSetup = (message) =>
  subscribed() &&
  /Sign in (?:with ChatGPT|to Claude Code)|available (?:ChatGPT vision|Claude) model|Codex CLI|Install Claude Code/.test(
    message,
  );
ipcMain.handle("account", (_, login, id) =>
  id === "claude" ? claudeAccount() : account(login),
);
const shortcuts = new LocalCommands();
const linux = process.platform === "linux";
const driver = linux ? require("./linux").linux() : require("./native");
// Keep overlay bounds and input transparency under XWayland. Hyprland handles
// actual input and capture, including native Wayland clients.
if (driver.hypr) app.commandLine.appendSwitch("ozone-platform", "x11");
const mac = process.platform === "darwin";
const win = process.platform === "win32";
// Hold a key to talk: Left Alt on Hyprland, right Option on a Mac and right Ctrl
// on Windows, unless preferences.json names another key (see docs/mac.md and
// docs/windows.md).
const heldKeys = mac ? macKeys : win ? winKeys : null;
const talkable = !!driver.hypr || !!heldKeys;
const talkKeyName = () =>
  heldKeys
    ? heldKeys.talkKeyFor(config.talkKey).name
    : driver.hypr
      ? "Alt"
      : "";
let bar,
  overlay,
  tray,
  live,
  voice = false,
  busy = false,
  epoch = 0,
  previous,
  escapeTime = 0,
  escapeTimer,
  idleTimer,
  clearMarks,
  pointerTimer,
  opening = 0,
  stopActiveWatch,
  stopTalkWatch;
// Connecting takes seconds. Stay ready between requests.
const keepWarm = 15 * 60000;
let config = {},
  configPath,
  shortcut;
const ui = (name, data) =>
  bar && !bar.isDestroyed() && bar.webContents.send("ui", name, data);
const status = (text) => ui("status", text);
const primary = () => screen.getPrimaryDisplay();
// The Hyprland display in the last image a model received. Its coordinates only
// apply there, even if focus has moved to another display since.
let view;
// XWayland lists its screens in the order Hyprland reports the monitors.
function displayFor(output) {
  if (!output) return primary();
  const displays = screen
    .getAllDisplays()
    .sort((a, b) => a.nativeOrigin.x - b.nativeOrigin.x);
  return (
    (displays.length === output.count && displays[output.index]) || primary()
  );
}
// Follow the display in use between actions, but never during them. A live
// stream stays on the display where it started until the person stops it.
async function look(cached) {
  const streaming =
    voice &&
    (liveModels[provider()] || ["api", "minicpm"].includes(provider()));
  if (driver.hypr && (!view || (executing !== epoch && !streaming))) {
    const output = await driver.monitor();
    if (output.name !== view?.name) cached = null;
    view = output;
  }
  return cached || media("frame");
}
// Keys go to the focused window, which can be on another display by now.
async function checkFocus(output) {
  if (output && (await driver.monitor()).name !== output.name)
    throw Error("Paused · You switched displays. Ask again.");
}
// Built-in commands have no image, so they apply to the display in use.
async function target(localOnly) {
  if (localOnly || !view) return driver.monitor();
  const output = await driver.monitor(view.name);
  if (["x", "y", "width", "height"].some((key) => output[key] !== view[key]))
    throw Error("Display changed. Ask again.");
  return output;
}
const apiKey = () => readKey(provider(), config, safeStorage);
const guard = new Guard({
  access: platformAccess(),
  bounds: () => {
    if (
      driver.hypr ||
      (mac && !systemPreferences.isTrustedAccessibilityClient(false))
    )
      return null;
    const display = primary();
    if (mac) return display.bounds;
    if (linux && display.scaleFactor !== 1) return null;
    return linux
      ? display.bounds
      : screen.dipToScreenRect(null, display.bounds);
  },
  showLabel: mark,
  read: () => media("frame"),
  approve: async (proposal) => {
    const window = driver.hypr && (await driver.activeWindow());
    const allowed = await approve(
      { ...proposal, area: displayFor(view).workArea },
      tr,
    );
    // The window under the Allow button can take focus when the panel closes.
    if (allowed && window) await driver.focusWindow(window).catch(() => {});
    return allowed;
  },
  patchMatches,
  asks: () => config.askFirst === true,
  window: driver.hypr || !linux ? () => driver.activeWindow() : null,
});
const permissionState = () =>
  permissions(process.platform, systemPreferences, driver.hypr);
const updates = new Updates({
  app,
  dialog,
  shell,
  Notification,
  busy: () => busy || voice,
  beforeRestart: () => stop(),
  progress: (text) => {
    tray?.setToolTip(text || (voice ? listeningTip() : idleTip()));
    ui("updateProgress", text);
  },
});
ipcMain.handle("checkUpdates", () => updates.check());
// Like update checks, pointer tolerance is available without a provider.
ipcMain.handle("pointerMode", (_, mode) => {
  if (mode !== pointerMode(mode)) throw Error("Unknown pointer tolerance.");
  const next = { ...config, pointerMode: mode };
  fs.writeFileSync(configPath, JSON.stringify(next), { mode: 0o600 });
  config = next;
});
ipcMain.handle("automaticUpdates", (_, enabled) => {
  const next = { ...config, automaticUpdates: enabled === true };
  fs.writeFileSync(configPath, JSON.stringify(next), { mode: 0o600 });
  config = next;
  updates.schedule(next.automaticUpdates);
});
function settings() {
  return {
    version: app.getVersion(),
    packaged: app.isPackaged,
    automaticUpdates: !!config.automaticUpdates,
    provider: provider(),
    locale,
    fallbackProvider: availableKey(config) || "gemini",
    defaults,
    models: modelSettings(config),
    liveModels,
    credentials: credentials(config),
    customBaseUrl: config.customBaseUrl || "",
    language: languageCode(config.language),
    languages: languageCatalog(),
    preferences: config.preferences || "",
    slow: !!config.slow,
    askFirst: config.askFirst === true,
    shareControls: config.shareControls === true,
    video: config.video === true,
    pointerMode: pointerMode(config.pointerMode),
    speed: config.speed || "",
    shortcut,
    autoListen: !!config.autoListen,
    localVoice: !!config.localVoice,
    onboarded: !!config.onboarded,
    platform: process.platform,
    hypr: !!driver.hypr,
    talk: talkable,
    talkKey: talkKeyName(),
    permissions: permissionState(),
  };
}
// Writes down speech. Aviator starts it when someone wants to speak.
const whisper = new Whisper();
const canHear = async () =>
  whisper.installed() ||
  ready("whisper").then(
    () => true,
    () => false,
  );
// The words in a recording. If Whisper is gone, start it again and retry.
async function writeDown(audio, signal, quick) {
  const write = () =>
    recognize(
      audio,
      fetch,
      signal,
      languageCode(config.language),
      app.getLocale().split("-")[0],
      context,
      quick,
    );
  try {
    return await write();
  } catch (e) {
    if (!e.offline || signal.aborted) throw e;
    await whisper.ensure();
    signal.throwIfAborted();
    return write();
  }
}
ipcMain.handle("gatewayModels", async (_, id) => {
  const [models, speech] = await Promise.all([
    id === "vercel" ? gatewayModels().catch(() => []) : [],
    canHear(),
  ]);
  return { models, speech };
});
let routerList;
ipcMain.handle("routerModels", async () => {
  routerList = await catalog();
  return routerList;
});
const openMicrophone = () =>
  shell.openExternal(
    win
      ? "ms-settings:privacy-microphone"
      : "x-apple.systempreferences:com.apple.preference.security?Privacy_Microphone",
  );
ipcMain.handle("permissions", async (_, action) => {
  if (action === "input" && mac) {
    systemPreferences.isTrustedAccessibilityClient(true);
    if (!systemPreferences.isTrustedAccessibilityClient(false))
      shell.openExternal(
        "x-apple.systempreferences:com.apple.preference.security?Privacy_Accessibility",
      );
  }
  if (action === "screen" && mac)
    shell.openExternal(
      "x-apple.systempreferences:com.apple.preference.security?Privacy_ScreenCapture",
    );
  if (action === "mic" && mac)
    await requestMicrophone(systemPreferences, openMicrophone);
  if (action === "mic" && win) openMicrophone();
  if (action === "help" && linux)
    shell.openExternal(
      "https://github.com/DHIMANvivek/opensky-voice/blob/main/docs/linux.md",
    );
  return permissionState();
});
ipcMain.handle("testScreen", async () => {
  if (driver.hypr) {
    for (const { name } of await driver.monitors())
      if (!(await driver.screenshot(name)).length)
        throw Error("No screen image from grim.");
    return true;
  }
  return false;
});
const layout = new BarBounds();
let showingSettings = false;
function position(height) {
  bar.setBounds(
    layout.place(primary().workArea, null, height, showingSettings),
  );
}
async function show() {
  if (!bar || bar.isDestroyed()) return;
  if (visibility) visibility.parked = false;
  if (!bar.isFocused()) previous = driver.active?.();
  if (driver.hypr) {
    const token = ++opening;
    await holdPointer(500);
    await home?.rule(true).catch(() => {});
    if (token !== opening || bar.isDestroyed()) return;
    // Hyprland opens a window on the display in use. Bring the bar there, even
    // from an empty display, where nothing has taken focus away from the bar.
    if (bar.isVisible()) bar.hide();
  }
  visibility?.keep();
  driver.allowFocus?.();
  bar.show();
  bar.focus();
  ui("focus");
}
// Keep the pointer where it is while Opensky changes focus.
function holdPointer(ms) {
  clearTimeout(pointerTimer);
  const held = driver.steady(true);
  pointerTimer = setTimeout(() => {
    if (home?.drag) holdPointer(ms);
    else if (!busy && !monitor && executing !== epoch) driver.steady(false);
  }, ms);
  return held;
}
// The person clicked the bar, or opened it.
async function barTaken() {
  if (bar.isDestroyed() || !bar.isFocused()) return false;
  return !driver.hypr || driver.hasKeyboard();
}
async function release() {
  opening++;
  if (!bar || bar.isDestroyed() || !bar.isFocused()) return;
  if (driver.hypr) {
    await holdPointer(300);
    if (await driver.release()) return;
    // An empty workspace has no window to return to.
  }
  if (linux) {
    bar.hide();
    bar.showInactive();
    return;
  }
  bar.blur();
  if (previous) driver.focus?.(previous);
  // Opened from the Dock, Aviator stays the active app without any window of
  // its own in front, and macOS would send it the keys meant for another app.
  if (mac && app.isActive()) {
    app.hide();
    bar.showInactive();
  }
}
// On a Mac or Windows with "Ignore my mouse", only Esc and Stop interrupt. A
// click on the bar, to fold it or to read, is no reason to pause either.
const undisturbed = () =>
  !linux && pointerMode(config.pointerMode) === "ignore";
// Wait until the person has stopped typing, so the letters don't mix.
async function handsOff(token) {
  for (let i = 0; i < 100; i++) {
    if (token !== epoch) return;
    if (!driver.typing((await barTaken()) ? 1500 : 400)) break;
    await delay(100);
  }
  if (!(await barTaken())) return;
  await release();
  await delay(35);
}
function watchEscape() {
  if (!globalShortcut.isRegistered("Escape"))
    globalShortcut.register("Escape", () => {
      const now = Date.now();
      if (now - escapeTime < 1000) hideBar();
      else {
        stop();
        watchEscape();
        clearTimeout(escapeTimer);
        escapeTimer = setTimeout(() => {
          if (!busy && !voice) globalShortcut.unregister("Escape");
        }, 1050);
        status("Paused · Esc again to close");
      }
      escapeTime = now;
    });
}
function cancel() {
  mailAllowed = false;
  guard.reset();
  disarm();
  epoch++;
  ui("cancel");
  if (overlay && !overlay.isDestroyed()) {
    overlay.hide();
    overlay.webContents.send("clear");
  }
}
function stop(message = "") {
  request = null;
  talk.cancel();
  shortcuts.reset();
  clearTimeout(idleTimer);
  clearTimeout(escapeTimer);
  cancel();
  live?.close();
  live = null;
  view = undefined;
  voice = busy = false;
  visibility?.restore();
  tray?.setToolTip(idleTip());
  globalShortcut.unregister("Escape");
  ui(mic.on ? "pause" : "reset");
  status(message);
  if (driver.hypr) holdPointer(300);
}
// The person closed the bar. Nothing listens behind their back.
function hideBar() {
  micOff();
  stop();
  if (!bar.isDestroyed()) bar.hide();
}
const idleTip = () => (mic.on ? tr("Aviator · Listening") : "Aviator");
function listeningTip() {
  return liveModels[provider()] || provider() === "minicpm"
    ? tr("Aviator · Sharing screen and microphone")
    : tr("Aviator · Listening");
}
function finish(message) {
  request = null;
  mailAllowed = false;
  if (guard.unverified)
    message = tr("No visible change. Check the result before continuing.");
  guard.reset();
  visibility?.restore();
  tray?.setToolTip(voice ? listeningTip() : idleTip());
  disarm();
  busy = false;
  if (driver.hypr) holdPointer(300);
  status(message);
  ui("busy", false);
  if (!voice && !talk.active) {
    globalShortcut.unregister("Escape");
    ui("release");
    clearTimeout(idleTimer);
    idleTimer = setTimeout(() => {
      live?.close();
      live = null;
    }, keepWarm);
  }
}
// Only monitor physical input while a model is deciding what to do.
const cursor = () =>
  driver.hypr ? driver.cursor() : screen.getCursorScreenPoint();
let monitor;
function disarm() {
  clearInterval(monitor);
  monitor = null;
}
function arm() {
  disarm();
  if (undisturbed()) return;
  if (driver.hypr) driver.steady(true);
  const moved = watchMovement(config.pointerMode);
  let reading = false;
  const id = (monitor = setInterval(
    async () => {
      if (reading) return;
      reading = true;
      let current, taken;
      try {
        current = await cursor();
        taken = !visibility.handing && (await barTaken());
      } catch (e) {
        if (id === monitor) stop(e.message);
        return;
      } finally {
        reading = false;
      }
      if (id !== monitor) return;
      if (bar.isDestroyed()) return disarm();
      if (moved(current) || driver.typing() || (taken && !visibility.handing)) {
        live?.interrupt();
        finish("Paused · You took control");
      }
    },
    driver.hypr ? 140 : 45,
  ));
}
let requestId = 0;
const requests = new Map();
ipcMain.on("result", (_, id, value, error) => requests.get(id)?.(value, error));
async function media(kind, arg, output = view) {
  if (driver.hypr && kind !== "record") {
    output ??= await driver.monitor();
    const hidden = async () =>
      mailAllowed ? [] : mail.regions(await driver.layout(), output);
    const before = await hidden();
    let img = nativeImage.createFromBuffer(
      await driver.screenshot(output.name),
    );
    if (img.isEmpty()) throw Error("No screen image from grim.");
    const { width, height } = img.getSize();
    // A window can open or move while the picture is taken.
    const areas = [...before, ...(await hidden())];
    if (areas.length)
      img = nativeImage.createFromBitmap(
        mail.cover(Buffer.from(img.toBitmap()), width, height, areas),
        { width, height },
      );
    if (kind === "crop") {
      const x = Math.floor((width * arg.x) / 1000),
        y = Math.floor((height * arg.y) / 1000);
      return img
        .crop({
          x,
          y,
          width: Math.max(1, Math.floor((width * arg.w) / 1000)),
          height: Math.max(1, Math.floor((height * arg.h) / 1000)),
        })
        .toDataURL();
    }
    // Every picture costs time and tokens, and 1280 still reads well.
    if (Math.max(width, height) > 1280)
      img = img.resize(width >= height ? { width: 1280 } : { height: 1280 });
    return "data:image/jpeg;base64," + img.toJPEG(78).toString("base64");
  }
  return new Promise((resolve, reject) => {
    const id = ++requestId;
    const timer = setTimeout(
      () => requests.get(id)?.(null, "Screen capture timed out."),
      25000,
    );
    requests.set(id, (value, error) => {
      clearTimeout(timer);
      requests.delete(id);
      if (!error) return resolve(value);
      // Chromium only says "Invalid capture constraints".
      const blocked =
        mac && systemPreferences.getMediaAccessStatus("screen") !== "granted";
      reject(Error(blocked ? screenHelp : error));
    });
    ui("media", { id, kind, arg });
  });
}
let marked;
function mark(s, output = view) {
  if (!overlay || overlay.isDestroyed()) return;
  const display = displayFor(output);
  if (!overlay.isVisible() || marked !== display.id) {
    overlay.webContents.send("clear");
    overlay.setBounds(display.bounds);
    marked = display.id;
  }
  overlay.showInactive();
  overlay.webContents.send("mark", s);
  clearTimeout(clearMarks);
  clearMarks = setTimeout(() => {
    if (!overlay.isDestroyed()) {
      overlay.hide();
      overlay.webContents.send("clear");
    }
  }, 7000);
}
async function openProgram(name) {
  if (name.startsWith("https://")) {
    if (driver.hypr && (await driver.openPage(name))) return;
    return shell.openExternal(name);
  }
  if (folders.includes(name)) {
    const error = await shell.openPath(app.getPath(name));
    if (error) throw Error("Could not open the " + name + " folder.");
    return;
  }
  if (linux) return driver.launch(name);
  const target = programs[name][mac ? 0 : 1];
  if (mac) await promisify(execFile)("/usr/bin/open", ["-a", target]);
  else if (target.endsWith(".exe"))
    await new Promise((resolve, reject) => {
      const child = require("node:child_process").spawn(
        windowsProgram(target),
        [],
        { detached: true, stdio: "ignore" },
      );
      child.once("error", () =>
        reject(Error("Could not open " + name + ". Is it installed?")),
      );
      child.once("spawn", () => {
        child.unref();
        resolve();
      });
    });
  else await shell.openExternal(target);
}
let executing;
// Allowed for the current request only.
let mailAllowed = false;
async function act(steps, localOnly = false) {
  validate(steps);
  if (executing === epoch || reviewing())
    throw Error("Paused · Another action is pending.");
  const token = (executing = epoch);
  if (request && !localOnly) request.acted = true;
  try {
    return await execute(steps, localOnly);
  } finally {
    if (executing === token) executing = undefined;
  }
}
const mailReason = (step) =>
  step.action === "open" || step.action === "shortcut"
    ? "Open " + step.text
    : "Use the mail window for this request";
// Ask on screen. No answer counts as no.
async function ask(step, check) {
  const token = epoch;
  const window = driver.hypr && (await driver.activeWindow());
  const allowed = await approve(
    { step, signal: guard.signal, area: displayFor(view).workArea },
    tr,
  );
  if (token !== epoch) throw Error("Cancelled");
  if (!allowed) throw Error("Stopped · You didn’t allow that.");
  if (window) await driver.focusWindow(window).catch(() => {});
  await delay(85);
  await check(true);
}
async function execute(steps, localOnly) {
  disarm();
  if (!localOnly) shortcuts.reset();
  const token = epoch;
  // Pictures before and after an action must match except for its effect.
  if (!localOnly && driver.hypr && visibility.park()) await delay(55);
  if (driver.hypr) await driver.steady(true);
  const output = driver.hypr ? await target(localOnly) : null;
  const bounds = output || primary().bounds;
  const mode = pointerMode(config.pointerMode);
  let last = await cursor(),
    result = "";
  const calm = undisturbed();
  const check = async (reviewed = false) => {
    if (calm) await handsOff(token);
    const current = await cursor();
    const taken = await barTaken();
    if (reviewed) last = current;
    if (token !== epoch) throw Error("Cancelled");
    if (
      movedDuringAction(mode, last, current) ||
      taken ||
      (!calm && driver.typing())
    )
      throw Error("Paused · You took control");
    return current;
  };
  // Someone using the mouse may have moved it since it was put in place.
  const aim = async () => {
    if (mode === "ignore")
      await driver.move(
        mac || driver.hypr ? last : screen.dipToScreenPoint(last),
      );
  };
  const place = ([x, y]) => ({
    x: bounds.x + (x * bounds.width) / 1000,
    y: bounds.y + (y * bounds.height) / 1000,
  });
  for (const [index, step] of steps.entries()) {
    let s = step;
    const a = s.action;
    if (token !== epoch) throw Error("Cancelled");
    const pointerInput = a.includes("click") || a === "scroll";
    let observed;
    if (
      ![
        "label",
        "line",
        "box",
        "open",
        "record",
        "window",
        "confirm",
        "mail",
      ].includes(a) ||
      (a === "window" && !localOnly)
    )
      observed = await check();
    status(a.replaceAll("_", " ") + "…");
    // Approval may move the pointer. Preserve the original destination for
    // model clicks that omitted a position. Explicit built-in commands keep
    // their existing behavior, including the local scroll shortcut.
    if (
      !localOnly &&
      s.x == null &&
      (a.includes("click") || (driver.hypr && a === "scroll"))
    ) {
      const x = ((last.x - bounds.x) * 1000) / bounds.width,
        y = ((last.y - bounds.y) * 1000) / bounds.height;
      if (!(x >= 0 && y >= 0 && x < 1000 && y < 1000))
        throw Error("Pointer outside the current display.");
      s = { ...s, x, y };
    }
    // Only mail and very important actions need a yes. See the instructions.
    if (a === "confirm" || a === "mail" || mail.important(s)) {
      await ask(a === "mail" ? s : { action: "confirm", text: s.text }, check);
      if (a === "mail") mailAllowed = true;
      if (a === "confirm" || a === "mail") {
        guard.elsewhere();
        result = "The user allowed this. Continue from the new image.";
        if (a === "mail") break;
        continue;
      }
    }
    if (driver.hypr && !mailAllowed) {
      const point = s.x == null ? last : place([s.x, s.y]);
      const layout = await driver.layout();
      const places = a === "draw" ? strokes(s.text).flat().map(place) : [point];
      if (places.some((p) => mail.usesMail(s, layout, p, process.pid))) {
        await ask({ action: "mail", text: mailReason(s) }, check);
        mailAllowed = true;
        // The model has only seen a black window there. Let it look first.
        if (!localOnly && !mail.opensMail(s)) {
          guard.elsewhere();
          result =
            "The user allowed mail. This action didn’t run: look at the new image first.";
          break;
        }
      }
    }
    // The page changed under the place to click, or a button didn't answer. That
    // is no reason to give up: show the model the new picture and let it go on.
    const again = (error) => {
      if (!(error instanceof Moved) || token !== epoch) throw error;
      guard.elsewhere();
      result = error.hint;
    };
    let before = {};
    try {
      if (!localOnly) before = await guard.before(s, check);
    } catch (error) {
      again(error);
      break;
    }
    if (token !== epoch) throw Error("Cancelled");
    const verify = async () => {
      if (localOnly) return;
      if (token !== epoch) throw Error("Cancelled");
      const feedback = await guard.after(s, index < steps.length - 1);
      if (feedback) result = [result, feedback].filter(Boolean).join(" ");
    };
    if (before.pressed) {
      await delay(55);
      await verify();
      if (guard.unverified) break;
      continue;
    }
    if (["label", "box", "line"].includes(a)) {
      mark(s, output);
      continue;
    }
    if (a === "copy_region") {
      const data = await media("crop", s, output);
      await check();
      const prefix = "data:image/png;base64,";
      if (!data.startsWith(prefix)) throw Error("Expected a PNG screenshot");
      const image = new Blob(
        [Buffer.from(data.slice(prefix.length), "base64")],
        {
          type: "image/png",
        },
      );
      await clipboard.write([new ClipboardItem({ "image/png": image })]);
      result = localOnly ? tr("Screenshot copied") : "Screenshot copied";
      continue;
    }
    if (a === "record") {
      const data = await media("record", s.seconds);
      if (token !== epoch) return;
      const file = path.join(
        app.getPath("videos"),
        "Aviator-" + Date.now() + ".webm",
      );
      await fs.promises.writeFile(file, Buffer.from(data));
      result = "Saved " + (localOnly ? file : path.basename(file));
      continue;
    }
    if (a === "shortcut") {
      await driver.shortcut(s.bind);
      continue;
    }
    if (a === "open" || a === "window") {
      const before = driver.hypr && !localOnly && (await driver.front());
      if (a === "open") await openProgram(s.text);
      else {
        result = tr(await driver.arrange(s.text));
        await delay(60);
        // With its window gone, the keyboard can fall to the bar.
        if (await driver.hasKeyboard()) await driver.release();
      }
      if (!localOnly) {
        if (a === "open" && driver.hypr) {
          const front = await driver.opened(before);
          const now = (await driver.layout()).active;
          if (mailAllowed || !mail.isMail(now))
            result = `Window in front now: ${JSON.stringify(front.title)}. Check in the new image that this is what the user asked for.`;
        }
        await delay(220);
        if (token !== epoch) throw Error("Cancelled");
        if (output && (await driver.monitor()).name !== output.name) {
          guard.elsewhere();
          result =
            "That window is on another display. The new image shows that display." +
            (index < steps.length - 1
              ? " Remaining actions were skipped."
              : "");
          break;
        }
      }
      await verify();
      if (guard.unverified) break;
      continue;
    }
    if (a === "draw") {
      const { width, height } = bounds;
      // The first press can bring its window to the front. Expect it from then on.
      let points = 0,
        front;
      await driver.draw(output, strokes(s.text), async (point) => {
        if (token !== epoch) throw Error("Cancelled");
        // Dragging in another window could move files or select text there.
        const now = points++ ? await driver.activeWindow() : null;
        front ??= now;
        if (now !== (front ?? null))
          throw Error("Paused · Another window opened while drawing.");
        last = place([
          Math.min(point[0], 1000 - 1000 / width),
          Math.min(point[1], 1000 - 1000 / height),
        ]);
      });
      last = { x: Math.round(last.x), y: Math.round(last.y) };
      await delay(80);
      await verify();
      if (guard.unverified) break;
      continue;
    }
    if (a === "wait") {
      await delay(400);
      continue;
    }
    if (a === "watch" || a === "catch") {
      if (visibility.park()) await delay(55);
      const area = s.x == null ? { x: 0, y: 0, w: 1000, h: 1000 } : s;
      const front = await guard.window?.();
      const at = ({ x, y }) => ({
        x: ((x - bounds.x) * 1000) / bounds.width,
        y: ((y - bounds.y) * 1000) / bounds.height,
      });
      await media("watch", { ...area, width: bounds.width });
      // The pointer may be in the picture. Its first place has to be learned
      // again when it leaves, and so has any place where it stayed for long.
      let left = null,
        came = -Infinity,
        clicks = 0,
        reason = "";
      const began = performance.now();
      const end = began + s.seconds * 1000;
      while (clicks < (s.times ?? 60)) {
        const ms = end - performance.now();
        const spot = ms > 0 && (await media("spot", { ms, left }));
        if (token !== epoch) throw Error("Cancelled");
        if (a === "watch") {
          reason = spot
            ? `Something changed after ${((performance.now() - began) / 1000).toFixed(1)} seconds.`
            : `Nothing changed in ${s.seconds} seconds.`;
          break;
        }
        if (!spot) break;
        if (spot.all) {
          reason = " It stopped early, because the whole area changed.";
          break;
        }
        if (front !== (await guard.window?.())) {
          reason = " It stopped early, because another window came up.";
          break;
        }
        await check();
        left = performance.now() - came > 1200 ? at(last) : null;
        came = performance.now();
        last = place([spot.x, spot.y]);
        last = { x: Math.round(last.x), y: Math.round(last.y) };
        await driver.move(mac ? last : screen.dipToScreenPoint(last));
        await delay(12);
        const current = await check();
        if (process.platform === "win32")
          alignWindowsPointer(last, current, screen, driver.move, mode);
        await driver.click(last, "left", 1);
        clicks++;
      }
      result =
        (a === "watch"
          ? reason
          : (clicks
              ? `Clicked ${clicks} ${clicks === 1 ? "thing" : "things"} that appeared in the area.`
              : "Nothing appeared in the area, so nothing was clicked.") +
            reason) + " Check the new image.";
      guard.elsewhere();
      if (index < steps.length - 1)
        result += " The steps after this one did not run.";
      break;
    }
    if (mac && !systemPreferences.isTrustedAccessibilityClient(false))
      throw Error(inputHelp);
    if (s.x != null && (a === "move" || pointerInput)) {
      const p = {
        x:
          bounds.x +
          Math.min(bounds.width - 1, Math.round((s.x * bounds.width) / 1000)),
        y:
          bounds.y +
          Math.min(bounds.height - 1, Math.round((s.y * bounds.height) / 1000)),
      };
      const start = last;
      const frames = config.slow ? 16 : 1;
      for (let i = 1; i <= frames; i++) {
        await check();
        last = {
          x: Math.round(start.x + ((p.x - start.x) * i) / frames),
          y: Math.round(start.y + ((p.y - start.y) * i) / frames),
        };
        await driver.move(
          mac || driver.hypr ? last : screen.dipToScreenPoint(last),
        );
        if (frames > 1) await delay(12);
      }
      if (a.includes("click")) await delay(15);
      if (
        a.includes("click") ||
        (a === "scroll" && process.platform === "win32")
      )
        observed = await check();
    }
    if (pointerInput) {
      if (visibility.park(last)) {
        await delay(35);
        observed = await check();
      }
      if (process.platform === "win32")
        alignWindowsPointer(last, observed, screen, driver.move, mode);
    }
    if (a.includes("click")) {
      if (!localOnly) {
        try {
          await guard.recheck(before, s);
        } catch (error) {
          again(error);
          break;
        }
        const current = await check();
        if (process.platform === "win32")
          alignWindowsPointer(last, current, screen, driver.move, mode);
      }
      await aim();
      await driver.click(
        last,
        a === "right_click" ? "right" : "left",
        a === "double_click" ? 2 : 1,
      );
    }
    if (a === "scroll") {
      await check();
      if (s.x != null) await aim();
      await driver.scroll(s.dy);
    }
    if (a === "press") {
      if (!localOnly) await checkFocus(output);
      // Otherwise our global stop shortcut intercepts Escape before it
      // reaches the active app (e.g. leaving a text box in Excalidraw).
      const sendEscape =
        s.text.trim().toLowerCase() === "escape" &&
        globalShortcut.isRegistered("Escape");
      if (sendEscape) globalShortcut.unregister("Escape");
      try {
        await driver.press(s.text);
      } finally {
        if (sendEscape && token === epoch && (busy || voice)) watchEscape();
      }
    }
    if (a === "type") {
      for (const chunk of linux ? [s.text] : s.text.match(/.{1,60}/gsu)) {
        await check();
        if (!localOnly) await checkFocus(output);
        await driver.type(chunk);
        await delay(12);
      }
    }
    if (!localOnly) await delay(config.slow ? 250 : 55);
    await verify();
    if (guard.unverified) break;
  }
  return result;
}
function configured() {
  return Boolean(config.provider || availableKey(config));
}
// Which AI does the work when the chosen one can't. See fallback.js.
const backups = new Fallback();
let standIn = null,
  chatgptModels = [],
  request = null;
const choicesNow = () =>
  choices({
    provider: provider(),
    models: modelSettings(config),
    catalog: chatgptModels,
    saved: credentials(config),
    defaults,
  });
const serviceName = (id) =>
  ({
    chatgpt: "ChatGPT",
    claude: "Claude",
    gemini: "Gemini",
    api: "OpenAI",
    vercel: "Vercel",
    custom: "Custom",
    ollama: "Ollama",
    studio: "MonstarX Studio",
    minicpm: "MiniCPM",
  })[id] || "OpenRouter";
function useAI(choice) {
  const own = {
    provider: provider(),
    model: modelSettings(config)[provider()],
  };
  const next = choice && choiceKey(choice) !== choiceKey(own) ? choice : null;
  if (choiceKey(next ?? own) !== choiceKey(standIn ?? own)) {
    live?.close();
    live = null;
  }
  standIn = next;
}
// Returns whether another AI has taken over the current request.
function switchAI(message) {
  if (!request || request.epoch !== epoch || !unavailable(message))
    return false;
  const failed = standIn ?? choicesNow()[0];
  backups.failed(failed);
  const next = backups.pick(choicesNow());
  if (!next) {
    stop("No AI is available right now. Last problem: " + message);
    return true;
  }
  const { input, acted } = request;
  const allowed = mailAllowed;
  cancel();
  mailAllowed = allowed;
  live = null;
  standIn = next;
  visibility?.restore();
  status(
    `${serviceName(failed.provider)} isn’t answering. Switching to ${serviceName(next.provider)}${next.model ? " · " + next.model : ""}…`,
  );
  startRequest(
    input,
    acted
      ? input +
          "\n\n(You are taking over from another assistant that stopped partway. Some steps may already be done. Look at the screen, don't repeat finished steps, and complete the rest.)"
      : input,
    acted,
  ).catch((e) => stop(e.message));
  return true;
}
async function startRequest(input, prompt = input, acted = false) {
  const mine = (request = { input, acted, epoch, active: Date.now() });
  const client = connect();
  // An AI that says nothing for this long isn't working either.
  const watch = setInterval(() => {
    if (request !== mine) return clearInterval(watch);
    if (executing === epoch || reviewing()) mine.active = Date.now();
    else if (Date.now() - mine.active > 45000) {
      clearInterval(watch);
      client.fail("The AI did not answer.");
    }
  }, 1000);
  return client.ask(prompt).catch((e) => client.fail(e.message));
}
function connect() {
  if (!configured())
    throw Error(
      "Choose a connection in Settings and save before sharing your screen.",
    );
  clearTimeout(idleTimer);
  if (live) return live;
  const mode = standIn?.provider ?? provider();
  const key = readKey(mode, config, safeStorage);
  if (mode === "vercel" && !key)
    throw Error("Add your Vercel AI Gateway API key in Settings.");
  if (mode === "openrouter" && !key)
    throw Error("Add your OpenRouter API key in Settings.");
  if (mode === "api" && !key)
    throw Error(
      "Add an OpenAI API key in Settings for voice and screen requests.",
    );
  const Client = {
    chatgpt: Subscription,
    claude: Claude,
    api: Live,
    gemini: Gemini,
    routerlive: Gemini,
    ollama: LocalVision,
    studio: LocalVision,
    minicpm: MiniCPM,
    openrouter: OpenRouter,
    vercel: Vercel,
    custom: CustomGateway,
  }[mode];
  let settled;
  function prepare() {
    if (visibility.park()) {
      tray.setToolTip(voice ? listeningTip() : tr("Aviator · Working"));
      settled = delay(55);
    }
  }
  return (live = new Client(key, {
    prepare,
    provider: mode,
    model: standIn?.model ?? modelSettings(config)[mode],
    catalog: (ids) => (chatgptModels = ids),
    ...(mode === "custom" ? { baseUrl: config.customBaseUrl } : {}),
    speed: config.speed,
    selected: (model) => ui("model", { provider: mode, model }),
    audioEnabled: !!config.routerAudio,
    localVoice: mode === "chatgpt" && !!config.localVoice,
    language: languageCode(config.language),
    home: app.getLocale().split("-")[0],
    partial: (text) => ui("partial", text),
    preferences: [languageInstructions(config.language), config.preferences]
      .filter(Boolean)
      .join("\n"),
    cancel,
    shortcuts,
    observe: (frame, share = true) =>
      guard.observe(frame, share && config.shareControls === true),
    point: (text) => guard.point(text),
    // What moved in the last seconds, if the person wants the AI to see it.
    clip: async () => {
      if (config.video !== true || driver.hypr) return null;
      const token = epoch;
      prepare();
      await settled;
      if (token !== epoch || reviewing()) return null;
      const strip = await media("clip");
      return token === epoch && !reviewing() ? strip : null;
    },
    act: (steps, localOnly) =>
      act(steps, !!localOnly && !steps.some((s) => needsReview(s))),
    done: replied,
    preview: () => visibility?.restore(),
    error: (message) => {
      if (switchAI(message)) return;
      stop(message);
      if (needsSetup(message)) ui("reconnect");
    },
    status: (text) => {
      if (request) request.active = Date.now();
      busy = true;
      ui("busy", true);
      watchEscape();
      status(text);
    },
    frame: async (background = false) => {
      const token = epoch;
      // Keep the sharing indicator and Stop button visible between commands.
      if (background !== true) prepare();
      await settled;
      if (token !== epoch || reviewing()) return "";
      const count = reviewCount();
      const frame = await look(background !== true && guard.takeFrame());
      const current =
        token === epoch && count === reviewCount() && !reviewing();
      // Show the request and progress again while the model is thinking.
      if (current && driver.hypr && !voice) visibility.restore();
      return current ? frame : "";
    },
    arm,
  }));
}
ipcMain.handle("settings", settings);
const withSpeech = async (found) => ({
  ...found,
  speech: found.speech || whisper.installed(),
});
ipcMain.handle("localModels", async (_, id) =>
  id === "minicpm" ? discover(id) : withSpeech(await discover(id)),
);
ipcMain.handle("localSetup", async () => withSpeech(await localSetup()));
ipcMain.handle("localGuide", () =>
  shell.openExternal(
    "https://github.com/DHIMANvivek/opensky-voice/blob/main/docs/local.md",
  ),
);
ipcMain.handle("getKey", (_, id) => {
  if (id === "vercel")
    return shell.openExternal(
      "https://vercel.com/d?to=%2F%5Bteam%5D%2F%7E%2Fai-gateway%2Fapi-keys&title=AI+Gateway+API+Keys",
    );
  if (id === "gemini")
    return shell.openExternal("https://aistudio.google.com/apikey");
  if (id === "routerlive" || id === "openrouter")
    return shell.openExternal("https://openrouter.ai/settings/keys");
  if (id === "api")
    return shell.openExternal("https://platform.openai.com/api-keys");
});
ipcMain.handle("save", (_, prefs) => {
  const next = saveConfig(config, prefs, safeStorage);
  if (prefs.provider === "openrouter") {
    const entry = routerList?.find((m) => m.id === prefs.model);
    next.routerAudio = entry?.audio ?? prefs.model === defaults.openrouter;
    if (!next.routerAudio) next.autoListen = false;
  }
  fs.writeFileSync(configPath, JSON.stringify(next), { mode: 0o600 });
  config = next;
  stop();
  return settings();
});
// Every AI that is ready to use, for the list on the bar. The full list asks the
// command-line apps which models the account has, which takes a second or two.
let offered = { at: 0, chatgpt: [], claude: [] };
async function findModels() {
  if (Date.now() - offered.at < 10 * 60000) return;
  const claudeModels = async () => {
    const client = new Session();
    try {
      return (await client.account()) ? await client.models() : [];
    } finally {
      client.close();
    }
  };
  const [chatgpt, claude] = await Promise.all([
    account(false).catch(() => []),
    claudeModels().catch(() => []),
  ]);
  // Try again next time when one of them didn't answer.
  const at = chatgpt.length && claude.length ? Date.now() : 0;
  offered = { at, chatgpt, claude };
}
function readyModels() {
  const own = provider();
  const models = modelSettings(config);
  const keys = credentials(config);
  const list = [];
  const add = (id, model, name = model) => {
    if (model && !list.some((m) => m.provider === id && m.model === model))
      list.push({
        provider: id,
        model,
        name,
        service: serviceName(id),
        current: id === own && model === models[id],
      });
  };
  for (const m of offered.chatgpt) add("chatgpt", m.id);
  for (const id of chatgptModels) add("chatgpt", id);
  for (const m of offered.claude) add("claude", m.id, m.name);
  for (const id of ["openrouter", "gemini", "vercel", "api"])
    if (keys[id]?.saved || keys[id]?.env) add(id, models[id]);
  add(own, models[own]);
  return list.sort((a, b) => a.service.localeCompare(b.service));
}
ipcMain.handle("aiModels", async (_, all) => {
  if (all) await findModels();
  return readyModels();
});
ipcMain.handle("useModel", (_, id, model) => {
  if (!readyModels().some((m) => m.provider === id && m.model === model))
    throw Error("That model isn’t available.");
  const next = {
    ...config,
    provider: id,
    models: { ...config.models, [id]: model },
  };
  fs.writeFileSync(configPath, JSON.stringify(next), { mode: 0o600 });
  config = next;
  stop();
  backups.chosen({ provider: id, model });
  useAI(null);
  warm();
  return settings();
});
// A link in an answer, clicked by the person.
ipcMain.on("openLink", (event, url) => {
  if (event.sender !== bar?.webContents || !/^https?:\/\//i.test(url)) return;
  openProgram(new URL(url).href).catch((e) => status(e.message));
});
ipcMain.on("resize", (event, height, settings, size) => {
  if (
    !bar ||
    bar.isDestroyed() ||
    event.sender !== bar.webContents ||
    !Number.isFinite(height) ||
    typeof settings !== "boolean"
  )
    return;
  showingSettings = settings;
  if (settings) noAnswer();
  const bounds = bar.getBounds();
  const area = screen.getDisplayMatching(bounds).workArea;
  const next = layout.place(area, bounds, height, settings ? "wide" : size);
  if (Object.keys(next).some((key) => next[key] !== bounds[key])) {
    home?.quiet();
    bar.setBounds(next);
    home?.settle(() => !bar.isDestroyed() && bar.isVisible()).catch(() => {});
  }
});
// Where the bar was taken hold of. A small movement is still a click.
let held = null;
function dragBar(phase) {
  const at = screen.getCursorScreenPoint();
  if (phase === "start") held = { at, bounds: bar.getBounds(), moving: false };
  if (!held) return;
  const x = at.x - held.at.x;
  const y = at.y - held.at.y;
  held.moving ||= Math.hypot(x, y) > 3;
  if (held.moving) {
    const { width, height } = bar.getBounds();
    bar.setBounds({
      x: held.bounds.x + x,
      y: held.bounds.y + y,
      width,
      height,
    });
  }
  if (phase === "end") held = null;
}
ipcMain.on("drag", (event, phase) => {
  if (bar.isDestroyed() || event.sender !== bar.webContents) return;
  if (!home) return dragBar(phase);
  // Crossing to another display moves focus, and the pointer with it.
  if (phase === "start") {
    opening++;
    holdPointer(300);
    home.start();
  }
  if (phase === "move") home.move();
  if (phase === "end") home.end();
});
ipcMain.on("stop", () => stop());
ipcMain.on("hide", hideBar);
// Nobody is at a locked computer to give orders. In Settings and while a
// question is on screen, the answer is a click.
let locked = false;
const listens = () => !locked && !showingSettings && !reviewing();
ipcMain.on("audio", (_, bytes) => {
  if (talk.active || (mic.on && talk.now)) talk.audio(bytes);
  else if (mic.on) listens() ? mic.audio(bytes) : mic.skip();
  else if (voice && !reviewing()) live?.audio(bytes);
});
ipcMain.on("cover", (_, bytes) => {
  if (talk.now) talk.cover(bytes);
  else if (listens()) mic.cover(bytes);
});
// On a Mac the names the bar can see already say how each one is connected.
ipcMain.handle("microphones", (_, labels) =>
  linux
    ? microphones(runFile)
    : mac
      ? macMicrophones(labels)
      : { names: [], headset: null },
);
ipcMain.handle("voice", async (_, automatic = false) => {
  const requested = epoch;
  if (mic.on) return;
  if (
    (["claude", "studio", "ollama", "vercel", "custom"].includes(provider()) ||
      (provider() === "chatgpt" && config.localVoice)) &&
    !whisperLanguage(config.language)
  )
    throw Error(
      "Whisper cannot transcribe this language. Use text or change your connection or language.",
    );
  if (provider() === "api" && !apiKey())
    throw Error("Add an OpenAI API key in Settings first.");
  if (
    ["claude", "studio", "ollama", "vercel", "custom"].includes(provider()) ||
    (provider() === "chatgpt" && config.localVoice)
  ) {
    // The microphone that stays on does the same and more.
    if (mac) return void (await micOn(automatic));
    await startWhisper();
    if (requested !== epoch) return;
  }
  if (mac)
    await requestMicrophone(
      systemPreferences,
      automatic ? null : openMicrophone,
    );
  if (win && windowsMicBlocked()) {
    if (!automatic) openMicrophone();
    throw Error(windowsMicHelp);
  }
  if (requested !== epoch) return;
  let client;
  try {
    useAI(null);
    client = connect();
  } catch (e) {
    if (subscribed()) ui("reconnect");
    throw e;
  }
  if (requested !== epoch) return;
  if (client.voiceReady) {
    watchEscape();
    ui("busy", true);
    status(
      provider() === "chatgpt" && !config.localVoice
        ? tr("Connecting to ChatGPT…")
        : liveModels[provider()]
          ? tr("Connecting to Gemini Live…")
          : provider() === "openrouter"
            ? tr("Preparing OpenRouter…")
            : provider() === "minicpm"
              ? tr("Loading MiniCPM Live…")
              : tr("Checking local Whisper…"),
    );
    await client.voiceReady();
  }
  if (requested !== epoch) return;
  await release();
  if (requested !== epoch) return;
  voice = true;
  ui("busy", false);
  tray.setToolTip(listeningTip());
  watchEscape();
  status(tr("Listening…"));
  return { capture: !driver.hypr, rate: client.rate || 24000 };
});
// Prepare the local CLI during typing. No microphone, frames or prompt are sent.
ipcMain.on("warm", warm);
function warm() {
  if (!configured() || !subscribed() || live || busy || voice) return;
  try {
    useAI(backups.pick(choicesNow()));
    const candidate = connect();
    const report = candidate.error;
    candidate.error = (message) => {
      if (busy || voice) report(message);
      else if (live === candidate) {
        live = null;
        if (needsSetup(message)) ui("reconnect");
      }
    };
    idleTimer = setTimeout(() => {
      if (live === candidate) {
        candidate.close();
        live = null;
      }
    }, keepWarm);
  } catch (e) {
    if (needsSetup(e.message)) ui("reconnect");
  }
}
// Someone who asked by voice can answer by voice, without the key.
let byVoice = false,
  question = "",
  doubted = "";
const asks = (message) =>
  /\?["”’')*\s]*$|\?\s/.test(message.trim().split("\n").at(-1));
function replied(message, checking) {
  finish(message);
  // Each request sends the earlier pictures again. After a while start afresh,
  // in the background, unless there is a question to answer.
  if (live?.pictures > 15 && !voice && !asks(message)) {
    live.close();
    live = null;
    warm();
  }
  if (mic.on) {
    if (/^(?:…|\.\.\.)$/.test(message.trim())) {
      ui("said", "");
      status("");
    }
    return setContext(asks(message) ? message : "");
  }
  if (!talkable || !byVoice || voice || showingSettings || reviewing()) return;
  if (!asks(message) || bar.isDestroyed() || !bar.isVisible()) return;
  question = message;
  setContext(message);
  talk.answer(checking);
}
// Names are the hardest words to hear. The window in front and the question
// being answered often hold them. This never leaves the computer.
const examples =
  "Open WhatsApp. Open the terminal. Take a screenshot. Turn up the volume. Scroll down.";
let context = examples;
function setContext(asked = "") {
  const words = (text) =>
    text
      .replace(/[^\p{L}\p{N} .,:'&+-]/gu, " ")
      .replace(/\s+/g, " ")
      .trim()
      .slice(0, 90);
  context = [examples, words(asked)].filter(Boolean).join(" ");
  if (!driver.hypr) return;
  driver
    .layout()
    .then(({ active }) => {
      const title = active?.pid !== process.pid && !mail.isMail(active);
      const name = title && words(active?.title || "");
      if (name) context = `On screen: ${name}. ${context}`;
    })
    .catch(() => {});
}
// Hold the talk key, or the microphone button, and speak. Letting go sends it.
const sayAgain = () =>
  `I didn’t catch that. Hold ${talkKeyName()} and say it again.`;
const talk = new Talk({
  early() {
    ui("ear", true);
    setContext();
  },
  late: () => ui("ear", false),
  start(answering) {
    // Speaking again takes over from whatever is still running.
    if (busy) {
      if (live) live.interrupt();
      else cancel();
      finish("");
    }
    mic.skip();
    clearTimeout(idleTimer);
    if (!bar.isVisible()) visibility.reveal();
    if (showingSettings) ui("closeSettings");
    showingSettings = false;
    // Keep the question in view while it is being answered.
    ui("talk", answering && question ? "answer" : true);
    if (answering) watchEscape();
    if (!answering || !question) status(tr("Listening…"));
    warm();
    // It loads while the person is still speaking.
    whisper.ensure().catch(() => {});
  },
  end: () => ui("talk", false),
  partial: (text) => ui("partial", text),
  recognize: (audio, signal) => writeDown(audio, signal),
  nothing(seconds, unclear) {
    ui("partial", "");
    if (unclear) return finish(sayAgain());
    finish(
      seconds < 1.5
        ? ""
        : `I didn’t hear anything. Hold ${talkKeyName()} and speak.`,
    );
  },
  quiet() {
    ui("reset");
    finish(question || "I didn’t hear anything. Click the mic and speak.");
  },
  // Half understood. Asking is quicker than saying it again, and safer than
  // doing it.
  doubt(text) {
    ui("partial", "");
    byVoice = true;
    if (doubted) {
      doubted = "";
      return finish(sayAgain());
    }
    doubted = text;
    replied(`Did you say “${text}”?`, true);
  },
  async submit(text, overheard) {
    byVoice = true;
    const asked = doubted;
    doubted = "";
    if (asked) {
      if (/^(?:yes|yeah|yep|yup|correct|right)\b.{0,12}$/i.test(text))
        text = asked;
      else if (/^(?:no|nope)$/i.test(text)) return replied("What did you say?");
      else text = text.replace(/^(?:no|nope)\b[,. ]+/i, "");
    }
    ui("said", text);
    if (/^(?:stop|cancel|never ?mind|nothing)$/i.test(text))
      return finish("Stopped");
    await runCommand(text, overheard);
  },
  fail: (e) => stop(e.message),
});
// A click on the microphone keeps it on, on a Mac, until the person turns it
// off. Elsewhere Aviator can't tell yet whether a video is playing, and a click
// listens for one request.
const staysOn = mac;
let soundPlays,
  soundTimer,
  playing = false,
  played = false,
  calledAt = -Infinity,
  askedAt = -Infinity;
function checkSound() {
  let now = false;
  try {
    soundPlays ??= watchSound(() => app.getAppMetrics().map((p) => p.pid));
    now = soundPlays();
  } catch (e) {
    // Then a video can be mistaken for the person. Say so once.
    console.warn("Can't tell whether sound is playing:", e.message);
    soundPlays = () => false;
  }
  played ||= now;
  if (now !== playing) ui("sound", now);
  return (playing = now);
}
const mic = new OpenMic({
  recognize: (audio, signal) => writeDown(audio, signal, true),
  started() {
    played = false;
    if (checkSound() || busy) return false;
    warm();
    return true;
  },
  partial: (text) => ui("partial", text),
  heard: (text, spoken) => micHeard(text, spoken),
  // Whisper may come back. The microphone stays on meanwhile.
  fail: (e) => (busy ? console.warn(e.message) : status(e.message)),
});
async function startWhisper() {
  let told = false;
  await whisper.ensure(() => {
    told = !busy;
    if (told) status("Getting ready to listen…");
  });
  if (told && !busy) status("");
}
async function micOn(automatic = false) {
  if (mic.on) return;
  await requestMicrophone(systemPreferences, automatic ? null : openMicrophone);
  await startWhisper();
  if (mic.on || bar.isDestroyed()) return;
  setContext();
  calledAt = askedAt = -Infinity;
  mic.open();
  clearInterval(soundTimer);
  soundTimer = setInterval(checkSound, 1000);
  if (showingSettings) ui("closeSettings");
  showingSettings = false;
  ui("mic", true);
  playing = false;
  checkSound();
  if (!busy) tray?.setToolTip(idleTip());
}
function micOff(message = "") {
  if (!mic.on) return;
  mic.close();
  clearInterval(soundTimer);
  ui("mic", false);
  if (busy) return;
  tray?.setToolTip(idleTip());
  if (message) status(message);
}
function micHeard(text, { began, maybe }) {
  const now = performance.now();
  const loud = played || checkSound();
  ui("partial", "");
  // Half understood, in a quiet room: ask, as hold to talk does.
  if (!text) {
    if (maybe && !busy && !loud) talk.doubt(maybe);
    return;
  }
  const said = understand(text, {
    busy,
    playing: loud,
    called: began - calledAt < 8000,
    // Someone who pauses to think is still on the same request, as long as
    // nothing has been done for it.
    joins: !!request && !request.acted && began - askedAt < 2500,
  });
  if (said.act === "ignore") return;
  if (!bar.isVisible() && !visibility.parked) visibility.reveal();
  if (said.act === "off") return micOff("The microphone is off.");
  if (said.act === "called") {
    calledAt = now;
    return busy || status("Yes? I’m listening.");
  }
  if (said.act === "stop") {
    doubted = "";
    if (busy) return stop("Stopped");
    return status("Say “stop listening” to turn off the microphone.");
  }
  if (said.act === "join") said.text = request.input + " " + said.text;
  calledAt = -Infinity;
  askedAt = now;
  talk.submit(said.text, !said.named).catch((e) => stop(e.message));
}
// A tap on the same key opens the bar. It is reported after the release, and
// only when no other key was used with it.
let tapped = false;
function talkTap() {
  if (tapped && !busy && !bar.isDestroyed() && !bar.isVisible()) show();
  tapped = false;
}
function talkKey(down) {
  if (!down) {
    tapped = !!talk.now?.waiting;
    return talk.up();
  }
  if (voice || reviewing() || !config.onboarded) return;
  if (!bar || bar.isDestroyed()) return;
  if (mac && micBlocked()) return;
  talk.down();
}
// The key was part of a shortcut, such as Option + arrow. Nothing was said.
function talkCancel() {
  tapped = false;
  const now = talk.now;
  if (!now || now.ending) return;
  talk.drop();
  if (now.waiting) return ui("ear", false);
  ui(mic.on ? "pause" : "reset");
  status("");
}
// macOS asks once. Until it is allowed, the key and the button say how.
let askingMic = false;
function micBlocked() {
  if (systemPreferences.getMediaAccessStatus("microphone") === "granted")
    return false;
  if (askingMic) return true;
  askingMic = true;
  if (!bar.isVisible()) visibility.reveal();
  requestMicrophone(systemPreferences, openMicrophone)
    .then(() => status(`Microphone ready. Hold ${talkKeyName()} and speak.`))
    .catch((e) => stop(e.message))
    .finally(() => (askingMic = false));
  return true;
}
// Windows never asks. One switch there allows or blocks every desktop app.
const windowsMicHelp =
  "Windows is blocking the microphone. Turn on microphone access for desktop apps in Windows Settings, then try again.";
const windowsMicBlocked = () =>
  systemPreferences.getMediaAccessStatus("microphone") === "denied";
function watchHeldKey() {
  let ignored = false;
  try {
    return heldKeys.watchTalk(
      {
        onKey(down) {
          // Aviator's own key presses, such as Option + Tab, are not the person.
          if (down) ignored = executing === epoch;
          if (!ignored) talkKey(down);
        },
        onTap: () => !ignored && talkTap(),
        onCancel: () => !ignored && talkCancel(),
      },
      { key: config.talkKey },
    );
  } catch (e) {
    // The microphone button still works.
    console.warn("Hold to talk is unavailable:", e.message);
    return null;
  }
}
// The button works like the key while it is held. A click keeps the microphone
// on, and the next one turns it off. Where it can't stay on, a click listens
// without holding, and sends after a pause or the next click.
ipcMain.on("talk", (_, down) => {
  const clicked = down !== true && !!talk.now?.waiting;
  talkKey(down === true);
  if (!clicked) return;
  tapped = false;
  if (mic.on) return micOff();
  if (staysOn) return micOn().catch((e) => stop(e.message));
  question = "";
  setContext();
  talk.answer();
});
ipcMain.on("talkDone", () => {
  if (!talk.now?.ended) return;
  busy = true;
  ui("busy", true);
  watchEscape();
  status(tr("Transcribing locally…"));
  talk.finished();
});
ipcMain.on("talkFailed", (_, message) => {
  if (mic.on) return micOff(String(message));
  if (!win || !windowsMicBlocked()) return stop(String(message));
  openMicrophone();
  stop(windowsMicHelp);
});
// Typing, or opening Settings, instead of answering aloud.
function noAnswer() {
  if (!talk.now?.auto) return;
  talk.cancel();
  ui("reset");
}
ipcMain.on("command", (_, input) => {
  noAnswer();
  byVoice = false;
  doubted = "";
  return runCommand(input);
});
// An open microphone also hears what was never meant for Aviator.
const maybeNot =
  "\n\n(A microphone that is always on heard this. If it is clearly not meant for you, for example because people are talking to each other, do nothing and answer only “…”.)";
async function runCommand(input, overheard) {
  if (!input.trim()) return;
  ui("said", input.trim());
  const step = shortcuts.match(input, config.language);
  if (!step && !configured() && !pointTarget(input)) {
    ui("setup", input);
    return;
  }
  if (live) live.interrupt();
  else cancel();
  watchEscape();
  clearTimeout(idleTimer);
  const token = epoch;
  busy = true;
  ui("busy", true);
  try {
    await release();
    if (token !== epoch) return;

    if (step) {
      if (!["label", "open", "record", "window"].includes(step.action))
        await delay(35);
      if (token !== epoch) return;
      const result = await act([step], true);
      if (token === epoch) {
        shortcuts.completed(step);
        finish(result || tr("Done"));
      }
    } else {
      if (pointTarget(input)) {
        arm();
        status(tr("Looking…"));
      }
      if (await guard.point(input)) {
        if (token === epoch) finish(tr("Marked"));
        return;
      }
      if (token !== epoch) return;
      if (!configured()) {
        finish(tr("Couldn’t match a control in the active window."));
        ui("setup", input);
        return;
      }
      useAI(backups.pick(choicesNow()));
      await startRequest(input, overheard ? input + maybeNot : input);
    }
  } catch (e) {
    if (token === epoch) stop(e.message);
  }
}
function windowFor(file, options) {
  const win = new BrowserWindow({
    frame: false,
    transparent: true,
    resizable: false,
    hasShadow: false,
    show: false,
    alwaysOnTop: true,
    skipTaskbar: true,
    webPreferences: {
      preload: path.join(__dirname, "preload.js"),
      sandbox: true,
      contextIsolation: true,
      backgroundThrottling: false,
    },
    ...options,
  });
  win.setAlwaysOnTop(true, "floating");
  win.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
  win.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
  win.webContents.on("will-navigate", (e) => e.preventDefault());
  win.loadFile(path.join(__dirname, file + ".html"));
  return win;
}
function cleanup() {
  stopTalkWatch?.();
  stopTalkWatch = null;
  talk.cancel();
  mic.close();
  clearInterval(soundTimer);
  whisper.stop();
  guard.reset();
  epoch++;
  disarm();
  clearTimeout(pointerTimer);
  driver.steadyNow?.();
  stopActiveWatch?.();
  stopActiveWatch = null;
  clearTimeout(idleTimer);
  clearTimeout(escapeTimer);
  clearTimeout(clearMarks);
  updates.schedule(false);
  live?.close();
  live = null;
  auth?.close();
  auth = null;
}
if (!app.requestSingleInstanceLock() || process.argv.includes("--stop"))
  app.quit();
else
  app.whenReady().then(() => {
    locale = language(app.getPreferredSystemLanguages()[0] || app.getLocale());
    configPath = path.join(app.getPath("userData"), "preferences.json");
    if (fs.existsSync(configPath)) {
      try {
        const saved = JSON.parse(fs.readFileSync(configPath, "utf8"));
        if (saved && typeof saved === "object") config = saved;
      } catch {
        console.warn("Could not read preferences. Using defaults.");
      }
    }
    session.defaultSession.setDisplayMediaRequestHandler(
      async (req, callback) => {
        if (req.frame !== bar.webContents.mainFrame) return callback({});
        try {
          const sources = await desktopCapturer.getSources({
            types: ["screen"],
            thumbnailSize: { width: 0, height: 0 },
          });
          const video =
            sources.find((s) => s.display_id === String(primary().id)) ||
            (sources.length === 1 ? sources[0] : null);
          callback(video ? { video } : {});
        } catch {
          callback({});
        }
      },
    );
    overlay = windowFor("overlay", { focusable: false, ...primary().bounds });
    overlay.setIgnoreMouseEvents(true);
    bar = windowFor("bar", {
      ...compact,
      // The first click counts, also when another app has the keyboard.
      ...(mac ? { type: "panel", acceptFirstMouse: true } : {}),
    });
    visibility = new Visibility(
      bar,
      driver.hypr ? () => driver.release().catch(() => {}) : null,
    );
    position(compact.height);
    if (driver.hypr) {
      home = new BarHome({
        width: () => bar.getBounds().width,
        driver,
        title: "Aviator",
        place: config.barPlace,
        save: (barPlace) => {
          const next = { ...config, barPlace };
          fs.writeFileSync(configPath, JSON.stringify(next), { mode: 0o600 });
          config = next;
        },
      });
      const visible = () => !bar.isDestroyed() && bar.isVisible();
      bar.on("show", () => home.settle(visible).catch(() => {}));
      bar.on("hide", () => {
        home.end();
        home.quiet();
      });
      bar.on("move", () => visible() && home.moved());
      home.rule().catch(() => {});
    }
    if (driver.hypr) stopTalkWatch = driver.watchTalk(talkKey, talkTap);
    else if (heldKeys) stopTalkWatch = watchHeldKey();
    if (win)
      stopActiveWatch = watchActiveWindow(bar, () => {
        previous = driver.active();
      });
    const toggle = () => {
      if (bar.isFocused()) hideBar();
      else show();
    };
    shortcut = globalShortcut.register("Control+Space", toggle)
      ? "Ctrl + Space"
      : globalShortcut.register("Alt+Space", toggle)
        ? "Alt + Space"
        : tr("Tray only");
    tray = new Tray(
      nativeImage
        .createFromPath(path.join(__dirname, "../assets/tray.png"))
        .resize({ width: 18, height: 18 }),
    );
    tray.setToolTip("Aviator");
    tray.setContextMenu(
      Menu.buildFromTemplate([
        { label: tr("Show Aviator"), click: show },
        {
          label: tr("Stop"),
          click: () => {
            micOff();
            stop();
          },
        },
        { label: tr("Check for Updates…"), click: () => updates.check() },
        { type: "separator" },
        { label: tr("Quit Aviator"), click: () => app.quit() },
      ]),
    );
    tray.on("click", show);
    updates.schedule(config.automaticUpdates);
    app.on("activate", show);
    app.on("second-instance", (_, argv) => {
      if (argv.includes("--stop")) hideBar();
      else show();
    });
    powerMonitor.on("lock-screen", () => (locked = true));
    powerMonitor.on("unlock-screen", () => (locked = false));
    screen.on("display-metrics-changed", () => {
      if (bar.isDestroyed()) return;
      if (busy || reviewing()) stop(tr("Display changed. Ask again."));
      if (!driver.hypr) position(bar.getBounds().height);
    });
    // Hyprland leaves a pinned window behind when its display goes away.
    // Opening the bar again puts it on one that is still connected.
    if (driver.hypr) {
      let timer;
      const reopen = () => {
        if (bar.isDestroyed() || !bar.isVisible()) return;
        if (bar.isFocused()) return show();
        bar.hide();
        visibility.reveal();
      };
      for (const event of [
        "display-added",
        "display-removed",
        "display-metrics-changed",
      ])
        screen.on(event, () => {
          clearTimeout(timer);
          home.quiet(1600);
          timer = setTimeout(reopen, 800);
        });
    }
    bar.once("ready-to-show", show);
    bar.on("closed", () => {
      cleanup();
      app.quit();
    });
  });
// Also after app.exit(), which skips "will-quit".
app.on("quit", () => whisper.stop());
app.on("will-quit", () => {
  cleanup();
  globalShortcut.unregisterAll();
});
