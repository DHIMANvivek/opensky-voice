// Hold to talk. The microphone is open between press and release, and the
// recording becomes one typed-style request when the key comes up. It also opens
// for the answer when Opensky has asked a question.
const { wave, level } = require("./speech");
const { join } = require("./join");

// Whisper invents phrases such as "Thank you" for a recording without speech.
const spoken = (parts) => parts.filter((part) => level(part) > 50).length >= 5;

// A voice next to the microphone stands out from the sound around it.
function clear(parts) {
  const levels = parts.map(level).sort((a, b) => a - b);
  const quiet = levels[Math.floor(levels.length / 5)] || 0;
  return levels.filter((l) => l > Math.max(300, quiet * 3)).length >= 10;
}

// Whether someone is still speaking: people let go of the key during their last
// word, and Bluetooth delivers that word late.
function speaking(parts, blocks = 15) {
  const levels = parts.map(level);
  const sorted = [...levels].sort((a, b) => a - b);
  const at = (share) => sorted[Math.floor(sorted.length * share)] || 0;
  const limit = Math.max(40, at(0.1) * 2.5, at(0.95) * 0.12);
  return levels.slice(-blocks).some((l) => l > limit);
}

// How well the words fit the sound (see recognize). Below `unsure`, the other
// microphone is asked too. Below `guess`, about half the sentences are wrong, so
// the user is asked whether they said it. Below `noise`, nobody spoke.
const unsure = -0.15;
const guess = -0.3;
const noise = -0.6;
// Stopping is always safe.
const safe = /^(?:stop|cancel|no|never ?mind)$/i;
// One short word is hard to be sure of. Only for "Did you say …?".
const yes = /^(?:yes|yeah|yep|yup)$/i;
const fit = ({ text, sure = 0 }) => (text ? sure : -Infinity);

