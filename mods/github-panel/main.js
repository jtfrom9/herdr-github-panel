// GitHub Panel: the focused terminal's repo on GitHub, in a pane — open pull requests,
// issue search (10 a page) and workflow runs (30 a page), in collapsible sections, through the `gh` CLI.
// Two roles:
//   pane copy     `pane.split {mod: "github-panel"}`: the panel;
//   overlay copy  `mod.open:github-panel` (a key): toggles the panel's pane in the shown tab,
//                 then closes itself. Invisible.
import { View, div } from "gpui-kit";
import { v_flex, h_flex, InputState, Input, TextView, Scrollbar } from "gpui-base";
import { spaces, panes, focused, exec, theme, run, props, settings, shared, setShared, closeOverlay, window, nextCommand, layout } from "herdr";
import { runState, anyActive, checksState, ago, issueArgs, prArgs, pageCount, pageOf, RUNS_PER_PAGE, cleanBody, normPath, agentsSettled, isStale, prMark, pinned, unpinned, runTime, activeSummary, activeFirst, sectionSize, headerMod, runsArgs, fromApiRuns, issueNumber, fromApiIssue, treeRows, withMentions, subsLabel, jobsArgs, fromApiJobs, jobTime, stepsShown, stepProgress, jobsDue, strandedPanes, withJobs, labelQuery, workflowsArgs, fromApiWorkflows } from "./model.js";

const MOD = "github-panel";
const PANE_HEADER = `pane-header:${MOD}`; // shared: what a pane header mod may show for this panel
const PANE_HEADER_READERS = "pane-header:readers"; // shared: header mods that show it, by name
const SECTIONS = ["prs", "issues", "actions"]; // top to bottom
const TITLES = { prs: "Pull requests", issues: "Issues", actions: "Actions" };
// Section header bands: fixed colors, so they stand out under any theme or layout.
const BANDS = {
  prs: { open: "#6e40c9", closed: "#43277a", hover: "#7d52d6" },
  issues: { open: "#1a7f37", closed: "#124d24", hover: "#218c41" },
  actions: { open: "#0969da", closed: "#0a3f80", hover: "#1f78e0" },
};
// Theme color names as used by the controls drawn on a band.
const ON_BAND = { foreground: "#ffffff", muted: "#ffffffe6", dim: "#ffffffbf", raised: "#ffffff33", selected: "#ffffff4d", canvas: "#00000040", border: "#ffffff59" };
const FAST_MS = 10000; // Actions while a run is going; also the least gap between loads
const SLOW_MS = 60000;
const TREE_DEPTH = 4;    // sub-issue levels followed under a searched issue
const TREE_MAX = 300;    // issues fetched for one tree at most
const RETRY_MS = 60000; // a folder found not to be a GitHub repo is asked again after this
const NONE = { data: {}, errors: {}, loading: {}, fetchedAt: {} };

// The last terminal location seen, kept while focus is on a mod pane (this panel itself).
let lastLocation = null;
function location() {
  const space = spaces().find((s) => s.active), f = focused();
  const pane = f?.pane ? panes().find((p) => p.pane === f.pane) : null;
  if (pane && pane.terminal === null && lastLocation) return lastLocation;
  const loc = { cwd: pane?.cwd || f?.cwd || space?.folder || null, on: space?.machine ?? null };
  if (f?.terminal) lastLocation = loc;
  return loc;
}

function ownPane() {
  const tab = focused()?.tab;
  return panes().find((p) => p.mod === MOD && p.tab === tab) ?? null;
}

function openUrl(url) {
  const p = window()?.platform;
  const [cmd, args] = p === "macos" ? ["open", [url]] : p === "windows" ? ["cmd", ["/c", "start", "", url]] : ["xdg-open", [url]];
  exec(cmd, args).catch(() => {});
}

async function gh(args, loc) {
  const r = await exec("gh", args, { cwd: loc.cwd, on: loc.on ?? undefined, timeout: 30000 });
  if (r.code !== 0) throw new Error((r.stderr || r.stdout).trim().split("\n")[0] || `gh exited ${r.code}`);
  return JSON.parse(r.stdout || "null");
}

const RUN_TONE = { running: "working", queued: "dim", success: "ansi2", failure: "ansi1", cancelled: "dim", skipped: "dim" };
const RUN_MARK = { running: "●", queued: "○", success: "✓", failure: "✕", cancelled: "⊘", skipped: "–" };
const CHECK_TONE = { success: "ansi2", failure: "ansi1", pending: "working", none: "dim", merged: "ansi5", closed: "dim" };
const CHECK_MARK = { success: "✓", failure: "✕", pending: "●", none: "·", merged: "⇡", closed: "✕" };
const REVIEW = { APPROVED: ["approved", "ansi2"], CHANGES_REQUESTED: ["changes", "ansi1"], REVIEW_REQUIRED: ["review", "muted"] };

