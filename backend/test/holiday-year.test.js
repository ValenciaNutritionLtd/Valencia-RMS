const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const policy = require('../src/utils/leavepolicy');
const schedule = require('../src/utils/leaveschedule');
const source = fs.readFileSync(path.join(__dirname, '../src/controllers/employeeleavecontroller.js'), 'utf8');
function setup(initial, now = '2026-12-31T12:00:00Z', override = {}) {
  const rows = initial.map(row => ({...row}));
  const events = [];
  const db = {
    async query(sql, args) {
      events.push({sql, args: Array.from(args || [])});
      if (sql.includes('FROM employee_leave_year_exceptions')) return [[override]];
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
  const FixedDate=class extends Date {constructor(...args){if(args.length)super(...args);else super(now);}};
  const dependencies = {crypto:require('node:crypto'),'../config/db':db,'../utils/privilegedledger':{async lock(){events.push('lock');return 'key';},async unlock(){events.push('unlock');}},'../utils/leaveschedule':schedule,'../utils/emailservice':{},'../utils/leavepolicy':policy,'../utils/leaveaudience':require('../src/utils/leaveaudience'),'../data/holidays':require('../src/data/holidays')};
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
  const earlier=setup([{holiday_date:'2026-11-10'},{holiday_date:'2026-11-15'}], '2026-12-24T12:00:00Z');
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
    if(sql.includes('FROM employee_leave_year_exceptions')) return [[]];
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

test('2027 calendar includes exactly the approved 31 holiday names and preserves 2026', async()=>{
  const { HOLIDAYS_2027 } = require('../src/data/holidays');
  const expected = [["2027-01-01","New Year's Day","optional"],["2027-01-15","Makar Sankranti","optional"],["2027-01-26","Republic Day","fixed"],["2027-02-19","Chhatrapati Shivaji Maharaj Jayanti","optional"],["2027-03-06","Maha Shivaratri","optional"],["2027-03-10","Ramzan Eid","optional"],["2027-03-22","Holi","optional"],["2027-03-26","Good Friday","optional"],["2027-04-07","Gudi Padwa","optional"],["2027-05-01","Maharashtra Day","fixed"],["2027-05-17","Bakri Eid","optional"],["2027-06-16","Muharram","optional"],["2027-08-15","Independence Day","fixed"],["2027-08-15","Parsi New Year","optional"],["2027-08-17","Raksha Bandhan","optional"],["2027-08-25","Krishna Janmashtami","optional"],["2027-08-28","Paryushana Parvarambha","optional"],["2027-09-04","Ganesh Chaturthi","optional"],["2027-09-04","Samvatsari Parva","optional"],["2027-09-14","Anant Chaturdashi / Ganesh Visarjan","optional"],["2027-09-30","Sharad Navratri","optional"],["2027-10-02","Mahatma Gandhi Jayanti","fixed"],["2027-10-09","Dussehra / Vijayadashami","optional"],["2027-10-14","Sharad Purnima","optional"],["2027-10-18","Karva Chauth","optional"],["2027-10-27","Dhanteras","optional"],["2027-10-29","Diwali / Deepavali","optional"],["2027-10-30","Gujarati New Year","optional"],["2027-10-31","Bhai Dooj","optional"],["2027-11-04","Chhath Puja","optional"],["2027-12-25","Christmas Day","optional"]];
  assert.deepEqual(HOLIDAYS_2027.map(h=>[h.date,h.name,h.type]), expected);
  const s=setup([]);
  const next=await s.call('getEmployeeHolidayCalendar',{}, {year:2027});
  assert.equal(next.data.holidays.length,29);
  assert.equal(next.data.holidays.filter(h=>h.type==='fixed').length,4);
  assert.equal(next.data.holidays.find(h=>h.date==='2027-09-04').name,'Ganesh Chaturthi / Samvatsari Parva');
  assert.equal(next.data.holidays.find(h=>h.date==='2027-08-15').type,'fixed');
  assert.match(next.data.holidays.find(h=>h.date==='2027-08-15').name,/Parsi New Year/);
  const previous=await s.call('getEmployeeHolidayCalendar',{}, {year:2026});
  assert.equal(previous.data.holidays.length,19);
  assert.equal(previous.data.max_optional,2);
});
test('overlapping optional festivals use one selection; Sunday and fixed days cannot be selected',async()=>{
  const s=setup([]);
  const r=await s.call('toggleEmployeeOptionalHoliday',{holiday_date:'2027-09-04'});
  assert.equal(r.status,200);assert.equal(s.rows.length,1);
  assert.equal(s.rows[0].holiday_name,'Ganesh Chaturthi / Samvatsari Parva');
  const next=await s.call('getEmployeeHolidayCalendar',{}, {year:2027});
  assert.equal(next.data.selected_count,1);
  for(const date of ['2027-08-15','2027-10-31','2027-01-26']) {
    const blocked=await s.call('toggleEmployeeOptionalHoliday',{holiday_date:date});
    assert.equal(blocked.status,400);
  }
  assert.equal(s.rows.length,1);
});
test('general calendar and backend use the same 2027 dates and names', async()=>{
  const { HOLIDAYS_2027 }=require('../src/data/holidays');
  const frontend = await import('file://' + path.resolve(__dirname,'../../frontend/src/data/holidays.js'));
  assert.deepEqual(frontend.HOLIDAYS_2027,HOLIDAYS_2027);
});

test('holiday calendar switches exactly at midnight on January 1 in India', async()=>{
  const history=[{holiday_date:'2026-12-25',holiday_year:2026},{holiday_date:'2027-01-01',holiday_year:2026}];
  const before=setup(history,'2026-12-31T18:29:59Z');
  const dec=await before.call('getEmployeeHolidayCalendar');
  assert.equal(dec.data.year,2026);
  assert.equal(dec.data.max_optional,2);
  assert.ok(dec.data.holidays.some(h=>h.date.startsWith('2026-')));
  assert.ok(dec.data.holidays.some(h=>h.date==='2027-01-01'));
  const after=setup(history,'2026-12-31T18:30:00Z');
  const jan=await after.call('getEmployeeHolidayCalendar');
  assert.equal(jan.data.year,2027);
  assert.equal(jan.data.max_optional,4);
  assert.equal(jan.data.selected_count,1);
  assert.equal(jan.data.holidays.length,29);
  assert.ok(jan.data.holidays.every(h=>h.date.startsWith('2027-')));
  assert.equal(jan.data.holidays.find(h=>h.date==='2027-01-01').selected,true);
  const past=await after.call('getEmployeeHolidayCalendar',{}, {year:2026});
  assert.equal(past.status,400);
  assert.match(past.data.message,/closed/);
  assert.equal(after.rows.length,2);
  assert.ok(after.events.every(e=>!e.sql || !/DELETE|UPDATE|INSERT/.test(e.sql)));
});

test('festival application year selects the matching balance and never mixes calendar years', async()=>{
  const { festivalApplicationYears, festivalAvailableForYear, eligibleFestivalDates } =
    await import('../../frontend/src/utils/festivalApplication.js');
  const holidays=[
    {date:'2026-12-25',type:'optional'},
    {date:'2027-01-01',type:'optional'},
    {date:'2027-01-26',type:'fixed'},
    {date:'2027-08-25',type:'optional'},
    {date:'2027-10-31',type:'optional'},
  ];
  const balances={2026:{available:0},2027:{available:3}};
  assert.deepEqual(festivalApplicationYears(holidays,2026,'2026-12-31'),[2026,2027]);
  assert.deepEqual(eligibleFestivalDates(holidays,2026,'2026-12-29',new Set(),festivalAvailableForYear(balances,2026)),[]);
  assert.equal(festivalAvailableForYear(balances,2027),3);
  assert.deepEqual(eligibleFestivalDates(holidays,2027,'2026-12-29',new Set(),3).map(h=>h.date),['2027-01-01','2027-08-25']);
  assert.deepEqual(eligibleFestivalDates(holidays,2027,'2026-12-29',new Set(['2027-01-01']),3).map(h=>h.date),['2027-08-25']);
  assert.deepEqual(festivalApplicationYears(holidays,2027,'2027-01-01'),[2027]);
  assert.equal(festivalAvailableForYear(balances,2028),0);
});

test('next year is hidden until midnight IST on December 31 and then all dates are available', async()=>{
  const previous=setup([], '2026-12-30T18:29:59Z');
  const before=await previous.call('getEmployeeHolidayCalendar');
  assert.equal(before.data.year,2026);
  assert.ok(before.data.holidays.every(h=>h.date.startsWith('2026-')));
  const early=await previous.call('getEmployeeHolidayCalendar',{}, {year:2027});
  assert.equal(early.status,400);
  assert.match(early.data.message,/December 31/);
  const earlyApply=await previous.call('applyEmployeeLeave',{leave_type:'festival',start_date:'2027-01-01'});
  assert.equal(earlyApply.status,400);
  assert.match(earlyApply.data.message,/December 31/);
  const earlyToggle=await previous.call('toggleEmployeeOptionalHoliday',{holiday_date:'2027-01-01'});
  assert.equal(earlyToggle.status,400);
  assert.equal(previous.rows.length,0);
  const open=setup([], '2026-12-30T18:30:00Z');
  const advance=await open.call('getEmployeeHolidayCalendar',{}, {year:2027});
  assert.equal(advance.status,200);
  assert.equal(advance.data.holidays.length,29);
  assert.equal(advance.data.max_optional,4);
  for(const date of ['2027-01-01','2027-01-15','2027-03-22','2027-04-07','2027-06-16','2027-12-25']) {
    assert.ok(advance.data.holidays.some(h=>h.date===date));
  }
  const selection=await open.call('toggleEmployeeOptionalHoliday',{holiday_date:'2027-01-01'});
  assert.equal(selection.status,200);
  assert.equal(open.rows[0].holiday_year,2027);
  const old=await open.call('getEmployeeHolidayCalendar',{}, {year:2026});
  assert.equal(old.status,200);
  assert.equal(old.data.max_optional,2);
});
test('frontend calendar release uses IST and selects January 1 from December 31', async()=>{
  const { festivalApplicationYears, getIndiaHolidayDate, nextHolidayDate, isHolidayYearOpen } =
    await import('../../frontend/src/utils/festivalApplication.js');
  const { HOLIDAYS_2027 } = require('../src/data/holidays');
  const before=getIndiaHolidayDate(new Date('2026-12-30T18:29:59Z'));
  const release=getIndiaHolidayDate(new Date('2026-12-30T18:30:00Z'));
  assert.equal(before,'2026-12-30');
  assert.equal(release,'2026-12-31');
  assert.deepEqual(festivalApplicationYears(HOLIDAYS_2027,2026,before),[2026]);
  assert.deepEqual(festivalApplicationYears(HOLIDAYS_2027,2026,release),[2026,2027]);
  assert.equal(nextHolidayDate(release),'2027-01-01');
  assert.equal(isHolidayYearOpen(2026,'2027-01-01'),false);
  assert.deepEqual(festivalApplicationYears(HOLIDAYS_2027,2027,'2027-01-01'),[2027]);
});

test('all annual balance views open at midnight IST on December 31 independently of holidays',async()=>{
  const {getIndiaHolidayDate,leaveBalanceYears,leaveBalanceYearForDate}=await import('../../frontend/src/utils/festivalApplication.js');
  assert.deepEqual(leaveBalanceYears(getIndiaHolidayDate(new Date('2026-12-30T18:29:59Z'))),[2026]);
  assert.deepEqual(leaveBalanceYears(getIndiaHolidayDate(new Date('2026-12-30T18:30:00Z'))),[2026,2027]);
  assert.deepEqual(leaveBalanceYears(getIndiaHolidayDate(new Date('2026-12-31T18:30:00Z'))),[2027]);
  assert.deepEqual(leaveBalanceYears('2027-12-31'),[2027,2028]);
  assert.equal(leaveBalanceYearForDate('',2027,2026),2027);
  assert.equal(leaveBalanceYearForDate('2026-12-31',2027,2026),2026);
  assert.equal(leaveBalanceYearForDate('2027-01-01',2026,2026),2027);
});

test('all non-festival leave forms stay in the selected balance year, including December 31', async () => {
  const { leaveApplicationDateBounds, isWithinLeaveDateBounds, leaveDateBoundsMessage } = await import('../../frontend/src/utils/festivalApplication.js');
  const today = '2026-12-31';
  for (const type of ['casual', 'sick', 'unpaid_sick', 'mandatory', 'unpaid']) {
    const advance = leaveApplicationDateBounds(type, 2027, today);
    assert.deepEqual(advance, { min: '2027-01-01', max: '2027-12-31' });
    assert.equal(isWithinLeaveDateBounds('2026-12-31', advance), false);
    assert.equal(isWithinLeaveDateBounds('2027-01-01', advance), true);
    assert.equal(isWithinLeaveDateBounds('2028-01-01', advance), false);
    const current = leaveApplicationDateBounds(type, 2026, today);
    assert.equal(current.max, '2026-12-31');
    assert.equal(isWithinLeaveDateBounds('2027-01-01', current), false);
    const cross = { start_date:'2026-12-31', end_date:'2027-01-01', duration_type:'full_day' };
    assert.notEqual(leaveDateBoundsMessage(cross, current, 2026), '');
    assert.notEqual(leaveDateBoundsMessage(cross, advance, 2027), '');
    assert.equal(leaveDateBoundsMessage({start_date:'2027-01-01', end_date:'2027-01-02', duration_type:'full_day'}, advance, 2027), '');
  }
  const currentSick = leaveApplicationDateBounds('sick', 2026, today);
  assert.equal(isWithinLeaveDateBounds(today, currentSick), true);
  assert.equal(leaveDateBoundsMessage({start_date:today, end_date:today, duration_type:'half_day'}, currentSick, 2026), '');
  const currentPL = leaveApplicationDateBounds('mandatory', 2026, today);
  assert.match(leaveDateBoundsMessage({}, currentPL, 2026), /No eligible dates/);
  assert.equal(leaveApplicationDateBounds('festival', 2027, today), null);
  const after = leaveApplicationDateBounds('casual', 2027, '2027-01-01');
  assert.equal(isWithinLeaveDateBounds('2026-12-31', after), false);
  assert.equal(isWithinLeaveDateBounds('2027-01-01', after), true);
});

test('holiday calendars are requested explicitly for each open year and a failed year does not hide a valid year', async () => {
  const { fetchOpenHolidayCalendars } = await import('../../frontend/src/utils/festivalApplication.js');
  const calls=[];
  const api={get:async (url,{params})=>{
    calls.push([url,params.year]);
    if(params.year===2026) throw Error('2026 unavailable');
    return {data:{holidays:[{date:'2027-01-15',name:'Makar Sankranti',type:'optional'}, {date:'2026-12-25',type:'optional'}]}};
  }};
  const advance=await fetchOpenHolidayCalendars(api,'2026-12-31');
  assert.deepEqual(calls.map(row=>row[1]),[2026,2027]);
  assert.deepEqual(advance.unavailableYears,[2026]);
  assert.deepEqual(advance.holidays.map(row=>row.date),['2027-01-15']);
  calls.length=0;
  const after=await fetchOpenHolidayCalendars(api,'2027-01-01');
  assert.deepEqual(calls.map(row=>row[1]),[2027]);
  assert.deepEqual(after.unavailableYears,[]);
  assert.deepEqual(after.holidays.map(row=>row.date),['2027-01-15']);
  const empty=await fetchOpenHolidayCalendars({get:async()=>({data:{holidays:[]}})},'2026-12-31');
  assert.deepEqual(empty.unavailableYears,[2026,2027]);
});

test('backend rejects cross-year leave before database writes', async () => {
  for (const type of ['sick','casual','mandatory','unpaid']) {
    const s=setup([], '2026-12-31T08:00:00Z');
    const r=await s.call('applyEmployeeLeave',{leave_type:type,start_date:'2026-12-31',end_date:'2027-01-01',duration_type:'full_day',reason:'Test',subject:'Test'});
    assert.equal(r.status,400);
    assert.match(r.data.message,/separate Leave applications for each calendar year/);
    assert.ok(s.events.every(e=>!e.sql || !/DELETE|UPDATE|INSERT/.test(e.sql)));
  }
});

test('disabled paid festival entitlement returns zero but keeps calendar and existing selections', async()=>{
  const s=setup([{holiday_date:'2027-01-01',holiday_year:2027}], '2026-12-31T12:00:00Z', {paid_leave_disabled_from_year:2027});
  const old=await s.call('getEmployeeHolidayCalendar',{}, {year:2026});
  assert.equal(old.data.max_optional,2);
  const next=await s.call('getEmployeeHolidayCalendar',{}, {year:2027});
  assert.equal(next.data.max_optional,0);
  assert.equal(next.data.holidays.length,29);
  assert.equal(next.data.selected_count,1);
  const blocked=await s.call('toggleEmployeeOptionalHoliday',{holiday_date:'2027-01-15'});
  assert.equal(blocked.status,400);
  assert.equal(s.rows.length,1);
  const removal=await s.call('toggleEmployeeOptionalHoliday',{holiday_date:'2027-01-01'});
  assert.equal(removal.status,200);
  assert.equal(removal.data.selected,false);
});


test('native date forms start on an eligible day and maintain a valid one-day range', async () => {
  const { initialLeaveDates, endDateForLeaveStart, leaveApplicationDateBounds, leaveDateBoundsMessage } =
    await import('../../frontend/src/utils/festivalApplication.js');
  assert.deepEqual(initialLeaveDates('mandatory', 2027, '2027-01-01'), {start_date:'2027-01-02',end_date:'2027-01-02'});
  assert.deepEqual(initialLeaveDates('casual', 2027, '2027-01-01'), {start_date:'2027-01-01',end_date:'2027-01-01'});
  assert.deepEqual(initialLeaveDates('sick', 2027, '2027-01-01'), {start_date:'2027-01-01',end_date:'2027-01-01'});
  assert.deepEqual(initialLeaveDates('unpaid', 2027, '2027-01-01'), {start_date:'2027-01-02',end_date:'2027-01-02'});
  assert.deepEqual(initialLeaveDates('mandatory', 2027, '2027-01-02'), {start_date:'2027-01-04',end_date:'2027-01-04'});
  assert.deepEqual(initialLeaveDates('mandatory', 2027, '2026-12-31'), {start_date:'2027-01-01',end_date:'2027-01-01'});
  assert.deepEqual(initialLeaveDates('mandatory', 2026, '2026-12-31'), {start_date:'',end_date:''});
  assert.deepEqual(initialLeaveDates('festival', 2027, '2027-01-01'), {start_date:'',end_date:''});
  assert.equal(endDateForLeaveStart('2027-01-10','2027-01-02','full_day'),'2027-01-10');
  assert.equal(endDateForLeaveStart('2027-01-10','','full_day'),'2027-01-10');
  assert.equal(endDateForLeaveStart('2027-01-10','2027-01-12','full_day'),'2027-01-12');
  assert.equal(endDateForLeaveStart('2027-01-10','2027-01-12','half_day'),'2027-01-10');
  const bounds=leaveApplicationDateBounds('mandatory', 2027, '2027-01-01');
  assert.match(leaveDateBoundsMessage({start_date:'2027-01-01'},bounds,2027),/Earliest eligible leave date is 2027-01-02/);
  assert.match(leaveDateBoundsMessage({start_date:'2028-01-01'},bounds,2027),/separate leave applications/);
});
