import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import GObject from 'gi://GObject';
import Meta from 'gi://Meta';
import Shell from 'gi://Shell';
import St from 'gi://St';

import {Extension} from 'resource:///org/gnome/shell/extensions/extension.js';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import * as PanelMenu from 'resource:///org/gnome/shell/ui/panelMenu.js';
import * as PopupMenu from 'resource:///org/gnome/shell/ui/popupMenu.js';

const BUS_NAME = 'org.gnome.Mutter.DisplayConfig';
const OBJECT_PATH = '/org/gnome/Mutter/DisplayConfig';
const METHOD_TEMPORARY = 1;

const ORIENTATIONS = [
    {label: 'Normal', transform: 0},
    {label: '90° — Portrait', transform: 1},
    {label: '180° — Upside down', transform: 2},
    {label: '270° — Portrait', transform: 3},
];

function getState() {
    return new Promise((resolve, reject) => {
        Gio.DBus.session.call(
            BUS_NAME, OBJECT_PATH, BUS_NAME, 'GetCurrentState',
            null, null, Gio.DBusCallFlags.NONE, -1, null,
            (connection, result) => {
                try {
                    resolve(connection.call_finish(result).recursiveUnpack());
                } catch (error) {
                    reject(error);
                }
            });
    });
}

function builtinConnector(monitors) {
    const builtin = monitors.find(([, , props]) => props['is-builtin']);
    if (builtin)
        return builtin[0][0];
    const knownPanel = monitors.find(([spec]) => /^(eDP|LVDS|DSI)-/.test(spec[0]));
    return knownPanel ? knownPanel[0][0] : null;
}

function buildConfig(state, transform) {
    const [serial, monitors, logical, properties] = state;
    const connector = builtinConnector(monitors);
    if (!connector)
        throw new Error('No built-in laptop display found');

    const modeIds = {};
    for (const [spec, modes] of monitors) {
        const current = modes.find(mode => mode[6]['is-current']) ??
            modes.find(mode => mode[6]['is-preferred']);
        if (!current)
            throw new Error(`No mode found for ${spec[0]}`);
        modeIds[spec[0]] = current[0];
    }

    const [builtin] = logical.filter(lm =>
        lm[5].some(spec => spec[0] === connector));
    if (!builtin)
        throw new Error('Built-in display has no logical monitor');

    const [x, y, scale, currentTransform] = builtin;
    const mode = monitors.find(([spec]) => spec[0] === connector)[1]
        .find(m => m[0] === modeIds[connector]);
    const size = t => (t === 1 || t === 3)
        ? [mode[2] / scale, mode[1] / scale]
        : [mode[1] / scale, mode[2] / scale];
    const [oldW, oldH] = size(currentTransform);
    const [newW, newH] = size(transform);
    const dx = newW - oldW;
    const dy = newH - oldH;

    const right = x + oldW;
    const bottom = y + oldH;
    const updated = logical.map(lm => {
        const isBuiltin = lm[5].some(spec => spec[0] === connector);
        const nx = !isBuiltin && lm[0] >= right ? lm[0] + dx : lm[0];
        const ny = !isBuiltin && lm[1] >= bottom ? lm[1] + dy : lm[1];
        return [
            nx, ny, lm[2],
            isBuiltin ? transform : lm[3],
            lm[4],
            lm[5].map(spec => [spec[0], modeIds[spec[0]], {}]),
        ];
    });

    return new GLib.Variant('(uua(iiduba(ssa{sv}))a{sv})', [
        serial,
        METHOD_TEMPORARY,
        updated,
        {'layout-mode': new GLib.Variant('u', properties['layout-mode'] ?? 1)},
    ]);
}

function applyConfig(state, transform) {
    const config = buildConfig(state, transform);
    return new Promise((resolve, reject) => {
        Gio.DBus.session.call(
            BUS_NAME, OBJECT_PATH, BUS_NAME, 'ApplyMonitorsConfig',
            config, null, Gio.DBusCallFlags.NONE, -1, null,
            (connection, result) => {
                try {
                    resolve(connection.call_finish(result));
                } catch (error) {
                    reject(error);
                }
            });
    });
}

const RotationIndicator = GObject.registerClass(
class RotationIndicator extends PanelMenu.Button {
    _init(extension) {
        super._init(0.0, 'Laptop Display Rotation');

        this.add_child(new St.Icon({
            icon_name: 'object-rotate-left-symbolic',
            style_class: 'system-status-icon',
        }));

        this._title = new PopupMenu.PopupMenuItem('Built-in display', {
            reactive: false,
            can_focus: false,
        });
        this.menu.addMenuItem(this._title);
        this.menu.addMenuItem(new PopupMenu.PopupSeparatorMenuItem());

        this._items = ORIENTATIONS.map(({label, transform}) => {
            const item = new PopupMenu.PopupMenuItem(label);
            item.connect('activate', () => extension.rotate(transform));
            this.menu.addMenuItem(item);
            return {item, transform};
        });
    }

    async refresh() {
        try {
            const state = await getState();
            const connector = builtinConnector(state[1]);
            const logical = state[2].find(lm =>
                lm[5].some(spec => spec[0] === connector));
            const transform = logical ? logical[3] : 0;

            this._title.label.text = connector
                ? `Built-in display (${connector})`
                : 'No built-in display found';
            for (const {item, transform: value} of this._items)
                item.setOrnament(value === transform
                    ? PopupMenu.Ornament.CHECK
                    : PopupMenu.Ornament.HIDDEN);
        } catch (error) {
            this._title.label.text = `Rotation unavailable: ${error.message}`;
        }
    }
});

export default class LaptopRotationExtension extends Extension {
    enable() {
        const schemaDirectory = this.dir.get_child('schemas');
        const schemaSource = Gio.SettingsSchemaSource.new_from_directory(
            schemaDirectory.get_path(),
            Gio.SettingsSchemaSource.get_default(),
            false);
        const schema = schemaSource.lookup(
            'org.gnome.shell.extensions.screenrotate', true);
        this._settings = new Gio.Settings({settings_schema: schema});

        this._indicator = new RotationIndicator(this);
        Main.panel.addToStatusArea(this.uuid, this._indicator);

        Main.wm.addKeybinding(
            'rotate-cycle', this._settings, Meta.KeyBindingFlags.NONE,
            Shell.ActionMode.NORMAL | Shell.ActionMode.OVERVIEW,
            () => this.cycle());

        this._signalId = Gio.DBus.session.signal_subscribe(
            BUS_NAME, BUS_NAME, 'MonitorsChanged', OBJECT_PATH,
            null, Gio.DBusSignalFlags.NONE,
            () => this._indicator.refresh());

        this._indicator.refresh();
    }

    disable() {
        Gio.DBus.session.signal_unsubscribe(this._signalId);
        this._signalId = 0;
        Main.wm.removeKeybinding('rotate-cycle');
        this._indicator.destroy();
        this._indicator = null;
        this._settings = null;
    }

    async rotate(transform) {
        try {
            await applyConfig(await getState(), transform);
            await this._indicator.refresh();
        } catch (error) {
            console.error(`Laptop Display Rotation: ${error.message}`);
            Main.notify('Laptop Display Rotation', error.message);
            await this._indicator.refresh();
        }
    }

    async cycle() {
        try {
            const state = await getState();
            const connector = builtinConnector(state[1]);
            const logical = state[2].find(lm =>
                lm[5].some(spec => spec[0] === connector));
            const current = logical ? logical[3] : 0;
            await this.rotate((current % 4 + 1) % 4);
        } catch (error) {
            console.error(`Laptop Display Rotation: ${error.message}`);
        }
    }
}
