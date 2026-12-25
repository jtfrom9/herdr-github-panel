// Tests for mods/github-panel/model.js (pure logic). Run: node --test test/model.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";

const { runState, checksState, ago, issueArgs, prArgs, anyActive, pageCount, pageOf, cleanBody, ISSUES_PER_PAGE, normPath, isUnder, agentsSettled, isStale, pinned, unpinned, prMark, span, runTime, activeSummary, activeFirst, sectionSize, headerMod, runsArgs, fromApiRuns, issueNumber, fromApiIssue, treeRows, withMentions, subsLabel, jobsArgs, fromApiJobs, jobTime, stepsShown, stepProgress, jobsDue, strandedPanes, withJobs, labelQuery, workflowsArgs, fromApiWorkflows } =
  await import(new URL("../mods/github-panel/model.js", import.meta.url).href);

test("runState maps gh run status and conclusion", () => {
  assert.equal(runState({ status: "in_progress", conclusion: "" }), "running");
  assert.equal(runState({ status: "queued", conclusion: "" }), "queued");
  assert.equal(runState({ status: "waiting", conclusion: "" }), "queued");
  assert.equal(runState({ status: "completed", conclusion: "success" }), "success");
  assert.equal(runState({ status: "completed", conclusion: "failure" }), "failure");
  assert.equal(runState({ status: "completed", conclusion: "timed_out" }), "failure");
  assert.equal(runState({ status: "completed", conclusion: "startup_failure" }), "failure");
  assert.equal(runState({ status: "completed", conclusion: "cancelled" }), "cancelled");
  assert.equal(runState({ status: "completed", conclusion: "skipped" }), "skipped");
  assert.equal(runState({ status: "completed", conclusion: "neutral" }), "skipped");
});

test("anyActive: a running or queued run keeps the poll fast", () => {
  assert.equal(anyActive([{ status: "completed", conclusion: "success" }]), false);
  assert.equal(anyActive([{ status: "completed", conclusion: "success" }, { status: "in_progress" }]), true);
  assert.equal(anyActive([]), false);
});

test("checksState rolls up a PR's checks", () => {
  assert.equal(checksState([]), "none");
  assert.equal(checksState(null), "none");
  const ok = { __typename: "CheckRun", status: "COMPLETED", conclusion: "SUCCESS" };
  const skip = { __typename: "CheckRun", status: "COMPLETED", conclusion: "SKIPPED" };
  const bad = { __typename: "CheckRun", status: "COMPLETED", conclusion: "FAILURE" };
  const going = { __typename: "CheckRun", status: "IN_PROGRESS", conclusion: "" };
  const ctxOk = { __typename: "StatusContext", state: "SUCCESS" };
  const ctxPending = { __typename: "StatusContext", state: "PENDING" };
  const ctxErr = { __typename: "StatusContext", state: "ERROR" };
  assert.equal(checksState([ok, skip, ctxOk]), "success");
  assert.equal(checksState([ok, going]), "pending");
  assert.equal(checksState([ok, ctxPending]), "pending");
  assert.equal(checksState([ok, going, bad]), "failure"); // a failure wins over pending
  assert.equal(checksState([ok, ctxErr]), "failure");
});

test("ago gives a short relative time", () => {
  const now = Date.parse("2026-12-12T12:00:00Z");
  assert.equal(ago("2026-12-12T11:59:40Z", now), "now");
  assert.equal(ago("2026-12-12T11:55:00Z", now), "5m");
  assert.equal(ago("2026-12-12T09:00:00Z", now), "3h");
  assert.equal(ago("2026-12-10T12:00:00Z", now), "2d");
  assert.equal(ago("2026-08-12T12:00:00Z", now), "4mo");
  assert.equal(ago("", now), "");
});

