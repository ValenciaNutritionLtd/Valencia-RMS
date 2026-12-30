const test = require("node:test");
const assert = require("node:assert/strict");
const policy = require("../src/utils/leaveschedule");

function leave(type, start, end = start, days = 1, extra = {}) {
  return { leave_type: type, start_date: start, end_date: end, total_days: days, status: "approved", ...extra };
}
const previous = leave("mandatory", "2026-12-10", "2026-12-12", 3, { leave_id: 1 });

test("15-calendar-day advance notice applies to long CL and PL, including year rollover", () => {
  for (const type of ["casual", "mandatory"]) {
    assert.match(policy.noticeMessage(leave(type, "2026-12-24", "2026-12-26", 3), "2026-12-10"), /2026-12-25/);
    assert.equal(policy.noticeMessage(leave(type, "2026-12-25", "2026-12-28", 3), "2026-12-10"), "");
    assert.match(policy.noticeMessage(leave(type, "2027-01-02", "2027-01-05", 3), "2026-12-19"), /2027-01-03/);
    assert.equal(policy.noticeMessage(leave(type, "2027-01-03", "2027-01-06", 3), "2026-12-19"), "");
    assert.equal(policy.noticeMessage(leave(type, "2026-12-11", "2026-12-12", 2), "2026-12-10"), "");
  }
});
test("full-day CL and PL are blocked during the next ten calendar dates, but half-day CL is allowed", () => {
  for (const dt of ["2026-12-13","2026-12-19","2026-12-22"]) {
    for (const type of ["casual","mandatory"]) {
      assert.match(policy.gapMessage(leave(type, dt), [previous]), /2026-12-23/);
    }
    assert.equal(policy.gapMessage(leave("casual", dt, dt, 0.5), [previous]), "");
  }
  assert.equal(policy.gapMessage(leave("casual", "2026-12-23"), [previous]), "");
  assert.equal(policy.gapMessage(leave("mandatory", "2026-12-23"), [previous]), "");
});
test("previously reserved half-day CL does not prevent scheduling a long leave", () => {
  const long = leave("mandatory", "2027-01-04", "2027-01-06", 3);
  assert.equal(policy.gapMessage(long, [leave("casual", "2027-01-12", "2027-01-12", 0.5, { status:"pending" })]), "");
  assert.match(policy.gapMessage(long, [leave("casual", "2027-01-12")]), /conflicting/);
});
test("Sick, festival, unpaid and unpaid sick leave retain their preexisting rules", () => {
  for (const type of ["sick", "festival", "unpaid", "unpaid_sick"]) {
    const candidate = leave(type, "2026-12-19", "2026-12-21", 3);
    assert.equal(policy.scheduleMessage(candidate, [previous], "2026-12-19"), "");
  }
});
test("pending reservations block the same dates but rejected or reverted ones do not", () => {
  const candidate = leave("casual", "2026-12-22");
  assert.match(policy.gapMessage(candidate, [{ ...previous, status: "pending" }]), /pending/);
  assert.equal(policy.gapMessage(candidate, [{ ...previous, status: "rejected" }]), "");
  assert.equal(policy.gapMessage(candidate, [{ ...previous, revert_status: "approved" }]), "");
  assert.match(policy.gapMessage(candidate, [{ ...previous, revert_status: "pending" }]), /2026-12-23/);
});
test("approved or pending future short CL/PL cannot be bypassed by booking a long leave earlier", () => {
  const candidate = leave("mandatory", "2027-01-04", "2027-01-06", 3);
  const existing = leave("casual","2027-01-16","2027-01-16",1,{status:"pending"});
  assert.match(policy.gapMessage(candidate, [existing]), /conflicting.*2027-01-16/);
  assert.equal(policy.gapMessage(candidate, [leave("casual","2027-01-17")]), "");
  assert.equal(policy.gapMessage(candidate, [leave("festival","2027-01-16")]), "");
});
test("advance applications can be submitted during a gap if the requested leave starts outside it", () => {
  assert.equal(policy.scheduleMessage(leave("casual","2026-12-23"), [previous], "2026-12-19"), "");
  assert.match(policy.scheduleMessage(leave("mandatory","2026-12-23","2026-12-25",3), [previous], "2026-12-19"), /15 calendar days/);
  assert.equal(policy.scheduleMessage(leave("mandatory","2027-01-03","2027-01-06",3), [previous], "2026-12-19"), "");
});
test("2-day leave does not trigger a gap, and existing sick leave never triggers one", () => {
  for (const old of [leave("casual","2026-12-11","2026-12-12",2),leave("sick","2026-12-10","2026-12-12",3)]) {
    assert.equal(policy.gapMessage(leave("mandatory","2026-12-14"), [old]), "");
  }
});
test("gap crosses month/year boundaries and HR historical records are not retroactively blocked", () => {
  const long = leave("casual","2026-12-28","2026-12-30",3);
  assert.match(policy.gapMessage(leave("mandatory","2027-01-09"), [long]), /2027-01-10/);
  assert.equal(policy.gapMessage(leave("mandatory","2027-01-10"), [long]), "");
  assert.equal(policy.scheduleMessage(previous, [], "2026-12-19", { historicalHrRecord: true }), "");
  assert.match(policy.scheduleMessage(previous, [], "2026-12-19"), /15 calendar days/);
});
test("calendar math respects India local date, Sundays count in notice and gap", () => {
  assert.equal(policy.indiaToday(new Date("2026-12-18T19:00:00Z")), "2026-12-19");
  assert.equal(policy.addCalendarDays("2026-12-19", 15), "2027-01-03");
  assert.equal(policy.validDay("2027-02-30"), "");
});
test("schedule SQL uses employee scope and active CL/PL records, independent of calendar year", async () => {
  let captured;
  const rows=await policy.loadLeaveSchedule({query: async(sql, args) => { captured={sql,args}; return [[previous]]; }}, 42);
  assert.deepEqual(captured.args,[42]);
  assert.match(captured.sql,/employee_id=\?/);
  assert.match(captured.sql,/IN \('casual','mandatory','privileged'\)/);
  assert.match(captured.sql,/IN \('pending','approved'\)/);
  assert.doesNotMatch(captured.sql,/YEAR\(/);
  assert.deepEqual(rows,[previous]);
});
test("frontend and backend schedule policies agree across boundary and leave-type combinations", async () => {
  const frontend = await import("../../frontend/src/utils/leaveSchedule.js");
  for(const type of ["casual","mandatory","sick","festival","unpaid","unpaid_sick"]) {
    for(const date of ["2026-12-12","2026-12-13","2026-12-22","2026-12-23","2027-01-03"]) {
      for(const days of [0.5,1,2,3,4]) {
        const candidate=leave(type,date,policy.addCalendarDays(date,Math.ceil(days)-1),days);
        assert.equal(frontend.leaveScheduleMessage(candidate,[previous],"2026-12-10"),policy.scheduleMessage(candidate,[previous],"2026-12-10"));
      }
    }
  }
});

const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
function setupApply(reservations = []) {
  const calls = [];
  const db = {
    async query(sql) {
      calls.push(sql);
      if (sql.includes("SHOW COLUMNS")) return [[{ Field:"duration_type" },{ Field:"half_day_session" }]];
      if (sql.includes("FROM leave_applications")) return [[]];
      throw Error("Unexpected main query: " + sql);
    },
    async getConnection() {
      calls.push("connection");
      return {
        async query(sql,args) {
          calls.push(sql);
          if (sql.includes("ORDER BY start_date, leave_id")) {
            assert.deepEqual(Array.from(args),[42]);
            return [reservations];
          }
          if (sql.includes("FROM leave_applications")) return [[]];
          if (sql.includes("INSERT INTO leave_applications")) throw Error("Test intentionally stops before insert");
          throw Error("Unexpected connection query: " + sql);
        },
        release(){ calls.push("release"); },
      };
    },
  };
  const FixedDate = class extends Date {
    constructor(...args){ if(args.length) super(...args); else super("2026-12-19T08:00:00Z"); }
  };
  const dependencies = {
    crypto:require("node:crypto"), "../config/db":db, "../utils/leaveschedule":policy,
    "../utils/privilegedledger":{ async lock(){calls.push("lock");return "lock";}, async unlock(){calls.push("unlock");}, async load(){return {allowed:true};} },
    "../utils/emailservice":{},
    "../utils/leavepolicy":{ POLICY_START_DATE:"2026-09-01",
      async buildLeaveBalances(){return {sick:{available:12},casual:{available:12},mandatory:{available:12},festival:{available:12}};} },
  };
  const module = {exports:{}};
  vm.runInNewContext(fs.readFileSync(path.join(__dirname,"../src/controllers/employeeleavecontroller.js"),"utf8"), {
    module, exports:module.exports, Date:FixedDate, Intl, console, process, Buffer,
    require:name=>{if(name==="../data/holidays")return require("../src/data/holidays");if(name==="../utils/leaveaudience")return require("../src/utils/leaveaudience");if(Object.hasOwn(dependencies,name)) return dependencies[name];throw new Error("Unexpected require: "+name);},
  });
  return { apply:module.exports.applyEmployeeLeave, calls };
}
async function applyRequest(apply, body, options){
  let status=200,result;
  const res={status(v){status=v;return this;},json(v){result=v;return this;}};
  await apply({user:{user_id:42},body:{reason:"Test",duration_type:"full_day",...body}},res,options);
  return {status,result};
}
test("submission controller rejects a 3-day CL or PL application with insufficient notice even if request body claims HR", async()=>{
  for(const type of ["casual","mandatory"]){
    const {apply,calls}=setupApply();
    const r=await applyRequest(apply,{leave_type:type,start_date:"2026-12-21",end_date:"2026-12-23",hrAuthorized:true});
    assert.equal(r.status,400);
    assert.match(r.result.message,/15 calendar days/);
    assert.equal(calls.length,0);
  }
});
test("authorized on-behalf future leave cannot skip the 15-day notice", async()=>{
  const {apply,calls}=setupApply();
  const r=await applyRequest(apply,{leave_type:"casual",start_date:"2026-12-21",end_date:"2026-12-23"},{hrAuthorized:true});
  assert.equal(r.status,400);
  assert.match(r.result.message,/15 calendar days/);
  assert.equal(calls.length,0);
});
test("submission controller checks active reservations while holding the employee lock and releases on rejection", async()=>{
  const {apply,calls}=setupApply([previous]);
  const r=await applyRequest(apply,{leave_type:"casual",start_date:"2026-12-22",end_date:"2026-12-22"});
  assert.equal(r.status,400);
  assert.match(r.result.message,/2026-12-23/);
  assert.ok(calls.indexOf("lock") < calls.findIndex(s=>s.includes("ORDER BY start_date, leave_id")));
  assert.deepEqual(calls.slice(-2),["unlock","release"]);
  assert.ok(!calls.some(s=>s.includes("INSERT INTO")));
});

test("submission controller rejects half-day PL even before database access", async()=>{
  const {apply,calls}=setupApply();
  const r=await applyRequest(apply,{leave_type:"mandatory",duration_type:"half_day",half_day_session:"first_half",start_date:"2026-12-19",end_date:"2026-12-19"});
  assert.equal(r.status,400);
  assert.match(r.result.message,/Privileged Leave must be taken as a Full Day/);
  assert.equal(calls.length,0);
});

test("HR direct leave recording rejects newly recorded half-day PL", async()=>{
  const db={async query(){throw new Error("Database should not be touched");},async getConnection(){throw new Error("Database should not be touched");}};
  const dependencies={
    "../config/db":db,
    "../utils/privilegedledger":{},
    "../utils/leaveschedule":policy,
    "csv-parse/sync":{},xlsx:{},
    "../utils/leavepolicy":{},
    "./employeeleavecontroller":{},
    "../utils/hrattendanceaccess":{isAuthorizedHR:()=>true},
    "../utils/hrrequestlists":require("../src/utils/hrrequestlists"),
    "../utils/halfdaypunch":require("../src/utils/halfdaypunch"),
    crypto:require("node:crypto"),
  };
  const module={exports:{}};
  vm.runInNewContext(fs.readFileSync(path.join(__dirname,"../src/controllers/hrattendancecontroller.js"),"utf8"),{
    module,exports:module.exports,Date,Intl,console,process,Buffer,
    require:name=>{if(name==="../utils/leaveaudience")return require("../src/utils/leaveaudience");if(Object.hasOwn(dependencies,name))return dependencies[name];throw new Error("Unexpected require: "+name);},
  });
  let status=200,result;
  const res={status(v){status=v;return this;},json(v){result=v;return this;}};
  await module.exports.reduceHrEmployeeLeave({
    params:{userId:"42"}, user:{user_id:1},
    body:{leave_type:"mandatory",duration_type:"half_day",half_day_session:"first_half",start_date:"2026-12-19",end_date:"2026-12-19",reason:"Test"},
  },res);
  assert.equal(status,400);
  assert.match(result.message,/Privileged Leave must be taken as a Full Day/);
});
