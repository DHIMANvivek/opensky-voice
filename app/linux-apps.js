// The apps in the desktop's own launcher, by the name it shows. Only names
// found here can be opened, and nothing is added to their command.
const fs = require("node:fs");
const path = require("node:path");
const { homedir } = require("node:os");

function folders(env) {
  const data =
    env.XDG_DATA_HOME || path.join(env.HOME || homedir(), ".local/share");
  const shared = env.XDG_DATA_DIRS || "/usr/local/share:/usr/share";
  return [data, ...shared.split(":")]
    .filter((dir) => path.isAbsolute(dir))
    .map((dir) => path.join(dir, "applications"));
}
function read(file) {
  const entry = {};
  let section = "";
  for (const line of fs.readFileSync(file, "utf8").split(/\r?\n/)) {
    if (line.startsWith("[")) section = line.trim();
    if (section !== "[Desktop Entry]") continue;
    const at = line.indexOf("=");
    if (at > 0) entry[line.slice(0, at).trim()] ??= line.slice(at + 1).trim();
  }
  return entry;
}
// The program an entry starts, without its folder: "/usr/bin/obs %f" is "obs".
function program(exec = "") {
  const first = /^(?:"([^"]+)"|(\S+))/.exec(exec.trim());
  return first ? path.basename(first[1] || first[2]) : "";
}
const listed = (value, desktops) =>
  (value || "").split(";").some((name) => name && desktops.includes(name));

function scan(env = process.env) {
  const desktops = (env.XDG_CURRENT_DESKTOP || "").split(":").filter(Boolean);
  const seen = new Set();
  const apps = new Map();
  for (const dir of folders(env)) {
    let files;
    try {
      files = fs.readdirSync(dir).sort();
    } catch {
      continue;
    }
    for (const id of files) {
      // An earlier folder replaces, or hides, the same file in a later one.
      if (!/^[\w][\w .+@()-]*\.desktop$/u.test(id) || seen.has(id)) continue;
      seen.add(id);
      let entry;
      try {
        entry = read(path.join(dir, id));
      } catch {
        continue;
      }
      const { Name: name } = entry;
      if (
        !name ||
        name.length > 60 ||
        /[\p{Cc}]/u.test(name) ||
        entry.Type !== "Application" ||
        (!entry.Exec && entry.DBusActivatable !== "true") ||
        entry.NoDisplay === "true" ||
        entry.Hidden === "true" ||
        (entry.OnlyShowIn && !listed(entry.OnlyShowIn, desktops)) ||
        listed(entry.NotShowIn, desktops)
      )
        continue;
      if (!apps.has(name))
        apps.set(name, {
          id,
          command: program(entry.Exec),
          kind: entry.GenericName || "",
        });
    }
  }
  return apps;
}
let cache;
function installed(env = process.env, now = Date.now()) {
  if (env !== process.env) return scan(env);
  if (!cache || now - cache.at > 5000) cache = { at: now, apps: scan(env) };
  return cache.apps;
}
// "tweak" and "Tweaks" are the same request.
const key = (name) =>
  name
    .normalize("NFC")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}+]/gu, "")
    .replace(/(?<=..)s$/u, "");
// People say "VS Code" for Visual Studio Code.
function shortened(label) {
  const words = label.split(/\s+/).filter(Boolean);
  const names = [];
  for (let from = 0; from < words.length; from++)
    for (let to = from + 2; to <= words.length; to++)
      names.push(
        [
          ...words.slice(0, from),
          words
            .slice(from, to)
            .map((word) => word[0])
            .join(""),
          ...words.slice(to),
        ].join(" "),
      );
  return names.filter((name) => key(name).length > 2);
}
// "Chrome" is Google Chrome, but "settings" isn't Print Settings.
const common =
  /^(?:settings|configuration|utility|viewer|player|server|client|studio)$/i;