test("issueArgs: open or closed issues, up to 100 with bodies", () => {
  const fields = "number,title,state,author,labels,updatedAt,url,body";
  assert.deepEqual(issueArgs(""), ["issue", "list", "--state", "open", "--limit", "100", "--json", fields]);
  assert.deepEqual(issueArgs("", "closed"), ["issue", "list", "--state", "closed", "--limit", "100", "--json", fields]);
  assert.deepEqual(issueArgs("  crash  "), ["issue", "list", "--search", "crash", "--state", "open", "--limit", "100", "--json", fields]);
  assert.deepEqual(issueArgs("crash", "closed"), ["issue", "list", "--search", "crash", "--state", "closed", "--limit", "100", "--json", fields]);
  // a query that names a state chooses it itself
  assert.deepEqual(issueArgs("crash is:closed", "open"), ["issue", "list", "--search", "crash is:closed", "--state", "all", "--limit", "100", "--json", fields]);
});

test("labelQuery: the search a clicked label runs", () => {
  assert.equal(labelQuery("refactor"), 'label:"refactor"');
  assert.equal(labelQuery("good first issue"), 'label:"good first issue"');
});

test("prArgs: every open PR, or the latest 50 closed or merged", () => {
  const fields = "number,title,state,author,headRefName,isDraft,reviewDecision,updatedAt,url,statusCheckRollup,body";
  assert.deepEqual(prArgs(), ["pr", "list", "--state", "open", "--limit", "200", "--json", fields]);
  assert.deepEqual(prArgs("closed"), ["pr", "list", "--state", "closed", "--limit", "50", "--json", fields]);
});

test("prMark: checks for open PRs, merged or closed otherwise", () => {
  assert.equal(prMark({ state: "OPEN", statusCheckRollup: [] }), "none");
  assert.equal(prMark({ state: "OPEN", statusCheckRollup: [{ __typename: "StatusContext", state: "ERROR" }] }), "failure");
  assert.equal(prMark({ state: "MERGED", statusCheckRollup: [] }), "merged");
  assert.equal(prMark({ state: "CLOSED", statusCheckRollup: [] }), "closed");
});

test("pinned and unpinned keep a trimmed, unique, ordered list", () => {
  assert.deepEqual(pinned([], "  label:bug "), ["label:bug"]);
  assert.deepEqual(pinned(["label:bug"], "label:bug"), ["label:bug"]);
  assert.deepEqual(pinned(["label:bug"], ""), ["label:bug"]);
  assert.deepEqual(pinned(["label:bug"], "crash"), ["label:bug", "crash"]);
  assert.deepEqual(unpinned(["label:bug", "crash"], "label:bug"), ["crash"]);
});

test("issues page by 10", () => {
  assert.equal(ISSUES_PER_PAGE, 10);
  const items = Array.from({ length: 23 }, (_, i) => i);
  assert.equal(pageCount(0), 1);
  assert.equal(pageCount(10), 1);
  assert.equal(pageCount(23), 3);
  assert.deepEqual(pageOf(items, 0), items.slice(0, 10));
  assert.deepEqual(pageOf(items, 2), [20, 21, 22]);
  assert.deepEqual(pageOf(items, 9), [20, 21, 22]); // past the end: last page
  assert.deepEqual(pageOf(items, -1), items.slice(0, 10));
});

test("cleanBody drops HTML comments and blank runs, and says when empty", () => {
  assert.equal(cleanBody("<!--\ntemplate\n-->\n\nFixes #3\n\n\n\nDetails"), "Fixes #3\n\nDetails");
  assert.equal(cleanBody("<!-- only a comment -->"), "_No description._");
  assert.equal(cleanBody(null), "_No description._");
  assert.equal(cleanBody("  hello \r\n world "), "hello \n world");
});

test("normPath makes Windows and POSIX folders comparable", () => {
  assert.equal(normPath("C:\\work\\zoo\\"), "c:/work/zoo");
  assert.equal(normPath("C:/Work/Zoo"), "c:/work/zoo");
  assert.equal(normPath("/home/me/Repo/"), "/home/me/Repo");
  assert.equal(normPath(null), "");
});

