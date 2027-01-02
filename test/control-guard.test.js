const test = require("node:test");
const assert = require("node:assert/strict");
const { Guard, needsReview } = require("../app/controls/guard");
const { controlMap, hints, hit, cleanName } = require("../app/controls/map");
const { Access } = require("../app/controls/platform");
const { saveConfig } = require("../app/providers");
const bounds = { x: 0, y: 0, width: 1200, height: 800 };
const click = { action: "click", x: 500, y: 500 };
const button = {
  id: "local-only-id",
  role: "button",
  name: "Search",
  x: 550,
  y: 380,
  width: 100,
  height: 40,
};
const view = (...controls) => ({ window: "private-window", controls });
const noop = async () => {};
function setup({
  snapshot = () => view(button),
  screen = [],
  allow = true,
  press = () => true,
  matches = () => true,
} = {}) {
  const events = [];
  const guard = new Guard({
    bounds: () => bounds,
    access: new Access(
      {
        snapshot,
        press: (arg) => {
          events.push("press");
          return press(arg);
        },
        matches: (arg) => {
          events.push("matches");
          return matches(arg);
        },
      },
      120,
    ),
    read: async () => screen.shift() ?? "before",
    patchMatches: (a, b) => a === b,
    approve: async (proposal) => {
      events.push("ask");
      return typeof allow === "function" ? allow(proposal) : allow;
    },
    showLabel: (s) => events.push(s),
    delay: noop,
  });
  return { guard, events };
}

