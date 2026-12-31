const test=require('node:test'), assert=require('node:assert/strict');
const {ledger,allocation,accrued,load}=require('../src/utils/privilegedledger');
const row=(date,days,status='approved',end=date,revert_status='none')=>({start_date:date,end_date:end,total_days:days,status,revert_status});
const today='2026-11-26';
test('reported case: current 8, six future approved, four pending, zero available and deficit two',()=>{const rows=[row('2027-01-23',1),row('2027-01-25',1),row('2027-01-27',4,'approved','2027-01-30'),row('2026-11-30',2,'pending','2026-12-01'),row('2026-12-05',1,'pending'),row('2026-12-09',1,'pending')];const x=ledger(rows,3.5,today,2026);assert.deepEqual([x.earned,x.used,x.pending,x.available,x.overcommitted,x.future_approved],[8,6,4,0,2,6]);});
test('future applications cannot spend unearned credits or reuse an existing reservation',()=>{const rows=[row('2027-01-23',3,'pending','2027-01-26')];assert.equal(ledger(rows,0,today,2027).available,1.5);assert.equal(ledger(rows,0,today,2027,row('2027-02-01',2)).allowed,false);assert.equal(ledger(rows,0,today,2027,row('2027-02-01',1)).allowed,true);});
test('upcoming month credit on preceding last date, with no duplicate',()=>{
  const {getPrivilegedEarned}=require('../src/utils/leavepolicy');
  for(const [d,n] of [['2026-08-31',0],['2026-09-01',1.5],['2026-09-29',1.5],['2026-09-30',3],['2026-10-30',3],['2026-10-31',4.5],['2026-11-29',4.5],['2026-11-30',6],['2026-12-01',6],['2026-12-30',6],['2026-12-31',7.5],['2027-01-01',7.5],['2027-01-30',7.5],['2027-01-31',9],['2027-02-01',9],['2027-02-27',9],['2027-02-28',10.5],['2028-02-28',27],['2028-02-29',28.5]]){
    assert.equal(getPrivilegedEarned(d),n,d);assert.equal(getPrivilegedEarned(d),n,d+' repeated');
  }
  assert.equal(accrued(2026,'2026-12-31'),6);
  assert.equal(accrued(2027,'2026-12-30'),0);
  assert.equal(accrued(2027,'2026-12-31'),1.5);
  assert.equal(accrued(2027,'2027-01-01'),1.5);
});
test('nine-day combined carry cap includes extra grants',()=>{const x=ledger([],3,'2028-01-01',2028);assert.equal(x.carry_in,9);assert.equal(x.earned,10.5);assert.equal(x.available,10.5);});
test('extra leave consumed only once',()=>{const x=ledger([row('2026-12-01',8,'approved','2026-12-09')],2,'2027-01-01',2027);assert.equal(x.earned,1.5);assert.equal(x.available,1.5);});
test('reversal request remains reserved; approved reversal restores; rejected application not counted',()=>{const rows=[row('2026-12-01',1,'approved','2026-12-01','pending'),row('2026-12-02',1,'approved','2026-12-02','approved'),row('2026-12-03',1,'rejected')];assert.equal(ledger(rows,0,today,2026).available,3.5);});
test('split cross-year applications by working days excluding Sundays',()=>{assert.deepEqual(allocation(row('2026-12-31',3,'approved','2027-01-02')),[{year:2026,days:1},{year:2027,days:2}]);assert.throws(()=>allocation(row('2026-12-31',4,'approved','2027-01-02')),/reconciliation/);});
test('future carry cap protects reservations even if current balance is larger',()=>{assert.equal(ledger([],0,'2027-12-31',2028).available,10.5);assert.equal(ledger([],0,'2027-12-31',2028,row('2028-01-01',10)).allowed,true);assert.equal(ledger([],0,'2027-12-31',2028,row('2028-01-01',11)).allowed,false);});
test('existing historical deficit is carried, not wiped',()=>{const x=ledger([row('2026-12-01',8)],0,'2027-01-01',2027);assert.equal(x.available,0);assert.equal(x.overcommitted,0.5);});
test('database loader excludes only specified request and reads dated grants once',async()=>{let calls=[];let db={query:async(sql,args)=>{calls.push({sql,args});return calls.length===1?[[row('2027-01-23',1)]]:calls.length===2?[[{Field:'created_at'}]]:calls.length===3?[[{adjustment_year:2026,extra_days:3.5}]]:[[]];}};const x=await load(db,42,9,today,2027);assert.equal(x.available,7);assert.deepEqual(calls[0].args,[42,'2026-09-01',9]);assert.match(calls[0].sql,/leave_id<>\?/);assert.match(calls[2].sql,/UNIX_TIMESTAMP\(created_at\) \+ 19800/);assert.equal(calls.length,4);});

test('November 30 dashboard and December 1 application use advance credit once',()=>{
  const rows=[row('2026-11-20',2)];
  assert.equal(ledger(rows,0,'2026-11-29',2026).available,2.5);
  for(const d of ['2026-11-30','2026-12-01']){const x=ledger(rows,0,d,2026);assert.equal(x.earned,6);assert.equal(x.available,4);}
  assert.equal(ledger([row('2026-11-20',4.5)],0,'2026-11-30',2026,row('2026-12-01',1)).allowed,true);
});
test('January advance is visible and spendable before rollover, but not duplicated or capped as carry',()=>{
  const rows=[row('2026-12-20',6)];
  const x=ledger(rows,0,'2026-12-31',2026);assert.equal(x.earned,7.5);assert.equal(x.available,1.5);
  assert.equal(ledger(rows,0,'2026-12-31',2027,row('2027-01-01',1)).allowed,true);
  assert.equal(ledger(rows,0,'2026-12-31',2026,row('2026-12-31',1)).allowed,false);
  assert.equal(ledger(rows,0,'2027-01-01',2027).available,1.5);
  const reserved=[...rows,row('2027-01-01',1,'pending')];
  assert.equal(ledger(reserved,0,'2026-12-31',2026).available,0.5);
  assert.equal(ledger(reserved,0,'2027-01-01',2027).available,0.5);
  assert.equal(ledger([],0,'2028-01-01',2028).available,10.5);
});

