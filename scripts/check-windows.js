// Run on Windows: node scripts/check-windows.js [path\to\Aviator.exe]
// Presses the talk key and checks that hold to talk notices, then, given a built
// app, that it starts, keeps running and opens its bar from a tap on that key.
// It presses right Ctrl, F24 and Ctrl + Space for real, so leave the keyboard
// alone meanwhile.
const assert = require("node:assert/strict");
const { spawn } = require("node:child_process");
const { mkdtempSync, readdirSync, rmSync, writeFileSync } = require("node:fs");
const { tmpdir } = require("node:os");
const { join } = require("node:path");
const { setTimeout: wait } = require("node:timers/promises");

if (process.platform !== "win32") {
  console.error("Run this on Windows.");
  process.exit(1);
}
const { user32, watchTalk } = require("../app/win-keys");
const lib = require("koffi").load("user32.dll");
const sendInput = lib.func("uint32_t SendInput(uint32_t, const void *, int)");
const findWindow = lib.func(
  "void *FindWindowExW(void *, void *, str16, str16)",
);
const owner = lib.func(
  "uint32_t GetWindowThreadProcessId(void *, _Out_ uint32_t *)",
);
const visible = lib.func("int IsWindowVisible(void *)");
const foreground = lib.func("void *GetForegroundWindow()");

const rightControl = 0xa3,
  leftControl = 0xa2,
  space = 0x20,
  // No keyboard shortcut uses it, so nothing else reacts.
  f24 = 0x87;
function key(code, down) {
  const event = Buffer.alloc(40);
  event.writeUInt32LE(1);
  event.writeUInt16LE(code, 8);
  // Right Ctrl differs from the left one by this "extended" flag.
  event.writeUInt32LE((code === rightControl ? 1 : 0) | (down ? 0 : 2), 12);
  assert.equal(sendInput(1, event, 40), 1, "Windows blocked a key press.");
}
async function press(...codes) {
  for (const code of codes) {
    key(code, true);
    await wait(60);
  }
  for (const code of codes.reverse()) {
    key(code, false);
    await wait(60);
  }
}
async function until(test, ms) {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    if (test()) return true;
    await wait(50);
  }
  return false;
}

async function keyboard() {
  assert.equal(typeof user32().state(rightControl), "number");
  const warnings = [];
  const { warn } = console;
  console.warn = (...args) => warnings.push(args.join(" "));
  const calls = [];
  const stop = watchTalk({
    onKey: (down) => calls.push(down ? "down" : "up"),
    onTap: () => calls.push("tap"),
    onCancel: () => calls.push("cancel"),
  });
  try {
    await wait(100);
    await press(rightControl);
    await wait(100);
    assert.deepEqual(calls.splice(0), ["down", "up", "tap"]);
    await press(rightControl, f24);
    await wait(100);
    assert.deepEqual(calls.splice(0), ["down", "cancel"]);
    await press(leftControl);
    await wait(100);
    assert.deepEqual(calls.splice(0), []);
  } finally {
    stop();
    console.warn = warn;
  }
  assert.deepEqual(warnings, []);
  console.log("Talk key: ok");
}

async function windows() {
  const { activeWindow } = require("../app/native");
  const window = await activeWindow();
  assert.match(window, /^\d*$/);
  assert.equal(await activeWindow(), window, "The same window changed.");
  console.log("Window in front: ok" + (window ? "" : " (none)"));
}

// The bar's window, by its title and the process that owns it.
function barOf(pid) {
  for (let w = null; (w = findWindow(null, w, null, "Aviator"));) {
    const id = [0];
    owner(w, id);
    if (id[0] === pid) return w;
  }
  return null;
}

async function launch(app) {
  // A profile of its own. With yours, the app could start listening by itself.
  const profile = mkdtempSync(join(tmpdir(), "opensky-launch-"));
  writeFileSync(
    join(profile, "preferences.json"),
    JSON.stringify({ onboarded: true, provider: "ollama", autoListen: false }),
  );
  const child = spawn(app, ["--user-data-dir=" + profile], {
    env: { ...process.env, ELECTRON_ENABLE_LOGGING: "1" },
  });
  let output = "",
    code = null;
  child.stdout.on("data", (d) => (output += d));
  child.stderr.on("data", (d) => (output += d));
  const exited = new Promise((resolve) =>
    child.once("exit", (c) => resolve((code = c ?? "signal"))),
  );
  try {
    let bar = null;
    await until(
      () => code !== null || ((bar = barOf(child.pid)) && visible(bar)),
      30000,
    );
    assert.equal(code, null, `The app quit after starting (code ${code}).`);
    assert(bar && visible(bar), "The bar did not appear.");
    await wait(3000);
    // The shortcut focuses the bar first, then hides it.
    for (let i = 0; i < 3 && visible(bar); i++) {
      await press(leftControl, space);
      await until(() => !visible(bar), 1000);
    }
    assert(!visible(bar), "Ctrl + Space did not hide the bar.");
    await press(rightControl);
    assert(
      await until(() => visible(bar), 3000),
      "A tap on right Ctrl did not open the bar.",
    );
    assert(
      await until(() => foreground() === bar, 2000),
      "The bar opened without the keyboard.",
    );
    await wait(5000);
    assert.equal(code, null, `The app quit while in use (code ${code}).`);
  } catch (e) {
    console.error(output);
    throw e;
  } finally {
    child.kill();
    await exited;
  }
  // Windows ends the app at once, and some of its files may not be saved yet.
  const isolated = readdirSync(profile).length > 1;
  // Windows can hold on to the files for a moment after the app has closed.
  rmSync(profile, {
    recursive: true,
    force: true,
    maxRetries: 10,
    retryDelay: 300,
  });
  assert(isolated, "The app did not use the temporary profile.");
  for (const problem of [
    /Hold to talk (?:is unavailable|stopped)/,
    /Uncaught|Unhandled|A JavaScript error occurred/,
  ])
    if (problem.test(output)) {
      console.error(output);
      throw Error("The app reported a problem: " + problem);
    }
  console.log("App launch: ok");
}

(async () => {
  await keyboard();
  await windows();
  if (process.argv[2]) await launch(process.argv[2]);
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
