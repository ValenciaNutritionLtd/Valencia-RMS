const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const policy = require("../src/utils/leavepolicy");
const { halfDayPunchWarning } = require("../src/utils/halfdaypunch");

test("Sick Leave duration is selectable before dates and selects today's IST date, even on December 31", async () => {
  const { canSelectHalfDay, changeLeaveDuration, isTodayOnlyHalfDay, halfDayAllowedForYear } =
    await import("../../frontend/src/utils/leaveDuration.js");
  const { getIndiaHolidayDate } =
    await import("../../frontend/src/utils/festivalApplication.js");
  const today = getIndiaHolidayDate(new Date("2026-12-30T18:30:00Z"));
  assert.equal(today, "2026-12-31");
  for (const type of ["sick", "unpaid_sick"]) {
    assert.equal(canSelectHalfDay(type), true);
    assert.equal(isTodayOnlyHalfDay(type), true);
    for (const start_date of ["", "2027-01-01", today]) {
      const form = {duration_type:"full_day", start_date, end_date:start_date, reason:"Test"};
      const next = changeLeaveDuration(form, type, "half_day", today, 2026);
      assert.deepEqual(next, {...form, start_date:today, end_date:today, duration_type:"half_day", half_day_session:"first_half"});
      assert.equal(halfDayAllowedForYear(type, 2026, today), true);
      assert.equal(halfDayAllowedForYear(type, 2027, today), false);
      assert.equal(changeLeaveDuration(form, type, "half_day", today, 2027), form);
      assert.equal(changeLeaveDuration({...next, half_day_session:"second_half"}, type, "half_day", today).half_day_session, "second_half");
      assert.equal(changeLeaveDuration(next, type, "full_day", today).duration_type, "full_day");
    }
  }
  assert.equal(halfDayAllowedForYear("sick", 2027, "2027-01-01"), true);
  for (const type of ["casual", "unpaid"]) {
    assert.equal(canSelectHalfDay(type), true);
    assert.equal(changeLeaveDuration({start_date:"2027-01-04"}, type, "half_day", today).end_date, "2027-01-04");
  }
  for (const type of ["mandatory", "festival"]) {
    assert.equal(canSelectHalfDay(type), false);
    const form = {duration_type:"full_day"};
    assert.equal(changeLeaveDuration(form, type, "half_day", today), form);
  }
});

const source = fs.readFileSync(path.join(__dirname, "../src/controllers/employeeleavecontroller.js"), "utf8");
function setup({available = 7, now = "2027-01-04T08:00:00Z", history = [], lockedHistory = history} = {}) {
  const inserts = [], balanceYears = [], overlapChecks = [];
  const db = {
    async query(sql, args, locked = false) {
      if (sql.includes("SHOW COLUMNS FROM leave_applications")) return [[{Field:"duration_type"},{Field:"half_day_session"},{Field:"subject"}]];
      if (sql.includes("FROM leave_applications") && /AND NOT\s*\(/.test(sql)) {
        overlapChecks.push(locked);
        const activeFilter = /LOWER\(TRIM\(status\)\) IN \('pending', 'approved'\)/.test(sql);
        const revertFilter = /LOWER\(TRIM\(COALESCE\(revert_status, 'none'\)\)\)/.test(sql);
        const rows = (locked ? lockedHistory : history).filter(row =>
          row.employee_id === args[0] && row.end_date >= args[1] && row.start_date <= args[2] &&
          (!activeFilter || ["pending","approved"].includes(row.status.trim().toLowerCase())) &&
          (revertFilter ? String(row.revert_status || "none").trim().toLowerCase() : row.revert_status) !== "approved");
        return [rows];
      }
      if (sql.includes("FROM leave_applications")) return [[]];
      if (sql.includes("INSERT INTO leave_applications")) {
        const columns = sql.match(/leave_applications \(([^)]+)\)/)[1].split(", ");
        inserts.push(Object.fromEntries(columns.map((column,i)=>[column,args[i]])));
        return [{insertId:1}];
      }
      if (sql.includes("INSERT INTO leave_review_tokens")) return [{}];
      if (sql.includes("user_mail_recipient_overrides")) return [[{status:"disabled"}]];
      if (sql.includes("FROM users u")) return [[{user_id:42,applicant_role:"admin"}]];
      throw Error("Unexpected query: " + sql);
    },
  };
  db.getConnection = async () => ({query: (sql,args) => db.query(sql,args,true),release(){}});
  const FixedDate = class extends Date {constructor(...args){if(args.length)super(...args);else super(now);}};
  const module = {exports:{}};
  const dependencies = {
    crypto:require("node:crypto"), "../config/db":db, "../utils/leavepolicy":{...policy, async buildLeaveBalances(_db,_id,year){balanceYears.push(year);return {sick:{available},casual:{available},festival:{available}};}},
    "../utils/leaveschedule":require("../src/utils/leaveschedule"), "../utils/privilegedledger":{async lock(){return "test-lock";},async unlock(){},async load(){return {allowed:true};}},
    "../utils/leaveaudience":require("../src/utils/leaveaudience"), "../data/holidays":require("../src/data/holidays"),
    "../utils/emailservice":{sendMail(){throw Error("No email should be sent during a test");}},
  };
  vm.runInNewContext(source,{module,exports:module.exports,Date:FixedDate,Intl,console,process,Buffer,
    require:name=>{if(Object.hasOwn(dependencies,name))return dependencies[name];throw Error(name);}});
  async function apply(body={}) {
    let status=200, data;
    await module.exports.applyEmployeeLeave({user:{user_id:42},body:{leave_type:"sick",reason:"Test",duration_type:"half_day",start_date:"2027-01-04",end_date:"2027-01-04",half_day_session:"first_half",...body}},
      {status(value){status=value;return this;},json(value){data=value;return this;}});
    return {status,data};
  }
  return {apply,inserts,balanceYears,overlapChecks};
}

