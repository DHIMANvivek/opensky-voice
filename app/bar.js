const $ = (id) => document.getElementById(id);
const input = $("prompt");
const defaultPrompt = input.placeholder;
// The settings. setup.js loads them but runs after this file, so they are
// declared here: a message that arrives in between finds them empty.
let prefs;
let wording;
let spoken = "";
let hint = defaultPrompt;
// A click on the microphone keeps it on until the next one (Mac). While sound
// is playing or Aviator is working, requests begin with its name.
let staying = false,
  sound = false;
function preview(text) {
  spoken = text;
  input.placeholder =
    spoken ||
    (!staying
      ? hint
      : busy
        ? "Say “stop” or “Aviator, …”"
        : sound
          ? "Say “Aviator, …”"
          : "Listening. Just speak…");
}
function applyLanguage(settings) {
  const entry = settings.languages.find((l) => l.id === settings.language);
  wording = entry?.status;
  input.lang = $("answer").lang = entry?.id || "";
  hint =
    entry?.examples && entry.id !== "en"
      ? "“" + entry.examples[0] + "”"
      : prefs?.talk
        ? `Click the mic or hold ${prefs.talkKey}…`
        : tr(defaultPrompt);
  preview(spoken);
  refresh();
}
let voice = false,
  busy = false,
  stream,
  context,
  recorder,
  display,
  opening,
  starting = null,
  version = 0;
const video = document.createElement("video");
video.muted = true;
const panel = document.querySelector("main");
function resizeBar() {
  const style = getComputedStyle(panel);
  const height =
    panel.offsetHeight +
    parseFloat(style.marginTop) +
    parseFloat(style.marginBottom);
  const open = !$("settings").hidden;
  sky.send(
    "resize",
    height,
    open,
    panel.classList.contains("small")
      ? "small"
      : $("response").hidden
        ? ""
        : large
          ? "large"
          : wide
            ? "wide"
            : "",
  );
}
new ResizeObserver(resizeBar).observe(panel);
// At rest only the logo and the microphone are shown. Typing, speaking, an
// answer or a click on the logo opens the rest.
let awake = false,
  folded = false,
  resting,
  hovering = false;
function syncSize() {
  const small =
    !!prefs?.onboarded &&
    (!voice || staying) &&
    $("settings").hidden &&
    !document.querySelector(".picker") &&
    // Folded with a click on the logo: whatever was there waits inside.
    (folded ||
      (!awake &&
        !voice &&
        !busy &&
        !input.value &&
        $("response").hidden &&
        $("said").hidden));
  if (panel.classList.toggle("small", small) !== wasSmall) {
    wasSmall = small;
    resizeBar();
  }
}
let wasSmall = false;
function rest(ms) {
  clearTimeout(resting);
  resting = setTimeout(() => {
    if (hovering && document.hasFocus()) return rest(ms);
    awake = false;
    syncSize();
  }, ms);
}
function fold() {
  folded = true;
  awake = false;
  closeList?.();
  syncSize();
}
function wake() {
  awake = true;
  folded = false;
  syncSize();
  input.focus();
  // Hyprland doesn't always say that the keyboard went elsewhere.
  rest(15000);
}
window.addEventListener("blur", () => rest(500));
window.addEventListener("keydown", () => awake && rest(15000));
panel.addEventListener("pointerenter", () => (hovering = true));
panel.addEventListener("pointerleave", () => (hovering = false));
// Anything may have changed what there is to show.
new MutationObserver(syncSize).observe(panel, {
  attributes: true,
  attributeFilter: ["hidden"],
  childList: true,
  subtree: true,
});
// A press that doesn't move the bar is a click.
{
  let from = null;
  $("command").addEventListener("pointerdown", (e) => {
    from = e.target.closest("button, textarea, [role=button]") ? null : e;
  });
  $("command").addEventListener("pointermove", (e) => {
    if (
      from &&
      (Math.hypot(e.clientX - from.clientX, e.clientY - from.clientY) > 3 ||
        Math.hypot(e.screenX - from.screenX, e.screenY - from.screenY) > 3)
    )
      from = null;
  });
  $("command").addEventListener("pointerup", () => {
    const logo = from?.target.closest("img");
    if (from) logo && !panel.classList.contains("small") ? fold() : wake();
    from = null;
  });
}
// A short notice has been read by now. Longer answers stay until dismissed.
let fading;
function fade() {
  clearTimeout(fading);
  const talks = voice && !staying;
  if (busy || talks || !answered || answered.length > 120) return;
  fading = setTimeout(() => {
    if (busy || (voice && !staying) || hovering || awake || folded)
      return fade();
    $("dismiss").click();
  }, 30000);
}

