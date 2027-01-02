const { existsSync } = require("node:fs");
const { win32 } = require("node:path");
const { quickCommand } = require("./languages");
const { shortcut } = require("./shortcuts");
const { strokes } = require("./pointer");
const { installed, findApp, ready } = require("./linux-apps");
const {
  windowCommand,
  validWindow,
  bindFor,
  shortcuts,
  windowHelp,
} = require("./windows");
const hyprland =
  process.platform === "linux" &&
  Boolean(process.env.HYPRLAND_INSTANCE_SIGNATURE);
const folders = ["desktop", "downloads", "documents", "pictures", "videos"];
const programs = {
  calendar: ["Calendar", "outlookcal:"],
  mail: ["Mail", "mailto:"],
  calculator: ["Calculator", "calc.exe"],
  notes: ["Notes", "notepad.exe"],
  files: ["Finder", "explorer.exe"],
  browser: ["Safari", "https://www.google.com"],
  settings: ["System Settings", "ms-settings:"],
  music: ["Music", "spotify:"],
  camera: ["Photo Booth", "microsoft.windows.camera:"],
  spotify: ["Spotify", "spotify:"],
  chrome: ["Google Chrome", "chrome.exe"],
  slack: ["Slack", "slack:"],
  textedit: ["TextEdit", "notepad.exe"],
  notepad: ["TextEdit", "notepad.exe"],
};
const appNames = [...Object.keys(programs), ...folders];
// Windows finds its own programs by name. Chrome's installer doesn't add Chrome
// to the PATH, so look where it puts it.
function windowsProgram(file, env = process.env, exists = existsSync) {
  if (file !== "chrome.exe") return file;
  const found = [env.ProgramFiles, env["ProgramFiles(x86)"], env.LOCALAPPDATA]
    .filter(Boolean)
    .map((root) => win32.join(root, "Google", "Chrome", "Application", file))
    .find((path) => exists(path));
  return found || file;
}
// Linux can also open anything in the app launcher, by its name there.
const linuxApp = (name, platform = process.platform) => {
  if (platform !== "linux") return;
  return name === "terminal" ? { name } : findApp(name);
};
// On Hyprland a built-in name only counts when its program is installed, so
// the AI never picks one that can't open, like a camera app that isn't there.
const missing = (name, platform = process.platform) =>
  hyprland &&
  platform === "linux" &&
  Object.hasOwn(programs, name) &&
  !ready(name) &&
  !findApp(name);
const allNames = () => [
  ...appNames.filter((name) => !missing(name)),
  ...(process.platform === "linux" ? ["terminal", ...installed().keys()] : []),
];
// Every desktop driver accepts these chords.
const chordPattern =
  "(?:(?:primary|ctrl|alt|shift|meta)\\s*\\+\\s*){0,4}(?:[a-z0-9,./=[\\]-]|space|enter|tab|escape|backspace|delete|home|end|left|right|up|down|pageup|pagedown)";
const chordOnly = new RegExp("^" + chordPattern + "$", "i");

const polite =
  /^(?:(?:hey|ok(?:ay)?|now|just|please|can you|could you|would you|i want(?: you)? to|open ?sky|aviator),? )+/i;
function spoken(input) {
  return input
    .trim()
    .toLowerCase()
    .replace(/[.!?]+$/, "")
    .trim()
    .replace(/\s+/g, " ")
    .replace(polite, "")
    .replace(/,? please$/, "");
}
// Websites and the person's own shortcuts only come from their own words. A
// model can't name one: its steps are never in this set, whatever they contain.
const spokenSteps = new WeakSet();
const own = (step) => {
  spokenSteps.add(step);
  return step;
};
const fileNames =
  /\.(?:app|md|txt|pdf|docx?|xlsx?|pptx?|csv|json|js|ts|py|sh|rs|zip|gz|png|jpe?g|gif|svg|mp[34]|mov|html?)$/;
