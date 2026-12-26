const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const policy = require('../src/utils/leavepolicy');
const schedule = require('../src/utils/leaveschedule');
const source = fs.readFileSync(path.join(__dirname, '../src/controllers/employeeleavecontroller.js'), 'utf8');
function setup(initial) {
  const rows = initial.map(row => ({...row}));
  const events = [];
  const db = {
    async query(sql, args) {
      events.push({sql, args: Array.from(args || [])});
      if (sql.includes('DATE_FORMAT(holiday_date')) return [rows];
      if (sql.startsWith('SELECT selection_id')) return [rows.filter(r => r.holiday_date === args[1])];
      if (sql.includes('COUNT(DISTINCT holiday_date)')) return [[{selected_count: rows.filter(r => r.holiday_date >= args[1] && r.holiday_date < args[2]).length}]];
      if (sql.includes('INSERT INTO employee_optional_holidays')) {
        rows.push({holiday_date: args[1], holiday_name: args[2], holiday_year: args[3]});
        return [{insertId: 1}];
      }
      if (sql.startsWith('DELETE FROM employee_optional_holidays')) {
        rows.splice(rows.findIndex(r => r.holiday_date === args[1]), 1); return [{}];
      }
      throw Error('Unexpected SQL: '+sql);
    },
    async getConnection() {return {query: db.query, release(){events.push('release');}};},
  };
  const module = {exports:{}};
  const FixedDate=class extends Date {constructor(...args){if(args.length)super(...args);else super('2026-12-24T12:00:00Z');}};
  const dependencies = {crypto:require('node:crypto'),'../config/db':db,'../utils/privilegedledger':{async lock(){events.push('lock');return 'key';},async unlock(){events.push('unlock');}},'../utils/leaveschedule':schedule,'../utils/emailservice':{},'../utils/leavepolicy':policy,'../utils/leaveaudience':require('../src/utils/leaveaudience')};
  vm.runInNewContext(source,{module,exports:module.exports,Date:FixedDate,Intl,console,process,Buffer,require:name=>{if(Object.hasOwn(dependencies,name))return dependencies[name];throw Error(name);}});
  async function call(method,body={},query={}) {
    let status=200,data;
    const res={status(v){status=v;return this;},json(v){data=v;return this;}};
    await module.exports[method]({user:{user_id:42},body,query},res);
    return {status,data};
  }
  return {call,rows,events};
}
test('January 1 is available for advance festival applications even with 2026 selections', async()=>{
  const s=setup([{holiday_date:'2026-12-25',holiday_year:2026},{holiday_date:'2027-01-01',holiday_year:2026}]);
  const all=await s.call('getEmployeeHolidayCalendar');
  assert.equal(all.data.max_optional,2);assert.equal(all.data.selected_count,1);
  assert.equal(all.data.holidays.find(h=>h.date==='2027-01-01').selected,true);
  const next=await s.call('getEmployeeHolidayCalendar',{}, {year:2027});
  assert.equal(next.data.max_optional,4);assert.equal(next.data.selected_count,1);
  assert.ok(next.data.holidays.every(h=>h.date.startsWith('2027-')));
});
test('2026 selections do not consume 2027 count; insert stores 2027 and does not write leave applications',async()=>{
  const s=setup([{holiday_date:'2026-12-25',holiday_year:2026},{holiday_date:'2026-11-10',holiday_year:2026}]);
  const r=await s.call('toggleEmployeeOptionalHoliday',{holiday_date:'2027-01-01'});
  assert.equal(r.status,200);assert.equal(s.rows.at(-1).holiday_year,2027);
  assert.ok(s.events.includes('lock'));assert.deepEqual(s.events.slice(-2),['unlock','release']);
  assert.ok(!s.events.some(e=>e.sql?.includes('leave_applications')));
});
test('year cap is 4 in 2027 and 2 in 2026; wrong stored years are counted by actual date',async()=>{
  const s=setup([1,2,3,4].map(day=>({holiday_date:'2027-02-0'+day,holiday_year:2026})));
  const r=await s.call('toggleEmployeeOptionalHoliday',{holiday_date:'2027-01-01'});
  assert.equal(r.status,400);assert.match(r.data.message,/4 optional festival holidays for 2027/);
  const earlier=setup([{holiday_date:'2026-11-10'},{holiday_date:'2026-11-15'}]);
  const r2=await earlier.call('toggleEmployeeOptionalHoliday',{holiday_date:'2026-12-25'});
  assert.equal(r2.status,400);assert.match(r2.data.message,/2 optional festival holidays for 2026/);
});
test('removal finds legacy misclassified selection by actual date',async()=>{
  const s=setup([{holiday_date:'2027-01-01',holiday_year:2026}]);
  const r=await s.call('toggleEmployeeOptionalHoliday',{holiday_date:'2027-01-01'});
  assert.equal(r.data.selected,false);assert.equal(s.rows.length,0);
});
test('2027 Festival Leave usage uses January-to-December 2027, not 2026', async()=>{
  const calls=[];
  const db={query:async(sql,args)=>{
    calls.push({sql,args});
    if(sql.includes('used_days') && sql.includes('pending_days')) return [[{used_days:0,pending_days:args[1]==='festival' && args[2]==='2027-01-01'?1:0}]];
    if(sql.startsWith('SHOW COLUMNS')) return [[{Field:'created_at'}]];
    if(sql.includes('DATE_FORMAT(start_date'))return [[]];
    if(sql.includes('extra_days'))return [[]];
    if(sql.includes('YEAR(start_date)'))return [[]];
    throw Error(sql);
  }};
  const balance=await policy.buildLeaveBalances(db,42,2027);
  assert.equal(balance.festival.total,4);assert.equal(balance.festival.pending,1);assert.equal(balance.festival.available,3);
  assert.ok(calls.some(x=>x.args?.[1]==='festival' && x.args[2]==='2027-01-01' && x.args[3]==='2027-12-31'));
});
