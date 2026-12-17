// Hyprland has no minimize button or Windows-style window shortcuts, and every
// desktop gives its own keys a different meaning. So name what should happen to
// the window and ask Hyprland for it, instead of guessing at keys.
const { execFileSync } = require("node:child_process");
const { findApp, key } = require("./linux-apps");

const numbers = "one two three four five six seven eight nine ten".split(" ");
const number = (text) => numbers.indexOf(text) + 1 || Number(text);
const this_ =
  "(?:(?:the |this |that |my )?(?:(?:current|active) )?(?:windows?|app|application)|this|it)";
const count = "([1-9]|10|" + numbers.join("|") + ")";
const screen =
  "(?:(?:the |my )?(?:other|next|second|external|laptop) (?:screen|monitor|display))";
const phrases = [
  [`(?:minimi[sz]e|hide)(?: ${this_})?`, "minimize", /^hide(?: it)?$/],
  [
    `(?:restore|unminimi[sz]e|bring back)(?: (?:the |my )?(?:last |minimi[sz]ed )?(?:window|app|it))?`,
    "restore",
  ],
  [`maximi[sz]e(?: ${this_})?`, "maximize"],
  [`(?:go |make ${this_} |enter )?full ?screen(?: ${this_})?`, "fullscreen"],
  [
    `(?:(?:exit|leave|close|stop) full ?screen|unmaximi[sz]e(?: ${this_})?)`,
    "normal size",
  ],
  [`close ${this_}`, "close"],
  [`(?:(?:switch|change|next|other) windows?|switch app)`, "next window"],
  [`(?:previous|last) window`, "previous window"],
  [
    `(?:show (?:the |my )?desktop|minimi[sz]e (?:everything|all(?: (?:the )?windows)?)|(?:go to )?(?:an? |the )?(?:empty|new) workspace)`,
    "empty workspace",
  ],
  [`(?:(?:go|switch) to )?(?:the )?next workspace`, "next workspace"],
  [`(?:(?:go|switch) to )?(?:the )?previous workspace`, "previous workspace"],
  [
    `(?:(?:go|switch|move) to )?workspace (?:number )?${count}`,
    (n) => "workspace " + number(n),
  ],
  [
    `(?:move|send) ${this_} to workspace (?:number )?${count}`,
    (n) => "move to workspace " + number(n),
  ],
  [`(?:move|send) ${this_} to ${screen}`, "move to other display"],
  [`(?:go|switch) to ${screen}`, "other display"],
].map(([pattern, command, except]) => [
  new RegExp("^" + pattern + "$"),
  command,
  except,
]);
const plain = [
  "minimize",
  "restore",
  "maximize",
  "fullscreen",
  "normal size",
  "close",
  "next window",
  "previous window",
  "next workspace",
  "previous workspace",
  "empty workspace",
  "other display",
  "move to other display",
];
const named = /^(minimize|maximize|fullscreen|close|show) (.+)$/;
const numbered = /^(?:move to )?workspace (?:[1-9]|10)$/;

// The window command in a person's words. "Minimize Chrome" names an app.
function windowCommand(text, find = findApp) {
  for (const [pattern, command, except] of phrases) {
    const match = pattern.exec(text);
    if (match && !except?.test(text))
      return typeof command === "string" ? command : command(match[1]);
  }
  const app =
    /^(minimi[sz]e|maximi[sz]e|close|quit|switch to|go to|focus(?: on)?|show(?: me)?) (?:(?:the|my) )?(.+?)(?: (?:app|window))?$/.exec(
      text,
    );
  const found = app && find(app[2]);
  if (!found) return;
  const verb = app[1].startsWith("min")
    ? "minimize"
    : app[1].startsWith("max")
      ? "maximize"
      : /^(?:close|quit)/.test(app[1])
        ? "close"
        : "show";
  return verb + " " + found.name;
}
function validWindow(text, find = findApp) {
  if (typeof text !== "string") return false;
  if (plain.includes(text) || numbered.test(text)) return true;
  const match = named.exec(text);
  return !!match && !!find(match[2]);
}

