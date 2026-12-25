// Pure logic for the github-panel mod: no herdr imports, so it can be tested with node.

const FAILED = new Set(["failure", "timed_out", "startup_failure", "action_required"]);
const QUEUED = new Set(["queued", "waiting", "pending", "requested"]);

// One word for a workflow run from `gh run list`: running, queued, success, failure,
// cancelled or skipped.
export function runState({ status, conclusion }) {
  if (status === "in_progress") return "running";
  if (QUEUED.has(status)) return "queued";
  if (conclusion === "success") return "success";
  if (FAILED.has(conclusion)) return "failure";
  if (conclusion === "cancelled") return "cancelled";
  return "skipped";
}

// Runs still going make the Actions tab poll faster.
export function anyActive(runs) {
  return runs.some((r) => {
    const s = runState(r);
    return s === "running" || s === "queued";
  });
}

// A PR's statusCheckRollup as one word: failure (any failed) > pending (any not done) >
// success, or none without checks.
export function checksState(rollup) {
  if (!rollup?.length) return "none";
  let pending = false;
  for (const c of rollup) {
    if (c.__typename === "StatusContext") {
      if (c.state === "FAILURE" || c.state === "ERROR") return "failure";
      if (c.state !== "SUCCESS") pending = true;
    } else if (c.status !== "COMPLETED") {
      pending = true;
    } else if (["FAILURE", "TIMED_OUT", "STARTUP_FAILURE", "ACTION_REQUIRED", "CANCELLED"].includes(c.conclusion)) {
      return "failure";
    }
  }
  return pending ? "pending" : "success";
}

// "now", "5m", "3h", "2d", "4mo" since an ISO time.
export function ago(iso, now = Date.now()) {
  const at = Date.parse(iso);
  if (!iso || Number.isNaN(at)) return "";
  const s = Math.max(0, (now - at) / 1000);
  if (s < 60) return "now";
  if (s < 3600) return `${Math.floor(s / 60)}m`;
  if (s < 86400) return `${Math.floor(s / 3600)}h`;
  if (s < 86400 * 30) return `${Math.floor(s / 86400)}d`;
  return `${Math.floor(s / 86400 / 30)}mo`;
}

export const ISSUE_FIELDS = "number,title,state,author,labels,updatedAt,url,body";
export const PR_FIELDS = "number,title,state,author,headRefName,isDraft,reviewDecision,updatedAt,url,statusCheckRollup,body";
export const ISSUES_PER_PAGE = 10;
export const RUNS_PER_PAGE = 30;

// `gh issue list` arguments for a search box query and the shown state ("open" or
// "closed"), up to 100 (paged in the panel); a query that names a state (is:closed,
// state:open, ...) decides it itself.
export function issueArgs(query, state = "open") {
  const q = (query ?? "").trim();
  const tail = ["--limit", "100", "--json", ISSUE_FIELDS];
  if (!q) return ["issue", "list", "--state", state, ...tail];
  const namesState = /\b(is|state):(open|closed|all)\b/i.test(q);
  return ["issue", "list", "--search", q, "--state", namesState ? "all" : state, ...tail];
}

// The search a clicked label chip runs; quoted, as label names may hold spaces.
export function labelQuery(name) {
  return `label:"${name}"`;
}

// Every open pull request, or the latest 50 closed ones (merged included).
export function prArgs(state = "open") {
  return ["pr", "list", "--state", state, "--limit", state === "open" ? "200" : "50", "--json", PR_FIELDS];
}

// The mark a PR row shows: its checks while open, else merged or closed.
export function prMark(pr) {
  if (pr.state === "MERGED") return "merged";
  if (pr.state === "CLOSED") return "closed";
  return checksState(pr.statusCheckRollup);
}

// Pinned searches: trimmed, without repeats, in the order they were pinned.
export function pinned(pins, query) {
  const q = (query ?? "").trim();
  return !q || pins.includes(q) ? [...pins] : [...pins, q];
}

export function unpinned(pins, query) {
  return pins.filter((p) => p !== query);
}

export function pageCount(total, perPage = ISSUES_PER_PAGE) {
  return Math.max(1, Math.ceil(total / perPage));
}

// One page of issues; a page past either end shows the nearest one.
export function pageOf(items, page) {
  const p = Math.min(Math.max(0, page), pageCount(items.length) - 1);
  return items.slice(p * ISSUES_PER_PAGE, (p + 1) * ISSUES_PER_PAGE);
}

// A PR or issue body ready for the markdown view: template comments and runs of blank lines
// removed, or a note when nothing is left.
export function cleanBody(body) {
  const text = (body ?? "").replace(/\r\n/g, "\n").replace(/<!--[\s\S]*?-->/g, "").replace(/\n{3,}/g, "\n\n").trim();
  return text || "_No description._";
}