// ["issue-tree", repo, number, ...gh issue list args]: the tree, then the other hits.
async function numberSearch([, repo, number, ...search], at) {
  const [tree, found] = await Promise.all([issueTree(repo, Number(number), at), gh(search, at)]);
  return withMentions(tree, found, number);
}

// An issue and its sub-issues, TREE_DEPTH levels down and TREE_MAX issues at most, as rows
// with depths (parent first).
async function issueTree(repo, number, at) {
  let left = TREE_MAX;
  const grow = async (issue, depth) => {
    const node = { issue, children: [] };
    if (!issue.subs || depth >= TREE_DEPTH || left <= 0) return node;
    const subs = await gh(["api", `repos/${repo}/issues/${issue.number}/sub_issues?per_page=100`], at);
    for (const r of (subs ?? []).slice(0, left)) {
      left--;
      node.children.push(await grow(fromApiIssue(r), depth + 1));
    }
    return node;
  };
  left--;
  return treeRows(await grow(fromApiIssue(await gh(["api", `repos/${repo}/issues/${number}`], at)), 0));
}

export default class GithubPanel extends View {
  init(_props, cx) {
    const p = props() ?? {};
    if (p.overlay) {
      this.toggle = true;
      cx.timer.after(0, () => {
        const own = ownPane();
        if (own) run("pane.close", { pane: own.pane });
        else run("pane.split", { direction: "right", mod: MOD });
        closeOverlay(p.overlay);
      });
      return;
    }
    let open = {};
    try { open = JSON.parse(localStorage.getItem("open") ?? "{}"); } catch {}
    this.open = { prs: open.prs ?? true, issues: open.issues ?? true, actions: open.actions ?? true };
    this.contentH = {}; // each section's content height as last laid out, in window px
    this.expanded = new Set(); // "pr-12", "issue-34": rows showing their description
    this.runsOpen = new Set(); // workflow run ids showing their jobs
    this.folders = new Map();  // folder|machine -> { repo, root } or { error, at }
    this.cache = new Map();    // owner/repo -> its sections' data, kept while the panel lives
    this.cur = null;           // the shown repo's cache entry
    this.repo = null; this.root = null; this.error = null; this.context = null;
    this.statuses = new Map(); // agent status by terminal, to see agents finish
    this.query = localStorage.getItem("query") ?? "";
    let state = {};
    try { state = JSON.parse(localStorage.getItem("state") ?? "{}"); } catch {}
    this.state = { prs: state.prs === "closed" ? "closed" : "open", issues: state.issues === "closed" ? "closed" : "open" };
    this.input = InputState.new({ placeholder: "Search issues (Enter) — e.g. label:bug crash", value: this.query });
    this.input.on("submit", (_e, cx) => {
      this.search(this.input.value(), cx);
    });
    this.tick(cx);
    cx.timer.every(2000, (cx) => this.tick(cx));
    // the pane header's refresh button
    cx.spawn(async (cx) => {
      for (;;) {
        if (await nextCommand() === "refresh") this.refreshAll(cx);
        cx.notify();
      }
    });
  }

  // The shown repo's sections (empty while none is shown).
  get data() { return (this.cur ?? NONE).data; }
  get errors() { return (this.cur ?? NONE).errors; }
  get loading() { return (this.cur ?? NONE).loading; }
  get page() { return this.cur?.page ?? 0; }
  set page(n) { if (this.cur) this.cur.page = n; }

  // Close a panel left alone in its tab; follow the focused terminal's repo; refresh at
  // once when an agent working in it stops, else each open section when it's due.
  tick(cx) {
    // the pane this panel was split from has closed: close the panel so the tab closes too
    for (const pane of strandedPanes(panes(), MOD)) run("pane.close", { pane });
    const loc = location();
    const context = JSON.stringify(loc);
    if (context !== this.context) { this.context = context; this.switchTo(loc, context, cx); }
    // every copy follows the same terminal, so they all publish the same folder
    // and a refresh button, which sends `github-panel.refresh` back to every copy
    const head = shared(PANE_HEADER);
    if (head?.folder !== loc.cwd || !head?.actions) setShared(PANE_HEADER, {
      title: "GitHub", icon: `mods/${MOD}/icon.svg`, folder: loc.cwd,
      actions: [{ id: "refresh", icon: `mods/${MOD}/refresh.svg`, command: `${MOD}.refresh`, label: "Refresh" }],
    });
    const look = agentsSettled(this.statuses, panes(), this.cur ? this.root : null);
    this.statuses = look.statuses;
    if (!this.cur) return;
    if (anyActive(this.data.actions ?? [])) cx.notify(); // running times tick, in the list and the band
    if (look.settled) { this.refreshAll(cx); return; }
    for (const s of SECTIONS) {
      if (!this.open[s] && s !== "actions") continue; // Actions' band shows its live run even closed
      const every = s === "actions" && anyActive(this.data.actions ?? []) ? FAST_MS : SLOW_MS;
      if (isStale(this.cur.fetchedAt[s], every)) this.load(s, cx, false);
    }
    this.loadJobs(cx);
  }

