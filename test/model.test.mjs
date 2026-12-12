// Tests for mods/github-panel/model.js (pure logic). Run: node --test test/model.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";

const { runState, checksState, ago, issueArgs, anyActive } =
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

test("issueArgs searches open issues by default", () => {
  const fields = "number,title,state,author,labels,updatedAt,url";
  assert.deepEqual(issueArgs(""), ["issue", "list", "--search", "is:open", "--limit", "50", "--json", fields]);
  assert.deepEqual(issueArgs("  crash  "), ["issue", "list", "--search", "crash", "--state", "open", "--limit", "50", "--json", fields]);
  // a query that names a state chooses it itself
  assert.deepEqual(issueArgs("crash is:closed"), ["issue", "list", "--search", "crash is:closed", "--state", "all", "--limit", "50", "--json", fields]);
});
