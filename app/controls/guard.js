const { setTimeout: wait } = require("node:timers/promises");
const { controlMap, hints, hit, pointTarget, findLabel } = require("./map");
const { spoken } = require("../commands");

const uncertain =
  "No visible change. Inspect the next image. Do not repeat this input or assume it worked.";
const changed =
  "The screen changed. Check the result in the new image before continuing.";
const navigation =
  /^(?:back|forward|previous page|next page|zoom in|zoom out|scroll up|scroll down|show more|show less|search|find|play|pause|mute|unmute)$/i;
const safeKey =
  /^(?:tab|shift\+tab|escape|left|right|up|down|home|end|pageup|pagedown|primary\+[lfta=\-1-9]|ctrl\+(?:shift\+)?tab)$/i;

// A model cannot grant itself permission with a "confirmed" flag or a reply.
// Unknown targets get the same review as explicitly sensitive ones.
function centerButton(step, item) {
  return (
    step.action === "click" &&
    item?.role === "button" &&
    Math.abs(step.x - item.x) <= 1 &&
    Math.abs(step.y - item.y) <= 1
  );
}
function needsReview(step, item) {
  if (step.action.includes("click"))
    return !(centerButton(step, item) && navigation.test(item.name));
  if (step.action === "press") return !safeKey.test(step.text);
  if (step.action === "window")
    return /^close/.test(step.text) && !spoken(step);
  return ["record", "copy_region", "type", "draw", "catch"].includes(
    step.action,
  );
}
const mutates = (s) =>
  s.action.includes("click") ||
  ["type", "press", "scroll", "open", "window", "draw"].includes(s.action);
function signature({ action, x, y, dy, text }, item) {
  if (action.includes("click"))
    return JSON.stringify([
      action,
      ...(item
        ? [item.target.window, item.target.control.id]
        : [Math.round(x / 5), Math.round(y / 5)]),
    ]);
  if (action === "scroll") return JSON.stringify([action, dy]);
  return JSON.stringify([action, text]);
}
const targetChanged = "Paused · The target changed. Ask again.";
const stale = () => {
  throw Error(targetChanged);
};
const near = (a, b) =>
  !!b.window &&
  a?.window === b.window &&
  Math.hypot(a.x - b.x, a.y - b.y) <= 40;
// Each tells the model why its step needs another look.
const elsewhere =
  "Not clicked: that place looked different by now, so the page may have still been loading or a video was playing. Nothing after it ran. Find the target in the new image and continue.";
const unsure =
  "That button didn't answer, so it may or may not have been pressed. Nothing after it ran. Check the new image first, and click it again only if nothing happened.";
const again =
  "Not done: the same action had no visible effect a moment ago. Nothing after it ran. Look at the new image. The page may still be loading, so wait, or try it another way.";
// Nothing unwanted has happened, for example because a page has just finished
// loading. So the model can look at the screen again and carry on.
class Moved extends Error {
  constructor(message, hint) {
    super(message);
    this.name = "Moved";
    this.hint = hint;
  }
}
// Looking again this often without any progress doesn't help.
const maxLooks = 6;