  // Load the jobs of the open runs, and of queued ones (see withJobs), that are due (see
  // jobsDue), into the shown repo's entry.
  loadJobs(cx) {
    const entry = this.cur, repo = this.repo?.nameWithOwner;
    if (!entry || !repo) return;
    entry.jobs ??= new Map(); // run id -> { list, error, loading, fetchedAt, updatedAt }
    for (const r of entry.data.actions ?? []) {
      if (!this.runsOpen.has(r.databaseId) && runState(r) !== "queued") continue;
      const had = entry.jobs.get(r.databaseId);
      if (!jobsDue(r, had, FAST_MS)) continue;
      const jobs = { list: had?.list ?? null, error: null, loading: true, fetchedAt: had?.fetchedAt, updatedAt: r.updatedAt };
      entry.jobs.set(r.databaseId, jobs);
      cx.spawn(async (cx) => {
        try {
          jobs.list = fromApiJobs(await gh(jobsArgs(repo, r.databaseId), { cwd: entry.cwd, on: entry.on }));
        } catch (e) {
          jobs.error = String(e.message ?? e);
        } finally {
          jobs.loading = false; jobs.fetchedAt = Date.now();
          cx.notify();
        }
      });
    }
  }

  toggleRun(id, cx) {
    if (this.runsOpen.has(id)) this.runsOpen.delete(id); else this.runsOpen.add(id);
    this.loadJobs(cx);
    cx.notify();
  }

  // Show a folder's repo: from what is already known, or by asking gh and git once.
  switchTo(loc, context, cx) {
    if (!loc.cwd) { this.show({ error: "No folder" }, cx); return; }
    const key = `${normPath(loc.cwd)}|${loc.on ?? ""}`;
    const known = this.folders.get(key);
    if (known && !(known.error && Date.now() - known.at >= RETRY_MS)) { this.show(known, cx); return; }
    this.cur = null; this.repo = null; this.error = null; cx.notify();
    cx.spawn(async (cx) => {
      let found;
      try {
        const repo = await gh(["repo", "view", "--json", "nameWithOwner,url"], loc);
        const top = await exec("git", ["rev-parse", "--show-toplevel"], { cwd: loc.cwd, on: loc.on ?? undefined, timeout: 10000 });
        found = { repo, root: top.code === 0 ? top.stdout.trim() : loc.cwd, on: loc.on };
      } catch (e) {
        found = { error: `Not a GitHub repository: ${loc.cwd}\n${e.message ?? e}`, at: Date.now() };
      }
      this.folders.set(key, found);
      if (this.context === context) this.show(found, cx);
    });
  }

  show(found, cx) {
    if (found.error) {
      this.cur = null; this.repo = null; this.root = null; this.error = found.error;
      cx.notify(); return;
    }
    const name = found.repo.nameWithOwner;
    if (this.repo?.nameWithOwner !== name) { this.expanded.clear(); this.runsOpen.clear(); }
    this.repo = found.repo; this.root = found.root; this.error = null;
    let entry = this.cache.get(name);
    if (!entry) {
      entry = { data: {}, errors: {}, loading: {}, fetchedAt: {}, keys: {}, page: 0, runsPage: 0, runsTotal: 0, cwd: found.root, on: found.on };
      this.cache.set(name, entry);
    }
    this.cur = entry;
    for (const s of SECTIONS) this.invalidateIfChanged(s); // searched or switched state elsewhere
    cx.notify();
  }

  // Load one section of the shown repo into its cache entry; a load still running when
  // the panel moves on lands in that repo's entry for next time.
  load(section, cx, force) {
    const entry = this.cur;
    if (!entry || entry.loading[section]) return;
    if (!force && !isStale(entry.fetchedAt[section], FAST_MS)) return;
    const args = this.argsFor(section), key = JSON.stringify(args);
    entry.keys[section] = key;
    entry.loading[section] = true; cx.notify();
    if (section === "actions" && (force || !entry.workflows)) this.loadWorkflows(entry, this.repo.nameWithOwner, cx);
    cx.spawn(async (cx) => {
      try {
        const at = { cwd: entry.cwd, on: entry.on };
        const got = args[0] === "issue-tree" ? await numberSearch(args, at) : await gh(args, at);
        entry.data[section] = (section === "actions" ? fromApiRuns(got) : got) ?? []; entry.errors[section] = null;
        if (section === "issues") entry.page = Math.min(entry.page, pageCount(entry.data.issues.length) - 1);
        if (section === "actions") {
          entry.runsTotal = got?.total_count ?? 0;
          // past the end (runs were deleted): the last page, loaded by the check below
          entry.runsPage = Math.min(entry.runsPage, pageCount(entry.runsTotal, RUNS_PER_PAGE) - 1);
        }
      } catch (e) {
        entry.errors[section] = String(e.message ?? e);
      } finally {
        entry.loading[section] = false; entry.fetchedAt[section] = Date.now();
        // asked for something else meanwhile (a search, open/closed): load again
        if (entry === this.cur && JSON.stringify(this.argsFor(section)) !== key) this.load(section, cx, true);
        else if (section === "actions" && entry === this.cur) this.loadJobs(cx); // a run may have finished
        cx.notify();
      }
    });
  }