test("isUnder: the folder itself or anything below it", () => {
  assert.equal(isUnder("C:\\work\\zoo", "C:/work/zoo"), true);
  assert.equal(isUnder("C:\\work\\zoo\\src", "C:/work/zoo"), true);
  assert.equal(isUnder("C:\\work\\zoo2", "C:/work/zoo"), false);
  assert.equal(isUnder("C:\\work", "C:/work/zoo"), false);
  assert.equal(isUnder("", "C:/work/zoo"), false);
});

test("agentsSettled fires when an agent in the repo stops working", () => {
  const root = "C:/work/zoo";
  const before = new Map([["t1", "working"], ["t2", "idle"], ["t9", "working"]]);
  const now = [
    { terminal: "t1", status: "done", cwd: "C:\\work\\zoo" },          // settled in the repo
    { terminal: "t2", status: "working", cwd: "C:\\work\\zoo\\src" },
    { terminal: "t9", status: "idle", cwd: "C:\\work\\other" },        // settled elsewhere
    { terminal: null, status: null, cwd: null },                        // a mod pane
  ];
  const r = agentsSettled(before, now, root);
  assert.equal(r.settled, true);
  assert.deepEqual([...r.statuses], [["t1", "done"], ["t2", "working"], ["t9", "idle"]]);
  // the next look with nothing changed: nothing fires
  assert.equal(agentsSettled(r.statuses, now, root).settled, false);
  // only the other repo's agent settling: nothing fires
  const other = agentsSettled(new Map([["t9", "working"]]), now, root);
  assert.equal(other.settled, false);
  // an agent blocked on the user also counts as settled
  assert.equal(agentsSettled(new Map([["t2", "working"]]), [{ terminal: "t2", status: "blocked", cwd: root }], root).settled, true);
  // without a root (unknown repo folder) nothing fires
  assert.equal(agentsSettled(before, now, null).settled, false);
});

test("isStale: never loaded, or older than the interval", () => {
  assert.equal(isStale(undefined, 1000, 5000), true);
  assert.equal(isStale(4500, 1000, 5000), false);
  assert.equal(isStale(4000, 1000, 5000), true);
});

test("span: a compact duration", () => {
  assert.equal(span(0), "0s");
  assert.equal(span(45_000), "45s");
  assert.equal(span(192_000), "3m12s");
  assert.equal(span(3_900_000), "1h05m");
  assert.equal(span(-5), "0s");
});

test("runTime: elapsed while running, since-end and duration once stopped", () => {
  const now = Date.parse("2026-12-12T12:00:00Z");
  assert.deepEqual(runTime({ status: "in_progress", startedAt: "2026-12-12T11:56:48Z", updatedAt: "2026-12-12T11:59:00Z" }, now),
    { kind: "running", text: "3m12s" });
  assert.deepEqual(runTime({ status: "queued", startedAt: "2026-12-12T11:59:20Z", createdAt: "2026-12-12T11:59:20Z" }, now),
    { kind: "queued", text: "40s" });
  assert.deepEqual(runTime({ status: "completed", conclusion: "success", startedAt: "2026-12-12T09:00:00Z", updatedAt: "2026-12-12T09:01:30Z" }, now),
    { kind: "ended", text: "2h (1m30s)" });
  assert.deepEqual(runTime({ status: "completed", conclusion: "failure", startedAt: "2026-12-12T11:59:00Z", updatedAt: "2026-12-12T11:59:50Z" }, now),
    { kind: "ended", text: "now (50s)" });
});

test("sectionSize: PRs, Issues and Actions share the height 2:6:2", () => {
  assert.deepEqual(["prs", "issues", "actions"].map((x) => sectionSize(x, 1000).grow), [2, 6, 2]);
});

