// Hyprland ignores a window that asks to be dragged, and applies its window
// rule again every time the bar opens. So move the bar through Hyprland, and
// remember its place as a share of the display: it then fits any display.
const { anchor, compact } = require("./bar-bounds");
const share = (n, least = 0) =>
  Math.round(Math.min(1, Math.max(least, n)) * 1e4) / 1e4;
// At the left edge, the anchor of the resting bar is outside the display.
const outside = -0.25;
const clamp = (n, low, high) => Math.max(low, Math.min(n, high));

// Saved settings can be edited by hand. Ignore anything that isn't a place.
function barPlace(value) {
  const { x, y } = value || {};
  if (![x, y].every((n) => Number.isFinite(n) && n <= 1)) return null;
  if (x < outside || y < 0) return null;
  return { x, y };
}
// The top center stays put while replies and Settings change the size.
function placeOf(win, monitor, scale = 1) {
  return {
    x: share(
      (win.x + anchor(win.width, scale) - monitor.x) / monitor.width,
      win.width < compact.width * scale ? outside : 0,
    ),
    y: share((win.y - monitor.y) / monitor.height),
  };
}
function spot(place, monitor, win, scale = 1) {
  const x = monitor.x + place.x * monitor.width - anchor(win.width, scale);
  const y = monitor.y + place.y * monitor.height;
  return {
    x: Math.round(
      clamp(x, monitor.x, monitor.x + Math.max(0, monitor.width - win.width)),
    ),
    y: Math.round(
      clamp(y, monitor.y, monitor.y + Math.max(0, monitor.height - win.height)),
    ),
  };
}
const contains = (m, p) =>
  p.x >= m.x && p.y >= m.y && p.x < m.x + m.width && p.y < m.y + m.height;

class BarHome {
  constructor({ driver, title, place, save, delay, width = () => 0 }) {
    Object.assign(this, { driver, title, save, width });
    this.scale = 1;
    this.place = barPlace(place);
    this.delay =
      delay ?? ((ms) => new Promise((resolve) => setTimeout(resolve, ms)));
    this.quietUntil = 0;
  }
  async window() {
    const win = await this.driver.window(this.title);
    // While the size is changing, the two widths don't belong together.
    const scale = win && win.width / this.width();
    if (scale > 0.6 && scale < 3.4) this.scale = scale;
    return win;
  }
  // Open in the right place at once, instead of jumping there afterwards.
  // It takes the keyboard only when the person opens it.
  async rule(focus = false) {
    await this.driver.placeWindow(this.title, this.place, focus, this.scale);
  }
  // Called by the pointer, from press to release.
  async start() {
    if (this.drag) return;
    const drag = (this.drag = {});
    this.cancelRemember();
    try {
      const [win, pointer] = await Promise.all([
        this.window(),
        this.driver.cursor(),
      ]);
      if (!win) throw Error("Aviator's window wasn't found.");
      Object.assign(drag, {
        win,
        first: { ...win },
        from: pointer,
        // A share of the window, so it survives a change of display scale.
        grip: {
          x: (pointer.x - win.x) / win.width,
          y: (pointer.y - win.y) / win.height,
        },
        monitors: await this.driver.monitors(),
      });
      if (this.drag === drag && drag.wanted) this.move();
    } catch {
      if (this.drag === drag) this.drag = null;
    }
  }
  // Pointer events arrive faster than the window moves. Run one move at a time
  // and always finish with the latest position.
  move() {
    const drag = this.drag;
    if (!drag) return;
    drag.wanted = true;
    if (!drag.win || drag.running) return;
    drag.running = (async () => {
      while (drag.wanted) {
        drag.wanted = false;
        await this.follow(drag);
      }
    })()
      .catch(() => {})
      .finally(() => (drag.running = null));
  }
  async follow(drag) {
    const pointer = await this.driver.cursor();
    // A press that barely moves is a click.
    if (
      !drag.moved &&
      Math.hypot(pointer.x - drag.from.x, pointer.y - drag.from.y) < 4
    )
      return;
    const monitor = drag.monitors.find((m) => contains(m, pointer));
    if (!monitor) return;
    this.quiet(800);
    if (monitor.id !== drag.win.monitor) {
      // A pinned window is only drawn on the display it belongs to.
      await this.driver.sendWindow(drag.win.address, monitor.name);
      drag.win = (await this.window()) || drag.win;
    }
    const { win, grip } = drag;
    const area = monitor.area || monitor;
    const x = Math.round(
      clamp(
        pointer.x - grip.x * win.width,
        area.x,
        area.x + Math.max(0, area.width - win.width),
      ),
    );
    const y = Math.round(
      clamp(
        pointer.y - grip.y * win.height,
        area.y,
        area.y + Math.max(0, area.height - win.height),
      ),
    );
    if (x === win.x && y === win.y) return;
    await this.driver.moveWindow(win.address, { x, y });
    Object.assign(win, { x, y });
    drag.moved = monitor;
  }
  async end() {
    const drag = this.drag;
    if (!drag) return;
    await drag.running;
    if (this.drag !== drag) return;
    this.drag = null;
    if (!drag.moved) return;
    const place = placeOf(drag.win, drag.moved, this.scale);
    // Settings can fill the display. Sliding it sideways says nothing about
    // how high the bar should be.
    if (this.place && drag.first.monitor === drag.win.monitor)
      for (const axis of ["x", "y"])
        if (drag.win[axis] === drag.first[axis]) place[axis] = this.place[axis];
    await this.keep(place);
  }
  async keep(place) {
    if (this.place?.x === place.x && this.place?.y === place.y) return;
    this.place = place;
    this.save(place);
    await this.rule().catch(() => {});
  }
  // Opening and resizing also move the window. Only count what comes later.
  quiet(ms = 600) {
    this.quietUntil = Math.max(this.quietUntil, Date.now() + ms);
    this.cancelRemember();
  }
  cancelRemember() {
    clearTimeout(this.timer);
    this.timer = null;
  }
  // The person can also move the bar with Hyprland's own shortcut.
  moved() {
    if (this.drag || Date.now() < this.quietUntil) return;
    this.cancelRemember();
    this.timer = setTimeout(() => {
      this.timer = null;
      this.remember().catch(() => {});
    }, 350);
  }
  async remember() {
    const [win, monitors] = await Promise.all([
      this.window(),
      this.driver.monitors(),
    ]);
    if (!win || this.drag || Date.now() < this.quietUntil) return;
    const middle = { x: win.x + win.width / 2, y: win.y + win.height / 2 };
    const monitor =
      monitors.find((m) => contains(m, middle)) ||
      monitors.find((m) => m.id === win.monitor);
    if (monitor) await this.keep(placeOf(win, monitor, this.scale));
  }
  // After opening or resizing. Reloading Hyprland's settings drops the rule.
  async settle(visible = () => true) {
    const run = (this.settling = {});
    this.quiet();
    await this.delay(120);
    if (this.settling !== run) return;
    await this.rule();
    if (!this.place || this.settling !== run || this.drag || !visible()) return;
    const [win, monitors] = await Promise.all([
      this.window(),
      this.driver.monitors(),
    ]);
    const monitor = win && monitors.find((m) => m.id === win.monitor);
    if (!monitor || this.settling !== run || this.drag || !visible()) return;
    const at = spot(this.place, monitor, win, this.scale);
    if (Math.abs(at.x - win.x) > 2 || Math.abs(at.y - win.y) > 2)
      await this.driver.moveWindow(win.address, at);
  }
}
module.exports = { BarHome, barPlace, placeOf, spot };