  // The repo's workflows, for the filter chips; on failure the known ones stay.
  loadWorkflows(entry, repo, cx) {
    cx.spawn(async (cx) => {
      try {
        entry.workflows = fromApiWorkflows(await gh(workflowsArgs(repo), { cwd: entry.cwd, on: entry.on }));
        cx.notify();
      } catch {} // the next load of Actions asks again; its own error is shown
    });
  }

  // The query for a section. A search that is just an issue number asks for that issue's
  // tree (any state) plus the text search for issues mentioning it; see numberSearch.
  argsFor(section) {
    if (section === "actions") return runsArgs(this.repo?.nameWithOwner, this.workflow, this.cur?.runsPage);
    if (section === "prs") return prArgs(this.state.prs);
    const n = issueNumber(this.query);
    const search = issueArgs(this.query, this.state.issues);
    return n ? ["issue-tree", this.repo?.nameWithOwner, String(n), ...search] : search;
  }

  // The shown data was asked with other arguments: drop it so the section shows loading.
  invalidateIfChanged(section) {
    const entry = this.cur;
    if (!entry?.keys[section] || entry.keys[section] === JSON.stringify(this.argsFor(section))) return;
    entry.data[section] = null; entry.fetchedAt[section] = undefined;
    if (section === "issues") entry.page = 0;
  }

  search(query, cx) {
    this.query = query.trim();
    localStorage.setItem("query", this.query);
    if (this.input.value() !== this.query) this.input.set_value(this.query);
    this.invalidateIfChanged("issues");
    this.load("issues", cx, true);
    cx.notify();
  }

  setState(section, state, cx) {
    if (this.state[section] === state) return;
    this.state[section] = state;
    localStorage.setItem("state", JSON.stringify(this.state));
    this.invalidateIfChanged(section);
    this.expanded.clear();
    this.load(section, cx, true);
    cx.notify();
  }

  // Pinned issue searches, per repository.
  get pins() {
    try { return JSON.parse(localStorage.getItem(`pins:${this.repo?.nameWithOwner}`) ?? "[]"); } catch { return []; }
  }
  set pins(list) { localStorage.setItem(`pins:${this.repo?.nameWithOwner}`, JSON.stringify(list)); }

  // The workflow id Actions is filtered by, per repository; "" for all.
  get workflow() { return localStorage.getItem(`workflow:${this.repo?.nameWithOwner}`) ?? ""; }

  setWorkflow(id, cx) {
    localStorage.setItem(`workflow:${this.repo?.nameWithOwner}`, id);
    if (this.cur) { this.cur.runsPage = 0; this.cur.runsTotal = 0; }
    this.reloadRuns(cx);
  }

  setRunsPage(page, cx) {
    this.cur.runsPage = page;
    this.reloadRuns(cx);
  }

  reloadRuns(cx) {
    this.invalidateIfChanged("actions");
    this.load("actions", cx, true);
    cx.notify();
  }

  toggleSection(section, cx) {
    this.open[section] = !this.open[section];
    localStorage.setItem("open", JSON.stringify(this.open));
    if (this.open[section]) this.load(section, cx, false);
    cx.notify();
  }

  toggleRow(key, cx) {
    if (this.expanded.has(key)) this.expanded.delete(key); else this.expanded.add(key);
    cx.notify();
  }

  refreshAll(cx) {
    for (const s of SECTIONS) if (this.open[s]) this.load(s, cx, true);
  }

  // ---- view -----------------------------------------------------------------

  iconBtn(id, label, t, fn, enabled = true) {
    return div().id(id).w(22).h(22).flex().flex_none().items_center().justify_center().rounded(4).text_size(13)
      .text_color(enabled ? t.muted : t.dim).when(!enabled, (e) => e.opacity(0.35))
      .when(enabled, (e) => e.cursor_pointer().hover((s) => s.bg(t.raised).text_color(t.foreground)))
      .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
      .on_click((_e, cx) => { cx.stop_propagation(); if (enabled) fn(cx); }).child(label);
  }

  // The panel's own header, for layouts whose pane header doesn't show its buttons.
  header(t) {
    return h_flex().h(34).px(12).gap(6).flex_none().items_center().border_b(1).border_color(t.border).bg(t.chrome)
      .child(div().flex_1().min_w(0).truncate().font_semibold().child(this.repo?.nameWithOwner ?? "GitHub"))
      .child(this.iconBtn("gh-refresh", "↻", t, (cx) => this.refreshAll(cx), Boolean(this.repo)))
      .child(this.iconBtn("gh-close", "×", t, () => { const own = ownPane(); if (own) run("pane.close", { pane: own.pane }); }));
  }