test("sectionSize: at its least height without content, up to the content's height with it", () => {
  for (const x of ["prs", "issues", "actions"]) {
    const { min } = sectionSize(x, 0);
    assert.ok(min > 28); // more than the header
    assert.equal(sectionSize(x, undefined).max, min); // not measured yet
    assert.equal(sectionSize(x, 10).max, min);
    // the header, then the content (rounded up, so it never scrolls by a fraction)
    assert.deepEqual(sectionSize(x, 500.2), { ...sectionSize(x, 0), max: 28 + 501 });
  }
  // an empty PR list takes the least room
  assert.ok(sectionSize("prs", 0).min < sectionSize("actions", 0).min);
  assert.ok(sectionSize("actions", 0).min < sectionSize("issues", 0).min);
});

test("sectionSize: the measured height is in window px, so the app's zoom is divided out", () => {
  // three 52px rows at zoom 1.5 measure 234
  assert.equal(sectionSize("prs", 234, 1.5).max, 28 + 156);
});

test("headerMod: the mod drawing pane headers in a layout", () => {
  const tabs = (pane) => ({ type: "block", content: { tab: "active", pane } });
  const header = (mod) => tabs({ header: { content: { mod }, height: 30 } });
  assert.equal(headerMod(header("pane")), "pane");
  // nested, past blocks of other kinds
  assert.equal(headerMod({ type: "row", children: [{ type: "block", content: { mod: "spaces" } }, { type: "column", children: [header("my-pane")] }] }), "my-pane");
  // a stack shows its active child, else its first visible one
  const stack = (active) => ({ type: "stack", active, children: [{ ...header("a"), id: "a", hidden: true }, { ...header("b"), id: "b" }, { ...header("c"), id: "c" }] });
  assert.equal(headerMod(stack("c")), "c");
  assert.equal(headerMod(stack("a")), "b");
  // hidden, headerless or missing
  assert.equal(headerMod({ ...header("pane"), hidden: true }), null);
  assert.equal(headerMod(tabs({})), null);
  assert.equal(headerMod(null), null);
});

test("activeSummary: every running then queued run, newest first, with its time", () => {
  const now = Date.parse("2026-12-23T10:05:00Z");
  const run = (displayTitle, status, startedAt) => ({ displayTitle, status, conclusion: "", startedAt, createdAt: startedAt });
  const done = { displayTitle: "old", status: "completed", conclusion: "success", startedAt: "2026-12-23T09:00:00Z", updatedAt: "2026-12-23T09:01:00Z" };
  assert.deepEqual(activeSummary([done], now), []);
  assert.deepEqual(activeSummary([], now), []);
  // runs come newest first; running ones before queued ones
  assert.deepEqual(activeSummary([run("q", "queued", "2026-12-23T10:04:30Z"), run("a", "in_progress", "2026-12-23T10:02:00Z"), done, run("b", "in_progress", "2026-12-23T10:00:00Z")], now), [
    { state: "running", title: "a", time: "3m00s" },
    { state: "running", title: "b", time: "5m00s" },
    { state: "queued", title: "q", time: "30s" },
  ]);
});
test("activeFirst: running and queued runs move to the top, each group keeping its order", () => {
  const r = (id, status, conclusion = "") => ({ databaseId: id, status, conclusion });
  const runs = [r(1, "completed", "success"), r(2, "in_progress"), r(3, "completed", "failure"), r(4, "queued"), r(5, "in_progress")];
  assert.deepEqual(activeFirst(runs).map((x) => x.databaseId), [2, 4, 5, 1, 3]);
  // nothing going: unchanged; the input is not reordered in place
  const idle = [r(1, "completed", "success"), r(2, "completed", "cancelled")];
  assert.deepEqual(activeFirst(idle), idle);
  activeFirst(runs);
  assert.deepEqual(runs.map((x) => x.databaseId), [1, 2, 3, 4, 5]);
});

test("runsArgs asks the REST API for the latest 30 runs of a repo", () => {
  assert.deepEqual(runsArgs("i-eight/zoo"), ["api", "repos/i-eight/zoo/actions/runs?per_page=30"]);
  // one workflow's latest 30, however far back they are
  assert.deepEqual(runsArgs("i-eight/zoo", "308468073"), ["api", "repos/i-eight/zoo/actions/workflows/308468073/runs?per_page=30"]);
  assert.deepEqual(runsArgs("i-eight/zoo", ""), ["api", "repos/i-eight/zoo/actions/runs?per_page=30"]);
});

