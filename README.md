# Motion for bb

Softer transitions for [bb](https://getbb.app), without making it slower.

- **Soft hover.** Sidebar rows, settings rows and buttons fade into their hover colour (100–120 ms) instead of snapping to it. Selecting, opening or checking something still shows at once.
- **Gentle menus.** Menus, popovers, selects and tooltips grow from the button that opened them, with less zoom and a shorter slide, on an ease-out curve (180 ms).
- **Fade in pages.** A thread, or a page such as Settings, fades in from 40% when you open it (150 ms). Moving between Settings sections, streaming replies and scrolling never animate.
- **Smooth typing.** The text cursor glides to its next spot (70 ms) as you type or move it, instead of jumping. It jumps when you type faster than that, and when it moves to another line, so it never falls behind your text. While you select text or compose with an input method, bb's own cursor shows.

Clicks never wait for an animation. Everything is off when your system asks for reduced motion.

## Install

```sh
bb plugin install git:https://github.com/humanbeeng/bb-motion.git@main --yes
```

## Settings

Each group has its own switch in **Settings → Appearance**, under Fonts, and in **Settings → Plugins → Motion**, or from a terminal:

```sh
bb plugin config motion set hover false
bb plugin config motion set menus false
bb plugin config motion set pages false
bb plugin config motion set typing false
```

A change reaches every open bb window without a reload.

## How it works

The plugin adds one `<style>` to each bb window, plus a one-line rule of its own while Smooth typing is on. It only changes colour, opacity and transform timings, and it targets the hooks bb itself relies on (data attributes, Radix's popper wrapper, bb's own row classes). If a bb update renames one, that element keeps bb's own motion.

Smooth typing draws its own 1 px cursor over the focused text field and hides the native one only while it can place its own exactly. In any case it can't (a selection, an input method, a field type it doesn't measure, a spot covered by something else), the native cursor comes back.

## Development

```sh
npm install
npm test
bb plugin build
```

## License

MIT
