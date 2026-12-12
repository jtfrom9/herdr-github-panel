// GitHub Panel: the focused terminal's repo on GitHub, in a pane — workflow runs (Actions),
// issue search (Issues) and open pull requests (PRs), through the `gh` CLI.
// Two roles:
//   pane copy     `pane.split {mod: "github-panel"}`: the panel;
//   overlay copy  `mod.open:github-panel` (a key): toggles the panel's pane in the shown tab,
//                 then closes itself. Invisible.
import { View, div } from "gpui-kit";
import { v_flex, h_flex, InputState, Input } from "gpui-base";
import { spaces, panes, focused, exec, theme, run, props, closeOverlay, window } from "herdr";
import { runState, anyActive, checksState, ago, issueArgs } from "./model.js";

const MOD = "github-panel";
const TABS = [["actions", "Actions"], ["issues", "Issues"], ["prs", "PRs"]];
const RUN_FIELDS = "databaseId,displayTitle,status,conclusion,workflowName,headBranch,event,createdAt,url";
const PR_FIELDS = "number,title,author,headRefName,isDraft,reviewDecision,updatedAt,url,statusCheckRollup";
const FAST_MS = 10000; // Actions while a run is going
const SLOW_MS = 60000;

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
const CHECK_TONE = { success: "ansi2", failure: "ansi1", pending: "working", none: "dim" };
const CHECK_MARK = { success: "✓", failure: "✕", pending: "●", none: "·" };
const REVIEW = { APPROVED: ["approved", "ansi2"], CHANGES_REQUESTED: ["changes", "ansi1"], REVIEW_REQUIRED: ["review", "muted"] };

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
    this.tab = localStorage.getItem("tab") ?? "actions";
    this.repo = null; this.error = null; this.context = null;
    this.data = { actions: null, issues: null, prs: null };
    this.errors = {}; this.loading = {}; this.fetchedAt = {};
    this.query = localStorage.getItem("query") ?? "";
    this.input = InputState.new({ placeholder: "Search issues (Enter) — e.g. label:bug crash", value: this.query });
    this.input.on("submit", (_e, cx) => {
      this.query = this.input.value();
      localStorage.setItem("query", this.query);
      this.load("issues", cx, true);
    });
    this.tick(cx);
    cx.timer.every(2000, (cx) => this.tick(cx));
  }

  // Follow the focused terminal's repo, and refresh the shown tab when it's due.
  tick(cx) {
    const loc = location();
    const context = JSON.stringify(loc);
    if (context !== this.context) {
      this.context = context;
      this.repo = null; this.error = null;
      this.data = { actions: null, issues: null, prs: null }; this.fetchedAt = {}; this.errors = {};
      cx.notify();
      if (!loc.cwd) { this.error = "No folder"; return; }
      cx.spawn(async (cx) => {
        try {
          const repo = await gh(["repo", "view", "--json", "nameWithOwner,url"], loc);
          if (this.context !== context) return;
          this.repo = repo;
          this.load(this.tab, cx, true);
        } catch (e) {
          if (this.context === context) this.error = `Not a GitHub repository: ${loc.cwd}\n${e.message ?? e}`;
        } finally { cx.notify(); }
      });
      return;
    }
    if (!this.repo) return;
    const every = this.tab === "actions" && anyActive(this.data.actions ?? []) ? FAST_MS : SLOW_MS;
    if (Date.now() - (this.fetchedAt[this.tab] ?? 0) >= every) this.load(this.tab, cx, false);
  }

  load(tab, cx, force) {
    if (!this.repo || this.loading[tab]) return;
    if (!force && this.data[tab] && Date.now() - (this.fetchedAt[tab] ?? 0) < FAST_MS) return;
    const loc = JSON.parse(this.context), context = this.context;
    const args = tab === "actions" ? ["run", "list", "--limit", "30", "--json", RUN_FIELDS]
      : tab === "prs" ? ["pr", "list", "--state", "open", "--limit", "30", "--json", PR_FIELDS]
      : issueArgs(this.query);
    this.loading[tab] = true; cx.notify();
    cx.spawn(async (cx) => {
      try {
        const rows = await gh(args, loc);
        if (this.context !== context) return;
        this.data[tab] = rows ?? []; this.errors[tab] = null;
      } catch (e) {
        if (this.context === context) this.errors[tab] = String(e.message ?? e);
      } finally {
        this.loading[tab] = false; this.fetchedAt[tab] = Date.now(); cx.notify();
      }
    });
  }

  select(tab, cx) {
    this.tab = tab; localStorage.setItem("tab", tab);
    this.load(tab, cx, false); cx.notify();
  }

  // ---- view -----------------------------------------------------------------

  iconBtn(id, label, t, fn) {
    return div().id(id).w(22).h(22).flex().flex_none().items_center().justify_center().rounded(4).text_size(13)
      .text_color(t.muted).cursor_pointer().hover((s) => s.bg(t.raised).text_color(t.foreground))
      .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
      .on_click((_e, cx) => { cx.stop_propagation(); fn(cx); }).child(label);
  }

  empty(text, t) { return div().px(14).py(10).text_size(12).text_color(t.dim).child(text); }

  row(id, url, t, children) {
    return v_flex().id(id).px(12).py(6).gap(2).cursor_pointer().border_b(1).border_color(t.border)
      .hover((s) => s.bg(t.hover)).on_click(() => openUrl(url)).children(children);
  }

  actionsBody(t) {
    const runs = this.data.actions;
    if (!runs) return this.empty(this.errors.actions ?? "Loading runs…", t);
    if (!runs.length) return this.empty("No workflow runs", t);
    return v_flex().children(runs.map((r) => {
      const s = runState(r), tone = t[RUN_TONE[s]] ?? t.muted;
      return this.row(`run-${r.databaseId}`, r.url, t, [
        h_flex().gap(8).items_center()
          .child(div().w(14).flex_none().text_color(tone).child(RUN_MARK[s]))
          .child(div().flex_1().min_w(0).truncate().text_size(12).child(r.displayTitle))
          .child(div().flex_none().text_size(10).text_color(t.dim).child(ago(r.createdAt))),
        h_flex().pl(22).gap(6).text_size(10).text_color(t.dim)
          .child(div().flex_none().text_color(tone).child(s))
          .child(div().flex_1().min_w(0).truncate().child(`${r.workflowName} · ${r.headBranch} · ${r.event}`)),
      ]);
    }));
  }

  issuesBody(t) {
    const search = h_flex().id("issue-search").mx(10).my(8).h(30).px(10).flex_none().items_center().rounded(6)
      .border_1().border_color(t.input).bg(t.canvas).cursor_text()
      .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
      .child(Input.new(this.input).h_full().text_size(12).text_color(t.foreground));
    const issues = this.data.issues;
    const list = !issues ? this.empty(this.errors.issues ?? "Loading issues…", t)
      : !issues.length ? this.empty("No issues match", t)
      : v_flex().children(issues.map((i) => this.row(`issue-${i.number}`, i.url, t, [
        h_flex().gap(8).items_center()
          .child(div().flex_none().text_size(11).text_color(i.state === "OPEN" ? t.ansi2 : t.ansi5).child(i.state === "OPEN" ? "●" : "✓"))
          .child(div().flex_none().text_size(11).text_color(t.dim).child(`#${i.number}`))
          .child(div().flex_1().min_w(0).truncate().text_size(12).child(i.title))
          .child(div().flex_none().text_size(10).text_color(t.dim).child(ago(i.updatedAt))),
        h_flex().pl(16).gap(4).items_center().text_size(10).text_color(t.dim)
          .children((i.labels ?? []).slice(0, 4).map((l) => div().flex_none().px(5).rounded(4).border_1()
            .border_color(`#${l.color}`).text_color(t.foreground).max_w(120).truncate().child(l.name)))
          .child(div().flex_1().min_w(0).truncate().child(i.author?.login ?? "")),
      ])));
    return v_flex().child(search).child(list);
  }

  prsBody(t) {
    const prs = this.data.prs;
    if (!prs) return this.empty(this.errors.prs ?? "Loading pull requests…", t);
    if (!prs.length) return this.empty("No open pull requests", t);
    return v_flex().children(prs.map((p) => {
      const c = checksState(p.statusCheckRollup), review = REVIEW[p.reviewDecision];
      return this.row(`pr-${p.number}`, p.url, t, [
        h_flex().gap(8).items_center()
          .child(div().w(14).flex_none().text_color(t[CHECK_TONE[c]] ?? t.dim).child(CHECK_MARK[c]))
          .child(div().flex_none().text_size(11).text_color(t.dim).child(`#${p.number}`))
          .child(div().flex_1().min_w(0).truncate().text_size(12).child(p.title))
          .child(div().flex_none().text_size(10).text_color(t.dim).child(ago(p.updatedAt))),
        h_flex().pl(22).gap(6).items_center().text_size(10).text_color(t.dim)
          .when(p.isDraft, (e) => e.child(div().flex_none().px(5).rounded(4).bg(t.raised).child("draft")))
          .when(Boolean(review), (e) => e.child(div().flex_none().text_color(t[review[1]] ?? t.muted).child(review[0])))
          .child(div().flex_1().min_w(0).truncate().child(`${p.headRefName} · ${p.author?.login ?? ""}`)),
      ]);
    }));
  }

  render(_cx) {
    if (this.toggle) return div();
    const t = theme();
    const busy = Object.values(this.loading).some(Boolean);
    const tabs = h_flex().h(30).px(8).gap(2).flex_none().items_end().border_b(1).border_color(t.border)
      .children(TABS.map(([id, label]) => {
        const on = this.tab === id;
        return div().id(`tab-${id}`).h(28).px(10).flex().items_center().text_size(12).cursor_pointer()
          .text_color(on ? t.foreground : t.muted).when(on, (e) => e.border_b(2).border_color(t.accent))
          .hover((s) => s.text_color(t.foreground))
          .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
          .on_click((_e, cx) => this.select(id, cx)).child(label);
      }));
    const body = !this.repo ? this.empty(this.error ?? "Looking for the repository…", t)
      : this.tab === "issues" ? this.issuesBody(t) : this.tab === "prs" ? this.prsBody(t) : this.actionsBody(t);
    return v_flex().id("github-panel").size_full().min_h(0).overflow_hidden().bg(t.background).text_color(t.foreground).text_size(13)
      .child(h_flex().h(34).px(12).gap(6).flex_none().items_center().border_b(1).border_color(t.border).bg(t.chrome)
        .child(div().flex_1().min_w(0).truncate().font_semibold().child(this.repo?.nameWithOwner ?? "GitHub"))
        .when(busy, (e) => e.child(div().text_size(11).text_color(t.dim).child("…")))
        .child(this.iconBtn("gh-refresh", "↻", t, (cx) => this.load(this.tab, cx, true)))
        .child(this.iconBtn("gh-close", "×", t, () => { const own = ownPane(); if (own) run("pane.close", { pane: own.pane }); })))
      .when(Boolean(this.repo), (e) => e.child(tabs))
      .child(v_flex().id("gh-scroll").flex_1().min_h(0).overflow_y_scrollbar().child(body));
  }
}
