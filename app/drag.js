// Hyprland ignores the window's own drag regions, and a Mac and Windows swallow
// every click in them, such as the one on the logo that opens the bar. Report
// the press, the movement and the release, and let the main process move it.
function dragByHand() {
  document.documentElement.classList.add("movable");
  for (const handle of [$("command"), document.querySelector("header")]) {
    let pointer = null;
    const end = (e) => {
      if (e.pointerId !== pointer) return;
      pointer = null;
      sky.send("drag", "end");
    };
    handle.addEventListener("pointerdown", (e) => {
      if (
        pointer !== null ||
        e.button !== 0 ||
        e.target.closest(
          "button, input, textarea, select, summary, a, label, [role=button]",
        )
      )
        return;
      pointer = e.pointerId;
      handle.setPointerCapture(pointer);
      sky.send("drag", "start");
    });
    handle.addEventListener("pointermove", (e) => {
      if (e.pointerId === pointer) sky.send("drag", "move");
    });
    handle.addEventListener("pointerup", end);
    handle.addEventListener("pointercancel", end);
    handle.addEventListener("lostpointercapture", end);
  }
}
