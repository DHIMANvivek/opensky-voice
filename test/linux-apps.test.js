const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { installed, findApp, commandFor } = require("../app/linux-apps");

function desktop(t, folders) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "opensky-apps-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  for (const [folder, files] of Object.entries(folders)) {
    const dir = path.join(root, folder, "applications");
    fs.mkdirSync(dir, { recursive: true });
    for (const [file, lines] of Object.entries(files))
      fs.writeFileSync(
        path.join(dir, file),
        "[Desktop Entry]\nType=Application\n" + lines.join("\n"),
      );
  }
  return installed({
    XDG_DATA_HOME: path.join(root, "home"),
    XDG_DATA_DIRS: path.join(root, "shared") + ":relative:/no/such/folder",
    XDG_CURRENT_DESKTOP: "Hyprland",
  });
}

// Folders in XDG_DATA_DIRS are separated by colons, as in C:\ on Windows.
const skip = process.platform === "win32";
test("apps are listed the way the launcher shows them", { skip }, (t) => {
  const apps = desktop(t, {
    home: {
      "notes.desktop": ["Name=My Notes", "Exec=notes"],
      "gone.desktop": ["Name=Gone", "Exec=gone", "Hidden=true"],
    },
    shared: {
      "notes.desktop": ["Name=Notes", "Exec=notes"],
      "gone.desktop": ["Name=Gone", "Exec=gone"],
      "tweaks.desktop": [
        "Name=Tweaks",
        "Name[ko]=트윅",
        "GenericName=Tools",
        "Exec=/usr/bin/tweaks %U",
        "[Desktop Action new]",
        "Name=New Window",
        "Exec=tweaks --new",
      ],
      "helper.desktop": ["Name=Helper", "Exec=helper", "NoDisplay=true"],
      "gnome.desktop": ["Name=Gnome Only", "Exec=g", "OnlyShowIn=GNOME;"],
      "nothere.desktop": ["Name=Not Here", "Exec=n", "NotShowIn=Hyprland;"],
      "--flag.desktop": ["Name=Flag", "Exec=flag"],
      "readme.txt": ["Name=Readme", "Exec=readme"],
    },
  });
  assert.deepEqual(
    [...apps],
    [
      ["My Notes", { id: "notes.desktop", command: "notes", kind: "" }],
      ["Tweaks", { id: "tweaks.desktop", command: "tweaks", kind: "Tools" }],
    ],
  );
});

const entry = (id, command = "", kind = "") => ({ id, command, kind });
const launcher = () =>
  new Map([
    ["Tweaks", entry("tweaks.desktop", "tweaks")],
    ["Visual Studio Code", entry("vscode.desktop", "code", "Text Editor")],
    ["T3 Code", entry("t3.desktop", "T3-Code.AppImage")],
    ["Google Chrome", entry("chrome.desktop", "google-chrome", "Web Browser")],
    ["Firefox", entry("firefox.desktop", "firefox", "Web Browser")],
    ["Google Maps", entry("maps.desktop", "webapp")],
    ["OBS Studio", entry("obs.desktop", "obs")],
    ["Omacalc", entry("omacalc.desktop", "omacalc", "Calculator")],
    ["btop++", entry("btop.desktop", "btop")],
    ["Note", entry("note.desktop")],
    ["Notes", entry("notes.desktop")],
    ["X", entry("x.desktop")],
  ]);

test("apps open by the names people use for them", () => {
  const apps = launcher();
  assert.deepEqual(findApp("tweak", apps), {
    name: "Tweaks",
    id: "tweaks.desktop",
  });
  for (const [name, id] of Object.entries({
    TWEAKS: "tweaks",
    "visual studio code": "vscode",
    "VS Code": "vscode",
    vscode: "vscode",
    "V.S. Code": "vscode",
    code: "vscode",
    "t3 code": "t3",
    chrome: "chrome",
    maps: "maps",
    obs: "obs",
    btop: "btop",
    calculator: "omacalc",
    x: "x",
    Notes: "notes",
  }))
    assert.equal(findApp(name, apps)?.id, id + ".desktop", name);
});