// The live state already has a dedicated line. Avoid opening an answer
// panel for a second copy of "Listening" on every quiet turn.
let listeningMessage = false;
function syncResponse() {
  $("response").hidden =
    !$("answer").textContent ||
    (listeningMessage && voice && !$("identity").hidden);
}
function refresh() {
  const text = !!input.value.trim();
  $("go").classList.toggle("text", text);
  $("go").classList.toggle("voice", voice);
  $("go").title = text
    ? tr("Run command")
    : voice
      ? staying
        ? "The microphone is on. Click to turn it off"
        : talking
          ? "Click to send now"
          : tr("End voice")
      : prefs?.talk
        ? `Click and speak, or hold ${prefs.talkKey}`
        : tr("Start voice");
  $("go").setAttribute("aria-label", $("go").title);
  $("stop").hidden = !busy && (!voice || staying);
  $("state").textContent =
    voice && !(staying && busy)
      ? talking && !hearing
        ? "Starting mic…"
        : !staying &&
            (prefs?.liveModels?.[prefs.provider] ||
              prefs?.provider === "minicpm")
          ? tr("Sharing mic + screen")
          : wording?.listening || tr("Listening")
      : busy
        ? wording?.working || tr("Working")
        : "";
  $("identity").classList.toggle("listening", voice);
  syncResponse();
  syncSize();
}
let answered = "",
  wide = false;
$("copy").onclick = () => {
  const area = document.createElement("textarea");
  area.value = answered;
  document.body.append(area);
  area.select();
  const copied = document.execCommand("copy");
  area.remove();
  $("copy").textContent = copied ? "Copied" : "Copy";
  setTimeout(() => ($("copy").textContent = "Copy"), 1200);
};
// A large window for long answers. It stays large until it is made small again.
let large = false;
$("expand").onclick = () => {
  large = !large;
  panel.classList.toggle("large", large);
  panel.style.setProperty(
    "--tall",
    Math.max(340, Math.round(screen.availHeight * 0.68)) + "px",
  );
  $("expand").textContent = large ? "Make smaller" : "Expand";
  resizeBar();
};
$("saidText").onclick = () => {
  // Not while selecting a part of it.
  if (getSelection().isCollapsed) $("said").classList.toggle("open");
};
// Put the request back, to correct a word or change it, and send it again.
let lastSaid = "";
function edit() {
  if (!lastSaid) return;
  input.value = lastSaid;
  wake();
  refresh();
  input.setSelectionRange(input.value.length, input.value.length);
}
$("edit").onclick = edit;
input.onkeydown = (e) => {
  if (e.isComposing) return;
  if (e.key === "Enter" && !e.shiftKey) {
    e.preventDefault();
    $("command").requestSubmit();
  } else if (e.key === "ArrowUp" && !input.value) {
    e.preventDefault();
    edit();
  }
};
function status(message) {
  const text = message;
  listeningMessage = text === "Listening…" || text === tr("Listening…");
  answered =
    wording && text === "Listening…"
      ? wording.listening + "…"
      : wording && text === "Done"
        ? wording.done
        : text;
  wide = showAnswer($("answer"), answered, (url) => sky.send("openLink", url));
  $("answerTools").hidden = answered.length < 120;
  syncResponse();
  fade();
  $("answer").scrollTop = $("answer").scrollHeight;
}
function fail(e) {
  status(
    e.message.replace(/^Error invoking remote method '[^']+': Error: /, ""),
  );
}
input.oninput = () => {
  folded = false;
  refresh();
  if (input.value.length === 1 && $("settings").hidden) sky.send("warm");
};
// What was sent, so it is clear that the words arrived and were understood.
function said(text) {
  $("saidText").textContent = text;
  if (text) lastSaid = text;
  $("said").hidden = !text;
  $("said").classList.remove("open");
  if (text) preview("");
}
$("dismiss").onclick = () => {
  status("");
  said("");
};
function release() {
  version++;
  if (recorder?.state === "recording") recorder.stop();
  display?.getTracks().forEach((t) => t.stop());
  display = null;
  video.srcObject = null;
  frameCanvas.width = 0;
  opening = null;
  watched = null;
  clearInterval(film?.timer);
  film = null;
}
function reset() {
  release();
  staying = false;
  closeEar();
  context?.close().catch(() => {});
  context = null;
  stream?.getTracks().forEach((t) => t.stop());
  cover?.getTracks().forEach((t) => t.stop());
  stream = cover = source = listenTo = null;
  showLevel(0);
  voice = busy = talking = hearing = false;
  preview("");
  refresh();
}
// Move the waveform with the microphone, so it is clear that it can hear.
function showLevel(level) {
  $("go").style.setProperty("--level", level.toFixed(2));
}
let shown = 0,
  hearing = false;