test("runsArgs asks for an older page, counted from 0, with or without a workflow", () => {
  assert.deepEqual(runsArgs("i-eight/zoo", "", 0), ["api", "repos/i-eight/zoo/actions/runs?per_page=30"]);
  assert.deepEqual(runsArgs("i-eight/zoo", "", 1), ["api", "repos/i-eight/zoo/actions/runs?per_page=30&page=2"]);
  assert.deepEqual(runsArgs("i-eight/zoo", "308468073", 4), ["api", "repos/i-eight/zoo/actions/workflows/308468073/runs?per_page=30&page=5"]);
});

test("pageCount takes another page size, for runs", () => {
  assert.equal(pageCount(0, 30), 1);
  assert.equal(pageCount(30, 30), 1);
  assert.equal(pageCount(31, 30), 2);
});

test("workflows: the repo's active ones, by name, ids as strings", () => {
  assert.deepEqual(workflowsArgs("i-eight/zoo"), ["api", "repos/i-eight/zoo/actions/workflows?per_page=100"]);
  assert.deepEqual(fromApiWorkflows({ workflows: [
    { id: 2, name: "Test", state: "active" }, { id: 3, name: "Old", state: "disabled_manually" }, { id: 1, name: "Build", state: "active" },
  ] }), [{ id: "1", name: "Build" }, { id: "2", name: "Test" }]);
  assert.deepEqual(fromApiWorkflows(null), []);
});

test("fromApiRuns maps REST runs to the panel's shape, with who ran them", () => {
  const api = { total_count: 2, workflow_runs: [
    { id: 11, run_number: 170, run_attempt: 2, display_title: "Build", status: "in_progress", conclusion: null,
      name: "App Build", head_branch: "main", event: "workflow_dispatch", created_at: "2026-12-12T07:00:00Z",
      run_started_at: "2026-12-12T07:01:00Z", updated_at: "2026-12-12T07:02:00Z", html_url: "https://x/11",
      actor: { login: "alice" }, triggering_actor: { login: "bob" } },
    { id: 12, run_number: 9, run_attempt: 1, display_title: "Test", status: "completed", conclusion: "success",
      name: "CI", head_branch: "dev", event: "push", created_at: "2026-12-12T06:00:00Z",
      run_started_at: "2026-12-12T06:00:05Z", updated_at: "2026-12-12T06:03:00Z", html_url: "https://x/12",
      actor: { login: "carol" }, triggering_actor: null },
  ] };
  assert.deepEqual(fromApiRuns(api), [
    { databaseId: 11, number: 170, attempt: 2, displayTitle: "Build", status: "in_progress", conclusion: "",
      workflowName: "App Build", headBranch: "main", event: "workflow_dispatch", createdAt: "2026-12-12T07:00:00Z",
      startedAt: "2026-12-12T07:01:00Z", updatedAt: "2026-12-12T07:02:00Z", url: "https://x/11", actor: "bob" },
    { databaseId: 12, number: 9, attempt: 1, displayTitle: "Test", status: "completed", conclusion: "success",
      workflowName: "CI", headBranch: "dev", event: "push", createdAt: "2026-12-12T06:00:00Z",
      startedAt: "2026-12-12T06:00:05Z", updatedAt: "2026-12-12T06:03:00Z", url: "https://x/12", actor: "carol" },
  ]);
  assert.deepEqual(fromApiRuns(null), []);
});

test("issueNumber: a query that is just an issue number", () => {
  assert.equal(issueNumber("371"), 371);
  assert.equal(issueNumber(" #371 "), 371);
  assert.equal(issueNumber("371 crash"), null);
  assert.equal(issueNumber("label:bug"), null);
  assert.equal(issueNumber(""), null);
  assert.equal(issueNumber("#0"), null);
});

