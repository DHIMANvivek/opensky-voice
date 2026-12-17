const { test } = require("node:test");
const assert = require("node:assert/strict");
const { linux, chord } = require("../app/linux");
// Without this, Hyprland mistakes one simulated shortcut for another.
const byName = [
  "hyprctl",
  [
    "eval",
    'hl.device({ name = "hl-virtual-keyboard-wtype", resolve_binds_by_sym = true })',
  ],
];
const hypr = {
  HYPRLAND_INSTANCE_SIGNATURE: "test",
  WAYLAND_DISPLAY: "wayland-1",
};
test("map a rotated, fractional-scale Hyprland monitor to logical coordinates", async () => {
  const output = {
    name: "DP-2",
    x: 12,
    y: 34,
    width: 2400,
    height: 1800,
    scale: 1.5,
    transform: 1,
    id: 0,
    reserved: [0, 0, 28, 10],
  };
  const driver = linux(hypr, async () => JSON.stringify([output]));
  assert.deepEqual(await driver.monitor(), {
    id: 0,
    name: "DP-2",
    x: 12,
    y: 34,
    width: 1200,
    height: 1600,
    area: { x: 12, y: 34, width: 1172, height: 1590 },
    focused: false,
    index: 0,
    count: 1,
  });
});
test("with several Hyprland displays, use the focused one or the one named", async () => {
  const output = { y: 0, width: 1920, height: 1080, scale: 1.25, transform: 0 };
  const list = [
    { ...output, id: 1, name: "eDP-1", x: 1920, focused: false },
    { ...output, id: 0, name: "HDMI-A-1", x: 3456, focused: true },
  ];
  const driver = linux(hypr, async () => JSON.stringify(list));
  const focused = await driver.monitor();
  assert.deepEqual(focused, {
    id: 0,
    name: "HDMI-A-1",
    x: 3456,
    y: 0,
    width: 1536,
    height: 864,
    area: { x: 3456, y: 0, width: 1536, height: 864 },
    focused: true,
    index: 1,
    count: 2,
  });
  // A display keeps its identity after focus moves elsewhere.
  assert.equal((await driver.monitor("eDP-1")).x, 1920);
  list.pop();
  await assert.rejects(driver.monitor("HDMI-A-1"), /Display changed/);
  assert.equal((await driver.monitor()).name, "eDP-1");
  list.pop();
  await assert.rejects(driver.monitor(), /No active display/);
});
test("Hyprland dispatch accepts integer coordinates only and keeps text on stdin", async () => {
  const calls = [];
  const driver = linux(hypr, async (...args) => {
    calls.push(args);
    return "ok";
  });
  await driver.move({ x: -42, y: 55 });
  await driver.type("--help $(id)");
  await driver.press("primary+shift+v");
  await driver.click({}, "left", 2);
  await driver.scroll(-600);
  await assert.rejects(driver.move({ x: "0);", y: 20 }));
  assert.deepEqual(calls, [
    ["hyprctl", ["dispatch", "hl.dsp.cursor.move({ x = -42, y = 55 })"]],
    ["wtype", ["-"], "--help $(id)"],
    byName,
    [
      "wtype",
      ["-M", "ctrl", "-M", "shift", "-k", "v", "-m", "shift", "-m", "ctrl"],
    ],
    ["wlrctl", ["pointer", "click", "left"]],
    ["wlrctl", ["pointer", "click", "left"]],
    ["wlrctl", ["pointer", "scroll", "-6", "0"]],
  ]);
});
test("X11 uses xdotool, other Wayland compositors never fall through to X11 input", async () => {
  const calls = [];
  const exec = async (...args) => calls.push(args);
  const driver = linux({}, exec);
  await driver.press("alt+tab");
  await driver.type("hello");
  await assert.rejects(
    linux({ WAYLAND_DISPLAY: "wayland-0" }, exec).type("no"),
    /Hyprland/,
  );
  assert.deepEqual(calls, [
    ["xdotool", ["key", "--clearmodifiers", "alt+Tab"]],
    ["xdotool", ["type", "--delay", "0", "--file", "-"], "hello"],
  ]);
  for (const name of ["ctrl+--help", "__proto__", "a+b", "alt+"])
    assert.throws(() => chord(name));
});
test("meta maps to logo for wtype on Hyprland and stays super for xdotool on X11", async () => {
  const hyprCalls = [];
  const hyprDriver = linux(hypr, async (...args) => {
    hyprCalls.push(args);
    return "ok";
  });
  await hyprDriver.press("meta+shift+enter");
  assert.deepEqual(hyprCalls, [
    byName,
    [
      "wtype",
      [
        "-M",
        "logo",
        "-M",
        "shift",
        "-k",
        "Return",
        "-m",
        "shift",
        "-m",
        "logo",
      ],
    ],
  ]);

  const x11Calls = [];
  const x11Driver = linux({}, async (...args) => x11Calls.push(args));
  await x11Driver.press("meta+d");
  assert.deepEqual(x11Calls, [
    ["xdotool", ["key", "--clearmodifiers", "super+d"]],
  ]);
});
test("Hyprland moves only Opensky's own window, with checked values", async () => {
  const calls = [];
  const win = {
    address: "0x55aa",
    pid: process.pid,
    title: "Opensky",
    at: [100, 40],
    size: [576, 99],
    monitor: 1,
  };
  const driver = linux(hypr, async (file, args) => {
    calls.push(args);
    if (args[1] === "clients")
      return JSON.stringify([{ ...win, pid: 1, address: "0x1" }, win]);
    return "ok\n";
  });
  assert.deepEqual(await driver.window("Opensky"), {
    address: "0x55aa",
    x: 100,
    y: 40,
    width: 576,
    height: 99,
    monitor: 1,
  });
  assert.equal(await driver.window("Other"), null);
  calls.length = 0;
  await driver.moveWindow("0x55aa", { x: -5, y: 10 });
  await driver.sendWindow("0x55aa", "HDMI-A-1");
  await driver.placeWindow("Opensky", { x: 0.25, y: 0.9 });
  assert.deepEqual(calls, [
    [
      "dispatch",
      'hl.dsp.window.move({ x = -5, y = 10, window = "address:0x55aa" })',
    ],
    [
      "dispatch",
      'hl.dsp.window.move({ monitor = "HDMI-A-1", window = "address:0x55aa" })',
    ],
    [
      "eval",
      'hl.window_rule({ name = "opensky-place", match = { title = "^Opensky$" }, no_initial_focus = true, no_follow_mouse = true, move = { "max(0,min(monitor_w-window_w,monitor_w*0.25-min(window_w*0.5,window_w-180)))", "max(0,min(monitor_h-window_h,monitor_h*0.9))" } })',
    ],
  ]);
  calls.length = 0;
  await assert.rejects(driver.moveWindow('0x1" })', { x: 1, y: 1 }));
  await assert.rejects(driver.moveWindow("0x1", { x: 1.5, y: 1 }));
  await assert.rejects(driver.sendWindow("0x1", 'a" }) os.exit('));
  await assert.rejects(driver.placeWindow("Opensky", { x: "1)", y: 0 }));
  assert.deepEqual(calls, []);
});