test("only named, in-bounds controls are eligible and native identities stay private", () => {
  const list = controlMap(
    view(
      button,
      { ...button, role: "input" },
      { ...button, x: -2 },
      { ...button, height: Infinity },
      { ...button, name: "hello@example.net" },
    ),
    bounds,
  );
  assert.equal(list.length, 1);
  assert.equal(hit(list, 500, 500).target.control, button);
  assert.equal(hit([...list, ...list], 500, 500), null);
  assert.match(hints(list), /\["button","Search",500,500\]/);
  assert.doesNotMatch(hints(list), /private-window|local-only-id|example/);
  for (const s of [
    "user@test.org",
    "secret",
    "sk-private",
    "Bearer abc",
    "otp code",
    "a\nDelete",
    "123 456 789",
    "https://example.org",
    "\u202Etxt",
    "x".repeat(97),
  ])
    assert.equal(cleanName(s), "");
  assert.equal(cleanName("  검색  "), "검색");
});
test("sharing is explicit, and changing a custom destination revokes it", () => {
  const prefs = {
    provider: "custom",
    model: "vision",
    baseUrl: "https://one.example/v1",
    key: "",
    preferences: "",
  };
  const initial = saveConfig({}, prefs, {}, {});
  assert.equal(initial.shareControls, false);
  const consent = saveConfig(
    initial,
    { ...prefs, shareControls: true },
    {},
    {},
  );
  assert.equal(consent.shareControls, true);
  assert.equal(
    saveConfig(
      consent,
      { ...prefs, baseUrl: "https://two.example/v1", shareControls: true },
      {},
      {},
    ).shareControls,
    false,
  );
  assert.equal(
    saveConfig(
      consent,
      { ...prefs, provider: "chatgpt", model: "vision" },
      {},
      {},
    ).shareControls,
    false,
  );
});
test("local detection starts with no wait for the helper, labels are optional", async () => {
  let release;
  const { guard } = setup({
    snapshot: () => new Promise((resolve) => (release = resolve)),
  });
  assert.equal(await guard.observe("before"), "");
  release(view(button));
  const hint = guard.observe("before", true);
  release(view(button));
  assert.match(await hint, /Search/);
  const stale = guard.observe("before", true);
  guard.reset();
  release(view(button));
  assert.equal(await stale, "");
});
test("exact local pointing rechecks identity and never presses a button", async () => {
  const { guard, events } = setup();
  assert.equal(await guard.point("Point to the search button."), true);
  assert.deepEqual(events, [
    "matches",
    { action: "label", x: 500, y: 500, text: "search button" },
  ]);
  for (const args of [
    { snapshot: () => view(button, button) },
    { matches: () => false },
    { snapshot: () => null },
  ]) {
    const { guard, events } = setup(args);
    assert.equal(await guard.point("Highlight search"), false);
    assert(!events.includes("press"));
  }
});
test("only centered, checked navigation buttons skip review", async () => {
  const { guard, events } = setup({ screen: ["before", "after"] });
  await guard.observe("before");
  assert.deepEqual(await guard.before(click, noop), { pressed: true });
  assert.deepEqual(events, ["press"]);
  assert.match(await guard.after(click, false), /screen changed/);
  assert.equal(guard.takeFrame(), "after");
  assert.equal(guard.takeFrame(), null);
  for (const step of [
    { ...click, x: 509 },
    { ...click, action: "double_click" },
  ]) {
    const { guard, events } = setup({ allow: false });
    await guard.observe("before");
    await assert.rejects(guard.before(step, noop), /cancelled/);
    assert.deepEqual(events, ["ask"]);
  }
});
test("an approval applies once to the original target and cannot come from model text", async () => {
  const { guard, events } = setup({
    snapshot: () => view({ ...button, name: "Send" }),
    allow: false,
  });
  await guard.observe("before");
  await assert.rejects(
    guard.before({ ...click, confirmed: true, text: "approved" }, noop),
    /cancelled/,
  );
  assert.deepEqual(events, ["ask"]);
  for (const name of ["Send", "Buy now", "Delete", "Confirm", "Post", "전송"])
    assert(needsReview(click, { ...button, name, x: 500, y: 500 }));
  for (const step of [
    { action: "press", text: "enter" },
    { action: "press", text: "primary+shift+enter" },
    { action: "type", text: "text" },
    { action: "copy_region" },
    { action: "record" },
    click,
  ])
    assert(needsReview(step));
  assert(!needsReview({ action: "scroll", dy: 100 }));
});
test("if an approved target changes, or a native press fails, never retry with the pointer", async () => {
  for (const options of [
    { screen: ["changed"] },
    { press: () => false },
    {
      press: () => {
        throw Error("unavailable");
      },
    },
  ]) {
    const { guard, events } = setup({
      ...options,
      snapshot: () => view({ ...button, name: "Delete" }),
    });
    await guard.observe("before");
    await assert.rejects(guard.before(click, noop), /Paused/);
    assert.deepEqual(events, options.screen ? ["ask"] : ["ask", "press"]);
  }
});
test("a fresh patch is checked at the raw click even if the app lacks controls", async () => {
  const { guard, events } = setup({
    snapshot: () => null,
    screen: ["before", "moved"],
  });
  await guard.observe("before");
  const result = await guard.before(click, noop);
  await assert.rejects(guard.recheck(result, click), /changed/);
  assert.deepEqual(events, ["ask"]);
});
test("no progress stops a dependent batch and blocks even a slightly shifted repeat of a native press", async () => {
  const { guard, events } = setup();
  await guard.observe("before");
  await guard.before(click, noop);
  assert.match(
    await guard.after(click, true),
    /Remaining actions were skipped/,
  );
  assert(guard.unverified);
  await assert.rejects(
    guard.before({ action: "press", text: "enter" }, noop),
    /Waiting/,
  );
  await guard.observe("before");
  await assert.rejects(
    guard.before({ ...click, x: 501 }, noop),
    /no visible effect/,
  );
  assert.deepEqual(events, ["press"]);
  guard.reset();
  assert.equal(guard.unverified, false);
});
test("a late screen update is sampled once without sending more input", async () => {
  const { guard, events } = setup({
    screen: ["before", "before", "after", "after", "next"],
  });
  await guard.observe("before");
  await guard.before(click, noop);
  assert.match(await guard.after(click, false), /screen changed/);
  await guard.before(click, noop);
  assert.match(await guard.after(click, false), /screen changed/);
  assert.deepEqual(events, ["press", "press"]);
});
test("cancellation discards pending approval and verification", async () => {
  const { guard, events } = setup({
    snapshot: () => view({ ...button, name: "Pay" }),
    allow: () => {
      guard.reset();
      return true;
    },
  });
  await guard.observe("before");
  await assert.rejects(guard.before(click, noop), { name: "AbortError" });
  assert.deepEqual(events, ["ask"]);
  await guard.observe("before");
  guard.read = () => {
    guard.reset();
    return "after";
  };
  await assert.rejects(guard.after(click, false), { name: "AbortError" });
  assert.equal(guard.takeFrame(), null);
});
test("timeouts cancel a slow native request and discard its late result", async () => {
  const access = new Access(
    {
      snapshot: ({ signal }) =>
        new Promise((resolve) =>
          signal.addEventListener("abort", () => resolve(view(button))),
        ),
    },
    10,
  );
  assert.equal(await access.run("snapshot"), null);
});

