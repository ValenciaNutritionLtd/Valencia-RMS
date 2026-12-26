import { useEffect, useState } from "react";

// The holiday year follows India time, regardless of the browser timezone.
const yearFormatter = new Intl.DateTimeFormat("en-IN", {
  timeZone: "Asia/Kolkata",
  year: "numeric",
});
const getYear = () => Number(yearFormatter.format(new Date()));

export default function useCurrentHolidayYear() {
  const [year, setYear] = useState(getYear);
  useEffect(() => {
    const refresh = () => setYear(getYear());
    refresh();
    const interval = window.setInterval(refresh, 1000);
    window.addEventListener("focus", refresh);
    document.addEventListener("visibilitychange", refresh);
    return () => {
      window.clearInterval(interval);
      window.removeEventListener("focus", refresh);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, []);
  return year;
}