test("fromApiIssue maps a REST issue to the panel's shape with its sub-issue progress", () => {
  const rest = { number: 371, title: "T", state: "open", user: { login: "me" },
    labels: [{ name: "design", color: "a2eeef", id: 1 }], updated_at: "2026-12-12T00:00:00Z",
    html_url: "https://x/371", body: "b", sub_issues_summary: { total: 6, completed: 1, percent_completed: 16 } };
  assert.deepEqual(fromApiIssue(rest), { number: 371, title: "T", state: "OPEN", author: { login: "me" },
    labels: [{ name: "design", color: "a2eeef" }], updatedAt: "2026-12-12T00:00:00Z", url: "https://x/371",
    body: "b", subs: { done: 1, total: 6 } });
  const leaf = fromApiIssue({ ...rest, state: "closed", sub_issues_summary: { total: 0, completed: 0 }, user: null, labels: null });
  assert.equal(leaf.state, "CLOSED");
  assert.equal(leaf.subs, null);
  assert.deepEqual(leaf.labels, []);
  assert.equal(leaf.author.login, "");
});

test("treeRows flattens a parent and its sub-issues depth first, with depths", () => {
  const tree = { issue: { number: 1 }, children: [
    { issue: { number: 2 }, children: [{ issue: { number: 4 }, children: [] }] },
    { issue: { number: 3 }, children: [] },
  ] };
  assert.deepEqual(treeRows(tree).map((i) => [i.number, i.depth]), [[1, 0], [2, 1], [4, 2], [3, 1]]);
});

test("withMentions: the tree, then a divider and the search hits not already in it", () => {
  const tree = [{ number: 1, depth: 0 }, { number: 2, depth: 1 }];
  const found = [{ number: 2 }, { number: 5 }, { number: 1 }, { number: 7 }];
  assert.deepEqual(withMentions(tree, found, 1), [
    { number: 1, depth: 0 }, { number: 2, depth: 1 },
    { divider: "Mentions #1" }, { number: 5, depth: 0 }, { number: 7, depth: 0 },
  ]);
  // nothing beyond the tree: no divider
  assert.deepEqual(withMentions(tree, [{ number: 2 }], 1), tree);
});

test("subsLabel: sub-issue progress in words", () => {
  assert.equal(subsLabel({ done: 7, total: 18 }), "sub 7/18 done");
});

test("jobsArgs asks for a run's jobs with their steps", () => {
  assert.deepEqual(jobsArgs("i-eight/zoo", 11), ["api", "repos/i-eight/zoo/actions/runs/11/jobs?per_page=100"]);
});

test("fromApiJobs maps REST jobs and their steps", () => {
  const api = { total_count: 1, jobs: [
    { id: 5, name: "build (ubuntu)", status: "in_progress", conclusion: null, started_at: "2026-12-12T07:01:00Z",
      completed_at: null, html_url: "https://x/job/5", steps: [
        { number: 1, name: "Set up job", status: "completed", conclusion: "success", started_at: "2026-12-12T07:01:00Z", completed_at: "2026-12-12T07:01:02Z" },
        { number: 2, name: "Run tests", status: "in_progress", conclusion: null, started_at: "2026-12-12T07:01:02Z", completed_at: null },
      ] },
    { id: 6, name: "lint", status: "queued", conclusion: null, started_at: null, completed_at: null, html_url: "https://x/job/6" },
  ] };
  assert.deepEqual(fromApiJobs(api), [
    { id: 5, name: "build (ubuntu)", status: "in_progress", conclusion: "", startedAt: "2026-12-12T07:01:00Z",
      completedAt: null, url: "https://x/job/5", steps: [
        { number: 1, name: "Set up job", status: "completed", conclusion: "success", startedAt: "2026-12-12T07:01:00Z", completedAt: "2026-12-12T07:01:02Z" },
        { number: 2, name: "Run tests", status: "in_progress", conclusion: "", startedAt: "2026-12-12T07:01:02Z", completedAt: null },
      ] },
    { id: 6, name: "lint", status: "queued", conclusion: "", startedAt: null, completedAt: null, url: "https://x/job/6", steps: [] },
  ]);
  assert.deepEqual(fromApiJobs(null), []);
});

