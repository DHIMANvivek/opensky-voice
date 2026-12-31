// Hold to talk on a Mac. macOS has no shortcut for a modifier key on its own,
// so read the keyboard's state a few times a second instead. Only whether keys
// are down is read, never which letters are typed.

// CGEventFlags for the modifier keys.
const masks = {
  shift: 0x20000,
  control: 0x40000,
  option: 0x80000,
  command: 0x100000,
  fn: 0x800000,
};
// Each key has its own bit beside the shared one (IOLLEvent.h), and its own
// key code (Events.h). Left Option is also used to move by word and to type
// accents, so the right one is the default: a tap would open the microphone.
const talkKeys = {
  "right-option": {
    name: "right Option",
    mask: masks.option,
    side: 0x40,
    other: 0x20,
    code: 61,
    otherCode: 58,
  },
  "left-option": {
    name: "left Option",
    mask: masks.option,
    side: 0x20,
    other: 0x40,
    code: 58,
    otherCode: 61,
  },
  "right-command": {
    name: "right Command",
    mask: masks.command,
    side: 0x10,
    other: 0x08,
    code: 54,
    otherCode: 55,
  },
};
const talkKeyFor = (id) =>
  talkKeys[Object.hasOwn(talkKeys, id) ? id : "right-option"];
// Any key or mouse button pressed while the talk key is down makes it a
// shortcut such as Option + arrow or Option + click, not speech.
const others = [
  10, // key down
  1, // left mouse button down
  3, // right mouse button down
  25, // other mouse button down
  22, // scroll wheel
];

function quartz() {
  const ffi = require("koffi");
  const lib = ffi.load(
    "/System/Library/Frameworks/ApplicationServices.framework/ApplicationServices",
  );
  // The state of the keyboard itself, not of one app's events.
  const hid = 1;
  const flags = lib.func("uint64_t CGEventSourceFlagsState(int)");
  const key = lib.func("bool CGEventSourceKeyState(int, uint16_t)");
  const since = lib.func(
    "double CGEventSourceSecondsSinceLastEventType(int, uint32_t)",
  );
  return {
    flags: () => Number(flags(hid)),
    key: (code) => key(hid, code),
    since: (type) => since(hid, type),
  };
}

// Calls onKey(true) when the key goes down, onKey(false) when it comes up, and
// onTap() after a release when nothing else was pressed with it. When it turns
// out to be part of a shortcut, onCancel() is called and the rest is ignored.
function watchTalk(
  { onKey, onTap, onCancel },
  {
    key: id,
    api = quartz(),
    every = 25,
    now = () => performance.now(),
    timers = { setInterval, clearInterval },
  } = {},
) {
  const key = talkKeyFor(id);
  const otherMods = Object.values(masks).reduce(
    (all, mask) => (mask === key.mask ? all : all | mask),
    0,
  );
  let held = false,
    spoiled = false,
    since = 0;
  // Some Macs leave out the bits for each side. Then ask about the key itself.
  // If macOS won't say, either key counts.
  const down = (flags) => {
    if (!(flags & key.mask)) return false;
    if (flags & (key.side | key.other)) return !!(flags & key.side);
    return api.key(key.code) || !api.key(key.otherCode);
  };
  const together = (flags, elapsed) =>
    !!(flags & otherMods) ||
    !!(flags & key.other) ||
    (!(flags & (key.side | key.other)) && api.key(key.otherCode)) ||
    others.some((type) => api.since(type) * 1000 + 5 < elapsed);
  let timer = null;
  const stop = () => {
    timers.clearInterval(timer);
    timer = null;
    if (held && !spoiled) onKey(false);
    held = false;
  };
  const check = () => {
    let flags, pressed, shortcut;
    try {
      flags = api.flags();
      pressed = down(flags);
      shortcut = pressed && held && !spoiled && together(flags, now() - since);
    } catch (e) {
      // Reading the keyboard won't start working by itself. The microphone
      // button still works.
      console.warn("Hold to talk stopped:", e.message);
      return stop();
    }
    if (pressed && !held) {
      held = true;
      spoiled = !!(flags & (otherMods | key.other));
      since = now();
      if (!spoiled) onKey(true);
    } else if (!pressed && held) {
      held = false;
      if (spoiled) return;
      onKey(false);
      onTap?.();
    } else if (shortcut) {
      spoiled = true;
      onCancel?.();
    }
  };
  timer = timers.setInterval(check, every);
  timer?.unref?.();
  return stop;
}
module.exports = { watchTalk, talkKeys, talkKeyFor, quartz };
