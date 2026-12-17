const test = require("node:test");
const assert = require("node:assert/strict");
const {
  Windows,
  windowCommand,
  validWindow,
  bindFor,
  keysFor,
} = require("../app/windows");

const chrome = {
  name: "Google Chrome",
  id: "google-chrome.desktop",
  command: "google-chrome-stable",
};
const whatsapp = { name: "WhatsApp", id: "WhatsApp.desktop", command: "web" };
const find = (name) =>
  ({
    chrome,
    "Google Chrome": chrome,
    "google chrome": chrome,
    WhatsApp: whatsapp,
    whatsapp,
  })[name];

test("window commands are understood in everyday words", () => {
  for (const [text, command] of Object.entries({
    "minimise window": "minimize",
    "minimize the window": "minimize",
    minimize: "minimize",
    "minimize windows": "minimize",
    "hide this window": "minimize",
    "minimise chrome": "minimize Google Chrome",
    "maximize this": "maximize",
    "make it full screen": "fullscreen",
    "exit full screen": "normal size",
    "close the window": "close",
    "close chrome": "close Google Chrome",
    "switch window": "next window",
    "show desktop": "empty workspace",
    "go to workspace two": "workspace 2",
    "move this window to workspace 10": "move to workspace 10",
    "move window to the other screen": "move to other display",
    "switch to google chrome": "show Google Chrome",
    "restore window": "restore",
  }))
    assert.equal(windowCommand(text, find), command, text);
  for (const text of [
    "hide",
    "close",
    "close the door",
    "go to workspace 11",
    "minimize the risk",
    "close the window and open chrome",
    "go to the next page",
    "show me the invoice",
  ])
    assert.equal(windowCommand(text, find), undefined, text);
});

test("only listed window commands and installed apps are accepted", () => {
  for (const text of ["minimize", "workspace 3", "show Google Chrome"])
    assert.ok(validWindow(text, find), text);
  for (const text of [
    "",
    null,
    "explode",
    "workspace 11",
    "workspace 1; exec",
    "close Nothing",
    'show "',
  ])
    assert.ok(!validWindow(text, find), String(text));
});

const display = (id, name, workspace, focused = false) => ({
  id,
  name,
  focused,
  activeWorkspace: { id: workspace },
});
const client = (n, workspace, more = {}) => ({
  address: "0x" + n,
  class: "app" + n,
  pid: 100 + n,
  monitor: workspace > 10 ? 1 : 0,
  workspace:
    workspace < 0
      ? { id: workspace, name: "special:minimized" }
      : { id: workspace, name: String(workspace) },
  mapped: true,
  focusHistoryID: n,
  at: [n * 100, 0],
  fullscreen: 0,
  tags: [],
  ...more,
});
function desktop(clients) {
  const sent = [];
  const opened = [];
  const windows = new Windows({
    read: async (what) =>
      what === "clients"
        ? clients
        : [display(0, "eDP-1", 2, true), display(1, "HDMI-A-1", 11)],
    dispatch: async (expression) => void sent.push(expression),
    launch: async (name) => void opened.push(name),
    find,
  });
  return { sent, opened, run: (text) => windows.run(text) };
}

test("minimizing uses the window in use on this display, never the bar", async () => {
  const { run, sent } = desktop([
    client(0, 2, { pid: process.pid }),
    client(1, 11),
    client(2, 2),
    client(3, 2),
  ]);
  assert.match(await run("minimize"), /restore window/);
  assert.deepEqual(sent, [
    'hl.dsp.window.tag({ tag = "+omarchy-minimized-from-2", window = "address:0x2" })',
    'hl.dsp.window.move({ workspace = "special:minimized", follow = false, window = "address:0x2" })',
  ]);
});

test("a minimized window comes back to the workspace in use", async () => {
  const { run, sent } = desktop([
    client(1, 2),
    client(4, -99, { tags: ["omarchy-minimized-from-7", "mine"] }),
    client(5, -99),
  ]);
  await run("restore");
  assert.deepEqual(sent, [
    'hl.dsp.window.tag({ tag = "-omarchy-minimized-from-7", window = "address:0x4" })',
    'hl.dsp.window.move({ workspace = "2", follow = false, window = "address:0x4" })',
    'hl.dsp.focus({ window = "address:0x4" })',
  ]);
  await assert.rejects(desktop([client(1, 2)]).run("restore"), /No minimized/);
});

test("commands can name an open app", async () => {
  const open = [
    client(1, 2),
    client(6, 11, { class: "google-chrome" }),
    client(7, 11, { class: "chrome-web.whatsapp.com__-Default" }),
  ];
  let { run, sent, opened } = desktop(open);
  await run("close Google Chrome");
  await run("show WhatsApp");
  assert.deepEqual(sent, [
    'hl.dsp.window.close({ window = "address:0x6" })',
    'hl.dsp.focus({ window = "address:0x7" })',
  ]);
  ({ run, sent, opened } = desktop([client(1, 2)]));
  await run("show WhatsApp");
  assert.deepEqual([sent, opened], [[], ["WhatsApp"]]);
  await assert.rejects(run("close WhatsApp"), /isn't open/);
});

test("full screen and maximize set a size instead of toggling it", async () => {
  const change = async (fullscreen, text) => {
    const { run, sent } = desktop([client(1, 2, { fullscreen })]);
    await run(text);
    return sent.map((s) => /mode = "(\w+)"/.exec(s)[1]);
  };
  assert.deepEqual(await change(0, "fullscreen"), ["fullscreen"]);
  assert.deepEqual(await change(2, "fullscreen"), []);
  assert.deepEqual(await change(2, "normal size"), ["fullscreen"]);
  assert.deepEqual(await change(1, "normal size"), ["maximized"]);
  assert.deepEqual(await change(0, "normal size"), []);
});

test("an empty workspace has no window to change", async () => {
  const { run, sent } = desktop([client(1, 11)]);
  for (const text of ["minimize", "close", "maximize", "move to workspace 3"])
    await assert.rejects(run(text), /No window is open here/);
  assert.deepEqual(sent, []);
});

test("the person's own shortcuts run by name", () => {
  const bind = (description, key, modmask = 0) => ({
    description,
    key,
    modmask,
    submap: "",
  });
  const binds = [
    bind("Volume up", "XF86AudioRaiseVolume"),
    bind("Lock system", "L", 68),
    bind("Bluetooth", "B", 68),
    bind("Switch to workspace 1", "", 64),
    bind("Theme menu", "SPACE", 69),
    bind("Move window", "mouse:272", 64),
  ];
  const name = (text) => bindFor(text, binds)?.description;
  assert.equal(name("turn the volume up"), "Volume up");
  assert.equal(name("lock my screen"), "Lock system");
  assert.equal(name("open bluetooth"), "Bluetooth");
  assert.equal(name("theme menu"), "Theme menu");
  for (const text of [
    "bluetooth",
    "switch to workspace 1",
    "move window",
    "volume up and down",
  ])
    assert.equal(name(text), undefined, text);
  assert.deepEqual(
    keysFor(binds[1]),
    "-M ctrl -M logo -k l -m logo -m ctrl".split(" "),
  );
});
