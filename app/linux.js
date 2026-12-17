// Linux input is deliberately unprivileged. Never interpolate a prompt into a shell.
const { openPointer, draw } = require("./pointer");
const { compact } = require("./bar-bounds");
const { execFile, execFileSync, spawn } = require("node:child_process");
const { connect } = require("node:net");
const { commandFor, pageCommand } = require("./linux-apps");
const { Windows, keysFor } = require("./windows");

function run(file, args, stdin) {
  return new Promise((resolve, reject) => {
    const child = execFile(
      file,
      args,
      { encoding: "buffer", timeout: 6000, maxBuffer: 48 * 1024 * 1024 },
      (error, out) => {
        if (error)
          return reject(
            Error(
              error.code === "ENOENT"
                ? "Install " + file + " to use this command."
                : file === "hyprctl"
                  ? "Hyprland didn’t answer. Please ask again."
                  : file +
                    " failed. Check your desktop session and permissions.",
            ),
          );
        resolve(out);
      },
    );
    child.stdin.on("error", () => {});
    child.stdin.end(stdin);
  });
}
const symbols = {
  enter: "Return",
  tab: "Tab",
  backspace: "BackSpace",
  space: "space",
  escape: "Escape",
  delete: "Delete",
  home: "Home",
  end: "End",
  left: "Left",
  up: "Up",
  down: "Down",
  right: "Right",
  pageup: "Prior",
  pagedown: "Next",
  "-": "minus",
  "=": "equal",
  ",": "comma",
  ".": "period",
  "/": "slash",
  "[": "bracketleft",
  "]": "bracketright",
};
const modifiers = {
  ctrl: "ctrl",
  primary: "ctrl",
  alt: "alt",
  shift: "shift",
  meta: "super",
};
function chord(value) {
  const parts = value
    .toLowerCase()
    .split("+")
    .map((s) => s.trim());
  const key = parts.pop();
  if (
    parts.length > 4 ||
    parts.some((k) => !Object.hasOwn(modifiers, k)) ||
    (!/^[a-z0-9]$/.test(key) && !Object.hasOwn(symbols, key))
  )
    throw Error("Unsupported shortcut");
  return { mods: parts.map((k) => modifiers[k]), key: symbols[key] || key };
}
const launch = (name) => start(commandFor(name));
function start([bin, ...args]) {
  return new Promise((resolve, reject) => {
    const child = spawn(bin, args, { stdio: "ignore", detached: true });
    child.once("error", () =>
      reject(Error("Could not open " + bin + ". Is it installed?")),
    );
    child.once("spawn", () => {
      child.unref();
      resolve();
    });
  });
}
// Hyprland passes on the talk key itself, so nothing has to start first.
function watchKeys(path, onKey, onTap) {
  let closed = false,
    socket,
    timer;
  const open = () => {
    let rest = "";
    socket = connect(path);
    socket.setEncoding("utf8");
    socket.on("data", (data) => {
      const lines = (rest + data).split("\n");
      rest = lines.pop();
      for (const line of lines) {
        const key = /^custom>>opensky-talk-(down|up|tap)$/.exec(line);
        if (key?.[1] === "tap") onTap?.();
        else if (key) onKey(key[1] === "down");
      }
    });
    socket.on("error", () => {});
    socket.on("close", () => {
      onKey(false);
      if (!closed) timer = setTimeout(open, 2000);
    });
  };
  open();
  return () => {
    closed = true;
    clearTimeout(timer);
    socket.destroy();
  };
}
// Hyprland can be too busy to answer for a moment. That is no reason to end a
// task, so ask again where asking twice does no harm: reading, pointing and
// focusing. Anything else, such as closing a window, is never repeated.
const repeatable = ([first, second = ""]) =>
  first === "-j" ||
  first === "eval" ||
  /^hl\.dsp\.(?:focus\(\{ window|cursor\.move\()/.test(second);
const patient =
  (exec, rest = 200) =>
  async (file, args, ...more) => {
    for (let tries = 1; ; tries++)
      try {
        return await exec(file, args, ...more);
      } catch (error) {
        if (file !== "hyprctl" || tries === 4 || !repeatable(args)) throw error;
        await new Promise((resolve) => setTimeout(resolve, rest * tries));
      }
  };
function linux(env = process.env, execute = run) {
  const exec = patient(execute);
  const hypr = Boolean(env.HYPRLAND_INSTANCE_SIGNATURE);
  function supported() {
    if (!hypr && env.WAYLAND_DISPLAY)
      throw Error("Input requires Hyprland or an X11 session.");
  }
  async function dispatch(expr) {
    const output = await exec("hyprctl", ["dispatch", expr]);
    if (output.toString().trim() !== "ok")
      throw Error("Hyprland rejected the action. Check your Hyprland version.");
  }
  async function monitors() {
    const list = JSON.parse(await exec("hyprctl", ["-j", "monitors"]));
    return list.map((m, index) => {
      const rotated = m.transform % 2 === 1;
      const width = Math.round((rotated ? m.height : m.width) / m.scale);
      const height = Math.round((rotated ? m.width : m.height) / m.scale);
      // The part that desktop panels leave free.
      const [left, top, right, bottom] = m.reserved || [0, 0, 0, 0];
      return {
        id: m.id,
        name: m.name,
        x: m.x,
        y: m.y,
        width,
        height,
        area: {
          x: m.x + left,
          y: m.y + top,
          width: width - left - right,
          height: height - top - bottom,
        },
        focused: !!m.focused,
        index,
        count: list.length,
      };
    });
  }
  const plain = (text) => {
    if (!/^[\w .:-]+$/.test(text)) throw Error("Unsupported window name.");
    return text;
  };
  const target = (address) => {
    if (!/^0x[0-9a-f]+$/i.test(address)) throw Error("Unknown window.");
    return 'window = "address:' + address + '"';
  };
  const read = async (what) => JSON.parse(await exec("hyprctl", ["-j", what]));
  // Hyprland can move the pointer to each window that takes focus, and focus each
  // window the pointer passes over. During a task, the first looks like the
  // person's own hand and the second sends typing to the wrong window. So pause
  // both, and put back what the person had. With follow_mouse 2, only a click
  // changes focus.
  const pointerRules = ({ warps, follow }) => [
    "eval",
    `hl.config({ cursor = { no_warps = ${warps} }, input = { follow_mouse = ${follow} } })`,
  ];
  async function ownRules() {
    const [warps, follow] = await Promise.all(
      ["cursor:no_warps", "input:follow_mouse"].map(async (name) =>
        JSON.parse(await exec("hyprctl", ["-j", "getoption", name])),
      ),
    );
    return {
      warps: Boolean(warps.bool ?? warps.int),
      follow: Number.isInteger(follow.int) ? follow.int : 1,
    };
  }
  // wtype numbers its keys in its own way, so Hyprland reads Super+M from it as
  // Super+Escape and runs that shortcut instead. Have it go by the key's name,
  // for wtype only. A reload of Hyprland's settings drops this.
  async function keys(args) {
    await exec("hyprctl", [
      "eval",
      'hl.device({ name = "hl-virtual-keyboard-wtype", resolve_binds_by_sym = true })',
    ]).catch(() => {});
    await exec("wtype", args);
  }
  const windows = new Windows({ read, dispatch, launch });
  let steady = false,
    own;
  let queue = Promise.resolve();
  return {
    hypr,
    launch,
    monitors,
    typing: () => false,
    steady(on) {
      if (!hypr) return Promise.resolve();
      return (queue = queue
        .then(async () => {
          if (on === steady) return;
          if (on) own = await ownRules();
          await exec(
            "hyprctl",
            pointerRules(
              on
                ? { warps: true, follow: own.follow === 1 ? 2 : own.follow }
                : own,
            ),
          );
          steady = on;
        })
        .catch(() => {}));
    },
    // Quitting can't wait for another process to answer.
    steadyNow() {
      if (!steady) return;
      steady = false;
      try {
        execFileSync("hyprctl", pointerRules(own), { timeout: 1000 });
      } catch {}
    },
    watchTalk(onKey, onTap) {
      return watchKeys(
        `${env.XDG_RUNTIME_DIR}/hypr/${env.HYPRLAND_INSTANCE_SIGNATURE}/.socket2.sock`,
        onKey,
        onTap,
      );
    },
    async layout() {
      const [clients, list, active] = await Promise.all(
        ["clients", "monitors", "activewindow"].map(read),
      );
      return { clients, monitors: list, active };
    },
    arrange(text) {
      return windows.run(text);
    },
    // Run a shortcut the person set up in Hyprland.
    async shortcut(bind) {
      await keys(keysFor(bind));
    },
    // Electron can miss that Hyprland gave the keyboard to another window.
    async hasKeyboard() {
      return (await read("activewindow")).pid === process.pid;
    },
    async activeWindow() {
      return (await read("activewindow")).address || null;
    },
    async focusWindow(address) {
      await dispatch(`hl.dsp.focus({ ${target(address)} })`);
    },
    // Open a page where the person is signed in. False leaves it to the desktop.
    async openPage(url) {
      const browser = await exec("omarchy-default-browser", [])
        .catch(() => exec("xdg-settings", ["get", "default-web-browser"]))
        .catch(() => "");
      const command = pageCommand(url, browser.toString());
      if (!command) return false;
      await start(command);
      return true;
    },
    async front() {
      const { address, title } = await read("activewindow");
      return { address: address || null, title: title || "" };
    },
    // Wait for a new window or page, then until it stops changing. A browser can
    // take seconds to start and first show a blank or loading window.
    async opened(before, wait = 6000, settle = 700) {
      const same = (a, b) => a.address === b.address && a.title === b.title;
      const until = Date.now() + wait;
      let last = before,
        since = Date.now();
      while (Date.now() < until) {
        await new Promise((resolve) => setTimeout(resolve, 60));
        const now = await this.front();
        if (!same(now, last)) {
          last = now;
          since = Date.now();
        } else if (!same(now, before) && Date.now() - since >= settle) break;
      }
      return last;
    },
    // Return the keyboard to the window in use before the bar. "The last
    // window" can be on another display, so look only at this one.
    async release() {
      if (!hypr) return false;
      const [clients, list] = [await read("clients"), await read("monitors")];
      const here = list.find((m) => m.focused) || list[0];
      const spaces = [here?.specialWorkspace?.id, here?.activeWorkspace?.id];
      for (const id of spaces) {
        if (!id) continue;
        const [next] = clients
          .filter(
            (w) =>
              w.workspace.id === id &&
              w.monitor === here.id &&
              w.pid !== process.pid &&
              w.mapped !== false &&
              !w.hidden,
          )
          .sort((a, b) => a.focusHistoryID - b.focusHistoryID);
        if (!next) continue;
        // It may have closed by now. The request can go on without it.
        return this.focusWindow(next.address).then(
          () => true,
          () => false,
        );
      }
      return false;
    },
    async cursor() {
      const { x, y } = JSON.parse(await exec("hyprctl", ["-j", "cursorpos"]));
      if (!Number.isFinite(x) || !Number.isFinite(y))
        throw Error("Cannot read the Hyprland pointer.");
      return { x, y };
    },
    // Without a name, use the display that has focus.
    async monitor(name) {
      const list = await monitors();
      const output = name
        ? list.find((m) => m.name === name)
        : list.find((m) => m.focused) || list[0];
      if (!output)
        throw Error(
          name ? "Display changed. Ask again." : "No active display found.",
        );
      return output;
    },
    // Opensky's own windows, by title. Positions use Hyprland's coordinates.
    async window(title) {
      const list = JSON.parse(await exec("hyprctl", ["-j", "clients"]));
      const win = list.find(
        (w) => w.pid === process.pid && w.title === title && w.mapped !== false,
      );
      return win
        ? {
            address: win.address,
            x: win.at[0],
            y: win.at[1],
            width: win.size[0],
            height: win.size[1],
            monitor: win.monitor,
          }
        : null;
    },
    async moveWindow(address, { x, y }) {
      if (!Number.isSafeInteger(x) || !Number.isSafeInteger(y))
        throw Error("Invalid window position.");
      await dispatch(
        `hl.dsp.window.move({ x = ${x}, y = ${y}, ${target(address)} })`,
      );
    },
    async sendWindow(address, monitor) {
      await dispatch(
        `hl.dsp.window.move({ monitor = "${plain(monitor)}", ${target(address)} })`,
      );
    },
    // Where a window opens, as a share of the display it opens on, and whether
    // that gives it the keyboard. Passing the pointer over it never does.
    async placeWindow(title, place, focus = false, scale = 1) {
      const { x, y } = place || { x: 0, y: 0 };
      if (![x, y].every((n) => Number.isFinite(n) && n >= -0.25 && n <= 1))
        throw Error("Invalid window position.");
      const left = `max(0,min(monitor_w-window_w,monitor_w*${x}-min(window_w*0.5,window_w-${Math.round((compact.width / 2) * scale)})))`;
      const top = `max(0,min(monitor_h-window_h,monitor_h*${y}))`;
      const move = place ? `, move = { "${left}", "${top}" }` : "";
      const rule = `hl.window_rule({ name = "opensky-place", match = { title = "^${plain(title)}$" }, no_initial_focus = ${!focus}, no_follow_mouse = true${move} })`;
      const output = await exec("hyprctl", ["eval", rule]);
      if (output.toString().trim() !== "ok")
        throw Error("Hyprland rejected the window position.");
    },
    async screenshot(output) {
      return exec("grim", ["-o", output, "-t", "png", "-l", "1", "-"]);
    },
    async move({ x, y }) {
      supported();
      if (!Number.isSafeInteger(x) || !Number.isSafeInteger(y))
        throw Error("Invalid pointer coordinates.");
      if (hypr)
        return dispatch("hl.dsp.cursor.move({ x = " + x + ", y = " + y + " })");
      await exec("xdotool", ["mousemove", String(x), String(y)]);
    },
    async click(_, button, count) {
      supported();
      if (hypr) {
        for (let i = 0; i < count; i++)
          await exec("wlrctl", ["pointer", "click", button]);
      } else
        await exec("xdotool", [
          "click",
          "--repeat",
          String(count),
          button === "right" ? "3" : "1",
        ]);
    },
    // Drag along each line with the left button held.
    async draw(output, lines, check) {
      const pointer = await openPointer(output.name, env);
      try {
        await draw(pointer, lines, check);
      } finally {
        pointer.close();
      }
    },
    async scroll(dy) {
      supported();
      if (!dy) return;
      const steps = Math.sign(dy) * Math.max(1, Math.round(Math.abs(dy) / 100));
      if (hypr) await exec("wlrctl", ["pointer", "scroll", String(steps), "0"]);
      else
        await exec("xdotool", [
          "click",
          "--repeat",
          String(Math.abs(steps)),
          "--delay",
          "12",
          dy > 0 ? "5" : "4",
        ]);
    },
    async press(value) {
      supported();
      const { mods, key } = chord(value);
      if (hypr) {
        const wtypeMods = mods.map((m) => (m === "super" ? "logo" : m));
        await keys([
          ...wtypeMods.flatMap((m) => ["-M", m]),
          "-k",
          key,
          ...wtypeMods.reverse().flatMap((m) => ["-m", m]),
        ]);
      } else
        await exec("xdotool", [
          "key",
          "--clearmodifiers",
          [...mods, key].join("+"),
        ]);
    },
    async type(text) {
      supported();
      if (hypr) await exec("wtype", ["-"], text);
      else await exec("xdotool", ["type", "--delay", "0", "--file", "-"], text);
    },
  };
}
module.exports = { linux, chord, watchKeys, patient };
