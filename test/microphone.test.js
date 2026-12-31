const test = require("node:test");
const assert = require("node:assert/strict");
const { microphones, rank, macMicrophones } = require("../app/microphone");
const source = (name, description, bus, port, kind) => ({
  name,
  description,
  properties: { "device.bus": bus, "device.class": kind },
  ports: port ? [{ name: port }] : [],
});
const builtIn = source(
  "alsa_input.pci",
  "Built-in",
  "pci",
  "analog-input-internal-mic",
);
const buds = source("bluez_input.1", "Buds", "bluetooth", "headset-input");
const speaker = source(
  "bluez_output.1.monitor",
  "Monitor of Buds",
  "bluetooth",
  "",
  "monitor",
);

test("a connected Bluetooth microphone comes before the built-in one", () => {
  assert.deepEqual(rank([builtIn, speaker, buds]), ["Buds", "Built-in"]);
});
test("the built-in microphone is used without Bluetooth", () => {
  assert.deepEqual(rank([builtIn]), ["Built-in"]);
});
test("without PulseAudio tools the default microphone is used", async () => {
  const missing = async () => {
    throw Error("ENOENT");
  };
  assert.deepEqual(await microphones(missing), { names: [], headset: null });
  const found = async () => ({ stdout: JSON.stringify([builtIn, buds]) });
  assert.deepEqual(await microphones(found), {
    names: ["Buds", "Built-in"],
    headset: "Buds",
  });
});
test("on a Mac, AirPods come before the built-in microphone", () => {
  assert.deepEqual(
    macMicrophones([
      "MacBook Pro Microphone (Built-in)",
      "Studio Display Microphone (USB)",
      "AirPods Pro (Bluetooth)",
    ]),
    {
      names: ["AirPods Pro (Bluetooth)", "MacBook Pro Microphone (Built-in)"],
      headset: "AirPods Pro (Bluetooth)",
    },
  );
});
test("on a Mac without a headset, the built-in microphone is used", () => {
  assert.deepEqual(
    macMicrophones([
      "MacBook Air Microphone (Built-in)",
      "MacBook Air Microphone (Built-in)",
    ]),
    { names: ["MacBook Air Microphone (Built-in)"], headset: null },
  );
});
test("on a Mac, unknown names leave the choice to macOS", () => {
  for (const labels of [[], [""], ["Microphone"], undefined, "x", [42]])
    assert.deepEqual(macMicrophones(labels), { names: [], headset: null });
});
