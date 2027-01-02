// Builds the Windows installer and ZIP, on Windows or from another system.
const { spawn } = require("node:child_process");
const { dirname, join } = require("node:path");
const { build } = require("../package.json");

(async () => {
  const env = { ...process.env };
  // On Windows, electron-builder starts this version of NSIS through a batch
  // file, and that breaks the quotes in its arguments. Use the program itself.
  if (process.platform === "win32" && !env.ELECTRON_BUILDER_NSIS_DIR) {
    const { getMakeNsisPath } = require("app-builder-lib/out/toolsets/windows");
    const makensis = await getMakeNsisPath(build.toolsets.nsis);
    env.ELECTRON_BUILDER_NSIS_DIR = join(dirname(makensis.path), "windows");
  }
  spawn(
    process.execPath,
    [
      require.resolve("electron-builder/cli.js"),
      ...["--win", "nsis", "zip", "--x64", "--publish", "never"],
      // Setup names its folder after this. Opensky uses "opensky", and two apps
      // in one folder would overwrite and uninstall each other.
      "--config.extraMetadata.name=aviator",
    ],
    { env, stdio: "inherit" },
  ).on("exit", (code) => (process.exitCode = code ?? 1));
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