test("backend saves both same-day Sick Leave sessions as pending 0.5 day in the correct year", async () => {
  for (const half_day_session of ["first_half","second_half"]) {
    const s = setup({available:0.5});
    const response = await s.apply({half_day_session,end_date:"2027-01-06"});
    assert.equal(response.status,201);
    assert.equal(response.data.application.total_days,0.5);
    assert.equal(s.inserts[0].total_days,0.5);
    assert.equal(s.inserts[0].duration_type,"half_day");
    assert.equal(s.inserts[0].half_day_session,half_day_session);
    assert.equal(s.inserts[0].end_date,"2027-01-04");
    assert.equal(s.inserts[0].status,"pending");
    assert.deepEqual(s.balanceYears,[2027]);
    assert.equal(halfDayPunchWarning({leave:s.inserts[0],date:"2027-01-04",today:"2027-01-05",biometricLastDate:"2027-01-04",checkIn:null,checkOut:null}),
      half_day_session==="first_half"?"No punch data found – Second Half":"No punch data found – First Half");
  }
});

test("backend rejects non-today, invalid session, Sunday and insufficient paid Sick Leave", async () => {
  for (const body of [{start_date:"2027-01-03"},{start_date:"2027-01-05"},{half_day_session:"invalid"}]) {
    const s=setup(); assert.equal((await s.apply(body)).status,400); assert.equal(s.inserts.length,0);
  }
  const sunday=setup({now:"2027-01-03T08:00:00Z"});
  assert.equal((await sunday.apply({start_date:"2027-01-03"})).status,400);
  const noBalance=setup({available:0.25});
  assert.equal((await noBalance.apply()).status,400); assert.equal(noBalance.inserts.length,0);
});

test("actual leave balance calculation reserves pending and deducts approved Sick Leave by 0.5 without double counting", async () => {
  for (const status of ["pending","approved"]) {
    const db={async query(sql,args){
      if(sql.includes("FROM employee_leave_year_exceptions")) return [[]];
      if(sql.includes("used_days") && sql.includes("pending_days")) return [[{
        used_days:args[1]==="sick" && status==="approved"?0.5:0,
        pending_days:args[1]==="sick" && status==="pending"?0.5:0,
      }]];
      if(sql.startsWith("SHOW COLUMNS")) return [[{Field:"created_at"}]];
      if(sql.includes("DATE_FORMAT(start_date") || sql.includes("extra_days") || sql.includes("YEAR(start_date)")) return [[]];
      throw Error(sql);
    }};
    const balance=await policy.buildLeaveBalances(db,42,2027);
    assert.equal(balance.sick.total,7);
    assert.equal(balance.sick.available,6.5);
    assert.equal(balance.sick.pending,status==="pending"?0.5:0);
    assert.equal(balance.sick.used,status==="approved"?0.5:0);
  }
});

