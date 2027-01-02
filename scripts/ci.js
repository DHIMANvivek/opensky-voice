// node scripts/ci.js <npm script> [arguments]
// Runs a check on GitHub and, if it fails, shows why on the page of the run.
const { spawn } = require("node:child_process");
const [script, ...args] = process.argv.slice(2);
if (!/^[a-z:]+$/.test(script || "")) throw Error("Name an npm script.");
const windows = process.platform === "win32";
const child = spawn(
  windows ? "npm.cmd" : "npm",
  ["run", script, ...(args.length ? ["--", ...args] : [])],
  // npm is a batch file on Windows, and those need a shell.
  { shell: windows, stdio: ["ignore", "pipe", "pipe"] },
);
let output = "";
for (const [from, to] of [
  [child.stdout, process.stdout],
  [child.stderr, process.stderr],
])
  from.setEncoding("utf8").on("data", (text) => {
    to.write(text);
    output = (output + text).slice(-400000);
  });
child.on("close", (code) => {
  process.exitCode = code ?? 1;
  if (!process.exitCode) return;
  // node --test repeats what failed at the end.
  const failed = output.lastIndexOf("failing tests:");
  const reason = failed < 0 ? output.slice(-6000) : output.slice(failed);
  const message = reason
    .replace(/\u001b\[[0-9;]*m/g, "")
    .slice(0, 12000)
    .replaceAll("%", "%25")
    .replaceAll("\r", "")
    .replaceAll("\n", "%0A");
  console.log(`\n::error title=npm run ${script}::${message}`);
});