  // ◀ page/pages ▶, in a header; `go` gets the page to show (from 0).
  pager(section, page, pages, t, go) {
    return [
      this.iconBtn(`${section}-prev`, "◀", t, (cx) => go(page - 1, cx), page > 0),
      div().text_size(11).text_color(t.foreground).child(`${page + 1}/${pages}`),
      this.iconBtn(`${section}-next`, "▶", t, (cx) => go(page + 1, cx), page < pages - 1),
    ];
  }

  // Open | Closed, in a PR or Issues header.
  stateSwitch(section, t) {
    return h_flex().flex_none().rounded(4).border_1().border_color(t.border).overflow_hidden()
      .children(["open", "closed"].map((st) => {
        const on = this.state[section] === st;
        return div().id(`${section}-${st}`).px(6).h(18).flex().items_center().text_size(10).cursor_pointer()
          .bg(on ? t.selected : t.canvas).text_color(on ? t.foreground : t.dim).when(on, (e) => e.font_semibold())
          .hover((s) => s.text_color(t.foreground))
          .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
          .on_click((_e, cx) => { cx.stop_propagation(); this.setState(section, st, cx); })
          .child(st === "open" ? "Open" : "Closed");
      }));
  }

  empty(text, t) { return div().px(14).py(8).text_size(12).text_color(t.dim).child(text); }

  // A section's header: a band in the section's own color, darker while closed: chevron,
  // title, count, then any controls (paging; draw them with ON_BAND).
  sectionHeader(section, count, controls = [], status = null) {
    const on = this.open[section], band = BANDS[section], b = ON_BAND;
    return h_flex().id(`sec-${section}`).h(28).px(8).gap(6).flex_none().items_center().bg(on ? band.open : band.closed)
      .text_color(b.foreground).cursor_pointer().hover((s) => s.bg(band.hover))
      .on_click((_e, cx) => this.toggleSection(section, cx))
      .child(div().w(12).flex_none().text_size(12).child(on ? "▾" : "▸"))
      .child(div().text_size(13).font_semibold().child(TITLES[section]))
      .when(count != null, (e) => e.child(div().flex_none().px(6).rounded(8).bg(b.canvas).text_size(10).font_semibold().child(String(count))))
      .child(h_flex().flex_1().min_w(0).items_center().when(Boolean(status), (e) => e.child(status)))
      .when(Boolean(this.loading[section]), (e) => e.child(div().text_size(11).child("…")))
      .children(on ? controls : []);
  }

  // The Actions band's live runs: one pill per running then queued run, its mark, title and
  // time; the titles shorten to fit. Nothing while no run is going.
  activeBadge() {
    const runs = (this.data.actions ?? []).map((run) => withJobs(run, this.cur?.jobs?.get(run.databaseId)?.list));
    const active = activeSummary(runs);
    if (!active.length) return null;
    const b = ON_BAND;
    return h_flex().min_w(0).gap(4).items_center().children(active.map((a) =>
      h_flex().min_w(0).h(18).px(6).gap(5).items_center().rounded(9).bg(b.canvas).text_size(10.5)
        .child(div().flex_none().child(RUN_MARK[a.state]))
        .child(div().min_w(0).truncate().child(a.title))
        .child(div().flex_none().text_color(b.muted).child(a.state === "queued" ? `queued ${a.time}` : a.time))));
  }
  // A PR or issue row: click shows its description below; ↗ opens it in the browser.
  itemRow(key, item, t, lines) {
    const shown = this.expanded.has(key);
    return v_flex().id(key).border_b(1).border_color(t.border)
      .child(h_flex().id(`${key}-head`).pl(12).pr(6).py(6).gap(4).items_start().cursor_pointer()
        .when(shown, (e) => e.bg(t.selected)).hover((s) => s.bg(t.hover))
        .on_click((_e, cx) => this.toggleRow(key, cx))
        .child(v_flex().flex_1().min_w(0).gap(2).children(lines))
        .child(this.iconBtn(`${key}-open`, "↗", t, () => openUrl(item.url))))
      .when(shown, (e) => e.child(div().id(`${key}-body`).mx(12).mb(8).mt(2).px(10).py(8).rounded(6)
        .bg(t.canvas).border_1().border_color(t.border).text_size(12)
        .child(TextView.markdown(`${key}-md`, cleanBody(item.body)).selectable(true))));
  }