test("backend accepts an eligible advance 2027 festival on December 31 and reserves one day from 2027", async () => {
  const s = setup({available:4, now:"2026-12-31T08:00:00Z"});
  const response = await s.apply({
    leave_type:"festival", duration_type:"full_day", start_date:"2027-01-15",
    end_date:"2027-01-15", half_day_session:null, reason:"",
  });
  assert.equal(response.status,201, JSON.stringify(response.data));
  assert.equal(s.inserts[0].leave_type,"festival");
  assert.equal(s.inserts[0].start_date,"2027-01-15");
  assert.equal(s.inserts[0].total_days,1);
  assert.equal(s.inserts[0].status,"pending");
  assert.deepEqual(s.balanceYears,[2027]);
});

test("employee apply endpoint rejects paid SL, CL and FL at zero balance before inserts", async () => {
  for (const body of [
    {leave_type:"sick"},
    {leave_type:"casual",duration_type:"full_day",start_date:"2027-01-05",end_date:"2027-01-05",half_day_session:null},
    {leave_type:"festival",duration_type:"full_day",start_date:"2027-01-15",end_date:"2027-01-15",half_day_session:null,reason:""},
  ]) {
    const s=setup({available:0});
    const response=await s.apply(body);
    assert.equal(response.status,400,JSON.stringify(response.data));
    assert.match(response.data.message,/only have 0/);
    assert.equal(s.inserts.length,0);
  }
});

test("rejected/reverted leave never blocks reapplication; active overlap still blocks, including after locking", async () => {
  const date = "2027-01-01";
  const base = {employee_id:42, leave_id:1, leave_type:"mandatory",start_date:date,end_date:date};
  const body = {leave_type:"casual", duration_type:"full_day", start_date:date,end_date:date,half_day_session:null};
  for (const record of [{status:"rejected"}, {status:"approved",revert_status:" Approved "}, {status:"reverted"}, {status:"pending",employee_id:99}]) {
    const s = setup({now:"2027-01-01T08:00:00Z",history:[{...base,...record}]});
    const r = await s.apply(body);
    assert.equal(r.status,201,JSON.stringify(r.data));
    assert.deepEqual(s.overlapChecks,[false,true]);
    assert.equal(s.inserts.length,1);
  }
  for (const status of ["pending","approved"]) {
    for (const lockedOnly of [false,true]) {
      const row = {...base,status,revert_status:"none"};
      const s = setup({now:"2027-01-01T08:00:00Z",history:lockedOnly?[]:[row],lockedHistory:[row]});
      const r=await s.apply(body);
      assert.equal(r.status,400,JSON.stringify(r.data));
      assert.match(r.data.message,/already have a pending or approved/);
      assert.deepEqual(s.overlapChecks,lockedOnly?[false,true]:[false]);
      assert.equal(s.inserts.length,0);
    }
  }
});

test("festival reason is prefixed once for current and older clients", async () => {
  const date = "2027-01-01";
  const prefix = "Festival: New Year's Day";
  for (const [reason, expected] of [["",prefix],[prefix,prefix],["Family event",prefix+" - Family event"],[prefix+" - Family event",prefix+" - Family event"]]) {
    const s=setup({now:"2026-12-31T08:00:00Z"});
    const r=await s.apply({leave_type:"festival",duration_type:"full_day",start_date:date,end_date:date,reason,half_day_session:null});
    assert.equal(r.status,201,JSON.stringify(r.data));
    assert.equal(s.inserts[0].reason,expected);
  }
  const {formatLeaveReason}=await import("../../frontend/src/utils/leaveReason.js");
  assert.equal(formatLeaveReason(prefix+" - "+prefix+" - Family event"),prefix+" - Family event");
  assert.equal(formatLeaveReason(prefix),prefix);
  assert.equal(formatLeaveReason("Family event"),"Family event");
});