// A folder in one comparable form: forward slashes, no trailing slash, and a lowercased
// Windows drive path (Windows folders don't differ by case).
export function normPath(p) {
  if (!p) return "";
  let s = String(p).replace(/\\/g, "/").replace(/\/+$/, "");
  if (/^[a-z]:/i.test(s)) s = s.toLowerCase();
  return s;
}

// The folder is the root or below it.
export function isUnder(folder, root) {
  const f = normPath(folder), r = normPath(root);
  return Boolean(f && r) && (f === r || f.startsWith(r + "/"));
}

// Agent statuses by terminal, and whether an agent inside `root` went from working to
// anything else (done, idle, blocked) since `before`.
export function agentsSettled(before, panes, root) {
  const statuses = new Map();
  let settled = false;
  for (const p of panes) {
    if (!p.terminal || p.status == null) continue;
    statuses.set(p.terminal, p.status);
    if (root && before.get(p.terminal) === "working" && p.status !== "working" && isUnder(p.cwd, root)) settled = true;
  }
  return { statuses, settled };
}

// Never loaded, or loaded `every` ms ago or more.
export function isStale(fetchedAt, every, now = Date.now()) {
  return fetchedAt == null || now - fetchedAt >= every;
}

// A compact duration: "45s", "3m12s", "1h05m".
export function span(ms) {
  const s = Math.max(0, Math.floor(ms / 1000));
  if (s < 60) return `${s}s`;
  if (s < 3600) return `${Math.floor(s / 60)}m${String(s % 60).padStart(2, "0")}s`;
  return `${Math.floor(s / 3600)}h${String(Math.floor(s / 60) % 60).padStart(2, "0")}m`;
}

// What a run's time line says: how long it has been running (or waiting), or, once
// stopped, how long ago it ended and, in parentheses, how long it took: "3d (30m12s)".
export function runTime(run, now = Date.now()) {
  const state = runState(run);
  const start = Date.parse(run.startedAt || run.createdAt);
  if (state === "running") return { kind: "running", text: span(now - start) };
  if (state === "queued") return { kind: "queued", text: span(now - Date.parse(run.createdAt || run.startedAt)) };
  const end = Date.parse(run.updatedAt);
  return { kind: "ended", text: `${ago(run.updatedAt, now)} (${span(end - start)})` };
}

// How an open section is sized: its share of the panel's height (2:6:2), at least the height it
// takes when empty (header, any search and chip rows, a message), at most what its content needs.
// contentHeight is the measured height below the header, in window px (zoomed). Room a section leaves goes to the others.
const SECTION_HEADER = 28;
const SECTION_SHARE = { prs: 2, issues: 6, actions: 2 };
const SECTION_MIN = { prs: 64, issues: 132, actions: 96 };
export function sectionSize(section, contentHeight = 0, zoom = 1) {
  const min = SECTION_MIN[section];
  return { grow: SECTION_SHARE[section], min, max: Math.max(min, SECTION_HEADER + Math.ceil(contentHeight / zoom)) };
}

// The mod that draws pane headers in a layout (its first visible tab block's), or null.
export function headerMod(node) {
  if (!node || node.hidden) return null;
  if (node.content?.tab) return node.content.pane?.header?.content?.mod ?? null;
  let children = (node.children ?? []).filter((c) => !c.hidden);
  if (node.type === "stack") children = [children.find((c) => c.id === node.active) ?? children[0]];
  for (const c of children) {
    const mod = headerMod(c);
    if (mod) return mod;
  }
  return null;
}

// What the Actions header shows while runs are going: every running run, then every queued
// one, each newest first, with its time. Empty when none.
export function activeSummary(runs, now = Date.now()) {
  const of = (state) => runs.filter((r) => runState(r) === state)
    .map((r) => ({ state, title: r.displayTitle, time: runTime(r, now).text }));
  return [...of("running"), ...of("queued")];
}
// Runs with the running and queued ones first, each group in its own order (newest first).
export function activeFirst(runs) {
  const going = (r) => ["running", "queued"].includes(runState(r));
  return [...runs.filter(going), ...runs.filter((r) => !going(r))];
}

// One page (from 0, newest first) of workflow runs, of one workflow when its id is given,
// through the REST API (`gh run list` has no actor field).
export function runsArgs(repo, workflow, page = 0) {
  return ["api", `repos/${repo}/actions/${workflow ? `workflows/${workflow}/` : ""}runs?per_page=${RUNS_PER_PAGE}${page ? `&page=${page + 1}` : ""}`];
}

export function workflowsArgs(repo) {
  return ["api", `repos/${repo}/actions/workflows?per_page=100`];
}

// The active workflows by name; ids as strings, as the chosen one is stored.
export function fromApiWorkflows(api) {
  return (api?.workflows ?? []).filter((w) => w.state === "active")
    .map((w) => ({ id: String(w.id), name: w.name })).sort((a, b) => a.name.localeCompare(b.name));
}