function hear(buffer) {
  const data = new Int16Array(buffer);
  let power = 0;
  for (const sample of data) power += sample * sample;
  const now = Math.min(1, Math.sqrt(power / data.length) / 1500);
  shown = Math.max(now, shown * 0.85);
  showLevel(shown);
}
// Bluetooth first, then the built-in microphone, then the system's default.
let headsetName = null;
let prompting = "";
async function micChoices() {
  const devices = (await navigator.mediaDevices.enumerateDevices()).filter(
    (d) => d.kind === "audioinput" && d.deviceId !== "default",
  );
  // A Mac's names say how each one is connected. Linux asks PulseAudio.
  const { names, headset } = await sky.invoke(
    "microphones",
    devices.map((d) => d.label),
  );
  headsetName = headset;
  return names
    .map((name) => devices.find((d) => d.label === name)?.deviceId)
    .filter(Boolean);
}
// Whisper and its speech detector work best with the sound as it is. Chromium's
// own cleaning turns up a quiet room until the noise resembles words.
const micOptions = (id, plain) => ({
  audio: {
    channelCount: 1,
    echoCancellation: !plain,
    noiseSuppression: !plain,
    autoGainControl: !plain,
    ...(id ? { deviceId: { exact: id } } : {}),
  },
});
async function openMic(choices, plain = talking) {
  for (const id of choices || (await micChoices())) {
    try {
      return await navigator.mediaDevices.getUserMedia(micOptions(id, plain));
    } catch {
      // It may have just been disconnected. Try the next one.
    }
  }
  return navigator.mediaDevices.getUserMedia(micOptions(null, plain));
}
let source,
  cover,
  listenTo,
  changing = false;
