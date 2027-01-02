// Run on a Mac: node scripts/check-mac.js [path/to/Aviator.app]
// Checks that macOS answers the keyboard questions hold to talk asks and says
// which window is in front, then, given a built app, that it keeps running.
const assert = require("node:assert/strict");
const { spawn } = require("node:child_process");
const { mkdtempSync, rmSync, existsSync } = require("node:fs");
const { tmpdir } = require("node:os");
const { join } = require("node:path");
const { setTimeout: wait } = require("node:timers/promises");
const { quartz, watchTalk } = require("../app/mac-keys");

if (process.platform !== "darwin") {
  console.error("Run this on a Mac.");
  process.exit(1);
}

async function keyboard() {
  const api = quartz();
  const flags = api.flags();
  assert.equal(typeof flags, "number");
  assert(Number.isInteger(flags) && flags >= 0, "Unexpected flags " + flags);
  assert.equal(typeof api.key(61), "boolean");
  const since = api.since(10);
  assert(Number.isFinite(since) && since >= 0, "Unexpected time " + since);
  const warnings = [];
  const warn = console.warn;
  console.warn = (...args) => warnings.push(args.join(" "));
  const stop = watchTalk({ onKey() {}, onTap() {}, onCancel() {} }, { api });
  await wait(300);
  stop();
  console.warn = warn;
  assert.deepEqual(warnings, []);
  console.log("Keyboard state: ok");
}

async function launch(app) {
  const name = app
    .replace(/\/$/, "")
    .split("/")
    .pop()
    .replace(/\.app$/, "");
  // A profile of its own. With yours, the app could start listening by itself.
  const profile = mkdtempSync(join(tmpdir(), "opensky-launch-"));
  const child = spawn(
    join(app, "Contents", "MacOS", name),
    ["--user-data-dir=" + profile],
    { env: { ...process.env, ELECTRON_ENABLE_LOGGING: "1" } },
  );
  let output = "";
  child.stdout.on("data", (d) => (output += d));
  child.stderr.on("data", (d) => (output += d));
  const exited = new Promise((resolve) => child.once("exit", resolve));
  const early = await Promise.race([exited, wait(15000, "running")]);
  child.kill();
  await exited;
  const isolated = existsSync(join(profile, "Local State"));
  rmSync(profile, { recursive: true, force: true });
  assert(isolated, "The app did not use the temporary profile.");
  if (early !== "running") {
    console.error(output);
    throw Error(`The app quit after starting (code ${early}).`);
  }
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

async function windows() {
  const window = await require("../app/native").activeWindow();
  assert.match(window, /^\d*$/);
  console.log("Window in front: ok" + (window ? "" : " (none)"));
}

(async () => {
  await keyboard();
  await windows();
  if (process.argv[2]) await launch(process.argv[2]);
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
