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

export const ISSUE_FIELDS = "number,title,state,author,labels,updatedAt,url";

// `gh issue list` arguments for a search box query: open issues by default; a query that
// names a state (is:closed, state:open, ...) decides it itself.
export function issueArgs(query) {
  const q = (query ?? "").trim();
  if (!q) return ["issue", "list", "--search", "is:open", "--limit", "50", "--json", ISSUE_FIELDS];
  const namesState = /\b(is|state):(open|closed|all)\b/i.test(q);
  return ["issue", "list", "--search", q, "--state", namesState ? "all" : "open", "--limit", "50", "--json", ISSUE_FIELDS];
}
