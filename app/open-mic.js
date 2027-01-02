// The microphone that stays on until the person turns it off. It waits for
// speech, writes each sentence down with local Whisper and hands it over.
const { Speech } = require("./speech");

// How well the words must fit the sound. See talk.js.
const guess = -0.3;
const noise = -0.6;
const short = /^(?:stop|cancel|no|yes|yeah|yep|never ?mind)$/i;

// "Aviator, …" at the start, or after another sentence. Whisper also writes
// "Aviater", "Aviador" and, for Hindi, "एविएटर".
const name =
  /(?:^|[.!?,।]\s*)(?:(?:hey|hi|ok|okay)[\s,]+)?(?:avi[ae]t(?:eu|[oe])r|aviador|एवि(?:ए|ये)?टर)(?![\p{L}\p{M}\p{N}])[\s.!?,:;।-]*/iu;
const please = "(?:please[\\s,]+)?";
const after = "(?:[\\s,]+(?:now|please))*";
const the = "(?:the |your |my )?(?:mic|mike|microphone)";
const off = new RegExp(
  `^${please}(?:stop listening|(?:turn|switch|shut) off ${the}|(?:turn|switch|shut) ${the} off|${the} off|mute ${the}|(?:माइक|माइक्रोफ़ोन|माइक्रोफोन) (?:बंद|ऑफ)(?: कर(?:ो|ें| दो| दीजिए)?)?)${after}$`,
  "iu",
);
const stop = new RegExp(
  `^${please}(?:(?:stop|cancel|wait|pause)(?: it| that)?|never ?mind|रुको|रुक जाओ|बस)${after}$`,
  "iu",
);

// What to do with a sentence. An open microphone also hears videos, music and
// other people. While sound is playing or Aviator is working, a request has to
// begin with its name, so that a video can't give orders.
function understand(text, { busy, playing, called, joins } = {}) {
  const named = name.exec(text);
  const words = (named ? text.slice(named.index + named[0].length) : text)
    .replace(/^[\s,]+|[\s.!?,।]+$/gu, "")
    .replace(/^(\S+)(?:[\s,.!]+\1)+$/iu, "$1");
  if (off.test(words)) return { act: "off" };
  if (named && !words) return { act: "called" };
  if (stop.test(words) && (busy || !playing || named)) return { act: "stop" };
  if (named || called) return { act: "ask", text: words, named: true };
  if (busy && joins) return { act: "join", text: words };
  if (busy || playing || !words) return { act: "ignore" };
  return { act: "ask", text: words };
}

class OpenMic {
  constructor({
    recognize,
    // Returns whether to show the words while they are being said.
    started = () => true,
    partial,
    heard,
    fail,
    rate = 16000,
    // 20 ms each. The same second of silence that ends an answer in talk.js.
    pause = 50,
  }) {
    Object.assign(this, { started, heard, fail });
    this.on = false;
    this.speech = new Speech(
      () => {
        this.began = performance.now();
        const quiet = this.started();
        this.speech.onPartial = quiet ? partial : null;
        // A video may never pause. Don't let it keep a sentence open for long.
        this.speech.longest = quiet ? 1500 : 600;
      },
      (audio, pending) => this.take(audio, pending),
      null,
      rate,
    );
    this.speech.useLocalTranscription(async (audio, signal) => {
      const { text, sure = 0 } = await recognize(audio, signal);
      const certain = sure >= guess || (sure >= noise && short.test(text));
      this.maybe = text && !certain && sure >= noise ? text : "";
      return certain ? text : "";
    }, partial);
    this.speech.pauseBlocks = pause;
  }
  open() {
    this.close();
    this.on = true;
    this.life = new AbortController();
    this.turn = Promise.resolve();
  }
  close() {
    this.on = this.direct = false;
    this.life?.abort();
    this.speech.reset();
  }
  audio(bytes) {
    if (!this.on) return;
    this.direct = true;
    this.speech.push(bytes);
  }
  // The built-in microphone, until a headset has started.
  cover(bytes) {
    if (this.on && !this.direct) this.speech.push(bytes);
  }
  // Forget a sentence that has begun. It is heard another way, or not meant.
  skip() {
    if (this.speech.active) this.speech.reset();
  }
  // One sentence after the other, in the order they were said.
  take(audio, pending) {
    const { began } = this;
    const { signal } = this.life;
    this.turn = this.turn.then(async () => {
      try {
        signal.throwIfAborted();
        const text = await this.speech.transcript(audio, signal, pending);
        signal.throwIfAborted();
        const maybe = text ? "" : this.maybe;
        this.maybe = "";
        this.heard(text, { began, maybe });
      } catch (e) {
        if (!signal.aborted) this.fail(e);
      }
    });
  }
}
module.exports = { OpenMic, understand };