test("approvals can be turned off, and typing follows the window, not the pixels", async () => {
  const run = async ({ asks, windows, step }) => {
    const asked = [];
    let frame = 0;
    const guard = new Guard({
      bounds: () => null,
      access: { close() {} },
      read: async () => "frame " + frame++,
      approve: async ({ step }) => asked.push(step.action),
      patchMatches: (a, b) => a === b,
      asks: () => asks,
      window: async () => (windows.length > 1 ? windows.shift() : windows[0]),
      delay: async () => {},
    });
    guard.observation = { frame: "seen", map: Promise.resolve([]) };
    await guard.before(step, async () => {});
    return asked;
  };
  const type = { action: "type", text: "https://youtube.com" };
  assert.deepEqual(await run({ asks: false, windows: ["a"], step: type }), []);
  assert.deepEqual(await run({ asks: true, windows: ["a"], step: type }), [
    "type",
  ]);
  await assert.rejects(
    run({ asks: true, windows: ["a", "b"], step: type }),
    /target changed/,
  );
  // A click still needs the same picture under it.
  await assert.rejects(
    run({
      asks: false,
      windows: ["a"],
      step: { action: "click", x: 500, y: 500 },
    }),
    /target changed/,
  );
});
test("a place that keeps changing is clicked once the model has looked again", async () => {
  const { Moved } = require("../app/controls/guard");
  let window = "browser",
    frame = 0,
    asks = false;
  const guard = new Guard({
    bounds: () => null,
    access: { close() {} },
    read: async () => "frame " + frame++,
    approve: async () => true,
    patchMatches: (a, b) => a === b,
    asks: () => asks,
    window: async () => window,
    delay: async () => {},
  });
  const click = async (x, y) => {
    guard.observation = { frame: "seen", map: Promise.resolve([]) };
    return guard.before({ action: "click", x, y }, async () => {});
  };
  // A video thumbnail: the first try looks again, the second one clicks.
  await assert.rejects(click(500, 500), Moved);
  guard.elsewhere();
  const before = await click(510, 495);
  // Pointing at it starts a preview. The same window is enough by then.
  await guard.recheck(before, { action: "click", x: 510, y: 495 });
  window = "dialog";
  await assert.rejects(
    guard.recheck(before, { action: "click", x: 510, y: 495 }),
    Moved,
  );
  // Another place or another window has to be looked at again as well.
  await assert.rejects(click(510, 495), Moved);
  await assert.rejects(click(100, 100), Moved);
  // Someone who reviews each click approved that picture, not a new one.
  asks = true;
  await assert.rejects(click(100, 100), (e) => !(e instanceof Moved));
  // A new request starts over.
  asks = false;
  guard.reset();
  await assert.rejects(click(100, 100), Moved);
});
test("without approvals, a long job looks again instead of giving up", async () => {
  const { Moved } = require("../app/controls/guard");
  let screen = 0;
  const start = (options) => {
    const { guard, events } = setup(options);
    guard.asks = () => false;
    guard.window = async () => "browser";
    guard.read = async () => "screen " + screen;
    const before = async (step) => {
      await guard.observe("screen " + screen);
      return guard.before(step, noop);
    };
    return { guard, events, before };
  };
  // A busy page doesn't answer in time. Only after another look, and only at the
  // same place, does a normal click follow.
  const busy = start({ press: () => false, matches: () => false });
  await assert.rejects(busy.before(click), (e) => {
    assert(e instanceof Moved);
    assert.match(e.hint, /only if nothing happened/);
    return true;
  });
  busy.guard.elsewhere();
  const result = await busy.before(click);
  assert.equal(result.pressed, undefined);
  // The button lights up under the pointer: the window decides by then.
  screen++;
  await busy.guard.recheck(result, click);
  assert.deepEqual(busy.events, ["press"]);

  // The same action twice without any effect.
  const stuck = start();
  const wait = { action: "press", text: "tab" };
  await stuck.before(wait);
  await stuck.guard.after(wait, false);
  await assert.rejects(stuck.before(wait), (e) => {
    assert(e instanceof Moved);
    assert.match(e.hint, /no visible effect/);
    return true;
  });

  // It ends at some point, unless there is progress in between.
  const lost = start({ press: () => false });
  const tries = async (n) => {
    for (let i = 0; i < n; i++) {
      lost.guard.pressed = null;
      await assert.rejects(lost.before(click), Moved);
      lost.guard.elsewhere();
    }
  };
  await tries(6);
  lost.guard.pressed = null;
  await assert.rejects(lost.before(click), (e) => !(e instanceof Moved));
  lost.guard.reset();
  await tries(5);
  await lost.guard.observe("screen " + screen++);
  await lost.guard.after({ action: "scroll", dy: 100 }, false);
  await tries(5);
});
