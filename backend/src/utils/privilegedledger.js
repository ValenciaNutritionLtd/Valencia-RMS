'use strict';
const {loadEmployeeLeaveOverride,resetPlCarry}=require('./employeeleaveoverride');
const CAP=9, START='2026-09-01';
const num=v=>Number(v||0);
const round=v=>Math.round(v*100)/100;
const yearOf=s=>Number(String(s).slice(0,4));
function allocation(row) {
  const days=Number(row.total_days), start=String(row.start_date), end=String(row.end_date);
  if(!Number.isFinite(days)||days<0||!/^\d{4}-\d{2}-\d{2}$/.test(start)||!/^\d{4}-\d{2}-\d{2}$/.test(end)||end<start) throw new Error('Invalid privileged leave record: '+(row.leave_id||'new'));
  const a=yearOf(start), b=yearOf(end);
  if(a===b) return [{year:a,days}];
  const counts=new Map(), calendarCounts=new Map(); let sum=0, calendarSum=0;
  const d=new Date(start+'T00:00:00Z'), stop=new Date(end+'T00:00:00Z');
  if(!Number.isFinite(+d)||!Number.isFinite(+stop)||b-a>10) throw new Error('Invalid cross-year privileged leave date range');
  for(;d<=stop;d.setUTCDate(d.getUTCDate()+1)){const y=d.getUTCFullYear();calendarCounts.set(y,(calendarCounts.get(y)||0)+1);calendarSum++;if(d.getUTCDay()!==0){counts.set(y,(counts.get(y)||0)+1);sum++;}}
  if(calendarSum===days)return [...calendarCounts].map(([year,days])=>({year,days}));
  if(sum!==days) throw new Error('Cross-year privileged leave days require reconciliation: '+(row.leave_id||'new'));
  return [...counts].map(([year,days])=>({year,days}));
}
function accrued(y,today){
  if(today<START||y<2026)return 0;
  const cy=yearOf(today), month=Number(today.slice(5,7)), day=Number(today.slice(8,10));
  // Each entitlement month becomes available on the last date of its preceding month (IST date supplied by caller).
  const advance=day===new Date(Date.UTC(cy,month,0)).getUTCDate()?1:0;
  const effective=new Date(Date.UTC(cy,month-1+advance,1));
  const ey=effective.getUTCFullYear();
  if(y>ey)return 0;
  const first=y===2026?9:1;
  const last=y<ey?12:effective.getUTCMonth()+1;
  return Math.max(0,last-first+1)*1.5;
}
function ledger(rows,extra,today,requestedYear, candidate=null,override={}){
  const cy=yearOf(today), target=Number(requestedYear);
  if(!Number.isInteger(target)||target>cy+10)throw new Error('Invalid privileged leave year');
  if(target<2026)return {earned:0,used:0,pending:0,available:0,carry_in:0,carry_cap:CAP,future_approved:0,future_pending:0,overcommitted:0,allowed:false};
  // Historical numeric values are treated as legacy 2026 adjustments; production
  // loads dated yearly totals so a new grant is not incorrectly capped in a past year.
  const adjustments = new Map();
  for(const item of (Array.isArray(extra)?extra:[{year:2026,days:extra}])){
    const year=Number(item.year), days=Number(item.days);
    if(!Number.isInteger(year)||year<1||year>cy||!Number.isFinite(days))throw new Error('Invalid privileged leave adjustment year or amount');
    const y=Math.max(2026,year);
    adjustments.set(y,(adjustments.get(y)||0)+days);
  }
  const map=new Map();
  for(const r of rows){
    if(!['approved','pending'].includes(r.status)||r.revert_status==='approved')continue;
    for(const x of allocation(r)){
      if(x.year<2026)continue;
      const v=map.get(x.year)||{used:0,pending:0};v[r.status==='approved'?'used':'pending']+=x.days;map.set(x.year,v);
    }
  }
  const advanceNextYear=accrued(cy+1,today);
  const horizon=Math.max(cy,target,advanceNextYear?cy+1:cy,...map.keys());
  if(horizon>cy+10)throw new Error('Future privileged leave exceeds reconciliation horizon');
  function simulate(add=[], through=horizon){
    let regular=0, grant=0, debt=0, result=new Map();
    for(let y=2026;y<=through;y++){
      // Strict combined carry ceiling, before fresh accrual or current-year grants.
      // A newly enrolled employee can have a zero carry-in for one specific year.
      // Do not erase historical usage, reservations, debt or new-year credits.
      const carryCap=resetPlCarry(override,y)?0:CAP;
      regular=Math.min(carryCap,regular);
      grant=Math.min(Math.max(0,carryCap-regular),grant);
      const carry=regular+grant;
      const adjustment=adjustments.get(y)||0;
      grant+=Math.max(0,adjustment);
      debt+=Math.max(0,-adjustment);
      regular+=accrued(y,today);
      // Outstanding historical commitments cannot disappear at a year boundary.
      let paid=Math.min(regular,debt);regular-=paid;debt-=paid;paid=Math.min(grant,debt);grant-=paid;debt-=paid;
      const opening=regular+grant;
      const u=map.get(y)||{used:0,pending:0};
      let spend=u.used+u.pending+add.filter(x=>x.year===y).reduce((a,x)=>a+x.days,0);
      paid=Math.min(regular,spend);regular-=paid;spend-=paid;paid=Math.min(grant,spend);grant-=paid;spend-=paid;debt+=spend;
      result.set(y,{opening,carry,regular,grant,debt,used:u.used,pending:u.pending});
    }
    return result;
  }
  const base=simulate();
  const viewYear=target===cy+1 && advanceNextYear ? target : Math.min(cy,target), v=base.get(viewYear);
  let used=v.used,pending=v.pending,futureUsed=0,futurePending=0;
  if(target>=cy)for(const [y,u] of map)if(y>viewYear){futureUsed+=u.used;futurePending+=u.pending;}
  used+=futureUsed;pending+=futurePending;
  const fits=add=>{const sim=simulate(add,Math.max(horizon,...add.map(x=>x.year)));return [...sim].filter(([y])=>y>=cy).every(([,x])=>x.debt<1e-8);};
  // January credit is earned in January's entitlement bucket, never part of the nine-day carry cap.
  const advance=target>=cy && viewYear===cy?advanceNextYear:0;
  let available=0;
  if(target<cy)available=Math.max(0,v.opening-v.used-v.pending);
  else if(fits([])){
    // Monotonic capacity: all other reservations remain in the ledger.
    let lo=0,hi=Math.floor(Math.max(0,v.opening+advance-used-pending)*100+1e-8);
    const capacityFits=days=>{
      if(advance&&target===cy){
        // Dashboard shows the combined spendable balance; actual applications still validate their own dates.
        const current=Math.min(days,v.regular+v.grant);
        return fits([{year:cy,days:current},{year:cy+1,days:days-current}]);
      }
      return fits([{year:target,days}]);
    };
    while(lo<hi){const mid=Math.ceil((lo+hi)/2);if(capacityFits(mid/100))lo=mid;else hi=mid-1;}available=lo/100;
  }
  const overcommitted=Math.max(0,...[...base].filter(([y])=>y>=cy).map(([,x])=>x.debt));
  const requested=candidate?allocation(candidate):null;
  return {earned:round(v.opening+advance),used:round(used),pending:round(pending),available:round(available),carry_in:round(v.carry),carry_cap:resetPlCarry(override,viewYear)?0:CAP,future_approved:round(futureUsed),future_pending:round(futurePending),overcommitted:round(overcommitted),allowed:requested?fits(requested):undefined};
}
async function load(db,employeeId,excludeLeaveId,today,year,candidate=null,override){
 const args=[employeeId,START];if(excludeLeaveId)args.push(excludeLeaveId);
 const [rows]=await db.query(`SELECT leave_id, DATE_FORMAT(start_date,'%Y-%m-%d') AS start_date, DATE_FORMAT(end_date,'%Y-%m-%d') AS end_date, total_days, status, COALESCE(revert_status,'none') AS revert_status FROM leave_applications WHERE employee_id=? AND leave_type='mandatory' AND start_date>=? AND status IN ('approved','pending') AND COALESCE(revert_status,'none')<>'approved' ${excludeLeaveId?'AND leave_id<>?':''}`,args);
 // Use the same timestamp-column discovery as HR's existing adjustment-history report.
 const [columns]=await db.query("SHOW COLUMNS FROM employee_leave_adjustments");
 const names=columns.map(row=>row.Field);
 const timeColumn=['created_at','adjusted_at'].find(name=>names.includes(name));
 if(!timeColumn)throw new Error('PL carry-forward requires a dated employee_leave_adjustments table');
 // TIMESTAMP values are converted from their epoch to India calendar year,
 // independent of the database session timezone.
 const adjustmentYear=`YEAR(TIMESTAMPADD(SECOND, UNIX_TIMESTAMP(${timeColumn}) + 19800, '1970-01-01 00:00:00'))`;
 const [grants]=await db.query(`SELECT ${adjustmentYear} AS adjustment_year, COALESCE(SUM(adjustment_days),0) AS extra_days FROM employee_leave_adjustments WHERE employee_id=? AND leave_type='mandatory' GROUP BY ${adjustmentYear}`,[employeeId]);
 const settings=override ?? await loadEmployeeLeaveOverride(db,employeeId);
 return ledger(rows,grants.map(row=>({year:row.adjustment_year,days:num(row.extra_days)})),today,year,candidate,settings);
}
async function lock(conn,id){const key='valencia:pl:'+Number(id);if(!Number.isSafeInteger(Number(id))||Number(id)<=0)throw new Error('Invalid employee for leave lock');const [r]=await conn.query('SELECT GET_LOCK(?, 10) AS acquired',[key]);if(Number(r[0]?.acquired)!==1)throw new Error('Leave balance is busy. Please retry.');return key;}
async function unlock(conn,key){if(!key)return;try{const [r]=await conn.query('SELECT RELEASE_LOCK(?) AS released',[key]);if(Number(r[0]?.released)!==1)throw new Error('Leave lock release failed');}catch(e){conn.destroy();throw e;}}
module.exports={ledger,allocation,accrued,load,lock,unlock};
