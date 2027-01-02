// Whether a Mac is playing sound, such as a video or music. An open microphone
// hears that too. Only asks macOS whether a program plays, never what.
const code = (name) => Buffer.from(name).readUInt32BE();
const system = 1;

function coreAudio() {
  const ffi = require("koffi");
  const lib = ffi.load(
    "/System/Library/Frameworks/CoreAudio.framework/CoreAudio",
  );
  const Address = ffi.struct({
    selector: "uint32_t",
    scope: "uint32_t",
    element: "uint32_t",
  });
  const where = ffi.pointer(Address);
  const size = lib.func("AudioObjectGetPropertyDataSize", "int", [
    "uint32_t",
    where,
    "uint32_t",
    "const void *",
    ffi.out("uint32_t *"),
  ]);
  const data = lib.func("AudioObjectGetPropertyData", "int", [
    "uint32_t",
    where,
    "uint32_t",
    "const void *",
    ffi.inout("uint32_t *"),
    "void *",
  ]);
  // Every property used here is a number or a list of numbers.
  const read = (object, name) => {
    const address = { selector: code(name), scope: code("glob"), element: 0 };
    const length = [0];
    let error = size(object, address, 0, null, length);
    if (error) throw Error(`macOS has no ${name} (${error}).`);
    const buffer = Buffer.alloc(length[0]);
    error = length[0] && data(object, address, 0, null, length, buffer);
    if (error) throw Error(`macOS did not read ${name} (${error}).`);
    return Array.from({ length: length[0] >> 2 }, (_, i) =>
      buffer.readUInt32LE(i * 4),
    );
  };
  const named = ffi
    .load("/usr/lib/libproc.dylib")
    .func("proc_name", "int", ["int", "void *", "uint32_t"]);
  const program = (pid) => {
    const buffer = Buffer.alloc(64);
    return buffer.toString("utf8", 0, Math.max(0, named(pid, buffer, 64)));
  };
  return { read, program };
}

// Siri's listener follows whatever another program plays.
const silent = "corespeechd";

// `own` lists this app's processes. `api` is replaced in tests.
function watchSound(own = () => [process.pid], api = coreAudio()) {
  const { read, program } = api;
  return () => {
    const [speakers] = read(system, "dOut");
    if (!speakers || !read(speakers, "gone")[0]) return false;
    // The same device can be in use as a microphone. macOS 14.2 and later say
    // which programs play.
    let players;
    try {
      players = read(system, "prs#");
    } catch {
      return true;
    }
    const mine = new Set(own());
    return players.some((player) => {
      try {
        if (!read(player, "piro")[0]) return false;
        const [pid] = read(player, "ppid");
        return !mine.has(pid) && program(pid) !== silent;
      } catch {
        // It has just quit.
        return false;
      }
    });
  };
}
module.exports = { watchSound };
