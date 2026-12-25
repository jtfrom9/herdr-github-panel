# GitHub Panel

A pane that shows the focused terminal's GitHub repository: workflow runs,
issue search and open pull requests, through the `gh` CLI. `ctrl-shift-h`
toggles it to the right of the focused pane in any layout.

![GitHub Panel](preview.png)

## What you see

- **Header** (34px, `chrome`, bottom `border`): `owner/repo` (semibold,
  truncated; "GitHub" before one is found), then ↻ (refresh) and × (close),
  22px icon buttons. Left out when the layout's pane header shows them (below).
- **Pane header** (drawn by the layout's pane header mod, not by this one): the
  panel publishes `setShared("pane-header:github-panel", { title, icon, folder, actions })`
  ("GitHub", `icon.svg`, a one-color pull-request glyph, the followed
  terminal's folder, and one action: `refresh.svg` running
  `github-panel.refresh`, which every copy takes from `nextCommand()` and
  reloads its open sections) for a header mod that reads it; close is the
  header mod's own. Such a mod adds its name to the shared list
  `pane-header:readers`; the panel drops its own header when the layout's
  header mod (`headerMod`) is on it. Herdr's own `pane` mod isn't, and shows
  "github-panel".
- **Three sections**, top to bottom: Pull requests, Issues, Actions. Each has
  a 28px header band in a fixed color, whatever the theme (`BANDS`: Pull
  requests `#6e40c9`, Issues `#1a7f37`, Actions `#0969da`, darker while closed),
  with white text and controls (`ON_BAND`): ▾/▸, the title (13px semibold), the
  count in a dark pill (not for Actions), "…" while loading. While runs are going, the Actions band (open or closed) shows each of them in a dark pill, running ones then queued ones, newest first: its mark, title (shortened to fit) and live time (`queued 40s` while queued) (`activeSummary`). Clicking it collapses or expands the section. Pull
  requests and Issues headers end with an Open | Closed switch (10px; the
  chosen one lighter and semibold), remembered.
  - **Pull requests** (all open, up to 200; or the latest 50 closed, merged
    included): for open ones the checks rollup mark (✓ `ansi2` / ✕ `ansi1` /
    ● pending `working` / · none), else ⇡ merged (`ansi5`) or ✕ closed
    (`dim`); `#number`, title, age; then "merged" / "closed", or "draft" and
    the review decision (approved `ansi2`, changes `ansi1`, review
    `muted`), `branch · author`.
  - **Issues**: a 28px search box ("Search issues (Enter)") with 📌 beside it
    (pins the typed search; dimmed when empty or already pinned). Below it a
    row of 20px chips: **All** first, always there (no search; chosen when
    the query is empty), then the pinned searches (`accent` border and `selected` fill for the
    running one) with a × each. Then 10 issues a page; the header holds ◀ `page/pages` ▶. Each issue: ● open (`ansi2`) or
    ✓ closed (`ansi5`), `#number`, title, age; then up to four labels outlined
    in their GitHub color (clicking one searches `label:"name"`), and the
    author. An issue with sub-issues shows
    `sub done/total done` (`ansi2` when all are done). Searching just a number shows
    that issue (title semibold) and its sub-issues below it, each level
    indented 14px with ↳, in any state; then a `dim` "Mentions #n" divider
    row with a rule, and the text-search hits not in the tree. Pages count it all.
  - **Actions**: a row of chips like the Issues ones, **All** first, then each
    active workflow by name; the chosen one keeps only its runs, and choosing
    it again goes back to All. Then the runs, 30 a page (newest page first), the running and queued
    ones first within a page (`activeFirst`; a queued run with a running job counts); the
    header shows ◀ `page/pages` ▶. Each run: a mark by state (● running `working`, ○ queued,
    ✓ success `ansi2`, ✕ failure `ansi1`, ⊘ cancelled, – skipped), `#number` in
    `dim` (the workflow's run number; `#170·2` for a second attempt), the run
    title, then its time: running, an outlined pill in the state's color with
    the live time since it started (`▶ 3m12s`); queued, `queued 40s`; stopped,
    plain `dim` time since it ended and how long it took (`2h (1m30s)`).
    Second line: the state word, `workflow · branch · event`, and who ran it
    (`muted`). ↗ at the row's right opens the run on GitHub. GitHub keeps a run
    `queued` while any job waits for a runner, so a queued run's jobs are loaded
    too, and one with a running job shows as running.
- **PR and issue rows**: clicking one shows its description under it (in a
  `canvas` box, rendered as Markdown, selectable; template comments removed,
  "No description." when empty) and tints the row `selected`; ↗ at the row's
  right opens it in the browser.
- **Actions rows**: clicking one tints it `selected` and shows its jobs under
  it in a `canvas` box (11px): the state mark, the job name (semibold while
  running), steps done `4/7` (`muted`) while running, its time in `dim`
  (elapsed while running, how long it took once done, nothing while queued),
  and a small ↗ that opens the job's log. A running or failed job lists its
  steps below it (10px, indented 28px): mark, name, time; the running or
  failed step in `foreground`, the rest `dim`. "Loading jobs…", "No jobs" or
  the `gh` error otherwise.
- **Sizes**: open sections share the height 2:6:2 (Pull requests : Issues :
  Actions), each with its own scroll area. A section is never shorter than when
  empty (64 / 132 / 96px, header included) and never taller than its content,
  measured with `on_size_change` and divided by the zoom (`sectionSize`); the room it leaves goes to the
  others in the same proportion. Room nobody needs stays blank at the bottom.
  Heights can't be dragged.
- **Messages** in `dim` 12px: "Looking for the repository…",
  "Not a GitHub repository: <folder>" with gh's first error line, "Loading …",
  "No open pull requests" / "No issues match" / "No workflow runs", or the
  `gh` error for that section.

## How it behaves

- **Which repo:** the focused terminal pane's live folder (`panes()[].cwd`),
  on its space's machine; while focus is on a mod pane (this panel) the last
  terminal's location is kept. For a folder not seen before, `gh repo view
  --json nameWithOwner,url` and `git rev-parse --show-toplevel` run there once;
  the answer is kept per folder (a "not a repository" answer for 60 s).
- **Cache:** each repository's sections, issue and run pages and search are kept while
  the panel lives; switching to a repo shows its cache at once. A load still
  running when the panel moves on lands in its own repo's cache.
- **Refresh:** checked every 2 s, for open sections and always for Actions (its band shows the live run): a section reloads
  when it is older than 10 s (Actions while a run is running or queued) or
  60 s. When an agent pane (`status` not null) inside the repository's root
  goes from `working` to anything else, every open section reloads at once.
  ↻ reloads every open section; expanding a section loads it if it's stale; a
  new search, a pinned chip or the Open | Closed switch reloads that section
  (dropping what it showed) and returns Issues to page 1. While a run is going
  the panel redraws every 2 s so its time ticks. Pinned searches are stored per
  repository (`pins:<owner/repo>`), as is the chosen workflow's id
  (`workflow:<owner/repo>`); choosing one reloads Actions at page 1.
  Another run page is loaded when asked for, and refreshed like page 1. Loads never repeat within
  10 s unless forced.
- **Queries:**
  `gh pr list --state open --limit 200 --json number,title,state,author,headRefName,isDraft,reviewDecision,updatedAt,url,statusCheckRollup,body`
  (closed: `--state closed --limit 50`);
  issues: `--state open|closed` (the switch), plus `--search <query>` when
  there is one; `--state all` instead when the query names a state itself
  (`is:` / `state:` + open / closed / all); `--limit 100`, with `body`;
  a search that is only an issue number (`issueNumber`) instead reads
  `gh api repos/<repo>/issues/<n>` and, for each issue with sub-issues,
  `.../issues/<n>/sub_issues?per_page=100`, 4 levels deep and 300 issues at
  most, flattened parent-first by `treeRows` (`fromApiIssue` maps REST issues),
  alongside the usual issue search, merged by `withMentions`;
  runs: `gh api repos/<owner/repo>/actions/runs?per_page=30` (`gh run list`
  has no actor; `&page=<n>` from page 2, pages counted from `total_count`),
  mapped by `fromApiRuns`; who ran it is `triggering_actor`
  (the re-runner for a re-run), else `actor`; a stopped run's `updated_at`
  is when it ended; with a workflow chosen,
  `.../actions/workflows/<id>/runs?per_page=30`, so its runs show however old;
  the workflows: `.../actions/workflows?per_page=100`, mapped by
  `fromApiWorkflows`, read with the first load of Actions and each forced one;
  an open run's jobs: `gh api repos/<owner/repo>/actions/runs/<id>/jobs?per_page=100`
  (the latest attempt, steps included), mapped by `fromApiJobs`. They load
  when the run is opened, every 10 s while it is running or queued, and once
  more when its `updated_at` changes (it finished or was re-run); `jobsDue`
  decides. Open runs are forgotten when the panel moves to another repo.
- **Checks rollup:** any failed check or status (failure, timed out, startup
  failure, action required, cancelled; StatusContext FAILURE / ERROR) →
  failure; else any not completed or not SUCCESS → pending; else success;
  no checks → none.
- **Toggle:** `mod.open:github-panel` opens an invisible 1×1 window copy of
  the mod, which closes the shown tab's `github-panel` pane if it has one, or
  else runs `pane.split {direction: "right", mod: "github-panel"}`, then
  closes itself (so the next press opens it again). × closes the panel's own
  pane. When the pane it was split from closes and the panel is left alone in
  its tab, it closes itself within 2 s (`strandedPanes`), so the tab closes.

## Built from

- **Mod `github-panel`**, `mod.json`:
  `{ "place": "none", "title": "GitHub", "overlay": { "kind": "window", "frame": "none", "width": 1, "height": 1 } }`.
  One View with two roles: the pane copy (no props) and the toggle copy
  (`props().overlay`). Uses `spaces`, `panes`, `focused`, `exec`, `theme`,
  `run` (`pane.split`, `pane.close`), `props`, `closeOverlay`, `window`
  (platform); `InputState` / `Input` from gpui-base for the search box;
  `localStorage` for which sections are open, Open | Closed, the last query
  and pinned searches, and the chosen workflow;
  `TextView.markdown` for descriptions.
- **`model.js`**: `runState`, `anyActive`, `checksState`, `ago`, `issueArgs`,
  `prArgs`, `prMark`, `pageCount`, `pageOf`, `cleanBody`, `pinned`,
  `unpinned`, `span`, `runTime`, `activeSummary`, `activeFirst`, `runsArgs`, `fromApiRuns`, `workflowsArgs`, `fromApiWorkflows`, `jobsArgs`, `fromApiJobs`, `jobTime`,
  `stepsShown`, `stepProgress`, `jobsDue`, `strandedPanes`, `issueNumber`, `fromApiIssue`, `treeRows`,
  `sectionSize`, `headerMod`, `normPath`, `isUnder`, `agentsSettled`,
  `isStale`; no Herdr imports.
- **Keys** (`keys.json`): `global.ctrl-shift-h` → `mod.open:github-panel`.

## Watch out

- **`overflow_y_scrollbar()` wraps its element**, so flex sizing set on it
  never reaches the layout: size a plain outer box and fill it with an
  absolutely placed `overflow_y_scroll()` list plus `Scrollbar.vertical(id)`.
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
  repo's name and Pull requests, Issues, Actions top to bottom; again closes it.
- Section headers collapse and expand; Issues pages by 10 with ◀ ▶ (Actions by 30) and
  searches with Enter; 📌 pins a search and its chip runs it; Open | Closed
  switches PRs and issues; a PR or issue click shows its description, ↗ opens it.
- A running workflow's time counts up; a finished one says how long ago it
  ended and how long it took.
- Clicking a running run shows its jobs, and the running job's steps, updating
  as it goes; ↗ on the run or a job opens it on GitHub.
- Switching to another repo and back shows the first one's data at once.
- After an agent in the repo finishes (e.g. pushes or opens a PR), the panel
  shows the result within a few seconds.
- In a folder that isn't a GitHub repository, it says so.
- Closing the terminal beside the panel, when they are the tab's only panes,
  closes the panel and the tab.
- `node --test test/model.test.mjs` passes.