class Talk {
  constructor({
    early = () => {},
    late = () => {},
    start,
    end,
    partial,
    submit,
    nothing,
    doubt,
    fail,
    quiet,
    recognize,
    rate = 16000,
    hold = 180,
    every = 450,
    longest = 120000,
    patience = 9000,
    tail = [400, 1600],
    pause = 1,
  }) {
    Object.assign(this, {
      early,
      late,
      start,
      end,
      partial,
      submit,
      nothing,
      doubt,
      fail,
      quiet,
      recognize,
      rate,
      hold,
      every,
      longest,
      patience,
      tail,
      pause,
    });
    this.now = null;
  }
  get active() {
    return !!this.now && !this.now.waiting;
  }
  // Alt is also part of other shortcuts. Only a real hold opens the microphone.
  down() {
    // Taking the key during an answer: from now on, letting go ends it.
    if (this.now?.auto) {
      clearTimeout(this.now.silence);
      this.now.auto = false;
    }
    if (this.now) return;
    const now = (this.now = { parts: [], cover: [], waiting: true });
    // Opening a microphone takes a moment. Start now, so the first word is in
    // the recording. After a tap or another shortcut it is thrown away.
    this.early();
    now.timer = setTimeout(() => this.open(now), this.hold);
  }
  open(now) {
    now.waiting = false;
    now.timer = setTimeout(() => this.up(), this.longest);
    now.poll = setInterval(() => this.preview(now), this.every);
    this.start(now.auto);
  }
  // Opensky asked something. Hear the answer without the key: it ends with a
  // pause, and the microphone closes again if nobody answers.
  answer(checking = false) {
    if (this.now) return;
    const now = (this.now = { parts: [], cover: [], auto: true, checking });
    now.silence = setTimeout(() => {
      if (this.now !== now || now.ending || now.heard) return;
      this.cancel();
      this.quiet();
    }, this.patience);
    this.open(now);
  }
  up() {
    const { now } = this;
    if (!now || now.ending) return;
    clearTimeout(now.timer);
    clearInterval(now.poll);
    if (now.waiting) {
      this.now = null;
      this.late();
      return;
    }
    now.ending = true;
    const released = performance.now();
    const [least, most] = now.text ? [0, 0] : this.tail;
    const finish = () => {
      const passed = performance.now() - released;
      const parts = now.parts.length > 15 ? now.parts : now.cover;
      if (passed < least || (passed < most && speaking(parts)))
        return (now.timer = setTimeout(finish, 40));
      now.ended = true;
      this.end();
      // The bar answers once the last sound has arrived. Don't depend on it.
      now.timer = setTimeout(() => this.finished(), 1500);
    };
    finish();
  }
  audio(bytes) {
    const { now } = this;
    if (!now) return;
    // How much the built-in microphone had heard when the headset began.
    now.lead ??= now.cover.length / 50;
    now.parts.push(Buffer.from(bytes));
  }
  // A headset takes about a second to start, and people speak right away. The
  // built-in microphone listens too, in case the first words came before it.
  cover(bytes) {
    if (this.now) this.now.cover.push(Buffer.from(bytes));
  }
  async hear(now, signal) {
    const best = await this.read(now, signal);
    if (!best.text || fit(best) >= guess || safe.test(best.text)) return best;
    if (now.checking && fit(best) >= noise && yes.test(best.text)) return best;
    const maybe = fit(best) >= noise ? best.text : "";
    return { ...best, text: "", maybe, unclear: true };
  }
  async read(now, signal) {
    const none = { text: "", start: Infinity };
    const read = async (parts) => {
      const { length } = parts;
      if (length < 15 || !spoken(parts)) return none;
      const sound = wave(Buffer.concat(parts), this.rate);
      return { ...(await this.recognize(sound, signal)), parts, length };
    };
    const lead = Math.round((now.lead ?? 0) * 50);
    const joined =
      lead && now.parts.length >= 25 && join(now.cover, now.parts, lead);
    if (joined) {
      const found = await read(joined);
      const { text, ...rest } = found;
      // The seam can spoil a word that the built-in microphone heard whole.
      if (fit(found) < unsure) {
        const cover = await read(now.cover);
        if (fit(cover) > fit(found)) return cover;
      }
      // Blocks still to come are added to the headset's recording.
      const parts = now.parts;
      const length = parts.length;
      const shift = joined.length - length;
      if (text)
        return { text, ...rest, end: rest.end - shift / 50, parts, length };
    }
    const cover = await read(now.cover);
    if (cover.text && cover.start < (now.lead ?? Infinity) - 0.1) return cover;
    // The built-in microphone heard nobody, so this may be a headset's noise.
    if (now.cover.length && !cover.text && !clear(now.parts)) return none;
    const main = await read(now.parts);
    return main.text ? main : cover;
  }
  preview(now) {
    if (now.reading) return;
    const controller = (now.reading = new AbortController());
    this.hear(now, controller.signal)
      .then(({ text, maybe, end, parts, length }) => {
        if (this.now !== now || now.ending) return;
        // Unsure, but someone did speak: ask about it instead of waiting on.
        if (!text && !(now.auto && maybe && clear(parts))) return;
        now.heard = true;
        if (text) this.partial(text);
        // Done speaking, unless more was said while this was being read.
        if (!now.auto || length / 50 - end < this.pause) return;
        if (clear(parts.slice(length))) return;
        now.text = text;
        this.up();
      })
      .catch(() => {})
      .finally(() => (now.reading = null));
  }
  async finished() {
    const { now } = this;
    if (!now?.ended) return;
    this.cancel();
    const seconds = Math.max(now.parts.length, now.cover.length) / 50;
    const controller = (this.request = new AbortController());
    try {
      const { text, maybe, unclear } = now.text
        ? now
        : await this.hear(now, controller.signal);
      if (controller.signal.aborted) return;
      if (text) await this.submit(text);
      else if (maybe) await this.doubt(maybe);
      else this.nothing(seconds, unclear);
    } catch (e) {
      if (!controller.signal.aborted) this.fail(e);
    }
  }
  cancel() {
    this.request?.abort();
    this.request = null;
    this.drop();
  }
  // Forget the key press in progress, as if it never happened. A request that
  // is already being written down goes on.
  drop() {
    if (!this.now) return;
    clearTimeout(this.now.timer);
    clearTimeout(this.now.silence);
    clearInterval(this.now.poll);
    this.now.reading?.abort();
    this.now = null;
  }
}
module.exports = { Talk };
