// Mail is private. Opensky asks before a request may use it. The instructions say
// so too, but these checks don't depend on the model listening: until the person
// allows it, no input reaches a mail window, no command opens one, and its part
// of the screen is never sent.
const sites =
  "mail\\.google\\.com|outlook\\.(?:live|office|office365)\\.com|mail\\.(?:proton\\.me|yahoo\\.com|zoho\\.(?:com|in)|aol\\.com)|app\\.(?:hey|fastmail)\\.com|icloud\\.com/mail";
const site = new RegExp(sites, "i");
const programs =
  /^(?:.*\.)?(?:thunderbird|geary|evolution|kmail|mailspring|claws-mail|betterbird|outlook)(?:[-_.].*)?$/i;

const isMail = (win) =>
  [win?.title, win?.initialTitle].some(
    (title) =>
      /(?:^|[-–—|] )(?:Gmail|Outlook|Proton Mail|Yahoo Mail|Zoho Mail|Fastmail|iCloud Mail|HEY)(?:$| [-–—(|])/.test(
        title || "",
      ) ||
      site.test(title || "") ||
      // A company's own Gmail: "Inbox (3) - me@company.com - Company Mail"
      / [-–—] \S+@\S+ [-–—] .*\bMail\b/.test(title || ""),
  ) ||
  [win?.class, win?.initialClass].some(
    (name) => site.test(name || "") || programs.test(name || ""),
  );

// An address such as sam@gmail.com is fine to type. Going to Gmail is not.
const opensMail = (step) =>
  ["open", "type", "shortcut"].includes(step.action) &&
  (site.test(step.text || "") ||
    /google\.com\/(?:mail|gmail)\b|(?:^|[^@\w.+-])(?:www\.)?(?:gmail|outlook|hey|fastmail)\.com\b|^\s*mailto:/i.test(
      step.text || "",
    ) ||
    /^\s*(?:(?:open|google) )?(?:gmail|outlook)\s*$/i.test(step.text || "") ||
    (step.action !== "type" &&
      /\b(?:e-?mail|mail|thunderbird|geary|evolution)\b/i.test(
        step.text || "",
      )));

// Typed commands that can't be undone. Everything else runs without asking.
const important = (step) =>
  step.action === "type" &&
  /\brm\s+(?:-\S+\s+)*-\w*[rf]|\bmkfs|\bdd\s+.*\bof=|\bwipefs\b|\bshred\b|\b(?:shutdown|reboot|poweroff)\b(?=\s*(?:$|\n|-|now))|\bgit\s+push\s.*(?:--force|-f\b)|\bgit\s+(?:reset\s+--hard|clean\s+-\w*f)|\bdrop\s+(?:table|database)\b/i.test(
    step.text || "",
  );

// Keys that only leave the page, so a mail tab can't trap a request.
const leaves =
  /^(?:(?:primary|ctrl)\+(?:t|n|w|[1-9])|ctrl\+(?:shift\+)?tab|(?:primary|ctrl)\+(?:pageup|pagedown))$/i;

function visible(clients, monitor) {
  const spaces = [monitor.activeWorkspace?.id, monitor.specialWorkspace?.id];
  const shown = clients.filter(
    (w) =>
      w.mapped !== false &&
      !w.hidden &&
      w.monitor === monitor.id &&
      (w.pinned || (w.workspace.id && spaces.includes(w.workspace.id))),
  );
  // A fullscreen window covers the tiles beside it.
  return shown.filter(
    (w) =>
      w.floating ||
      w.fullscreen ||
      !shown.some((o) => o.fullscreen && o.workspace.id === w.workspace.id),
  );
}
const contains = (w, { x, y }) =>
  x >= w.at[0] &&
  y >= w.at[1] &&
  x < w.at[0] + w.size[0] &&
  y < w.at[1] + w.size[1];
function under(clients, monitors, point, pid) {
  const layer = (w) =>
    (w.workspace.id < 0 ? 0 : 4) + (w.pinned ? 0 : w.floating ? 1 : 2);
  return monitors
    .flatMap((m) => visible(clients, m))
    .filter((w) => w.pid !== pid && contains(w, point))
    .sort(
      (a, b) => layer(a) - layer(b) || a.focusHistoryID - b.focusHistoryID,
    )[0];
}
// Whether this step would use mail. `point` is where the pointer will act.
function usesMail(step, { clients, monitors, active }, point, pid) {
  const { action } = step;
  if (opensMail(step)) return true;
  if (action === "type" || action === "press")
    return isMail(active) && !(action === "press" && leaves.test(step.text));
  if (action.includes("click") || ["scroll", "draw"].includes(action))
    return !!point && isMail(under(clients, monitors, point, pid));
  if (action === "record")
    return monitors.some((m) => visible(clients, m).some(isMail));
  return false;
}
// The parts of one display that show mail, as shares of its size.
function regions({ clients, monitors }, output) {
  const monitor = monitors.find((m) => m.name === output.name);
  if (!monitor) return [];
  const share = (n) => Math.min(1, Math.max(0, n));
  return visible(clients, monitor)
    .filter(isMail)
    .map((w) => ({
      left: share((w.at[0] - output.x) / output.width),
      top: share((w.at[1] - output.y) / output.height),
      right: share((w.at[0] + w.size[0] - output.x) / output.width),
      bottom: share((w.at[1] + w.size[1] - output.y) / output.height),
    }));
}
// Black out those parts of a four-byte-per-pixel image.
function cover(pixels, width, height, areas) {
  for (const a of areas) {
    const left = Math.floor(a.left * width) * 4,
      right = Math.ceil(a.right * width) * 4;
    for (
      let y = Math.floor(a.top * height);
      y < Math.ceil(a.bottom * height);
      y++
    )
      for (let i = y * width * 4 + left; i < y * width * 4 + right; i += 4)
        pixels.writeUInt32LE(0xff000000, i);
  }
  return pixels;
}
module.exports = { isMail, opensMail, important, usesMail, regions, cover };