// A web address a model may open directly, instead of typing it in a browser.
function address(text) {
  if (!/^https:\/\/\S{3,2000}$/i.test(text)) return false;
  try {
    const url = new URL(text);
    return !url.username && !url.password && url.hostname.includes(".");
  } catch {
    return false;
  }
}
function website(input) {
  const site =
    /^(?:open|go to|visit) (?:https?:\/\/)?((?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,24})(\/[\w\-./~%]*)?$/i.exec(
      input
        .trim()
        .replace(/[.!?]+$/, "")
        .replace(/\s+/g, " ")
        .replace(polite, "")
        .replace(/,? please$/i, ""),
    );
  if (!site || fileNames.test(site[1].toLowerCase())) return;
  return own({
    action: "open",
    text: "https://" + site[1].toLowerCase() + (site[2] || ""),
  });
}
function local(input, language, platform = process.platform) {
  const literal = /^(type|label) ([\s\S]+)$/i.exec(input.trim());
  if (literal)
    return {
      action: literal[1].toLowerCase(),
      text: literal[2],
      ...(/^label$/i.test(literal[1]) ? { x: 500, y: 400 } : {}),
    };
  const text = spoken(input);
  const open = /^open (?:(?:my|the) )?([a-z]+)( folder)?$/.exec(text);
  if (
    open &&
    (folders.includes(open[1]) ||
      (!open[2] &&
        Object.hasOwn(programs, open[1]) &&
        (!hyprland || platform !== "linux" || ready(open[1]))))
  )
    return { action: "open", text: open[1] };
  const site = website(input);
  if (site) return site;
  const step = shortcut(text, platform);
  if (step) return step;
  if (hyprland && platform === "linux") {
    const window = windowCommand(text);
    if (window) return own({ action: "window", text: window });
  }
  // Keep punctuation keys (press primary+.) intact.
  const key = new RegExp("^press (" + chordPattern + ")$", "i");
  const chord = key.exec(input.trim()) || key.exec(text);
  if (chord) return { action: "press", text: chord[1] };
  if (text === "click") return { action: "click" };
  const record = /^record (\d+)(?: seconds?)?$/.exec(text);
  if (record) return { action: "record", seconds: +record[1] };
  const quick = quickCommand(input, language);
  if (quick) return quick;
  const named =
    /^(?:open|launch|start) (?:up )?(?:(?:my|the) )?(.+?)(?: app(?:lication)?)?(?: (?:in|from) (?:my|the) app(?:lication)?s)?(?: for me)?(?: now)?$/.exec(
      text,
    );
  const app = named && linuxApp(named[1], platform);
  if (app) return { action: "open", text: app.name };
  if (hyprland && platform === "linux") {
    const bind = bindFor(text, shortcuts());
    if (bind) return own({ action: "shortcut", text: bind.description, bind });
  }
  // Known, but not installed. Opening it says so.
  if (open && !open[2] && Object.hasOwn(programs, open[1]))
    return { action: "open", text: open[1] };
}

