// Which microphone to use: a connected Bluetooth headset, or else the one built
// into this computer. Chromium's labels don't say which is which. PulseAudio does.
function rank(sources) {
  const order = (s) =>
    s.properties?.["device.bus"] === "bluetooth"
      ? 0
      : s.ports?.some((p) => /internal-mic/.test(p.name))
        ? 1
        : 2;
  return sources
    .filter(
      (s) =>
        !s.name.endsWith(".monitor") &&
        s.properties?.["device.class"] !== "monitor" &&
        order(s) < 2,
    )
    .sort((a, b) => order(a) - order(b))
    .map((s) => s.description);
}
// The names in order, and the first one's name if it is a headset.
async function microphones(exec) {
  try {
    const { stdout } = await exec("pactl", ["-f", "json", "list", "sources"]);
    const sources = JSON.parse(stdout);
    const names = rank(sources);
    const first = sources.find((s) => s.description === names[0]);
    const headset = first?.properties?.["device.bus"] === "bluetooth";
    return { names, headset: headset ? names[0] : null };
  } catch {
    // Without PulseAudio tools, the system's default microphone is used.
    return { names: [], headset: null };
  }
}
// On a Mac, Chromium ends each name with how the microphone is connected, such
// as "AirPods Pro (Bluetooth)" or "MacBook Pro Microphone (Built-in)".
function macMicrophones(labels) {
  const order = (label) =>
    / \(Bluetooth(?: LE)?\)$/.test(label)
      ? 0
      : / \(Built-in\)$/.test(label)
        ? 1
        : 2;
  const names = [
    ...new Set(
      (Array.isArray(labels) ? labels : [])
        .slice(0, 64)
        .filter((label) => typeof label === "string" && order(label) < 2),
    ),
  ].sort((a, b) => order(a) - order(b));
  return { names, headset: order(names[0]) === 0 ? names[0] : null };
}
module.exports = { microphones, rank, macMicrophones };
