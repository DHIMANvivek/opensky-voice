const { contextBridge, ipcRenderer: ipc } = require("electron");
contextBridge.exposeInMainWorld("sky", {
  on: (name, fn) => {
    if (["ui", "mark", "clear"].includes(name))
      ipc.on(name, (_, ...args) => fn(...args));
  },
  send: (name, ...args) => {
    if (
      [
        "resize",
        "drag",
        "stop",
        "hide",
        "result",
        "audio",
        "cover",
        "command",
        "warm",
        "talk",
        "talkDone",
        "talkFailed",
        "openLink",
      ].includes(name)
    )
      ipc.send(name, ...args);
  },
  invoke: (name, ...args) => {
    if (
      [
        "voice",
        "microphones",
        "save",
        "settings",
        "checkUpdates",
        "automaticUpdates",
        "pointerMode",
        "account",
        "aiModels",
        "useModel",
        "routerModels",
        "gatewayModels",
        "localModels",
        "localSetup",
        "localGuide",
        "permissions",
        "testScreen",
        "getKey",
      ].includes(name)
    )
      return ipc.invoke(name, ...args);
  },
});