// Resolve a short follow-up only after a successful local scroll. Never infer
// clicks, target coordinates, or a direction from a model's previous actions.
class LocalCommands {
  constructor(now = () => performance.now()) {
    this.now = now;
  }
  reset() {
    this.previous = null;
  }
  match(input, language) {
    const previous = this.previous;
    this.reset();
    if (
      previous &&
      this.now() - previous.at < 15000 &&
      /^(?:a little more|a bit more|scroll a little more)$/.test(spoken(input))
    )
      return { action: "scroll", dy: previous.direction * 200 };
    return local(input, language);
  }
  completed(step) {
    if (step.action === "scroll" && step.dy)
      this.previous = { at: this.now(), direction: Math.sign(step.dy) };
  }
}
const actions = [
  "open",
  "move",
  "click",
  "double_click",
  "right_click",
  "scroll",
  "press",
  "type",
  "label",
  "box",
  "line",
  "copy_region",
  "record",
  "wait",
  "confirm",
  "mail",
  ...(hyprland ? ["window", "draw"] : ["catch", "watch"]),
];
const longest = 20;
const number = { type: "number", minimum: 0, maximum: 1000 };
const maxSteps = 8;
const tool = {
  type: "function",
  name: "desktop",
  description: `Perform 1–${maxSteps} ordered actions per call, including waits. All positions and dimensions use 0 to 1000 on each axis. Inspect the new screen before the next batch.`,
  parameters: {
    type: "object",
    required: ["steps"],
    properties: {
      steps: {
        type: "array",
        minItems: 1,
        maxItems: maxSteps,
        items: {
          type: "object",
          required: ["action"],
          properties: {
            action: { type: "string", enum: actions },
            x: number,
            y: number,
            w: number,
            h: number,
            text: {
              type: "string",
              description:
                "Literal typing, for confirm and mail a short plain sentence saying what will happen, label, shortcut, https:// address to open, or app name: " +
                allNames().join(", ") +
                (hyprland
                  ? ". For window: " +
                    windowHelp +
                    ". For draw: the points to drag through with the left button held, as x,y pairs separated by spaces, with ; to lift the button between lines, for example 100,100 300,100 300,300; 500,500 600,600"
                  : ""),
            },
            dy: {
              type: "integer",
              description: "Scroll amount. Positive down.",
            },
            seconds: {
              type: "number",
              description: hyprland
                ? "Recording length, 1–15 seconds"
                : `Recording length, 1–15 seconds. For catch and watch, how long at most, 1–${longest} seconds`,
            },
            ...(hyprland
              ? {}
              : {
                  times: {
                    type: "integer",
                    description: "For catch: stop after this many clicks, 1–60",
                  },
                }),
          },
        },
      },
    },
  },
};
function validate(steps) {
  if (!Array.isArray(steps) || !steps.length || steps.length > maxSteps)
    throw Error(`Expected 1–${maxSteps} actions`);
  for (const s of steps) {
    if (s?.action === "shortcut" && spokenSteps.has(s)) continue;
    if (!s || !actions.includes(s.action)) throw Error("Unsupported action");
    if (s.action === "window" && !validWindow(s.text))
      throw Error("Unsupported window command");
    if (s.action === "draw") strokes(s.text);
    const { action: a, x, y, w, h } = s;
    if (
      ["open", "type", "press", "label", "confirm", "mail"].includes(a) &&
      (typeof s.text !== "string" || !s.text || s.text.length > 5000)
    )
      throw Error("Invalid text");
    if (
      a === "open" &&
      !appNames.includes(s.text) &&
      !spokenSteps.has(s) &&
      !address(s.text) &&
      !linuxApp(s.text)
    )
      throw Error("Unsupported app");
    if (a === "open" && !spokenSteps.has(s) && missing(s.text))
      throw Error(s.text + " is not installed");
    if (a === "press" && !chordOnly.test(s.text.trim()))
      throw Error("Unsupported shortcut");
    if (a === "scroll" && (!Number.isInteger(s.dy) || Math.abs(s.dy) > 3000))
      throw Error("Invalid scroll amount");
    if (
      a === "record" &&
      (!Number.isInteger(s.seconds) || s.seconds < 1 || s.seconds > 15)
    )
      throw Error("Record 1–15 seconds");
    if (
      ["catch", "watch"].includes(a) &&
      !(s.seconds >= 1 && s.seconds <= longest)
    )
      throw Error(`Expected 1–${longest} seconds for ${a}`);
    if (
      a === "catch" &&
      s.times != null &&
      !(Number.isInteger(s.times) && s.times >= 1 && s.times <= 60)
    )
      throw Error("Expected 1–60 times");
    if (
      ["move", "label", "line", "box", "copy_region", "catch"].includes(a) ||
      x != null ||
      y != null
    ) {
      if (![x, y].every((n) => Number.isFinite(n) && n >= 0 && n <= 1000))
        throw Error("Invalid position");
    }
    if (
      (["box", "line", "copy_region", "catch"].includes(a) ||
        (a === "watch" && x != null)) &&
      (![w, h].every((n) => Number.isFinite(n) && n > 0) ||
        x + w > 1000 ||
        y + h > 1000)
    )
      throw Error("Invalid region");
  }
  return steps;
}
module.exports = {
  local,
  LocalCommands,
  programs,
  windowsProgram,
  folders,
  validate,
  spoken: (step) => spokenSteps.has(step),
  tool,
  maxSteps,
};
