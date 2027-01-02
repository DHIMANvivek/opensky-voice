const test = require("node:test");
const assert = require("node:assert/strict");
const childProcess = require("node:child_process");
const { EventEmitter } = require("node:events");
const { PassThrough } = require("node:stream");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { windowsProgram } = require("../app/commands");

test("Chrome is found where its installer puts it", () => {
  const env = {
    ProgramFiles: "C:\\Program Files",
    "ProgramFiles(x86)": "C:\\Program Files (x86)",
    LOCALAPPDATA: "C:\\Users\\sam\\AppData\\Local",
  };
  const end = "\\Google\\Chrome\\Application\\chrome.exe";
  for (const root of Object.values(env))
    assert.equal(
      windowsProgram("chrome.exe", env, (file) => file === root + end),
      root + end,
    );
  // Somewhere else, or missing. Windows then looks for it or reports an error.
  assert.equal(
    windowsProgram("chrome.exe", env, () => false),
    "chrome.exe",
  );
  assert.equal(
    windowsProgram("chrome.exe", {}, () => true),
    "chrome.exe",
  );
  assert.equal(
    windowsProgram("notepad.exe", env, () => true),
    "notepad.exe",
  );
});

test("Claude Code from npm is started without a shell on Windows", (t) => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), "opensky-npm-"));
  const bin = path.join(
    ...[home, "npm", "node_modules", "@anthropic-ai", "claude-code", "bin"],
  );
  fs.mkdirSync(bin, { recursive: true });
  fs.writeFileSync(path.join(bin, "claude.exe"), "");
  // npm's own launcher. Node refuses to start it without a shell.
  fs.writeFileSync(path.join(home, "npm", "claude.cmd"), "");
  const platform = Object.getOwnPropertyDescriptor(process, "platform");
  const saved = { PATH: process.env.PATH, APPDATA: process.env.APPDATA };
  const { spawn } = childProcess;
  const { homedir } = os;
  let started;
  childProcess.spawn = (program, args, options) => {
    started = { program, options };
    const child = new EventEmitter();
    child.stdin = new PassThrough();
    child.stdout = new PassThrough();
    child.kill = () => {};
    return child;
  };
  os.homedir = () => home;
  Object.defineProperty(process, "platform", { value: "win32" });
  process.env.PATH = "";
  process.env.APPDATA = home;
  t.after(() => {
    childProcess.spawn = spawn;
    os.homedir = homedir;
    Object.defineProperty(process, "platform", platform);
    for (const [name, value] of Object.entries(saved))
      if (value === undefined) delete process.env[name];
      else process.env[name] = value;
    fs.rmSync(home, { recursive: true, force: true });
  });
  const { Session } = require("../app/claude");
  new Session({}).close();
  assert.equal(started.program, path.join(bin, "claude.exe"));
  assert.equal(started.options.shell, undefined);
});