// The shortcuts the person set up in Hyprland, by the names they gave them.
const spokenNames = [
  [
    /^(?:volume up|louder|(?:turn|increase|raise)(?: up)? the volume(?: up)?|turn up the volume|increase volume)$/,
    "volume up",
  ],
  [
    /^(?:volume down|quieter|(?:turn|decrease|lower)(?: down)? the volume(?: down)?|turn down the volume|decrease volume|lower volume)$/,
    "volume down",
  ],
  [/^(?:mute|unmute)(?: the)?(?: sound| volume| audio)?$/, "mute"],
  [/^(?:mute|unmute) (?:my |the )?mic(?:rophone)?$/, "mute microphone"],
  [
    /^(?:brightness up|brighter|(?:turn up|increase|raise) (?:the )?brightness|turn the brightness up)$/,
    "brightness up",
  ],
  [
    /^(?:brightness down|dimmer|(?:turn down|decrease|lower) (?:the )?brightness|turn the brightness down)$/,
    "brightness down",
  ],
  [/^pause(?: the)?(?: music| song| video)$/, "pause"],
  [/^(?:play|resume)(?: the)?(?: music| song| video)$/, "play"],
  [/^(?:next|skip)(?: the| this)? (?:song|track)$/, "next track"],
  [/^previous (?:song|track)$/, "previous track"],
  [
    /^lock(?: (?:the|my))? (?:screen|computer|laptop|system|pc)$/,
    "lock system",
  ],
];
const called = (text) => text.toLowerCase().replace(/\s+/g, " ").trim();
function bindFor(text, binds) {
  const usual = spokenNames.find(([pattern]) => pattern.test(text));
  const opened = /^open (?:(?:my|the) )?(.+)$/.exec(text);
  // One word is too easily said in passing, unless it follows "open".
  const name = usual
    ? usual[1]
    : opened
      ? opened[1]
      : text.includes(" ")
        ? text
        : "";
  if (!name) return;
  return binds.find(
    (bind) =>
      called(bind.description || "") === name &&
      /^\w+$/.test(bind.key) &&
      !bind.key.startsWith("mouse") &&
      !bind.submap &&
      !bind.mouse,
  );
}
let cache;
function shortcuts(now = Date.now()) {
  if (!process.env.HYPRLAND_INSTANCE_SIGNATURE) return [];
  if (!cache || now - cache.at > 5000) {
    cache = { at: now, binds: [] };
    try {
      cache.binds = JSON.parse(
        execFileSync("hyprctl", ["-j", "binds"], { timeout: 1000 }),
      );
    } catch {}
  }
  return cache.binds;
}
const masks = [
  [1, "shift"],
  [4, "ctrl"],
  [8, "alt"],
  [64, "logo"],
];
function keysFor({ modmask, key: name }) {
  const mods = masks.filter(([bit]) => modmask & bit).map(([, mod]) => mod);
  return [
    ...mods.flatMap((mod) => ["-M", mod]),
    "-k",
    name.length === 1 ? name.toLowerCase() : name,
    ...mods.reverse().flatMap((mod) => ["-m", mod]),
  ];
}

// Which of the open windows belong to an app, the one used last first.
function windowsOf(app, clients) {
  const names = [app.name, app.command, app.id.replace(/\.desktop$/, "")];
  names.push(names[2].split(".").at(-1));
  const wanted = new Set(names.filter(Boolean).map(key));
  // A website installed as an app carries its address: chrome-web.whatsapp.com.
  const site = key(app.name);
  return clients
    .filter((client) => {
      if (client.pid === process.pid || client.mapped === false) return false;
      const own = [client.class, client.initialClass].filter(Boolean).map(key);
      return own.some(
        (name) => wanted.has(name) || (site.length > 4 && name.includes(site)),
      );
    })
    .sort((a, b) => a.focusHistoryID - b.focusHistoryID);
}

