-- Copy the lines you want into ~/.config/hypr/bindings.lua.
-- Change the chords if your keymap already uses them.
o.bind("SUPER + ALT + O", "Open Opensky", "opensky")
o.bind("SUPER + ALT + ESCAPE", "Stop Opensky", "opensky --stop")

hl.window_rule({
    name = "opensky-bar",
    match = { title = "^Aviator$" },
    float = true,
    pin = true,
    move = { "monitor_w * 0.5 - window_w * 0.5", 40 },
})
hl.window_rule({
    name = "opensky-annotations",
    match = { title = "^Aviator Overlay$" },
    float = true,
    no_focus = true,
    no_initial_focus = true,
    move = { 0, 0 },
    size = { "monitor_w", "monitor_h" },
})

-- Left Alt: tap to open Opensky, hold to talk, let go to send. A running Opensky
-- listens for these events itself. The last part starts it if it is closed, and
-- Hyprland skips that one when Alt was used with another key, such as Alt + Tab.
local opensky_alt = false
o.bind("Alt_L", "Opensky (tap to open, hold to talk)", function()
  opensky_alt = true
  hl.dispatch(hl.dsp.event("opensky-talk-down"))
end)
o.bind("Alt_L", "Send to Opensky (let go)", function()
  hl.dispatch(hl.dsp.event("opensky-talk-up"))
end, { release = true, transparent = true, ignore_mods = true, non_consuming = true })
o.bind("Alt_L", "Open Opensky (after a tap)", function()
  if opensky_alt then
    hl.dispatch(hl.dsp.event("opensky-talk-tap"))
    hl.exec_cmd("pgrep -x opensky >/dev/null || opensky")
  end
  opensky_alt = false
end, { release = true, ignore_mods = true, non_consuming = true })