test("the keyboard goes back to the last window on this display's workspace", async () => {
  const focused = [];
  const win = { pid: 1, mapped: true, hidden: false, monitor: 1 };
  const clients = [
    { ...win, address: "0x1", workspace: { id: 2 }, focusHistoryID: 3 },
    { ...win, address: "0x2", workspace: { id: 2 }, focusHistoryID: 2 },
    { ...win, address: "0x3", workspace: { id: 9 }, focusHistoryID: 1 },
    { ...win, address: "0x4", workspace: { id: 5 }, focusHistoryID: 1 },
    {
      ...win,
      address: "0x5",
      pid: process.pid,
      workspace: { id: 2 },
      focusHistoryID: 0,
    },
  ];
  const here = { id: 1, focused: true, activeWorkspace: { id: 2 } };
  const monitors = [{ id: 0, activeWorkspace: { id: 5 } }, here];
  const driver = linux(hypr, async (_, args) => {
    if (args[1] === "clients") return JSON.stringify(clients);
    if (args[1] === "monitors") return JSON.stringify(monitors);
    focused.push(args[1]);
    return "ok";
  });
  assert.equal(await driver.release(), true);
  here.specialWorkspace = { id: 9 };
  assert.equal(await driver.release(), true);
  assert.deepEqual(focused, [
    'hl.dsp.focus({ window = "address:0x2" })',
    'hl.dsp.focus({ window = "address:0x3" })',
  ]);
  Object.assign(here, { activeWorkspace: { id: 7 }, specialWorkspace: null });
  assert.equal(await driver.release(), false, "nothing open here");
  assert.equal(focused.length, 2);
});
test("pointer focus and jumps are paused once during a task and always put back", async () => {
  const run = async (no_warps, follow_mouse) => {
    const calls = [];
    const driver = linux(hypr, async (_, args) => {
      if (args[1] === "getoption")
        return JSON.stringify(
          args[2] === "cursor:no_warps"
            ? { bool: no_warps }
            : { int: follow_mouse },
        );
      const [, warps, follow] = /no_warps = (\w+) .*follow_mouse = (\d)/.exec(
        args[1],
      );
      calls.push(warps + " " + follow);
      return "ok";
    });
    driver.steady(true);
    driver.steady(true);
    driver.steady(false);
    await driver.steady(false);
    return calls;
  };
  assert.deepEqual(await run(false, 1), ["true 2", "false 1"]);
  assert.deepEqual(await run(true, 0), ["true 0", "true 0"]);
});

test("a busy Hyprland is asked again, but an action is never repeated", async () => {
  const { patient } = require("../app/linux");
  let calls = 0;
  const exec = patient(async () => {
    if (++calls < 3) throw Error("busy");
    return "ok";
  }, 1);
  assert.equal(await exec("hyprctl", ["-j", "clients"]), "ok");
  assert.equal(calls, 3);
  for (const [file, args] of [
    ["hyprctl", ["dispatch", "hl.dsp.window.close({})"]],
    ["hyprctl", ["dispatch", "hl.dsp.focus({ workspace = 2 })"]],
    ["wlrctl", ["pointer", "click", "left"]],
  ]) {
    calls = 0;
    await assert.rejects(exec(file, args), /busy/);
    assert.equal(calls, 1);
  }
});
