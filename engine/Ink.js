// INK — a name on a block of its player's own colour, in lettering that reads on it.
// On its own (no three.js, no imports) so any screen can use it: StageKit's HUDs and
// name tags, the final score, the course map, an app's own menus.

/** Near-black on a light colour, white on a dark one: whichever stands out more. */
export function inkOn(color) {
    const hex = typeof color === 'number' ? color : parseInt(String(color || '#888888').replace('#', ''), 16) || 0;
    const [r, g, b] = [hex >> 16 & 255, hex >> 8 & 255, hex & 255].map(v => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; });
    const L = 0.2126 * r + 0.7152 * g + 0.0722 * b;
    return (L + 0.05) / 0.058 >= 1.05 / (L + 0.05) ? '#14101c' : '#ffffff';
}

/** The block's look, as inline CSS, for a colour as CSS. A dark edge, so it stands out on any floor. */
export const chipCss = css => `display:inline-block;background:${css};color:${inkOn(css)};text-shadow:none;letter-spacing:.5px;` +
    'padding:0 .42em;border-radius:.42em;box-shadow:0 0 0 2px rgba(10,8,18,.72);white-space:nowrap;';
