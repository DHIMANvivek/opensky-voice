// Hold a mouse button and move, which wlrctl can't do. This talks to the
// compositor directly, with its virtual pointer protocol, for one drawing at a
// time. It only sends numbers, so no input device or extra program is needed.
const net = require("node:net");
const path = require("node:path");
const { setTimeout: wait } = require("node:timers/promises");

const LEFT = 0x110;
const manager = "zwlr_virtual_pointer_manager_v1";
const uint = (n) => {
  const b = Buffer.alloc(4);
  b.writeUInt32LE(n >>> 0);
  return b;
};
const string = (text) => {
  const raw = Buffer.from(text + "\0");
  return Buffer.concat([
    uint(raw.length),
    raw,
    Buffer.alloc((4 - (raw.length % 4)) % 4),
  ]);
};
const request = (id, opcode, ...args) => {
  const body = Buffer.concat(args);
  return Buffer.concat([
    uint(id),
    uint(((body.length + 8) << 16) | opcode),
    body,
  ]);
};

// A pointer bound to one output. Positions are shares of it, from 0 to 1.
async function openPointer(output, env = process.env, limit = 2000) {
  const socket = net.connect(
    path.resolve(env.XDG_RUNTIME_DIR || "/", env.WAYLAND_DISPLAY || ""),
  );
  const globals = [],
    names = new Map(),
    syncs = new Map();
  let failed,
    next = 3,
    data = Buffer.alloc(0);
  const fail = (message) => {
    failed ??= Error(message);
    for (const { reject } of syncs.values()) reject(failed);
    syncs.clear();
  };
  socket.on("error", () => fail("Could not reach the desktop’s pointer."));
  socket.on("close", () => fail("The desktop closed the pointer."));
  socket.on("data", (chunk) => {
    data = Buffer.concat([data, chunk]);
    while (data.length >= 8) {
      const id = data.readUInt32LE(0),
        size = data.readUInt32LE(4) >>> 16,
        opcode = data.readUInt32LE(4) & 0xffff;
      if (size < 8) return socket.destroy();
      if (data.length < size) return;
      const body = data.subarray(8, size);
      data = data.subarray(size);
      const text = (at) =>
        body.toString("utf8", at + 4, at + 3 + body.readUInt32LE(at));
      if (id === 1 && opcode === 0) fail("The desktop refused the pointer.");
      else if (id === 2 && opcode === 0) {
        const kind = text(4);
        globals.push({
          name: body.readUInt32LE(0),
          kind,
          version: body.readUInt32LE(body.length - 4),
        });
      } else if (syncs.has(id)) {
        syncs.get(id).resolve();
        syncs.delete(id);
      } else if (names.has(id) && opcode === 4) names.set(id, text(0));
    }
  });
  const send = (...args) => {
    if (failed) throw failed;
    socket.write(request(...args));
  };
  // Resolves once the compositor has handled everything sent so far.
  const sync = () => {
    if (failed) return Promise.reject(failed);
    const id = next++;
    const done = Promise.withResolvers();
    const timer = setTimeout(
      () => fail("The desktop’s pointer didn’t answer."),
      limit,
    );
    syncs.set(id, done);
    send(1, 0, uint(id));
    return done.promise.finally(() => clearTimeout(timer));
  };
  const bind = ({ name, kind }, version) => {
    const id = next++;
    send(2, 0, uint(name), string(kind), uint(version), uint(id));
    return id;
  };
  try {
    send(1, 1, uint(2));
    await sync();
    const virtual = globals.find((g) => g.kind === manager && g.version >= 2);
    const seat = globals.find((g) => g.kind === "wl_seat");
    if (!virtual || !seat) throw Error("This desktop can’t draw.");
    for (const g of globals)
      if (g.kind === "wl_output" && g.version >= 4) names.set(bind(g, 4), "");
    const parent = bind(virtual, 2);
    const seatId = bind(seat, 1);
    await sync();
    const screen = [...names].find(([, name]) => name === output)?.[0];
    if (!screen) throw Error("Display changed. Ask again.");
    const id = next++;
    send(parent, 2, uint(seatId), uint(screen), uint(id));
    const now = () => uint(performance.now());
    const extent = 1 << 20;
    const at = (n) => uint(Math.min(extent - 1, Math.max(0, n * extent)));
    return {
      move(x, y) {
        send(id, 1, now(), at(x), at(y), uint(extent), uint(extent));
        send(id, 4);
      },
      button(down) {
        send(id, 2, now(), uint(LEFT), uint(down ? 1 : 0));
        send(id, 4);
      },
      sync,
      close() {
        if (!failed) send(id, 8);
        socket.end();
      },
    };
  } catch (e) {
    socket.destroy();
    throw e;
  }
}

// "100,200 300,200; 400,400 500,500": a list of points for each line, with
// positions from 0 to 1000. The button is up between lines.
const most = 600;
function strokes(text) {
  if (typeof text !== "string" || text.length > 8000)
    throw Error("Invalid drawing");
  const lines = text
    .split(";")
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line) =>
      line.split(/\s+/).map((pair) => {
        const point = /^(\d{1,4}(?:\.\d+)?),(\d{1,4}(?:\.\d+)?)$/.exec(pair);
        if (!point || +point[1] > 1000 || +point[2] > 1000)
          throw Error("Invalid drawing");
        return [+point[1], +point[2]];
      }),
    );
  if (!lines.length || lines.flat().length > most)
    throw Error("Invalid drawing");
  return lines;
}

// Apps read the pointer about once per frame. Wait that long at every point, or
// corners get cut off. `check` throws when the person has stopped the request.
async function draw(pointer, lines, check, delay = wait) {
  let down = false;
  const put = ([x, y]) => pointer.move(x / 1000, y / 1000);
  try {
    for (const [first, ...rest] of lines) {
      await check(first);
      put(first);
      await delay(25);
      pointer.button((down = true));
      await delay(20);
      let last = first;
      for (const point of rest.length ? rest : [first]) {
        await check(point);
        const steps = Math.ceil(
          Math.hypot(point[0] - last[0], point[1] - last[1]) / 25,
        );
        for (let i = 1; i < steps; i++) {
          put(last.map((n, k) => n + ((point[k] - n) * i) / steps));
          await delay(6);
        }
        put(point);
        await delay(18);
        last = point;
      }
      pointer.button((down = false));
      await delay(20);
    }
  } finally {
    // Never leave the button held, whatever went wrong.
    if (down) pointer.button(false);
  }
  await pointer.sync();
}
module.exports = { openPointer, strokes, draw };