test("a name that fits two apps, or none, opens nothing", () => {
  const apps = launcher();
  apps.set("Visual Studio", entry("vs.desktop", "vs"));
  for (const name of [
    "note s", // Note and Notes
    "web browser", // Chrome and Firefox
    "google",
    "visual",
    "studio",
    "vs codes please",
    "gc",
    "",
    "/",
    "../x.desktop",
    "__proto__",
    "constructor",
    null,
  ])
    assert.equal(findApp(name, apps), undefined, String(name));
});

test("built-in names use an app that is installed", () => {
  const has = (...bins) => [
    (bin) => bins.includes(bin),
    () => undefined,
    () => [],
  ];
  assert.deepEqual(commandFor("chrome", ...has("chromium")), ["chromium"]);
  assert.deepEqual(
    commandFor("chrome", ...has("chromium", "google-chrome-stable")),
    ["google-chrome-stable"],
  );
  assert.deepEqual(commandFor("terminal", ...has("xdg-terminal-exec")), [
    "xdg-terminal-exec",
  ]);
  const find = (name) => findApp(name, launcher());
  assert.deepEqual(
    commandFor("calculator", () => false, find),
    ["gtk-launch", "omacalc.desktop"],
  );
  assert.deepEqual(commandFor("slack", ...has()), ["slack"]);
  assert.throws(() => commandFor("rm", ...has("rm")), /Unknown/);
  assert.throws(() => commandFor("constructor", ...has()), /Unknown/);
});

test(
  "naming an installed app opens it without a model",
  { skip: process.platform !== "linux" },
  (t) => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), "opensky-apps-"));
    t.after(() => fs.rmSync(root, { recursive: true, force: true }));
    fs.mkdirSync(path.join(root, "applications"));
    fs.writeFileSync(
      path.join(root, "applications/tweaks.desktop"),
      "[Desktop Entry]\nType=Application\nName=Tweaks\nExec=tweaks\n",
    );
    const script = `const { local, validate, tool } = require("./app/commands");
      const open = (text) => local(text, "auto")?.text ?? null;
      const names = tool.parameters.properties.steps.items.properties.text;
      validate([{ action: "open", text: "Tweaks" }]);
      console.log(JSON.stringify([
        ["open tweak app in my apps", "Can you open the Tweaks app?", "launch tweaks"].map(open),
        ["open tweaks and close it", "don't open tweaks", "open files"].map(open),
        names.description.includes("Tweaks"),
        local("open tweaks", "auto", "win32") ?? null,
      ]));`;
    const out = require("node:child_process").execFileSync(
      process.execPath,
      ["-e", script],
      {
        cwd: path.join(__dirname, ".."),
        env: { ...process.env, XDG_DATA_HOME: root, XDG_DATA_DIRS: root },
      },
    );
    assert.deepEqual(JSON.parse(out), [
      ["Tweaks", "Tweaks", "Tweaks"],
      [null, null, "files"],
      true,
      null,
    ]);
  },
);

test("Chrome opens the last profile instead of asking who is using it", () => {
  const {
    commandFor,
    pageCommand,
    chromeProfile,
  } = require("../app/linux-apps");
  const fs = require("node:fs");
  const path = require("node:path");
  const home = fs.mkdtempSync(path.join(require("node:os").tmpdir(), "osk-"));
  const dir = path.join(home, ".config", "google-chrome");
  fs.mkdirSync(dir, { recursive: true });
  const save = (last_used) =>
    fs.writeFileSync(
      path.join(dir, "Local State"),
      JSON.stringify({
        profile: { last_used, info_cache: { "Profile 6": {} } },
      }),
    );
  save("Profile 6");
  const profile = () => chromeProfile(home);
  const has = (bin) => bin === "google-chrome-stable";
  const command = ["google-chrome-stable", "--profile-directory=Profile 6"];
  const find = () => ({ id: "google-chrome.desktop" });
  assert.deepEqual(commandFor("chrome", has, find, profile), command);
  assert.deepEqual(commandFor("Google Chrome", has, find, profile), command);
  const url = "https://youtube.com";
  assert.deepEqual(pageCommand(url, "chrome", has, profile), [...command, url]);
  assert.equal(pageCommand(url, "firefox", has, profile), null);
  save("gone");
  assert.deepEqual(profile(), []);
  fs.rmSync(home, { recursive: true });
  assert.deepEqual(profile(), []);
});