  prsBody(t) {
    const prs = this.data.prs;
    if (!prs) return this.empty(this.errors.prs ?? "Loading pull requests…", t);
    if (!prs.length) return this.empty(`No ${this.state.prs} pull requests`, t);
    return v_flex().children(prs.map((p) => {
      const c = prMark(p), review = p.state === "OPEN" ? REVIEW[p.reviewDecision] : null;
      return this.itemRow(`pr-${p.number}`, p, t, [
        h_flex().gap(8).items_center()
          .child(div().w(14).flex_none().text_color(t[CHECK_TONE[c]] ?? t.dim).child(CHECK_MARK[c]))
          .child(div().flex_none().text_size(11).text_color(t.dim).child(`#${p.number}`))
          .child(div().flex_1().min_w(0).truncate().text_size(12).child(p.title))
          .child(div().flex_none().text_size(10).text_color(t.dim).child(ago(p.updatedAt))),
        h_flex().pl(22).gap(6).items_center().text_size(10).text_color(t.dim)
          .when(c === "merged" || c === "closed", (e) => e.child(div().flex_none().text_color(t[CHECK_TONE[c]] ?? t.dim).child(c)))
          .when(p.isDraft && p.state === "OPEN", (e) => e.child(div().flex_none().px(5).rounded(4).bg(t.raised).child("draft")))
          .when(Boolean(review), (e) => e.child(div().flex_none().text_color(t[review?.[1]] ?? t.muted).child(review?.[0] ?? "")))
          .child(div().flex_1().min_w(0).truncate().child(`${p.headRefName} · ${p.author?.login ?? ""}`)),
      ]);
    }));
  }

  issuesBody(t) {
    const pins = this.pins, typed = this.input.value().trim();
    const canPin = Boolean(typed) && !pins.includes(typed);
    const search = h_flex().mx(10).mt(6).mb(4).gap(4).flex_none().items_center()
      .child(h_flex().id("issue-search").flex_1().min_w(0).h(28).px(10).items_center().rounded(6)
        .border_1().border_color(t.input).bg(t.canvas).cursor_text()
        .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
        .child(Input.new(this.input).h_full().text_size(12).text_color(t.foreground)))
      .child(this.iconBtn("issue-pin", "📌", t, (cx) => { this.pins = pinned(this.pins, this.input.value()); cx.notify(); }, canPin));
    // "All" (no search) always comes first; then the pinned searches.
    const all = !this.query;
    const chips = h_flex().mx(10).mb(6).gap(4).flex_wrap().flex_none()
      .child(h_flex().id("pin-all").h(20).px(8).items_center().rounded(10).border_1()
        .border_color(all ? t.accent : t.border).bg(all ? t.selected : t.canvas).text_size(11)
        .text_color(all ? t.foreground : t.muted).cursor_pointer().hover((s) => s.text_color(t.foreground))
        .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
        .on_click((_e, cx) => this.search("", cx))
        .child("All"))
      .children(pins.map((q, n) => {
        const on = q === this.query;
        return h_flex().id(`pin-${n}`).h(20).pl(7).pr(2).gap(2).items_center().rounded(10).border_1()
          .border_color(on ? t.accent : t.border).bg(on ? t.selected : t.canvas).text_size(11)
          .text_color(on ? t.foreground : t.muted).cursor_pointer().hover((s) => s.text_color(t.foreground))
          .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
          .on_click((_e, cx) => this.search(on ? "" : q, cx))
          .child(div().max_w(160).truncate().child(q))
          .child(div().id(`unpin-${n}`).w(14).h(14).flex().items_center().justify_center().rounded(7).text_size(10)
            .text_color(t.dim).hover((s) => s.bg(t.raised).text_color(t.foreground))
            .on_click((_e, cx) => { cx.stop_propagation(); this.pins = unpinned(this.pins, q); cx.notify(); })
            .child("×"));
      }));
    const issues = this.data.issues;
    const list = !issues ? this.empty(this.errors.issues ?? "Loading issues…", t)
      : !issues.length ? this.empty("No issues match", t)
      : v_flex().children(pageOf(issues, this.page).map((i) => i.divider
        ? h_flex().px(12).pt(8).pb(4).gap(6).items_center().text_size(10).text_color(t.dim)
          .child(i.divider).child(div().flex_1().h(1).bg(t.border))
        : this.itemRow(`issue-${i.number}`, i, t, [
        h_flex().gap(8).items_center()
          // a sub-issue sits under its parent: indented, with ↳
          .when(i.depth > 0, (e) => e.child(div().flex_none().w(i.depth * 14).text_size(11).text_color(t.dim).text_right().child("↳")))
          .child(div().flex_none().text_size(11).text_color(i.state === "OPEN" ? t.ansi2 : t.ansi5).child(i.state === "OPEN" ? "●" : "✓"))
          .child(div().flex_none().text_size(11).text_color(t.dim).child(`#${i.number}`))
          .child(div().flex_1().min_w(0).truncate().text_size(12).when(i.depth === 0 && i.subs != null, (e) => e.font_semibold()).child(i.title))
          // its sub-issues done / all
          .when(i.subs != null, (e) => e.child(div().flex_none().px(5).rounded(4).border_1().border_color(t.border)
            .text_size(10).text_color(i.subs?.done === i.subs?.total ? t.ansi2 : t.muted).child(i.subs ? subsLabel(i.subs) : "")))
          .child(div().flex_none().text_size(10).text_color(t.dim).child(ago(i.updatedAt))),
        h_flex().pl(16 + (i.depth ?? 0) * 14 + (i.depth > 0 ? 8 : 0)).gap(4).items_center().text_size(10).text_color(t.dim)
          // a label chip searches for its issues
          .children((i.labels ?? []).slice(0, 4).map((l, n) => div().id(`issue-${i.number}-label-${n}`).flex_none().px(5).rounded(4).border_1()
            .border_color(`#${l.color}`).text_color(t.foreground).max_w(120).truncate()
            .cursor_pointer().hover((s) => s.bg(t.hover))
            .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
            .on_click((_e, cx) => { cx.stop_propagation(); this.search(labelQuery(l.name), cx); })
            .child(l.name)))
          .child(div().flex_1().min_w(0).truncate().child(i.author?.login ?? "")),
      ])));
    return v_flex().child(search).child(chips).child(list);
  }