test('2026 adjustments are capped together, not before year end; January credit is not clipped',()=>{
  const rows=[row('2026-12-01',1)];
  assert.equal(ledger(rows,7,'2026-12-30',2026).available,12);
  const x=ledger(rows,7,'2027-01-01',2027);
  assert.equal(x.carry_in,9);
  assert.equal(x.available,10.5);
  assert.equal(ledger(rows,7,'2027-01-30',2027).available,10.5);
  assert.equal(ledger(rows,7,'2027-01-31',2027).available,12);
});
test('new-year grant is not retroactively capped during the previous rollover',()=>{
  const dated=[{year:2026,days:7},{year:2027,days:3}];
  const x=ledger([row('2026-12-01',1)],dated,'2027-01-01',2027);
  assert.equal(x.carry_in,9);assert.equal(x.available,13.5);
});
test('existing future approval is reserved after cap, not deleted',()=>{
  const x=ledger([row('2026-12-01',3.5),row('2027-01-23',4)],7,'2027-01-01',2027);
  assert.equal(x.carry_in,9);assert.equal(x.available,6.5);assert.equal(x.used,4);
});
test('negative adjustments still reduce entitlement without expiring debt',()=>{
  const x=ledger([],[{year:2026,days:7},{year:2027,days:-2}],'2027-01-01',2027);
  assert.equal(x.carry_in,9);assert.equal(x.available,8.5);
});
test('database loader supports adjusted_at, rejects missing or undated adjustment history',async()=>{
  const make=(columns,grants)=>({query:async sql=>sql.includes('leave_applications')||sql.includes('employee_leave_year_exceptions')?[[]]:sql.startsWith('SHOW')?[columns]:[grants]});
  const x=await load(make([{Field:'adjusted_at'}],[{adjustment_year:2026,extra_days:7}]),42,null,'2027-01-01',2027);
  assert.equal(x.available,10.5);
  await assert.rejects(load(make([],[]),42,null,'2027-01-01',2027),/dated/);
  await assert.rejects(load(make([{Field:'created_at'}],[{adjustment_year:null,extra_days:7}]),42,null,'2027-01-01',2027),/adjustment year/);
});

test('Dec 31 next-year view shows capped carry plus January and only next-year usage',()=>{
  const rows=[row('2026-12-01',1),row('2027-01-01',1,'pending'),row('2027-01-02',2,'approved')];
  const preview=ledger(rows,7,'2026-12-31',2027);
  assert.deepEqual([preview.carry_in,preview.earned,preview.used,preview.pending,preview.available],[9,10.5,2,1,7.5]);
  assert.deepEqual(preview,ledger(rows,7,'2027-01-01',2027));
  assert.equal(ledger(rows,7,'2026-12-31',2027,row('2027-01-03',8)).allowed,false);
});
test('next month credit opens once on every last date across ordinary and leap years',()=>{
  for(const y of [2027,2028,2029,2100]){
    for(let m=1;m<=12;m++){
      const last=new Date(Date.UTC(y,m,0)).getUTCDate();
      const fmt=(d)=>[y,String(m).padStart(2,'0'),String(d).padStart(2,'0')].join('-');
      const next=new Date(Date.UTC(y,m,1)).toISOString().slice(0,10);
      const nextYear=m===12?y+1:y;
      const before=accrued(nextYear,fmt(last-1));
      const on=accrued(nextYear,fmt(last));
      assert.equal(on-before,1.5);
      assert.equal(accrued(nextYear,next),on);
    }
  }
});

test('one-time PL carry reset preserves 2026 history and fresh 2027 credit before and after midnight',()=>{
  const override={pl_carry_reset_year:2027};
  const rows=[row('2026-12-10',2)];
  for (const date of ['2026-12-31','2027-01-01']) {
    const x=ledger(rows,3,date,2027,null,override);
    assert.deepEqual([x.carry_in,x.earned,x.used,x.pending,x.available],[0,1.5,0,0,1.5]);
    assert.equal(ledger(rows,3,date,2027,row('2027-01-04',2),override).allowed,false);
    assert.equal(ledger(rows,3,date,2027,row('2027-01-04',1),override).allowed,true);
  }
  const historical=ledger(rows,3,'2027-01-01',2026,null,override);
  assert.equal(historical.earned,9);
  assert.equal(historical.used,2);
  assert.equal(historical.available,7);
  assert.equal(ledger(rows,3,'2028-01-01',2028,null,override).carry_in,9);
  assert.equal(ledger(rows,3,'2027-01-01',2027).carry_in,7);
});
test('reset does not cancel 2027 reservations or wipe a historical deficit',()=>{
  const settings={pl_carry_reset_year:2027};
  const reserved=ledger([row('2027-01-05',1,'pending')],0,'2027-01-01',2027,null,settings);
  assert.deepEqual([reserved.carry_in,reserved.pending,reserved.available],[0,1,0.5]);
  const debt=ledger([row('2026-12-01',8)],0,'2027-01-01',2027,null,settings);
  assert.equal(debt.available,0);
  assert.equal(debt.overcommitted,0.5);
});
