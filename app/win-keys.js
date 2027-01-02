// Hold to talk on Windows. A modifier key can't be a global shortcut by itself,
// so read the keyboard's state a few times a second instead, like on a Mac.
// Only whether keys are down is read. Nothing is stored or sent, and no keyboard
// hook is installed.

// Virtual-key codes. Left Ctrl is half of every shortcut, so the right one is
// the default. `own` holds the other codes Windows reports for the same press:
// on many European keyboards right Alt is AltGr, which also presses left Ctrl.
const talkKeys = {
  "right-control": { name: "right Ctrl", code: 0xa3, own: [] },
  "right-alt": { name: "right Alt", code: 0xa5, own: [0xa2] },
};
const talkKeyFor = (id) =>
  talkKeys[Object.hasOwn(talkKeys, id) ? id : "right-control"];

// Shift, Ctrl and Alt, left and right, and the two Windows keys.
const modifiers = [0xa0, 0xa1, 0xa2, 0xa3, 0xa4, 0xa5, 0x5b, 0x5c];
// Any of these pressed while the talk key is down makes it a shortcut such as
// Ctrl + C or Ctrl + click, not speech. Mouse buttons are 1 to 6.
const others = [];
for (let code = 1; code < 0xff; code++) {
  // Shift, Ctrl and Alt again, without saying which side.
  if (code >= 0x10 && code <= 0x12) continue;
  // Gamepad buttons, see input-guard.js.
  if (code >= 0xc3 && code <= 0xda) continue;
  others.push(code);
}

function user32() {
  const lib = require("koffi").load("user32.dll");
  return { state: lib.func("int16_t GetAsyncKeyState(int)") };
}

// Calls onKey(true) when the key goes down, onKey(false) when it comes up, and
// onTap() after a release when nothing else was pressed with it. When it turns
// out to be part of a shortcut, onCancel() is called and the rest is ignored.
function watchTalk(
  { onKey, onTap, onCancel },
  {
    key: id,
    api = user32(),
    every = 25,
    timers = { setInterval, clearInterval },
  } = {},
) {
  const key = talkKeyFor(id);
  const rest = others.filter((c) => c !== key.code && !key.own.includes(c));
  // The top bit says the key is down. The lowest one says it was pressed since
  // the last time anyone asked, which catches a key too quick for the timer.
  const down = (code) => api.state(code) < 0;
  const used = (code) => (api.state(code) & 0x8001) !== 0;
  let held = false,
    spoiled = false,
    before = new Set();
  let timer = null;
  const stop = () => {
    timers.clearInterval(timer);
    timer = null;
    if (held && !spoiled) onKey(false);
    held = false;
  };
  // Keys that were down before the talk key don't count until they come up.
  const together = () => {
    let found = false;
    for (const code of rest) {
      if (!before.has(code)) found = used(code) || found;
      else if (!down(code)) before.delete(code);
    }
    return found;
  };
  const check = () => {
    let pressed, shortcut;
    try {
      pressed = down(key.code);
      if (pressed && !held) {
        before = new Set(rest.filter(down));
        shortcut = modifiers.some((code) => before.has(code));
      } else shortcut = held && !spoiled && together();
    } catch (e) {
      // Reading the keyboard won't start working by itself. The microphone
      // button still works.
      console.warn("Hold to talk stopped:", e.message);
      return stop();
    }
    if (pressed && !held) {
      held = true;
      spoiled = shortcut;
      if (!spoiled) onKey(true);
      return;
    }
    if (shortcut) {
      spoiled = true;
      onCancel?.();
    }
    if (!pressed && held) {
      held = false;
      if (spoiled) return;
      onKey(false);
      onTap?.();
    }
  };
  timer = timers.setInterval(check, every);
  timer?.unref?.();
  return stop;
}
module.exports = { watchTalk, talkKeys, talkKeyFor, user32 };