class Guard {
  constructor({
    access,
    bounds,
    read,
    approve,
    patchMatches,
    showLabel,
    asks = () => true,
    window = null,
    delay = wait,
  }) {
    Object.assign(this, {
      access,
      bounds,
      read,
      approve,
      patchMatches,
      showLabel,
      asks,
      window,
      delay,
    });
    this.reset();
  }
  reset() {
    this.controller?.abort();
    this.controller = new AbortController();
    this.access.close();
    this.observation = this.retry = this.cached = this.attempt = null;
    this.moved = this.pressed = null;
    this.looks = 0;
    this.unverified = false;
  }
  lookAgain(message, hint) {
    if (this.asks() || ++this.looks > maxLooks) throw Error(message);
    throw new Moved(message, hint);
  }
  get signal() {
    return this.controller.signal;
  }
  // Whether the place to click still looks as it did in the model's picture.
  // Videos and thumbnails never stop changing. When the model has looked again
  // and picks the same place in the same window, trust that.
  async unchanged(frame, step) {
    const { signal } = this;
    const now = await this.read();
    signal.throwIfAborted();
    if (this.patchMatches(frame, now, step)) return;
    if (!now || !this.window || this.asks() || !step.action.includes("click"))
      stale();
    const window = await this.window();
    signal.throwIfAborted();
    const place = { window, x: step.x, y: step.y };
    if (near(this.moved, place)) return;
    this.moved = place;
    this.lookAgain(targetChanged, elsewhere);
  }
  map() {
    const bounds = this.bounds();
    if (!bounds) return Promise.resolve([]);
    return this.access.run("snapshot").then((s) => controlMap(s, bounds));
  }
  async point(text) {
    const label = pointTarget(text);
    if (!label) return false;
    const { signal } = this;
    const item = findLabel(await this.map(), label);
    if (
      !item ||
      signal.aborted ||
      !(await this.access.run("matches", item.target)) ||
      signal.aborted
    )
      return false;
    this.showLabel({ action: "label", text: label, x: item.x, y: item.y });
    return true;
  }
  // Start a read only for a command, never for idle live video. Without
  // permission to share labels, model inference starts without waiting for it.
  async observe(frame, share = false) {
    if (!frame) {
      this.observation = null;
      this.access.close();
      return "";
    }
    const current = (this.observation = { frame, map: this.map() });
    if (!share) return "";
    const controls = await current.map;
    return this.observation === current ? hints(controls) : "";
  }
  takeFrame() {
    const cached = this.cached;
    this.cached = null;
    return cached && performance.now() - cached.at < 180 ? cached.frame : null;
  }
  async before(step, check) {
    const { signal, observation } = this;
    this.cached = null;
    signal.throwIfAborted();
    if (this.unverified && !observation?.map && mutates(step))
      throw Error("Paused · Waiting for a new screen.");
    const click = step.action.includes("click");
    const item =
      click && step.x != null && observation
        ? hit(await (observation.map ??= this.map()), step.x, step.y)
        : null;
    signal.throwIfAborted();
    if (mutates(step)) {
      this.attempt = signature(step, item);
      if (this.attempt === this.retry)
        this.lookAgain("Paused · That action had no visible effect.", again);
    }
    const review = needsReview(step, item) && this.asks();
    if (!click && !review) return {};
    await check();
    const frame = observation?.frame ?? (await this.read());
    if (!observation) this.observation = { frame, map: null };
    signal.throwIfAborted();
    if (!frame) stale();
    // Keys go to a window, not to a place on the screen. A clock, a video or a
    // blinking caret elsewhere doesn't change where they end up.
    const window = !click && this.window ? await this.window() : null;
    if (review) {
      if (!(await this.approve({ step, item, frame, signal })))
        throw Error("Action cancelled");
      signal.throwIfAborted();
      await this.delay(85);
      signal.throwIfAborted();
      await check(true);
    }
    // A target must still look as it did in the proposal after confirmation.
    // This also protects unlabelled controls and apps with no accessibility API.
    if (window) {
      if ((await this.window()) !== window) stale();
      signal.throwIfAborted();
    } else await this.unchanged(frame, step);
    const front = click && this.window ? await this.window() : null;
    await check();
    if (!item) return { frame, front };
    // A button that didn't answer the first time gets a normal click.
    const place = { window: front, x: step.x, y: step.y };
    if (centerButton(step, item) && !near(this.pressed, place)) {
      // Native activation can await a slow app. Preserve takeover while it runs.
      let paused;
      const poll = setInterval(
        () =>
          Promise.resolve()
            .then(() => check())
            .catch((error) => {
              if (!signal.aborted && !paused) {
                paused = error;
                this.access.close();
              }
            }),
        35,
      );
      let ok;
      try {
        ok = await this.access.run("press", { ...item.target, check });
      } finally {
        clearInterval(poll);
      }
      if (paused) throw paused;
      signal.throwIfAborted();
      // A timed-out activation may have succeeded. Never send a second click
      // before somebody has looked.
      if (!ok) {
        this.pressed = place;
        this.lookAgain(
          "Paused · Couldn’t confirm this button. No second click was sent.",
          unsure,
        );
      }
      return { pressed: true };
    }
    return { frame, front, target: item.target };
  }
  async recheck({ target, frame, front }, step) {
    const { signal } = this;
    // The pointer is there by now, and pages light up or play what is under it.
    // It looked right a moment ago, so only the window still has to be the same.
    if (front && !this.asks()) {
      const window = await this.window();
      signal.throwIfAborted();
      if (window !== front) this.lookAgain(targetChanged, elsewhere);
      return;
    }
    if (target && !(await this.access.run("matches", target))) stale();
    signal.throwIfAborted();
    const now = await this.read();
    signal.throwIfAborted();
    if (!this.patchMatches(frame, now, step)) stale();
  }
  // An app opened on another display. The old screen says nothing about it.
  elsewhere() {
    this.observation = this.cached = this.retry = null;
    this.unverified = false;
  }
  async after(step, more) {
    if (!mutates(step)) return "";
    const { signal, observation } = this;
    if (!observation) return "";
    const next = async () => {
      signal.throwIfAborted();
      const frame = await this.read();
      signal.throwIfAborted();
      if (!frame) throw Error("No current screen. Paused.");
      return frame;
    };
    let frame = await next();
    // Pay for another sample only if the first frame looks unchanged.
    if (frame === observation.frame) {
      await this.delay(120);
      frame = await next();
    }
    this.unverified = frame === observation.frame;
    if (!this.unverified) this.looks = 0;
    this.retry = this.unverified ? this.attempt : null;
    this.cached = { frame, at: performance.now() };
    // Another complete call can arrive in this same model response.
    // Keep its baseline, but never reuse the previous control identities.
    this.observation = { frame, map: null };
    return this.unverified
      ? uncertain + (more ? " Remaining actions were skipped." : "")
      : changed;
  }
}
module.exports = { Guard, Moved, needsReview, mutates };
