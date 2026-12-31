const indiaDateFormatter = new Intl.DateTimeFormat("en-CA", {
  timeZone: "Asia/Kolkata", year: "numeric", month: "2-digit", day: "2-digit",
});

export function getIndiaHolidayDate(now = new Date()) {
  const parts = Object.fromEntries(indiaDateFormatter.formatToParts(now).map(part => [part.type, part.value]));
  return `${parts.year}-${parts.month}-${parts.day}`;
}

export function isHolidayYearOpen(year, today) {
  const currentYear = Number(today.slice(0, 4));
  return year === currentYear || (year === currentYear + 1 && today.endsWith("-12-31"));
}

export function nextHolidayDate(today) {
  const next = new Date(`${today}T00:00:00Z`);
  next.setUTCDate(next.getUTCDate() + 1);
  return next.toISOString().slice(0, 10);
}

export function festivalApplicationYears(holidays, currentYear, today) {
  const nextYear = currentYear + 1;
  return isHolidayYearOpen(nextYear, today) && holidays.some(holiday => holiday.type === "optional" && holiday.date?.startsWith(`${nextYear}-`))
    ? [currentYear, nextYear]
    : [currentYear];
}

export function festivalAvailableForYear(balancesByYear, year) {
  const balance = balancesByYear[year];
  return Math.max(0, Number(balance?.available ?? balance?.remaining ?? 0) || 0);
}

export function eligibleFestivalDates(holidays, year, minimumDate, blockedDates, available) {
  if (available < 1) return [];
  return holidays.filter(holiday => {
    const date = String(holiday.date || "").slice(0, 10);
    return holiday.type === "optional" && date.startsWith(`${year}-`) &&
      date >= minimumDate && !blockedDates.has(date) &&
      new Date(`${date}T00:00:00Z`).getUTCDay() !== 0;
  }).sort((a, b) => a.date.localeCompare(b.date));
}

// Annual balances open for advance use on December 31, independently of calendar data.
export function leaveBalanceYears(today) {
  const year = Number(today.slice(0, 4));
  return today.endsWith("-12-31") ? [year, year + 1] : [year];
}

export function leaveBalanceYearForDate(startDate, displayYear, currentYear) {
  if (!startDate) return displayYear;
  const year = Number(String(startDate).slice(0, 4));
  // Current and next-year summaries are fetched by both leave pages.
  return year === currentYear + 1 ? year : currentYear;
}

// Each personal leave form uses exactly the year of the selected balance.
// Festival applications use their own explicitly selected festival year.
export function leaveApplicationDateBounds(leaveType, balanceYear, today, policyStart = "2026-09-01") {
  if (!leaveType || leaveType === "festival") return null;
  const sameDayAllowed = ["sick", "unpaid_sick", "casual"].includes(leaveType);
  const policyMin = sameDayAllowed ? today : nextHolidayDate(today);
  const min = [policyMin, policyStart, `${balanceYear}-01-01`].sort().at(-1);
  return { min, max: `${balanceYear}-12-31` };
}

export function isWithinLeaveDateBounds(date, bounds) {
  return !date || !bounds || (date >= bounds.min && date <= bounds.max);
}

export function leaveDateBoundsMessage(form, bounds, balanceYear) {
  if (!bounds) return "";
  if (bounds.min > bounds.max) {
    return `No eligible dates remain in ${balanceYear}. Select the next year's balance.`;
  }
  const endDate = form.duration_type === "half_day" ? form.start_date : form.end_date;
  if (!isWithinLeaveDateBounds(form.start_date, bounds) || !isWithinLeaveDateBounds(endDate, bounds)) {
    return `Select eligible dates within ${balanceYear}. Submit separate leave applications for each calendar year.`;
  }
  return "";
}

// Request every currently open calendar explicitly. An unavailable year must
// not silently fall back to another year or masquerade as an empty calendar.
export async function fetchOpenHolidayCalendars(api, today) {
  const years = leaveBalanceYears(today);
  const results = await Promise.allSettled(years.map(async year => {
    const response = await api.get("/employee-leaves/holidays", { params: { year } });
    const rows = response.data?.holidays;
    if (!Array.isArray(rows)) throw new Error("Invalid holiday calendar response");
    const holidays = rows.filter(holiday => String(holiday.date || "").startsWith(`${year}-`));
    if (!holidays.length) throw new Error("Holiday calendar unavailable");
    return holidays;
  }));
  return {
    holidays: results.flatMap(result => result.status === "fulfilled" ? result.value : []),
    unavailableYears: years.filter((_, index) => results[index].status === "rejected"),
  };
}