  // "All", then a chip per workflow; also while the runs load or there are none.
  actionsBody(t) {
    const chosen = this.workflow;
    const chips = h_flex().mx(10).mt(6).mb(6).gap(4).flex_wrap().flex_none()
      .children([{ id: "", name: "All" }, ...(this.cur?.workflows ?? [])].map((w) => {
        const on = w.id === chosen;
        return h_flex().id(`workflow-${w.id || "all"}`).h(20).px(8).items_center().rounded(10).border_1()
          .border_color(on ? t.accent : t.border).bg(on ? t.selected : t.canvas).text_size(11)
          .text_color(on ? t.foreground : t.muted).cursor_pointer().hover((s) => s.text_color(t.foreground))
          .on_click((_e, cx) => this.setWorkflow(on ? "" : w.id, cx))
          .child(div().max_w(160).truncate().child(w.name));
      }));
    return v_flex().child(chips).child(this.runsList(t));
  }

  runsList(t) {
    const runs = this.data.actions;
    if (!runs) return this.empty(this.errors.actions ?? "Loading runs…", t);
    if (!runs.length) return this.empty("No workflow runs", t);
    // what is going first (a queued run with a running job counts as running, see withJobs)
    const rows = activeFirst(runs.map((run) => withJobs(run, this.cur?.jobs?.get(run.databaseId)?.list)));
    return v_flex().children(rows.map((r) => {
      const s = runState(r), tone = t[RUN_TONE[s]] ?? t.muted, time = runTime(r);
      // running: a live elapsed time in a tinted pill; queued: waiting time; stopped: since it ended (how long it took)
      const when = time.kind === "ended"
        ? div().flex_none().text_size(10).text_color(t.dim).child(time.text)
        : div().flex_none().px(5).rounded(4).text_size(10).font_semibold().text_color(tone).border_1().border_color(tone)
          .child(time.kind === "running" ? `▶ ${time.text}` : `queued ${time.text}`);
      const key = `run-${r.databaseId}`, shown = this.runsOpen.has(r.databaseId);
      return v_flex().id(key).border_b(1).border_color(t.border)
        .child(h_flex().id(`${key}-head`).pl(12).pr(6).py(6).gap(4).items_start().cursor_pointer()
          .when(shown, (e) => e.bg(t.selected)).hover((st) => st.bg(t.hover))
          .on_click((_e, cx) => this.toggleRun(r.databaseId, cx))
          .child(v_flex().flex_1().min_w(0).gap(2).children([
            h_flex().gap(8).items_center()
              .child(div().w(14).flex_none().text_color(tone).child(RUN_MARK[s]))
              .child(div().flex_none().text_size(11).text_color(t.dim).child(r.attempt > 1 ? `#${r.number}·${r.attempt}` : `#${r.number}`))
              .child(div().flex_1().min_w(0).truncate().text_size(12).child(r.displayTitle))
              .child(when),
            h_flex().pl(22).gap(6).text_size(10).text_color(t.dim)
              .child(div().flex_none().text_color(tone).child(s))
              .child(div().flex_1().min_w(0).truncate().child(`${r.workflowName} · ${r.headBranch} · ${r.event}`))
              .when(Boolean(r.actor), (e) => e.child(div().flex_none().max_w(120).truncate().text_color(t.muted).child(r.actor))),
          ]))
          .child(this.iconBtn(`${key}-open`, "↗", t, () => openUrl(r.url))))
        .when(shown, (e) => e.child(this.jobsBox(key, r.databaseId, t)));
    }));
  }

