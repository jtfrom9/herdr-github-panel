# GitHub Panel for Herdr

A pane for the [Herdr](https://herdr.dev) app that shows the focused
terminal's GitHub repository: workflow runs (Actions), issue search (Issues)
and open pull requests (PRs), through the `gh` CLI. `ctrl-shift-h` opens and
closes it to the right of the focused pane, in any layout.

<img src="preview.png" width="420" alt="GitHub Panel">

## Install

Needs the [GitHub CLI](https://cli.github.com) (`gh`), signed in.

Ask your agent in Herdr: *"Read ~/.config/herdr-app/AGENTS.md, then add the
mod at github.com/jtfrom9/herdr-github-panel"*, or by hand:

```sh
git clone https://github.com/jtfrom9/herdr-github-panel /tmp/herdr-github-panel
cp -R /tmp/herdr-github-panel/mods/github-panel ~/.config/herdr-app/mods/
herdr-app check ~/.config/herdr-app/mods/github-panel
```

Then merge `keys.json` into `~/.config/herdr-app/keys.json` (it adds
`ctrl-shift-h`).

## Use

| Key / action | What it does |
|---|---|
| `ctrl-shift-h` | Open the panel to the right of the focused pane; again to close it |
| Actions / Issues / PRs | Switch tabs (the last one is remembered) |
| Issues search box | Enter searches with GitHub's issue search syntax (`label:bug crash`, `is:closed ...`); empty shows open issues |
| Click a row | Open it in the browser |
| ↻ / × | Refresh now / close the panel |

The panel follows the repository of the focused terminal; while the panel
itself has focus it keeps showing the last one.

## What it runs

- **Programs:** `gh repo view`, `gh run list`, `gh issue list`, `gh pr list`
  (read-only), and `open` / `xdg-open` / `cmd /c start` to open links.
- **Network:** only through `gh` (api.github.com).
- **Files:** none outside its own folder.

## Develop

```sh
node --test test/model.test.mjs
```

`mods/github-panel/model.js` holds the pure logic (run and check states,
relative times, search arguments) and has no Herdr imports.

How it's built and how it behaves: [RECIPE.md](RECIPE.md).
