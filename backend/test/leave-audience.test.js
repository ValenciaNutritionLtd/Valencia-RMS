const { test } = require("node:test");
const assert = require("node:assert/strict");
const { DatabaseSync } = require("node:sqlite");
const { adminLeaveScope, leaveAudienceScope, routeLeaveMail, resolveLeaveMail, canEscalateOverride, restrictLeaveInbox } = require("../src/utils/leaveaudience");

test("explicit recipients replace department AND global access, including across departments", () => {
  const db = new DatabaseSync(":memory:");
  db.exec(`
    CREATE TABLE users (user_id INTEGER, department_id INTEGER, role_id INTEGER);
    CREATE TABLE roles (role_id INTEGER, role_name TEXT);
    CREATE TABLE user_departments (user_id INTEGER, department_id INTEGER);
    CREATE TABLE leave_applications (leave_id INTEGER, employee_id INTEGER, status TEXT);
    CREATE TABLE user_mail_recipient_overrides (source_user_id INTEGER, mail_type TEXT, recipient_user_id INTEGER);
    INSERT INTO roles VALUES (1,'employee'),(2,'admin');
    INSERT INTO users VALUES (95,3,1),(116,3,1),(91,3,2),(68,1,2),(72,2,2);
    INSERT INTO leave_applications VALUES (1,95,'pending'),(2,95,'approved'),(3,116,'pending');
    INSERT INTO user_mail_recipient_overrides VALUES (95,'leave',68),(95,'leave',72),(95,'field_visit',91),(116,'field_visit',91);
  `);
  const list = scope => db.prepare(`SELECT la.leave_id FROM leave_applications la
    JOIN users employee ON employee.user_id=la.employee_id
    JOIN roles employee_role ON employee_role.role_id=employee.role_id
    WHERE ${scope.sql} ORDER BY la.leave_id`).all(...scope.params).map(x=>x.leave_id);
  assert.deepEqual(list(adminLeaveScope({user_id:91,department_id:3},false)),[3]);
  assert.deepEqual(list(adminLeaveScope({user_id:91,department_id:3},true)),[3]);
  assert.deepEqual(list(adminLeaveScope({user_id:68,department_id:1},false)),[1,2]);
  assert.deepEqual(list(adminLeaveScope({user_id:72,department_id:2},true)),[1,2,3]);
  assert.deepEqual(list(leaveAudienceScope(91)),[3]);
  assert.deepEqual(list(leaveAudienceScope(68)),[1,2,3]);
  db.close();
});

test("normal, reversal and escalation mail use exact active selected recipients; no default leakage", async () => {
  const defaults = ["premal@example.com","sid@example.com"];
  const cc = ["rathika@example.com"];
  const overrides = [
    {email:"Premal@example.com",status:"active",role_name:"admin"},
    {email:"rathika@example.com",status:"active",role_name:"employee"},
    {email:"disabled@example.com",status:"blocked"},
  ];
  assert.deepEqual(routeLeaveMail(overrides,defaults,cc),{to:["premal@example.com","rathika@example.com"],cc:[]});
  assert.deepEqual(routeLeaveMail([],defaults,cc),{to:defaults,cc});
  assert.deepEqual(routeLeaveMail([{email:"",status:"active"}],defaults,cc),{to:[],cc:[]});
  assert.deepEqual(routeLeaveMail([{email:"disabled@example.com",status:"blocked"}],defaults,cc),{to:[],cc:[]});
  assert.deepEqual(await resolveLeaveMail({query:async()=>[overrides]},95,defaults,cc),{to:["premal@example.com","rathika@example.com"],cc:[]});
  await assert.rejects(resolveLeaveMail({query:async()=>{throw Error("DB unavailable")}},95,defaults,cc),/DB unavailable/);
  assert.equal(canEscalateOverride(overrides),false);
  assert.equal(canEscalateOverride([]),true);
  assert.equal(canEscalateOverride([...overrides,{role_name:"superadmin",status:"active"}]),true);
});

test("HR application list and counts respect overrides without changing attendance or field visits", async () => {
  const data = {leave_applications:[{employee_id:95,display_status:"Pending"},{employee_id:116,display_status:"Approved"}], records:[{id:1}], field_visits:[{id:2}]};
  const db = {query:async()=>[[{source_user_id:95,recipient_user_id:68},{source_user_id:95,recipient_user_id:72}]]};
  const sid = await restrictLeaveInbox(db,data,91);
  assert.deepEqual(sid.leave_applications,[data.leave_applications[1]]);
  assert.equal(sid.leave_application_summary.pending,0);
  assert.equal(sid.leave_application_summary.approved,1);
  assert.equal(sid.records,data.records);
  assert.equal(sid.field_visits,data.field_visits);
  assert.equal((await restrictLeaveInbox(db,data,68)).leave_application_summary.pending,1);
});
