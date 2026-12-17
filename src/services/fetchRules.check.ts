import assert from "node:assert/strict";
import { failurePlan, timeoutPlan } from "./fetchRules";

// A refusal from the origin is the ladder's problem, not a session to refresh
assert.equal(failurePlan({ status: 403, hasMoreAttempts: true }), "auth");
assert.equal(failurePlan({ status: 401, hasMoreAttempts: true }), "auth");
assert.equal(failurePlan({ status: 403, hasMoreAttempts: false }), "auth");

// A transient status is worth another try while attempts remain, and is handed
// to the caller on the last one
assert.equal(failurePlan({ status: 500, hasMoreAttempts: true }), "retry");
assert.equal(failurePlan({ status: 503, hasMoreAttempts: true }), "retry");
assert.equal(failurePlan({ status: 429, hasMoreAttempts: true }), "retry");
assert.equal(failurePlan({ status: 500, hasMoreAttempts: false }), "final");
assert.equal(failurePlan({ status: 429, hasMoreAttempts: false }), "final");

// A 4xx that is not auth is final on the first attempt
assert.equal(failurePlan({ status: 404, hasMoreAttempts: true }), "final");
assert.equal(failurePlan({ status: 400, hasMoreAttempts: true }), "final");

// Timeouts retry once, then settle
assert.equal(timeoutPlan(0, 2), "retry");
assert.equal(timeoutPlan(1, 2), "final");
assert.equal(timeoutPlan(0, 1), "final");