function useMic(mic) {
  stream = mic;
  mic.getAudioTracks()[0].onended = () => {
    if (stream === mic) changeMic(true);
  };
}
// Follow a headset that connects or disconnects in the middle of a session.
async function changeMic(lost = false) {
  const v = version,
    before = stream;
  if (!voice || !before || !listenTo) return;
  changing = true;
  try {
    const choices = await micChoices();
    const current = before.getAudioTracks()[0].getSettings().deviceId;
    if (!lost && (!choices.length || choices[0] === current)) return;
    const mic = await openMic(choices);
    if (v !== version || stream !== before) {
      mic.getTracks().forEach((t) => t.stop());
      return;
    }
    useMic(mic);
    listenTo(mic);
    before.getTracks().forEach((t) => t.stop());
  } catch {
    if (v === version && lost)
      staying
        ? sky.send("talkFailed", "The microphone was disconnected.")
        : sky.send("stop");
  } finally {
    changing = false;
  }
}
// Looking up the microphones takes a moment, so know them before the key goes
// down. This reads their names only and never opens one.
let knownMics = [];
const findMics = async () => {
  if (prefs?.talk && !voice) knownMics = await micChoices().catch(() => []);
};
setInterval(findMics, 15000);
setTimeout(findMics, 1500);
setTimeout(() => prefs?.talk && prepareSound(), 2000);
// Electron doesn't report Bluetooth changes on Linux, so look while listening.
setInterval(() => {
  if (voice && !changing) changeMic();
}, 2000);
async function startVoice(automatic) {
  const v = version;
  const session = await sky.invoke("voice", automatic);
  if (v !== version || !session) return;
  voice = true;
  refresh();
  const mic = await openMic();
  if (v !== version) {
    mic.getTracks().forEach((t) => t.stop());
    return;
  }
  useMic(mic);
  await record(session.rate || 24000, v);
  if (v === version && session.capture) await capture();
}
// Voices start above 100 Hz. A laptop's own microphone mostly hears its fan and a
// pop when it opens, and both are below that.
function recorderFor(sound, channel, live) {
  const filter = { type: "highpass", frequency: 110 };
  const low = new BiquadFilterNode(sound, filter);
  const steep = new BiquadFilterNode(sound, filter);
  const processor = new AudioWorkletNode(sound, "pcm");
  processor.port.onmessage = (e) => {
    if (!live()) return;
    // The headset's level, or the built-in microphone's until it is ready.
    if (voice && (channel === "audio" || !source)) hear(e.data);
    sky.send(channel, e.data);
  };
  processor.connect(sound.destination);
  // Connect it only with a microphone: the filters send silence without one.
  return (input) => input.connect(low).connect(steep).connect(processor);
}
// Nothing is played, so don't run on the speakers' clock. A Bluetooth headset
// stops it while switching to its microphone, and recording would stop too.
async function newSound(rate) {
  const sound = new AudioContext({
    sampleRate: rate,
    sinkId: { type: "none" },
  });
  await sound.audioWorklet.addModule("audio.js");
  return sound;
}
function listenWith(sound, live) {
  const recordFrom = recorderFor(sound, "audio", live);
  listenTo = (mic) => {
    source?.disconnect();
    source = sound.createMediaStreamSource(mic);
    recordFrom(source);
  };
}
// The first words. It opens as soon as the key goes down, before it is clear
// whether this is a tap, another shortcut or speech. Only the built-in
// microphone does: a headset would stop its music each time.
let ear = null,
  spare = null;
