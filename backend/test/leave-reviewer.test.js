const { test } = require("node:test");
const assert = require("node:assert/strict");

test("final leave identifies actual reviewer instead of assigned admin", async () => {
  const { leaveReviewerDisplay } = await import("../../frontend/src/utils/leaveReviewer.js");
  const leave = { admin_name: "Assigned Admin", reviewed_by_name: "Actual Approver", reviewed_by_role: "administrator", reviewed_by_email: "reviewer@example.com" };
  for (const status of ["approved", "rejected", "reverted"]) {
    assert.deepEqual(leaveReviewerDisplay({ ...leave, status }), {
      name: "Actual Approver", role: "administrator", email: "reviewer@example.com"
    });
  }
  assert.equal(leaveReviewerDisplay({ ...leave, status: "pending" }).name, "Assigned: Assigned Admin");
  assert.equal(leaveReviewerDisplay({ status: "approved", admin_name: "Assigned Admin" }).name, "Reviewer not recorded");
  assert.equal(leaveReviewerDisplay({ status: "pending" }).name, "Pending review");
});

test("all review endpoints reject stale reviewer accounts before database access", async () => {
  const fs = require("node:fs");
  const path = require("node:path");
  const vm = require("node:vm");
  const endpoints = {
    adminleavecontroller: ["reviewLeaveApplication", "reviewLeaveRevertRequest", "furtherApproveLeaveApplication"],
    hrattendancecontroller: ["approveHrLeaveApplication"],
    superadmincontroller: ["reviewSuperadminLeave"],
  };
  for (const [controller, methods] of Object.entries(endpoints)) {
    const source = fs.readFileSync(path.join(__dirname, "../src/controllers", controller + ".js"), "utf8");
    const module = { exports: {} };
    let databaseAccess = false;
    const db = new Proxy({}, { get() { databaseAccess = true; throw Error("Unexpected DB access"); } });
    vm.runInNewContext(source, {
      module, exports: module.exports, console, process, Buffer,
      require: name => name === "../config/db" ? db : name === "crypto" ? require("crypto") : name === "../utils/hrrequestlists" ? { createHrRequestService: () => ({}) } : {},
    });
    for (const method of methods) {
      let status, body;
      const res = { status(code) { status = code; return this; }, json(value) { body = value; return this; } };
      await module.exports[method]({ user: { user_id: 11 }, body: { expected_reviewer_id: 22 } }, res);
      assert.equal(status, 409, method);
      assert.equal(body.success, false, method);
      assert.match(body.message, /Reviewer account changed/, method);
      assert.equal(databaseAccess, false, method);
    }
  }
});
