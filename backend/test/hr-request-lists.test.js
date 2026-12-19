const test = require("node:test");
const assert = require("node:assert/strict");
const { createHrRequestService } = require("../src/utils/hrrequestlists");

const users = [
  { user_id: 1, full_name: "Applicant", employee_code: "E1", department_name: "Sales" },
  { user_id: 2, full_name: "Companion", employee_code: "E2", department_name: "Sales" },
  { user_id: 3, full_name: "Second companion", employee_code: "E3", department_name: "Operations" },
];
const leave = {
  leave_id: 10, employee_id: 2, leave_type: "casual", status: "pending",
  start_date: "2027-01-20", end_date: "2027-01-22", applied_at: "2026-12-19 09:00:00",
};
const visit = {
  visit_id: 20, employee_id: 1, employee_name: "Applicant", status: "approved",
  visit_date: "2027-01-05", end_date: "2027-01-06", location: "Client site",
};

function fixture(visitCol = "visit_id", personCol = "employee_id") {
  const calls = [];
  let currentStatus = "approved";
  const db = { query: async (sql, args) => {
    calls.push({ sql, args });
    if (sql.includes("SHOW COLUMNS")) return [[{ Field: visitCol }, { Field: personCol }]];
    if (sql.includes("FROM leave_applications la")) return [[leave]];
    if (sql.includes("FROM employee_field_visits fv")) {
      assert.match(sql, new RegExp("fvm\\." + visitCol + " = fv.visit_id"));
      assert.match(sql, new RegExp("fvm\\." + personCol + " IN"));
      assert.deepEqual(args, [1, 2, 3, 1, 2, 3]);
      return [[{ ...visit, status: currentStatus }]];
    }
    if (sql.includes("FROM field_visit_members WHERE")) {
      assert.match(sql, new RegExp("SELECT " + visitCol + " visit_id, " + personCol));
      return [[{ visit_id: 20, employee_id: 1 }, { visit_id: 20, employee_id: 2 },
        { visit_id: 20, employee_id: 2 }, { visit_id: 20, employee_id: 3 }, { visit_id: 20, employee_id: 999 }]];
    }
    throw new Error("Unexpected query");
  }};
  const service = createHrRequestService({ db, getLeaveLabel: code => code,
    getHrLeaveDisplayStatus: row => row.status[0].toUpperCase() + row.status.slice(1) });
  return { ...service, calls, setStatus: value => { currentStatus = value; } };
}

for (const [visitCol, personCol] of [["visit_id", "employee_id"], ["field_visit_id", "user_id"]]) {
  test(`includes all upcoming leave and active group participants (${visitCol}/${personCol})`, async () => {
    const service = fixture(visitCol, personCol);
    const data = await service.buildHrRequestLists(users, await service.loadHrRequestRows(users));
    assert.equal(data.leave_applications.length, 1);
    assert.equal(data.leave_applications[0].start_date, "2027-01-20");
    assert.equal(data.leave_applications[0].applied_at, leave.applied_at);
    assert.deepEqual(data.field_visits.map(row => row.employee_id), [1, 2, 3]);
    assert.deepEqual(data.field_visits[1].participant_names, ["Applicant", "Companion", "Second companion"]);
    assert.equal(data.field_visits[1].submitted_by_name, "Applicant");
    assert.equal(data.field_visits[1].submitted_by_id, 1);
    assert.equal(data.field_visit_summary.approved, 3);
    assert.equal(data.field_visit_summary.employees, 3);
    assert.equal(data.field_visits[2].department_name, "Operations");
    const listQuery = service.calls.find(call => call.sql.includes("FROM leave_applications la"));
    assert.doesNotMatch(listQuery.sql, /la\.(start_date|end_date)\s*(?:<=|>=|BETWEEN)/i);
  });
}

test("new request read reflects a changed review status for every participant", async () => {
  const service = fixture();
  service.setStatus("pending");
  const before = await service.buildHrRequestLists(users, await service.loadHrRequestRows(users));
  assert.equal(before.field_visit_summary.pending, 3);
  service.setStatus("approved");
  const after = await service.buildHrRequestLists(users, await service.loadHrRequestRows(users));
  assert.equal(after.field_visit_summary.pending, 0);
  assert.equal(after.field_visit_summary.approved, 3);
});

test("empty authorized scope yields empty lists without querying the database", async () => {
  const service = fixture();
  const data = await service.buildHrRequestLists([], await service.loadHrRequestRows([]));
  assert.deepEqual(data.leave_applications, []);
  assert.deepEqual(data.field_visits, []);
  assert.equal(service.calls.length, 0);
});

test("date filter defaults to all; upcoming and custom date ranges use request dates", async () => {
  const { matchesRequestDates } = await import("../../frontend/src/pages/employee/hrRequestFilters.mjs");
  const today = "2026-12-19";
  assert.equal(matchesRequestDates("2027-01-20", "2027-01-22", {mode:"all"}, today), true);
  assert.equal(matchesRequestDates("2026-12-15", "2026-12-17", {mode:"all"}, today), true);
  assert.equal(matchesRequestDates("2026-12-17", "2026-12-21", {mode:"upcoming"}, today), true);
  assert.equal(matchesRequestDates("2026-12-17", "2026-12-18", {mode:"upcoming"}, today), false);
  assert.equal(matchesRequestDates("2027-01-20", "2027-01-22", {mode:"custom", from:"2027-01-21", to:"2027-01-21"}, today), true);
  assert.equal(matchesRequestDates("2027-01-20", "2027-01-22", {mode:"custom", from:"2027-01-23"}, today), false);
  assert.equal(matchesRequestDates("2027-01-20", "2027-01-22", {mode:"custom", from:"2027-01-23",to:"2027-01-19"}, today), false);
});

test("field visit summary counts each employee row using effective display status", async () => {
  const { summarizeFieldRows } = await import("../../frontend/src/pages/employee/hrRequestFilters.mjs");
  const rows = [
    {employee_id:1, location:"Client site", status:"approved"},
    {employee_id:2, location:"Client site", status:"pending", coverage_visit_id:19},
    {employee_id:3, location:"Client site", status:"pending"},
  ];
  assert.deepEqual(summarizeFieldRows(rows, row => row.coverage_visit_id ? "approved" : row.status),
    {total:3, pending:1, approved:2, rejected:0, employees:3, locations:1});
});

test("HR date counts retain all statuses when the visible table is narrowed to pending", async () => {
  const { matchesRequestDates, summarizeLeaveRows } = await import("../../frontend/src/pages/employee/hrRequestFilters.mjs");
  const rows = [
    { start_date:"2026-12-15", end_date:"2026-12-19", display_status:"Approved" },
    { start_date:"2026-12-19", end_date:"2026-12-19", display_status:"Pending" },
    { start_date:"2026-12-19", end_date:"2026-12-20", display_status:"Reverted" },
    { start_date:"2026-12-25", end_date:"2026-12-25", display_status:"Pending" },
  ];
  const matching = rows.filter(row => matchesRequestDates(row.start_date, row.end_date, {mode:"today"}, "2026-12-19"));
  const result = summarizeLeaveRows(matching);
  assert.equal(result.total, 3);
  assert.equal(result.pending, 1);
  assert.equal(result.approved, 1);
  assert.equal(result.byStatus.Reverted, 1);
  assert.equal(matching.filter(row => row.display_status === "Pending").length, 1);
});