const hidden = "special:minimized";
const tagged = "omarchy-minimized-from-";
class Windows {
  constructor({ read, dispatch, launch, find = findApp }) {
    Object.assign(this, { read, dispatch, launch, find });
  }
  // The window in use on this display, never Opensky's own.
  async current() {
    const [clients, monitors] = [
      await this.read("clients"),
      await this.read("monitors"),
    ];
    const here = monitors.find((m) => m.focused) || monitors[0];
    const spaces = [here?.specialWorkspace?.id, here?.activeWorkspace?.id];
    for (const id of spaces) {
      const [first] = clients
        .filter(
          (c) =>
            id &&
            c.workspace.id === id &&
            c.monitor === here.id &&
            c.pid !== process.pid &&
            c.mapped !== false &&
            !c.hidden,
        )
        .sort((a, b) => a.focusHistoryID - b.focusHistoryID);
      if (first) return { window: first, here, monitors, clients };
    }
    return { window: null, here, monitors, clients };
  }
  async run(text) {
    const state = await this.current();
    const match = named.exec(text);
    if (match && !plain.includes(text)) {
      const app = this.find(match[2]);
      if (!app) throw Error("Unknown app");
      const [window] = windowsOf(app, state.clients);
      if (match[1] === "show") {
        if (!window) return (await this.launch(app.name)) ?? "";
        return window.workspace.name === hidden
          ? this.restore({ ...state, window })
          : this.focus(window);
      }
      if (!window) throw Error(app.name + " isn't open.");
      return this.change(match[1], { ...state, window });
    }
    const space = /^(move to )?workspace (\d+)$/.exec(text);
    if (space) return this.workspace(Number(space[2]), !!space[1], state);
    switch (text) {
      case "restore": {
        const [window] = state.clients
          .filter((c) => c.workspace.name === hidden)
          .sort((a, b) => a.focusHistoryID - b.focusHistoryID);
        if (!window) throw Error("No minimized window.");
        return this.restore({ ...state, window });
      }
      case "next window":
      case "previous window":
        return this.cycle(text === "next window" ? 1 : -1, state);
      case "next workspace":
        return this.send('hl.dsp.focus({ workspace = "m+1" })');
      case "previous workspace":
        return this.send('hl.dsp.focus({ workspace = "m-1" })');
      case "empty workspace":
        return this.send('hl.dsp.focus({ workspace = "emptym" })');
      case "other display":
      case "move to other display": {
        const { monitors, here, window } = state;
        if (monitors.length < 2) throw Error("Only one display is connected.");
        const at = monitors.indexOf(here);
        const next = monitors[(at + 1) % monitors.length];
        if (text === "other display")
          return this.send(`hl.dsp.focus({ monitor = "${label(next.name)}" })`);
        if (!window) throw Error("No window is open here.");
        return this.send(
          `hl.dsp.window.move({ monitor = "${label(next.name)}", ${which(window)} })`,
        );
      }
      default:
        return this.change(text, state);
    }
  }
  async send(expression) {
    await this.dispatch(expression);
    return "";
  }
  focus(window) {
    return this.send(`hl.dsp.focus({ ${which(window)} })`);
  }
  async change(command, { window }) {
    if (!window) throw Error("No window is open here.");
    if (command === "close")
      return this.send(`hl.dsp.window.close({ ${which(window)} })`);
    if (command === "minimize") {
      if (window.workspace.name === hidden) return "";
      // Where Omarchy's dock looks for minimized windows.
      if (window.workspace.id > 0)
        await this.dispatch(
          `hl.dsp.window.tag({ tag = "+${tagged}${window.workspace.id}", ${which(window)} })`,
        );
      await this.dispatch(
        `hl.dsp.window.move({ workspace = "${hidden}", follow = false, ${which(window)} })`,
      );
      return "Minimized · Say “restore window” to bring it back";
    }
    // 1 is maximized and 2 is full screen.
    const now = window.fullscreen || 0;
    const wanted = { maximize: 1, fullscreen: 2, "normal size": 0 }[command];
    if (now === wanted) return "";
    const mode = (wanted || now) === 1 ? "maximized" : "fullscreen";
    return this.send(
      `hl.dsp.window.fullscreen({ mode = "${mode}", action = "toggle", ${which(window)} })`,
    );
  }
  async restore({ window, here }) {
    const id = here.activeWorkspace.id;
    if (!Number.isInteger(id)) throw Error("Unknown workspace.");
    for (const tag of window.tags || [])
      if (new RegExp("^" + tagged + "\\d+$").test(tag))
        await this.dispatch(
          `hl.dsp.window.tag({ tag = "-${tag}", ${which(window)} })`,
        );
    await this.dispatch(
      `hl.dsp.window.move({ workspace = "${id}", follow = false, ${which(window)} })`,
    );
    return this.focus(window);
  }
  cycle(step, { window, here, clients }) {
    const list = clients
      .filter(
        (c) =>
          c.workspace.id ===
            (window?.workspace.id ?? here.activeWorkspace.id) &&
          c.pid !== process.pid &&
          c.mapped !== false &&
          !c.hidden,
      )
      .sort((a, b) => a.at[0] - b.at[0] || a.at[1] - b.at[1]);
    if (list.length < 2) throw Error("No other window is open here.");
    const at = list.findIndex((c) => c.address === window?.address);
    return this.focus(list[(at + step + list.length) % list.length]);
  }
  // Omarchy numbers workspaces on each display separately.
  workspace(n, move, { window }) {
    if (move && !window) throw Error("No window is open here.");
    const omarchy = move ? "move_window" : "focus";
    const other = move
      ? `hl.dsp.window.move({ workspace = "${n}", ${which(window)} })`
      : `hl.dsp.focus({ workspace = "${n}" })`;
    return this.send(
      `(o and o.workspaces and o.workspaces.${omarchy} and o.workspaces.${omarchy}(${n})) or ${other}`,
    );
  }
}
const which = ({ address }) => {
  if (!/^0x[0-9a-f]+$/i.test(address)) throw Error("Unknown window.");
  return `window = "address:${address}"`;
};
const label = (name) => {
  if (!/^[\w .:-]+$/.test(name)) throw Error("Unknown display.");
  return name;
};
module.exports = {
  Windows,
  windowCommand,
  validWindow,
  bindFor,
  shortcuts,
  keysFor,
  windowsOf,
  windowHelp: [...plain, "workspace 1-10", "move to workspace 1-10"].join(", "),
};
