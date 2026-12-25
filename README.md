# GitHub Panel for Herdr

A pane for the [Herdr](https://herdr.dev) app that shows the focused
terminal's GitHub repository in three collapsible sections, top to bottom:
open pull requests, issue search and workflow runs (Actions), through the `gh`
CLI. `ctrl-shift-h` opens and closes it to the right of the focused pane, in
any layout.

<img src="preview.png" width="800" alt="GitHub Panel">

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
| Section header | Collapse or expand Pull requests / Issues / Actions (remembered) |
| Click a PR or issue | Show its description below it; click again to hide |
| Workflow chips in Actions | Show only that workflow's runs (remembered per repository); **All**, or the chosen chip again, shows every workflow |
| Click an Actions run | Show its jobs below it, and the steps of a running or failed job, updating while it runs; click again to hide |
| ↗ on a row | Open it in the browser (on a job: its log) |
| Open / Closed in the PR and Issues headers | Switch between open and closed (closed PRs include merged ones; the latest 50) |
| Issues search box | Enter searches with GitHub's issue search syntax (`label:bug crash`, `is:closed ...`); empty shows open issues; just a number (`371` or `#371`) shows that issue with its sub-issues as a tree, then a "Mentions #371" divider and the other issues the text search finds |
| Issue label | Searches for that label's issues (`label:"refactor"`) |
| 📌 next to the search box | Pin the typed search for this repository; click a pinned chip to run it, × to unpin; the first chip, **All**, is always there and clears the search |
| ◀ ▶ in the Issues header | Page through issues, 10 at a time |
| ◀ ▶ in the Actions header | Page back through older runs, 30 at a time |
| ↻ / × | Refresh every open section now / close the panel (in the panel's header, or in the pane header if its mod shows them) |

All open pull requests are listed. A running workflow shows a live `▶ 3m12s`
since it started (queued ones `queued 40s`); a stopped one shows how long ago
it ended and how long it took (`2h (1m30s)`). Actions takes the rest of the pane's height
and scrolls on its own.

**Updates.** The panel follows the repository of the focused terminal (while
the panel itself has focus it keeps the last one). Each repository's data is
cached while the panel is open, so switching back shows it at once and reloads
only what is stale. Open sections reload every 60 s, Actions every 10 s while
a run is queued or running, and everything reloads at once when an agent
working in that repository (Claude Code or any other) stops working — so the
PRs, issues and runs it just made show up by themselves.

## What it runs

- **Programs:** `gh repo view`, `gh api repos/<repo>/actions/runs`,
  `gh issue list`, `gh pr list` (all read-only), `git rev-parse`, and `open` / `xdg-open` / `cmd /c start` to open links.
- **Network:** only through `gh` (api.github.com).
- **Files:** none outside its own folder.

## Develop

```sh
node --test test/model.test.mjs
```

`mods/github-panel/model.js` holds the pure logic (run and check states,
relative times, search arguments) and has no Herdr imports.

How it's built and how it behaves: [RECIPE.md](RECIPE.md).
