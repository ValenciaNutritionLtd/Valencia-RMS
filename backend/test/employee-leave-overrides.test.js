const test = require("node:test");
const assert = require("node:assert/strict");
const policy = require("../src/utils/leavepolicy");
const ledger = require("../src/utils/privilegedledger");

const disabled = {paid_leave_disabled_from_year:2027};
const reset = {pl_carry_reset_year:2027};

function mockDb(settings) {
  return {async query(sql, args) {
    if (sql.includes("FROM employee_leave_year_exceptions")) return [settings[args[0]] ? [settings[args[0]]] : []];
    if (sql.includes("used_days") && sql.includes("pending_days")) return [[{used_days:args[1]==="sick"?0.5:0,pending_days:0}]];
    if (sql.startsWith("SHOW COLUMNS")) return [[{Field:"created_at"}]];
    if (sql.includes("DATE_FORMAT(start_date")) return [[]];
    if (sql.includes("extra_days")) return sql.includes("adjustment_year") ? [[]] : [[{extra_days:2}]];
    if (sql.includes("YEAR(start_date)")) return [[]];
    throw Error(sql);
  }};
}

test("paid leave restriction applies only to the specified employee and from the selected year",async()=>{
  const db=mockDb({1:disabled,84:disabled});
  for (const id of [1,84]) {
    assert.deepEqual(await policy.getEmployeeAnnualEntitlements(db,id,2026),{sick:2,casual:2,festival:2});
    for (const year of [2027,2028]) {
      assert.deepEqual(await policy.getEmployeeAnnualEntitlements(db,id,year),{sick:0,casual:0,festival:0});
    }
    const balance=await policy.buildLeaveBalances(db,id,2027);
    for (const type of ["sick","casual","festival"]) {
      assert.equal(balance[type].total,0);
      assert.equal(balance[type].available,0);
    }
    assert.equal(balance.sick.used,0.5);
    assert.equal(balance.mandatory.monthly_credit,1.5);
  }
  const other=await policy.buildLeaveBalances(db,999,2027);
  assert.equal(other.sick.total,9);
  assert.equal(other.casual.total,9);
  assert.equal(other.festival.total,6);
});

test("database-controlled PL resets affect exactly the selected employees and year",async()=>{
  const db=mockDb({21:reset,28:reset,61:reset,139:reset});
  for (const id of [21,28,61,139]) {
    const x=await ledger.load(db,id,null,"2026-12-31",2027);
    assert.equal(x.carry_in,0);
    assert.equal(x.available,1.5);
    assert.deepEqual(await policy.getEmployeeAnnualEntitlements(db,id,2027),{sick:7,casual:7,festival:4});
  }
  const other=await ledger.load(db,999,null,"2026-12-31",2027);
  assert.equal(other.carry_in,6);
  assert.equal(other.available,7.5);
});
