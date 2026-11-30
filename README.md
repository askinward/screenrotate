# Laptop Display Rotation

A GNOME Shell extension that rotates the built-in laptop display to **Normal**,
**90°**, **180°** or **270°** from a top-bar indicator, or with
`Super+Shift+R` to cycle through them.

Source: https://github.com/askinward/screenrotate

## Behavior

- The built-in panel is detected with mutter's `is-builtin` property (falling
  back to `eDP-`/`LVDS-`/`DSI-` connector names).
- Only that monitor's transform is changed. Positions, scales, primary flags,
  modes and external monitors are preserved.
- The config is applied with `ApplyMonitorsConfig` method `TEMPORARY`, so
  `~/.config/monitors.xml` is untouched and mutter's 20-second confirmation
  timer is not armed. The rotation lasts for the session.
- Requires GNOME Shell 45–51 on Wayland or X11 (uses mutter's D-Bus API).

## Install from source

```sh
mkdir -p ~/.local/share/gnome-shell/extensions
cp -r . ~/.local/share/gnome-shell/extensions/screenrotate@askinward
gnome-extensions enable screenrotate@askinward
glib-compile-schemas ~/.local/share/gnome-shell/extensions/screenrotate@askinward/schemas
```

Log out and back in once for GNOME Shell to discover the extension.

## Build the extension bundle

```sh
gnome-extensions pack --force \
  --extra-source=LICENSE \
  --extra-source=README.md \
  --out-dir=. .
```

This creates `screenrotate@askinward.shell-extension.zip` for upload to
extensions.gnome.org.

## Keyboard shortcut

Change `rotate-cycle` in `org.gnome.shell.extensions.screenrotate` (or with the
GNOME Keyboard Shortcuts settings if the extension exposes it) to rebind the
cycle action.

## License

GPL-3.0-or-later. See [LICENSE](LICENSE).
