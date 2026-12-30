const test = require("node:test");
const assert = require("node:assert/strict");
const { halfDayPunchWarning } = require("../src/utils/halfdaypunch");
const base = {
  leave: { duration_type: "half_day", half_day_session: "first_half" },
  checkIn: null, checkOut: null, date: "2026-12-28",
  today: "2026-12-30", biometricLastDate: "2026-12-29",
};
test("first-half leave: missing second-half punch", () => {
  assert.equal(halfDayPunchWarning(base), "No punch data found – Second Half");
});
test("second-half leave: missing first-half punch", () => {
  assert.equal(halfDayPunchWarning({...base, leave: {...base.leave, half_day_session: "second_half"}}),
    "No punch data found – First Half");
});
test("punch-out without punch-in is distinguished from no data", () => {
  assert.equal(halfDayPunchWarning({...base, checkOut: "18:00:00"}), "No punch-in found – Second Half");
});
test("a recorded check-in, full-day leave, or unknown session does not produce this flag", () => {
  for (const change of [
    {checkIn: "14:00:00"}, {leave: {...base.leave, duration_type: "full_day"}},
    {leave: {...base.leave, half_day_session: null}}, {leave: null}, {isNonWorkingDay: true},
  ]) assert.equal(halfDayPunchWarning({...base, ...change}), null);
});
test("no flag until the day is over and attendance dates have been imported", () => {
  for (const change of [
    {date: "2026-12-30"}, {date: "2026-12-31"}, {biometricLastDate: "2026-12-27"}, {biometricLastDate: null},
  ]) assert.equal(halfDayPunchWarning({...base, ...change}), null);
});