const prepareSound = () => {
  spare ??= newSound(16000)
    .then(async (sound) => {
      await sound.suspend();
      return sound;
    })
    .catch(() => (spare = null));
};
function openEar() {
  if (ear || (voice && !talking)) return;
  const mine = (ear = { alive: true });
  mine.opened = (async () => {
    const choices = knownMics.length ? knownMics : await micChoices();
    if (headsetName) mine.headset = choices[0];
    const id = mine.headset ? choices[1] : choices[0];
    const ready = spare;
    spare = null;
    const sound = (await ready) || (await newSound(16000));
    if (mine.alive) mine.sound = sound;
    else return sound.close();
    await sound.resume();
    // With only a headset there is nothing to open yet.
    if (mine.headset && !id) return;
    const mic = await openMic(id ? [id] : [], true);
    if (!mine.alive) return mic.getTracks().forEach((t) => t.stop());
    mine.mic = mic;
    const live = () => mine.alive;
    if (mine.headset)
      recorderFor(sound, "cover", live)(sound.createMediaStreamSource(mic));
    else {
      listenWith(sound, live);
      listenTo(mic);
    }
  })();
  mine.opened.catch(() => {});
}
function closeEar() {
  if (!ear || staying) return;
  ear.alive = false;
  ear.mic?.getTracks().forEach((t) => t.stop());
  if (ear.sound !== context) ear.sound?.close().catch(() => {});
  ear = null;
  if (!voice) source = listenTo = null;
  setTimeout(prepareSound, 300);
}
async function record(rate, v) {
  const sound = (context = await newSound(rate));
  if (v !== version) return void sound.close();
  listenWith(sound, () => voice && v === version);
  listenTo(stream);
  await sound.resume();
}
// Hold to talk: the microphone is open only while the key or button is down.
let talking = false;
async function startTalk(answering = false, stay = false) {
  if (voice || talking) return;
  talking = voice = true;
  staying = stay;
  preview((prompting = "Starting mic…"));
  if (!answering && !stay) said("");
  refresh();
  openEar();
  const mine = ear;
  try {
    changing = true;
    await mine.opened;
    if (!mine.alive) return;
    context = mine.sound;
    const ready = (text) => {
      hearing = true;
      refresh();
      if (!spoken || spoken === prompting)
        preview((prompting = stay ? "" : text));
    };
    if (!mine.headset) {
      useMic(mine.mic);
      return ready("Speak now · " + mine.mic.getAudioTracks()[0].label);
    }
    if ((cover = mine.mic)) ready("Speak now…");
    const mic = await openMic([mine.headset]);
    if (!mine.alive) return mic.getTracks().forEach((t) => t.stop());
    useMic(mic);
    // A headset that never starts leaves everything to the built-in microphone.
    if (!(await whenReady(mic, () => mine.alive)) || !mine.alive) return;
    listenWith(context, () => mine.alive);
    listenTo(mic);
    ready("Speak now · " + mic.getAudioTracks()[0].label);
    // For one request it goes on listening too. All day, one is enough.
    if (stay) cover?.getTracks().forEach((t) => t.stop());
  } catch (e) {
    if (mine.alive) sky.send("talkFailed", e.message);
  } finally {
    changing = false;
  }
}
// A Bluetooth headset is silent for a second or more while it leaves music mode.
async function whenReady(mic, wanted) {
  const probe = context.createAnalyser();
  const input = context.createMediaStreamSource(mic);
  input.connect(probe);
  const samples = new Float32Array(probe.fftSize);
  const began = performance.now();
  let alive = 0;
  while (wanted() && alive < 4 && performance.now() - began < 4000) {
    await new Promise((resolve) => setTimeout(resolve, 40));
    probe.getFloatTimeDomainData(samples);
    alive = samples.some((n) => Math.abs(n) > 1e-6) ? alive + 1 : 0;
  }
  input.disconnect();
  return alive >= 4;
}
function endTalk() {
  if (!talking) return;
  // The key was held while the microphone stays on.
  if (staying) return sky.send("talkDone");
  const words = spoken === prompting ? "" : spoken;
  reset();
  preview(words);
  sky.send("talkDone");
}
let pressed = 0;
$("go").onpointerdown = (e) => {
  if (!prefs?.talk || !prefs.onboarded || e.button || input.value.trim())
    return;
  if (voice && !talking) return;
  pressed = performance.now();
  $("go").setPointerCapture(e.pointerId);
  sky.send("talk", true);
};
$("go").onpointerup = $("go").onpointercancel = () => {
  if (!pressed) return;
  pressed = 0;
  sky.send("talk", false);
};
$("command").onsubmit = async (e) => {
  e.preventDefault();
  if (!$("settings").hidden) return;
  if (input.value.trim()) {
    preview("");
    sky.send("command", input.value);
    input.value = "";
    refresh();
  } else if (prefs?.talk && prefs.onboarded && !voice) return;
  else if (talking) return;
  else if (voice) sky.send("stop");
  else await beginVoice();
};
async function beginVoice(automatic = false) {
  const requested = version;
  // A second click while connecting would open the microphone twice. Both
  // recordings would be mixed together, and only one would ever be closed.
  if (starting === requested) return;
  starting = requested;
  try {
    if (!prefs?.onboarded) {
      await openSettings();
      return;
    }
    await startVoice(automatic);
  } catch (e) {
    // Stop can close the AudioContext while addModule is still loading.
    // A cancelled start must never shut down the next recording.
    if (requested !== version) return;
    sky.send("stop");
    setTimeout(() => fail(e), 60);
  } finally {
    if (starting === requested) starting = null;
  }
}
$("stop").onclick = () => sky.send("stop");
document.onkeydown = (e) => {
  if (e.isComposing) return;
  if (e.key === "Escape") {
    if (!$("settings").hidden) $("back").click();
    else sky.send("hide");
  }
};
function capture() {
  if (opening) return opening;
  const v = version;
  opening = (async () => {
    const s = await navigator.mediaDevices.getDisplayMedia({
      video: { frameRate: 24 },
      audio: false,
    });
    if (v !== version) {
      s.getTracks().forEach((t) => t.stop());
      throw Error("Cancelled");
    }
    display = s;
    s.getVideoTracks()[0].onended = () => {
      if (s === display) sky.send("stop");
    };
    video.srcObject = s;
    await video.play();
  })();
  return opening;
}
const frameCanvas = document.createElement("canvas");
const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
function small(width, height) {
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(width));
  canvas.height = Math.max(1, Math.round(height));
  return canvas;
}
// Learn what an area of the screen looks like, so that spot() can tell what pops
// up in it. Positions go from 0 to 1000 across the whole screen.
let watched;
async function watchArea({ x, y, w, h, pointer, width }) {
  const v = version;
  const across = video.videoWidth / 1000,
    down = video.videoHeight / 1000;
  const from = [x * across, y * down, w * across, h * down];
  const scale = Math.min(1, 320 / Math.max(from[2], from[3]));
  const canvas = small(from[2] * scale, from[3] * scale);
  const context = canvas.getContext("2d", { willReadFrequently: true });
  const motion = new Motion(canvas.width, canvas.height);
  const grab = () => {
    context.drawImage(video, ...from, 0, 0, canvas.width, canvas.height);
    return context.getImageData(0, 0, canvas.width, canvas.height).data;
  };
  // Where the mouse pointer was. It is in the picture, and then it leaves.
  const left = (place) =>
    place &&
    motion.forget(
      (place.x * across - from[0]) * scale,
      (place.y * down - from[1]) * scale,
      (32 * video.videoWidth * scale) / width,
      performance.now() + 120,
    );
  // A second is enough for an area that stands still.
  for (let i = 0; i < 24 && (i < 11 || motion.moving); i++) {
    if (v !== version) throw Error("Cancelled");
    motion.learn(grab());
    await pause(100);
  }
  motion.ready();
  watched = {
    motion,
    grab,
    left,
    pointer,
    place: (spot) => ({
      x: (from[0] + spot.cx / scale) / across,
      y: (from[1] + spot.cy / scale) / down,
    }),
  };
}
async function spot({ ms, left }) {
  const v = version,
    end = performance.now() + ms,
    { motion, grab, place } = watched;
  watched.left(left);
  let last,
    allSince = 0;
  while (performance.now() < end) {
    const now = performance.now();
    const { spots, all } = motion.look(grab(), now);
    allSince = all ? allSince || now : 0;
    if (allSince && now - allSince > 400) return { all: true };
    // Twice in a row, so that a flicker isn't a target.
    const [first] = spots;
    if (!all && first && last && touches(last, first)) {
      motion.hold(first, now);
      return place(first);
    }
    last = first;
    await pause(25);
    if (v !== version) throw Error("Cancelled");
  }
  return null;
}
// Small pictures of the last seconds, for an AI that only understands photos.
let film;
function shoot() {
  if (!film || !display || !video.videoWidth) return;
  const ratio = video.videoHeight / video.videoWidth;
  const picture = small(480, 480 * ratio),
    tiny = small(96, 96 * ratio);
  picture
    .getContext("2d")
    .drawImage(video, 0, 0, picture.width, picture.height);
  const context = tiny.getContext("2d", { willReadFrequently: true });
  context.drawImage(picture, 0, 0, tiny.width, tiny.height);
  film.shots.push({
    at: performance.now(),
    picture,
    small: context.getImageData(0, 0, tiny.width, tiny.height).data,
  });
  if (film.shots.length > 13) film.shots.shift();
}
async function clip() {
  const v = version;
  if (!film) {
    film = { shots: [], timer: setInterval(shoot, 400) };
    shoot();
    await pause(450);
    // Something is moving, so it is worth another second.
    if (v === version && highlights(film.shots).length) await pause(1250);
  }
  if (v !== version) throw Error("Cancelled");
  const shots = highlights(film.shots);
  film.shots = film.shots.slice(-1);
  if (!shots.length) return null;
  const now = performance.now(),
    { width, height } = shots[0].picture,
    columns = Math.min(3, shots.length);
  const sheet = small(
    width * columns,
    height * Math.ceil(shots.length / columns),
  );
  const context = sheet.getContext("2d");
  context.font = "bold 20px sans-serif";
  context.textBaseline = "top";
  shots.forEach(({ at, picture }, i) => {
    const x = (i % columns) * width,
      y = Math.floor(i / columns) * height;
    const label = `${i + 1} · ${((now - at) / 1000).toFixed(1)} s ago`;
    context.drawImage(picture, x, y);
    context.fillStyle = "#000c";
    context.fillRect(x, y, context.measureText(label).width + 16, 30);
    context.fillStyle = "#fff";
    context.fillText(label, x + 8, y + 5);
  });
  return {
    url: sheet.toDataURL("image/jpeg", 0.72),
    seconds: Math.max(1, Math.round((now - shots[0].at) / 1000)),
  };
}
async function media(kind, arg) {
  await capture();
  if (kind === "watch") return watchArea(arg);
  if (kind === "spot") return spot(arg);
  if (kind === "clip") return clip();
  if (kind === "record") {
    const parts = [];
    const blob = await new Promise((resolve, reject) => {
      recorder = new MediaRecorder(display, { mimeType: "video/webm" });
      const current = recorder;
      current.ondataavailable = (e) => parts.push(e.data);
      current.onerror = () => reject(Error("Recording failed"));
      current.onstop = () => resolve(new Blob(parts));
      current.start();
      setTimeout(() => {
        if (current.state === "recording") current.stop();
      }, arg * 1000);
    });
    return blob.arrayBuffer();
  }
  const { videoWidth: w, videoHeight: h } = video;
  const c = kind === "crop" ? document.createElement("canvas") : frameCanvas;
  const r = kind === "crop" ? arg : { x: 0, y: 0, w: 1000, h: 1000 };
  const scale = kind === "crop" ? 1 : Math.min(1, 1440 / Math.max(w, h));
  const width = Math.max(1, Math.round(((w * r.w) / 1000) * scale));
  const height = Math.max(1, Math.round(((h * r.h) / 1000) * scale));
  if (c.width !== width) c.width = width;
  if (c.height !== height) c.height = height;
  c.getContext("2d").drawImage(
    video,
    (w * r.x) / 1000,
    (h * r.y) / 1000,
    (w * r.w) / 1000,
    (h * r.h) / 1000,
    0,
    0,
    c.width,
    c.height,
  );
  return kind === "crop" ? c.toDataURL() : c.toDataURL("image/jpeg", 0.78);
}
sky.on("ui", async (name, data) => {
  if (name === "updateProgress") {
    $("checkUpdates").disabled = !!data;
    $("updateStatus").textContent = data || tr("Updates from GitHub");
    return;
  }
  switch (name) {
    case "setup":
      // It wasn't sent. It waits in the text area instead.
      said("");
      input.value = data;
      refresh();
      if ($("settings").hidden) $("gear").click();
      break;
    case "reconnect":
      if ($("settings").hidden) openSettings(null, true);
      break;
    case "model":
      displayModel(data.provider, data.model);
      break;
    case "focus":
      wake();
      break;
    case "status":
      status(data);
      break;
    case "closeSettings":
      if (!$("settings").hidden) closeSettings();
      break;
    case "ear":
      if (data) openEar();
      else closeEar();
      break;
    case "talk":
      if (data) startTalk(data === "answer");
      else endTalk();
      break;
    case "mic":
      if (data) startTalk(false, true);
      else if (staying) {
        const working = busy;
        reset();
        busy = working;
        refresh();
      }
      break;
    case "sound":
      sound = data;
      preview(spoken);
      break;
    case "pause":
      // The request has ended. The microphone goes on.
      release();
      busy = false;
      preview("");
      refresh();
      break;
    case "said":
      said(data);
      break;
    case "partial":
      preview(data);
      break;
    case "busy":
      // Something to read again, or a new request.
      if (busy !== data) folded = false;
      busy = data;
      if (staying) preview("");
      refresh();
      // While it is written the end is in view. Read it from the beginning.
      if (!busy) $("answer").scrollTop = 0;
      fade();
      break;
    case "reset":
      reset();
      break;
    case "release":
      release();
      break;
    case "cancel":
      if (recorder?.state === "recording") recorder.stop();
      break;
    case "media":
      try {
        sky.send("result", data.id, await media(data.kind, data.arg));
      } catch (e) {
        sky.send("result", data.id, null, e.message);
      }
  }
});
input.focus();
