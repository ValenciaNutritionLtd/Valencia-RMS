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
