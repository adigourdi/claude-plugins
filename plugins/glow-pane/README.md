# glow-pane

A [Claude Code](https://code.claude.com) mod that opens markdown files in a side pane, rendered by your own
[glow](https://github.com/charmbracelet/glow). Click a `.md` path in the conversation and read it beside the chat,
looking the way it does when you run `glow` yourself.

## Install

In a terminal:

```bash
claude plugin marketplace add adigourdi/claude-plugins
claude plugin install glow-pane@adigourdi
```

The plugin installs for all your projects and loads in new sessions.

### Requirements

- `glow` on your `PATH` ([how to install it](https://github.com/charmbracelet/glow#installation)). Without it the mod
  turns itself off (no command, no links, no pane) and says so in one line at startup. After installing glow, start a
  new session.
- Claude Code 2.1.287 or later, the release that brought mods.
- The fullscreen layout (`/tui fullscreen`) for clicks. `/glow` works in either layout.

Developed and tested on Linux with Claude Code 2.1.353 and glow 3.1.0. macOS and Windows are untested.

## Use

| Do this | Result |
|---------|--------|
| Click a `.md` path in a reply | Opens the file; only paths that exist become links |
| Click `open in glow` under a Read, Write or Edit row | Opens that file |
| `/glow <path>` | Opens any file; `/glow` alone reopens the last one |
| `f` | Switches between the side pane and the full window |
| `Esc`, `q` or the `✕` | Closes the pane |

The pane redraws when the file changes on disk.

## Differences from glow in a terminal

- **Style:** the pane uses the `style` in your `glow.yml`. `auto` means dark here, because glow cannot detect the
  background from a pane; set `style: light` if your terminal is light.
- **Width:** the pane uses the `width` in your `glow.yml`, or up to 120 columns when it is 0, and never more than the
  pane has. Claude Code limits a side pane to 45% of the window; `f` gives it all of it.
- **Narrow windows:** below 110 columns Claude Code places the pane above the prompt.
- **Images** are not drawn.

## What it can reach

It reads markdown files whose paths are in the conversation or that you open, reads your `glow.yml`, and runs `glow`.
It writes no files and makes no network requests.

## License

[MIT](LICENSE)