test("jobTime: elapsed while running, duration once done, nothing before it starts", () => {
  const now = Date.parse("2026-12-12T12:00:00Z");
  assert.equal(jobTime({ status: "in_progress", startedAt: "2026-12-12T11:58:30Z" }, now), "1m30s");
  assert.equal(jobTime({ status: "completed", conclusion: "success", startedAt: "2026-12-12T11:00:00Z", completedAt: "2026-12-12T11:00:42Z" }, now), "42s");
  assert.equal(jobTime({ status: "queued", startedAt: null }, now), "");
  assert.equal(jobTime({ status: "completed", conclusion: "skipped", startedAt: null, completedAt: null }, now), "");
});

test("stepsShown: steps of a running or failed job", () => {
  assert.equal(stepsShown({ status: "in_progress", conclusion: "", steps: [{}] }), true);
  assert.equal(stepsShown({ status: "completed", conclusion: "failure", steps: [{}] }), true);
  assert.equal(stepsShown({ status: "completed", conclusion: "success", steps: [{}] }), false);
  assert.equal(stepsShown({ status: "queued", conclusion: "", steps: [] }), false);
});

test("stepProgress: steps finished out of all", () => {
  assert.deepEqual(stepProgress({ steps: [{ status: "completed" }, { status: "in_progress" }, { status: "queued" }] }), { done: 1, total: 3 });
  assert.deepEqual(stepProgress({ steps: [] }), { done: 0, total: 0 });
});

test("jobsDue: an open run's jobs load first, poll while it runs, and once more after it changes", () => {
  const now = 100_000;
  const going = { status: "in_progress", updatedAt: "a" }, done = { status: "completed", conclusion: "success", updatedAt: "b" };
  assert.equal(jobsDue(going, undefined, 10_000, now), true);
  assert.equal(jobsDue(going, { fetchedAt: 95_000, updatedAt: "a" }, 10_000, now), false);
  assert.equal(jobsDue(going, { fetchedAt: 90_000, updatedAt: "a" }, 10_000, now), true);
  assert.equal(jobsDue(done, { fetchedAt: 0, updatedAt: "b" }, 10_000, now), false); // finished and seen
  assert.equal(jobsDue(done, { fetchedAt: 99_000, updatedAt: "a" }, 10_000, now), true); // it finished since
  assert.equal(jobsDue(going, { fetchedAt: 0, updatedAt: "a", loading: true }, 10_000, now), false);
});

test("withJobs: a queued run with a running job shows as running", () => {
  const run = { status: "queued", conclusion: "", updatedAt: "a" };
  const going = [{ status: "in_progress" }, { status: "queued" }], waiting = [{ status: "queued" }];
  assert.equal(runState(withJobs(run, going)), "running");
  assert.equal(runState(withJobs(run, waiting)), "queued");
  assert.equal(withJobs(run, null), run); // jobs not loaded yet
  const done = { status: "completed", conclusion: "success" };
  assert.equal(withJobs(done, going), done); // only a queued run is corrected
});

test("strandedPanes: the mod's panes left alone in their tab", () => {
  const panes = [
    { pane: "p1", tab: "t1", terminal: "a" }, { pane: "p2", tab: "t1", terminal: null, mod: "github-panel" },
    { pane: "p3", tab: "t2", terminal: null, mod: "github-panel" },
    { pane: "p4", tab: "t3", terminal: null, mod: "github-panel" }, { pane: "p5", tab: "t3", terminal: null, mod: "other" },
    { pane: "p6", tab: "t4", terminal: null, mod: "other" },
  ];
  assert.deepEqual(strandedPanes(panes, "github-panel"), ["p3"]);
  assert.deepEqual(strandedPanes([], "github-panel"), []);
});
