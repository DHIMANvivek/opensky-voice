const $ = (id) => document.getElementById(id);
const input = $("prompt");
const defaultPrompt = input.placeholder;
let wording;
let spoken = "";
let hint = defaultPrompt;
function preview(text) {
  spoken = text;
  input.placeholder = spoken || hint;
}
function applyLanguage(settings) {
  const entry = settings.languages.find((l) => l.id === settings.language);
  wording = entry?.status;
  input.lang = $("answer").lang = entry?.id || "";
  hint =
    entry?.examples && entry.id !== "en"
      ? "“" + entry.examples[0] + "”"
      : prefs?.hypr
        ? "Hold Alt and speak, or type…"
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
  sky.send("resize", height, !$("settings").hidden);
}
new ResizeObserver(resizeBar).observe(panel);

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
      ? tr("End voice")
      : prefs?.hypr
        ? "Hold to talk (or hold Alt)"
        : tr("Start voice");
  $("go").setAttribute("aria-label", $("go").title);
  $("stop").hidden = !busy && !voice;
  $("state").textContent = voice
    ? talking && !hearing
      ? "Starting mic…"
      : prefs?.liveModels?.[prefs.provider] || prefs?.provider === "minicpm"
        ? tr("Sharing mic + screen")
        : wording?.listening || tr("Listening")
    : busy
      ? wording?.working || tr("Working")
      : "";
  $("identity").classList.toggle("listening", voice);
  syncResponse();
}
function status(message) {
  // The bar shows plain text, so leave out Markdown emphasis.
  const text = message.replace(/\*\*(.+?)\*\*/g, "$1");
  listeningMessage = text === "Listening…" || text === tr("Listening…");
  $("answer").textContent =
    wording && text === "Listening…"
      ? wording.listening + "…"
      : wording && text === "Done"
        ? wording.done
        : text;
  syncResponse();
  $("answer").scrollTop = $("answer").scrollHeight;
}
function fail(e) {
  status(
    e.message.replace(/^Error invoking remote method '[^']+': Error: /, ""),
  );
}
input.oninput = () => {
  refresh();
  if (input.value.length === 1 && $("settings").hidden) sky.send("warm");
};
// What was sent, so it is clear that the words arrived and were understood.
function said(text) {
  $("said").textContent = text;
  $("said").hidden = !text;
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
}
function reset() {
  release();
  context?.close();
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
  const { names, headset } = await sky.invoke("microphones");
  headsetName = headset;
  const devices = (await navigator.mediaDevices.enumerateDevices()).filter(
    (d) => d.kind === "audioinput" && d.deviceId !== "default",
  );
  return names
    .map((name) => devices.find((d) => d.label === name)?.deviceId)
    .filter(Boolean);
}
const micOptions = (id) => ({
  audio: {
    channelCount: 1,
    echoCancellation: true,
    noiseSuppression: true,
    ...(id ? { deviceId: { exact: id } } : {}),
  },
});
async function openMic(choices) {
  for (const id of choices || (await micChoices())) {
    try {
      return await navigator.mediaDevices.getUserMedia(micOptions(id));
    } catch {
      // It may have just been disconnected. Try the next one.
    }
  }
  return navigator.mediaDevices.getUserMedia(micOptions());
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
    if (v === version && lost) sky.send("stop");
  } finally {
    changing = false;
  }
}
// Looking up the microphones takes a moment, so know them before the key goes
// down. This reads their names only and never opens one.
let knownMics = [];
const findMics = async () => {
  if (prefs?.hypr && !voice) knownMics = await micChoices().catch(() => []);
};
setInterval(findMics, 15000);
setTimeout(findMics, 1500);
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
function recorderFor(channel, v) {
  const low = new BiquadFilterNode(context, {
    type: "highpass",
    frequency: 110,
  });
  const steep = new BiquadFilterNode(context, {
    type: "highpass",
    frequency: 110,
  });
  const processor = new AudioWorkletNode(context, "pcm");
  processor.port.onmessage = (e) => {
    if (!voice || v !== version) return;
    if (channel === "audio" || !hearing) hear(e.data);
    sky.send(channel, e.data);
  };
  processor.connect(context.destination);
  // Connect it only with a microphone: the filters send silence without one.
  return (input) => input.connect(low).connect(steep).connect(processor);
}
// Until the headset is ready, and in case it missed the beginning.
async function openCover(id, v) {
  const mic = await navigator.mediaDevices.getUserMedia(micOptions(id));
  if (v !== version) return mic.getTracks().forEach((t) => t.stop());
  cover = mic;
  recorderFor("cover", v)(context.createMediaStreamSource(mic));
  hearing = true;
  refresh();
  preview((prompting = "Speak now…"));
}
async function record(rate, v, wait = false) {
  // Nothing is played, so don't run on the speakers' clock. A Bluetooth headset
  // stops it while switching to its microphone, and recording would stop too.
  context = new AudioContext({ sampleRate: rate, sinkId: { type: "none" } });
  await context.audioWorklet.addModule("audio.js");
  if (v !== version) return;
  const recordFrom = recorderFor("audio", v);
  listenTo = (mic) => {
    source?.disconnect();
    source = context.createMediaStreamSource(mic);
    recordFrom(source);
  };
  if (!wait) listenTo(stream);
  await context.resume();
}
// Hold to talk: the microphone is open only while the key or button is down.
let talking = false;
async function startTalk(answering = false) {
  if (voice || talking) return;
  const v = version;
  talking = voice = true;
  preview((prompting = "Starting mic…"));
  if (!answering) said("");
  refresh();
  try {
    const choices = knownMics.length ? knownMics : await micChoices();
    changing = true;
    const opening = openMic(choices);
    opening.catch(() => {});
    await record(16000, v, true);
    if (v !== version)
      return void opening.then((m) => m.getTracks().forEach((t) => t.stop()));
    const bluetooth = !!headsetName && choices.length > 1;
    if (bluetooth) openCover(choices[1], v).catch(() => {});
    const mic = await opening;
    if (v !== version) return mic.getTracks().forEach((t) => t.stop());
    useMic(mic);
    // A headset that never starts leaves everything to the built-in microphone.
    if (headsetName && !(await whenReady(mic, v))) return;
    if (v !== version) return;
    listenTo(mic);
    hearing = true;
    refresh();
    if (!spoken || spoken === prompting)
      preview((prompting = "Speak now · " + mic.getAudioTracks()[0].label));
  } catch (e) {
    if (v === version) sky.send("talkFailed", e.message);
  } finally {
    changing = false;
  }
}
// A Bluetooth headset is silent for a second or more while it leaves music mode.
async function whenReady(mic, v) {
  const probe = context.createAnalyser();
  const input = context.createMediaStreamSource(mic);
  input.connect(probe);
  const samples = new Float32Array(probe.fftSize);
  const began = performance.now();
  let alive = 0;
  while (v === version && alive < 4 && performance.now() - began < 4000) {
    await new Promise((resolve) => setTimeout(resolve, 40));
    probe.getFloatTimeDomainData(samples);
    alive = samples.some((n) => Math.abs(n) > 1e-6) ? alive + 1 : 0;
  }
  input.disconnect();
  return alive >= 4;
}
async function endTalk() {
  if (!talking) return;
  const v = version;
  // Bluetooth sound arrives late. Keep the end of the last word.
  await new Promise((resolve) => setTimeout(resolve, 250));
  if (v !== version) return;
  const words = spoken === prompting ? "" : spoken;
  reset();
  preview(words);
  sky.send("talkDone");
}
let pressed = 0;
$("go").onpointerdown = (e) => {
  if (!prefs?.hypr || !prefs.onboarded || e.button || input.value.trim())
    return;
  if (voice && !talking) return;
  pressed = performance.now();
  $("go").setPointerCapture(e.pointerId);
  sky.send("talk", true);
};
$("go").onpointerup = $("go").onpointercancel = () => {
  if (!pressed) return;
  if (performance.now() - pressed < 250)
    status("Hold Alt, or hold this button, while you speak.");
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
  } else if (prefs?.hypr && prefs.onboarded && !voice) return;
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
async function media(kind, arg) {
  await capture();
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
      input.focus();
      break;
    case "status":
      status(data);
      break;
    case "talk":
      if (data) startTalk(data === "answer");
      else endTalk();
      break;
    case "said":
      said(data);
      break;
    case "partial":
      preview(data);
      break;
    case "busy":
      busy = data;
      refresh();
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
