# GitHub Panel

A pane that shows the focused terminal's GitHub repository: workflow runs,
issue search and open pull requests, through the `gh` CLI. `ctrl-shift-h`
toggles it to the right of the focused pane in any layout.

![GitHub Panel](preview.png)

## What you see

- **Header** (34px, `chrome`, bottom `border`): `owner/repo` (semibold,
  truncated; "GitHub" before one is found), "…" while loading, then ↻
  (refresh) and × (close), 22px icon buttons.
- **Tabs** (30px): Actions, Issues, PRs at 12px; the shown one is
  `foreground` with a 2px `accent` underline, the others `muted`.
- **Rows** (click opens the URL), two lines each, bottom `border`:
  - **Actions** (last 30 runs): a mark colored by state (● running in
    `working`, ○ queued, ✓ success `ansi2`, ✕ failure `ansi1`, ⊘ cancelled,
    – skipped), the run title, its age ("5m", "3h", "2d"); then the state word,
    `workflow · branch · event` in `dim`.
  - **Issues**: a 30px search box above the list ("Search issues (Enter)").
    Each issue: ● open (`ansi2`) or ✓ closed (`ansi5`), `#number`, title, age;
    then up to four labels outlined in their GitHub color, and the author.
  - **PRs** (open, up to 30): the checks rollup mark (✓ / ✕ / ● pending /
    · none), `#number`, title, age; then "draft", the review decision
    (approved `ansi2`, changes `ansi1`, review `muted`), `branch · author`.
- **Messages** in `dim` 12px: "Looking for the repository…",
  "Not a GitHub repository: <folder>" with gh's first error line, "Loading …",
  "No workflow runs" / "No issues match" / "No open pull requests", or the
  `gh` error for that tab.

## How it behaves

- **Which repo:** the focused terminal pane's live folder (`panes()[].cwd`),
  on its space's machine; while focus is on a mod pane (this panel) the last
  terminal's location is kept. `gh repo view --json nameWithOwner,url` runs in
  that folder whenever the location changes, and every tab's data is reset.
- **Refresh:** checked every 2 s; the shown tab reloads when it is older than
  10 s (Actions while a run is running or queued) or 60 s (otherwise). ↻
  reloads at once; switching tabs loads a tab that has no data yet.
- **Queries:**
  `gh run list --limit 30 --json databaseId,displayTitle,status,conclusion,workflowName,headBranch,event,createdAt,url`;
  `gh pr list --state open --limit 30 --json number,title,author,headRefName,isDraft,reviewDecision,updatedAt,url,statusCheckRollup`;
  issues: empty query → `--search is:open`; otherwise `--search <query>` with
  `--state open`, or `--state all` when the query names a state itself
  (`is:` / `state:` + open / closed / all). Limit 50.
- **Checks rollup:** any failed check or status (failure, timed out, startup
  failure, action required, cancelled; StatusContext FAILURE / ERROR) →
  failure; else any not completed or not SUCCESS → pending; else success;
  no checks → none.
- **Toggle:** `mod.open:github-panel` opens an invisible 1×1 window copy of
  the mod, which closes the shown tab's `github-panel` pane if it has one, or
  else runs `pane.split {direction: "right", mod: "github-panel"}`, then
  closes itself (so the next press opens it again). × closes the panel's own
  pane.

## Built from

- **Mod `github-panel`**, `mod.json`:
  `{ "place": "none", "title": "GitHub", "overlay": { "kind": "window", "frame": "none", "width": 1, "height": 1 } }`.
  One View with two roles: the pane copy (no props) and the toggle copy
  (`props().overlay`). Uses `spaces`, `panes`, `focused`, `exec`, `theme`,
  `run` (`pane.split`, `pane.close`), `props`, `closeOverlay`, `window`
  (platform); `InputState` / `Input` from gpui-base for the search box;
  `localStorage` for the shown tab and the last query.
- **`model.js`**: `runState`, `anyActive`, `checksState`, `ago`, `issueArgs`;
  no Herdr imports.
- **Keys** (`keys.json`): `global.ctrl-shift-h` → `mod.open:github-panel`.

## Watch out

- **Write `mod.json` before `main.js`.** A mod folder without
  `"place": "none"` gets docked into the shown layout.
- **The folder comes from Herdr.** If a terminal's foreground process never
  changes folder (a wrapper such as Windows' MSYS2 `env.exe`), `cd` goes
  unseen and the panel shows the start folder's repo.
- **`gh` must be on the PATH Herdr's core starts programs with**, and signed in.
- **Pane splits fail while a layout terminal block is focused** (layouts
  that compose terminals themselves); focus a tab pane first.

## Done when

- `herdr-app check mods/github-panel` passes.
- `ctrl-shift-h` in a repo's terminal opens the panel on the right with the
  repo's name; again closes it.
- Actions lists recent runs with their states and refreshes every 10 s while
  one is running; Issues searches with Enter; PRs shows checks and reviews.
- Clicking a row opens it in the browser.
- In a folder that isn't a GitHub repository, it says so.
- `node --test test/model.test.mjs` passes.
