import { useEffect, useState } from "react";

import { getIndiaHolidayDate } from "./festivalApplication";

// Re-render on IST date changes, including the December 31 release.
export function useCurrentHolidayDate() {
  const [date, setDate] = useState(getIndiaHolidayDate);
  useEffect(() => {
    const refresh = () => setDate(getIndiaHolidayDate());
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
  return date;
}

export default function useCurrentHolidayYear() {
  return Number(useCurrentHolidayDate().slice(0, 4));
}