  // An open run's jobs: mark, name, steps done and time; a running or failed job lists
  // its steps. ↗ opens a job's log on GitHub.
  jobsBox(key, runId, t) {
    const jobs = this.cur?.jobs?.get(runId);
    const box = v_flex().id(`${key}-jobs`).mx(12).mb(8).mt(2).py(4).rounded(6).bg(t.canvas).border_1().border_color(t.border);
    const note = (text) => div().px(10).py(4).text_size(11).text_color(t.dim).child(text);
    if (!jobs?.list) return box.child(note(jobs?.error ?? "Loading jobs…"));
    if (!jobs.list.length) return box.child(note(jobs.error ?? "No jobs"));
    return box.children(jobs.list.map((j) => {
      const js = runState(j), tone = t[RUN_TONE[js]] ?? t.muted, prog = stepProgress(j);
      const head = h_flex().pl(10).pr(4).py(2).gap(6).items_center().text_size(11)
        .child(div().w(12).flex_none().text_color(tone).child(RUN_MARK[js]))
        .child(div().flex_1().min_w(0).truncate().when(js === "running", (e) => e.font_semibold()).child(j.name))
        .when(js === "running" && prog.total > 0, (e) => e.child(div().flex_none().text_size(10).text_color(t.muted).child(`${prog.done}/${prog.total}`)))
        .child(div().flex_none().text_size(10).text_color(t.dim).child(jobTime(j)))
        .child(this.iconBtn(`${key}-job-${j.id}`, "↗", t, () => openUrl(j.url)));
      if (!stepsShown(j)) return head;
      return v_flex().child(head).children(j.steps.map((st) => {
        const ss = runState(st), stone = t[RUN_TONE[ss]] ?? t.muted, now = ss === "running" || ss === "failure";
        return h_flex().pl(28).pr(30).py(1).gap(6).items_center().text_size(10)
          .text_color(now ? t.foreground : t.dim)
          .child(div().w(12).flex_none().text_color(stone).child(RUN_MARK[ss]))
          .child(div().flex_1().min_w(0).truncate().child(st.name))
          .child(div().flex_none().text_color(t.dim).child(jobTime(st)));
      }));
    }));
  }

  render(_cx) {
    if (this.toggle) return div();
    const t = theme();
    const root = v_flex().id("github-panel").size_full().min_h(0).overflow_hidden().bg(t.background)
      .text_color(t.foreground).text_size(13);
    // the pane header has refresh and close if its mod reads PANE_HEADER; else draw them here
    const readers = shared(PANE_HEADER_READERS);
    if (!Array.isArray(readers) || !readers.includes(headerMod(layout()))) root.child(this.header(t));
    if (!this.cur) return root.child(this.empty(this.error ?? "Looking for the repository…", t));

    const issues = this.data.issues;
    const paging = issues?.length > 0
      ? this.pager("issues", this.page, pageCount(issues.length), ON_BAND, (n, cx) => { this.page = n; cx.notify(); }) : [];
    // from the total, not the rows, so it stays while a page loads
    const { runsPage, runsTotal } = this.cur;
    const runsPaging = runsTotal > 0
      ? this.pager("actions", runsPage, pageCount(runsTotal, RUNS_PER_PAGE), ON_BAND, (n, cx) => this.setRunsPage(n, cx)) : [];
    // Open sections share the height 2:6:2, each between its least height and its content's
    // (sectionSize). overflow_y_scroll() wraps its element, so flex sizing is set on a plain
    // outer box and the scrolled list fills it absolutely (as the changes mod does).
    const scroller = (s, content) => div().flex_1().min_h(0).relative()
      .child(v_flex().id(`gh-${s}`).absolute().inset_0().overflow_y_scroll()
        .child(v_flex().id(`gh-${s}-content`).flex_none().child(content)
          .on_size_change((size, cx) => {
            if (this.contentH[s] === size.height) return;
            this.contentH[s] = size.height;
            cx.notify();
          })))
      .child(Scrollbar.vertical(`gh-${s}`).absolute().inset_0());
    const parts = {
      prs: [this.sectionHeader("prs", this.data.prs?.length, [this.stateSwitch("prs", ON_BAND)]), () => this.prsBody(t)],
      issues: [this.sectionHeader("issues", issues?.length, [...paging, this.stateSwitch("issues", ON_BAND)]), () => this.issuesBody(t)],
      actions: [this.sectionHeader("actions", null, runsPaging, this.activeBadge()), () => this.actionsBody(t)],
    };
    const body = v_flex().flex_1().min_h(0).overflow_hidden();
    for (const s of SECTIONS) {
      const [head, content] = parts[s];
      if (!this.open[s]) { body.child(v_flex().flex_none().child(head)); continue; }
      const { grow, min, max } = sectionSize(s, this.contentH[s], settings().zoom);
      body.child(v_flex().flex_grow(grow).flex_shrink(1).flex_basis(0).min_h(min).max_h(max).overflow_hidden()
        .child(head).child(scroller(s, content())));
    }
    return root.child(body);
  }
}