// REST runs in the shape the panel shows; `actor` is who started this attempt
// (triggering_actor: the re-runner for a re-run), else whose push or event it was.
export function fromApiRuns(api) {
  return (api?.workflow_runs ?? []).map((r) => ({
    databaseId: r.id, number: r.run_number, attempt: r.run_attempt, displayTitle: r.display_title,
    status: r.status, conclusion: r.conclusion ?? "", workflowName: r.name, headBranch: r.head_branch,
    event: r.event, createdAt: r.created_at, startedAt: r.run_started_at, updatedAt: r.updated_at,
    url: r.html_url, actor: r.triggering_actor?.login ?? r.actor?.login ?? "",
  }));
}

// The issue number when the search box holds only one ("371" or "#371").
export function issueNumber(query) {
  const m = /^#?(\d+)$/.exec((query ?? "").trim());
  return m && Number(m[1]) > 0 ? Number(m[1]) : null;
}

// A REST issue in the shape the panel shows; subs is its sub-issue progress, or null.
export function fromApiIssue(r) {
  const sum = r.sub_issues_summary;
  return {
    number: r.number, title: r.title, state: String(r.state ?? "").toUpperCase(),
    author: { login: r.user?.login ?? "" },
    labels: (r.labels ?? []).map((l) => ({ name: l.name, color: l.color })),
    updatedAt: r.updated_at, url: r.html_url, body: r.body ?? "",
    subs: sum?.total ? { done: sum.completed ?? 0, total: sum.total } : null,
  };
}

// An issue tree ({ issue, children }) as rows, parent before its sub-issues, each with
// its depth.
export function treeRows(node, depth = 0) {
  return [{ ...node.issue, depth }, ...node.children.flatMap((c) => treeRows(c, depth + 1))];
}

// A number search: the issue's tree first, then a divider row and the text-search hits
// (issues that mention the number) not already in the tree.
export function withMentions(tree, found, number) {
  const seen = new Set(tree.map((i) => i.number));
  const rest = (found ?? []).filter((i) => !seen.has(i.number)).map((i) => ({ ...i, depth: 0 }));
  return rest.length ? [...tree, { divider: `Mentions #${number}` }, ...rest] : tree;
}

// Sub-issue progress as the chip shows it.
export function subsLabel(subs) {
  return `sub ${subs.done}/${subs.total} done`;
}

// A run's jobs with their steps (the latest attempt).
export function jobsArgs(repo, runId) {
  return ["api", `repos/${repo}/actions/runs/${runId}/jobs?per_page=100`];
}

// REST jobs and steps in the shape the panel shows; runState reads their status too.
export function fromApiJobs(api) {
  return (api?.jobs ?? []).map((j) => ({
    id: j.id, name: j.name, status: j.status, conclusion: j.conclusion ?? "",
    startedAt: j.started_at ?? null, completedAt: j.completed_at ?? null, url: j.html_url,
    steps: (j.steps ?? []).map((s) => ({
      number: s.number, name: s.name, status: s.status, conclusion: s.conclusion ?? "",
      startedAt: s.started_at ?? null, completedAt: s.completed_at ?? null,
    })),
  }));
}

// GitHub keeps a run "queued" while any job waits for a runner, even with another job
// running; with its jobs loaded, such a run shows as running.
export function withJobs(run, jobs) {
  if (runState(run) !== "queued" || !jobs?.some((j) => runState(j) === "running")) return run;
  return { ...run, status: "in_progress" };
}

// A job's or step's time: elapsed while running, how long it took once done, else "".
export function jobTime(j, now = Date.now()) {
  const start = Date.parse(j.startedAt);
  if (Number.isNaN(start)) return "";
  const state = runState(j);
  if (state === "running") return span(now - start);
  if (state === "queued") return "";
  const end = Date.parse(j.completedAt);
  return Number.isNaN(end) ? "" : span(end - start);
}

// A job lists its steps while running or after failing; others stay one line.
export function stepsShown(job) {
  const s = runState(job);
  return (s === "running" || s === "failure") && job.steps.length > 0;
}

export function stepProgress(job) {
  return { done: job.steps.filter((s) => s.status === "completed").length, total: job.steps.length };
}

// An open run's jobs need loading: never loaded, the run changed since (it finished,
// was re-run), or every `every` ms while it is going; not while a load is out.
export function jobsDue(run, jobs, every, now = Date.now()) {
  if (!jobs) return true;
  if (jobs.loading) return false;
  if (jobs.updatedAt !== run.updatedAt) return true;
  const s = runState(run);
  return (s === "running" || s === "queued") && isStale(jobs.fetchedAt, every, now);
}

// The mod's panes that are the only pane left in their tab: the pane they were split
// from has closed, and closing them lets Herdr close the tab.
export function strandedPanes(panes, mod) {
  const perTab = new Map();
  for (const p of panes) perTab.set(p.tab, (perTab.get(p.tab) ?? 0) + 1);
  return panes.filter((p) => p.mod === mod && perTab.get(p.tab) === 1).map((p) => p.pane);
}