function withoutBrand(label) {
  const words = label.split(/\s+/).filter(Boolean);
  return words
    .slice(1)
    .map((_, index) => words.slice(index + 1).join(" "))
    .filter((name) => !common.test(name));
}
// From the surest reading to the loosest. Two apps that fit equally well are a
// guess, so neither opens.
const readings = [
  (label) => [label],
  shortened,
  (_, app) => [app.command],
  withoutBrand,
  (_, app) => [app.kind],
];
function findApp(name, apps = installed()) {
  if (typeof name !== "string") return;
  if (apps.has(name)) return { name, id: apps.get(name).id };
  const wanted = key(name);
  if (!wanted) return;
  for (const names of readings) {
    const found = [...apps].filter(([label, app]) =>
      names(label, app).some((other) => key(other) === wanted),
    );
    if (found.length > 1) return;
    if (found.length) return { name: found[0][0], id: found[0][1].id };
  }
}
// The first one installed opens.
const apps = {
  files: [["xdg-open", homedir()]],
  browser: [["xdg-open", "https://www.google.com"]],
  mail: [["xdg-email"]],
  calculator: [["gnome-calculator"]],
  calendar: [["gnome-calendar"]],
  notes: [["obsidian"]],
  chrome: [["google-chrome-stable"], ["google-chrome"], ["chromium"]],
  music: [["spotify"]],
  spotify: [["spotify"]],
  slack: [["slack"]],
  camera: [["snapshot"]],
  settings: [["omarchy-menu"]],
  textedit: [["gnome-text-editor"], ["omawrite"]],
  notepad: [["gnome-text-editor"], ["omawrite"]],
  terminal: [["xdg-terminal-exec"]],
};
// With several profiles, Chrome stops at "Who's using Chrome?" when it starts.
// Open the one used last instead.
function chromeProfile(home = homedir()) {
  try {
    const { profile } = JSON.parse(
      fs.readFileSync(
        path.join(home, ".config", "google-chrome", "Local State"),
        "utf8",
      ),
    );
    const last = profile.last_used;
    return /^[\w .-]{1,80}$/.test(last) &&
      Object.hasOwn(profile.info_cache, last)
      ? ["--profile-directory=" + last]
      : [];
  } catch {
    return [];
  }
}
const isChrome = (bin) => /^google-chrome(?:-stable)?$/.test(bin);
const onPath = (bin) =>
  (process.env.PATH || "").split(path.delimiter).some((dir) => {
    try {
      fs.accessSync(path.join(dir, bin), fs.constants.X_OK);
      return Boolean(dir);
    } catch {
      return false;
    }
  });
// A known name, or else whatever the desktop's launcher has under that name.
function commandFor(
  name,
  has = onPath,
  find = findApp,
  profile = chromeProfile,
) {
  const known = Object.hasOwn(apps, name) ? apps[name] : [];
  const ready = known.find(([bin]) => has(bin));
  if (ready) return isChrome(ready[0]) ? [...ready, ...profile()] : ready;
  const found = find(name);
  const chrome = apps.chrome.find(([bin]) => isChrome(bin) && has(bin));
  if (chrome && found?.id === "google-chrome.desktop")
    return [...chrome, ...profile()];
  if (found) return ["gtk-launch", found.id];
  if (!known.length) throw Error("Unknown Linux application");
  return known[0];
}
// The command for a web page, or nothing to leave it to the desktop.
function pageCommand(url, browser, has = onPath, profile = chromeProfile) {
  const chrome = apps.chrome.find(([bin]) => isChrome(bin) && has(bin));
  return chrome && /chrome/i.test(browser)
    ? [...chrome, ...profile(), url]
    : null;
}
// Whether a built-in name opens something on this computer.
const ready = (name) =>
  Object.hasOwn(apps, name) && apps[name].some(([bin]) => onPath(bin));
module.exports = {
  installed,
  findApp,
  commandFor,
  pageCommand,
  chromeProfile,
  ready,
  key,
};
