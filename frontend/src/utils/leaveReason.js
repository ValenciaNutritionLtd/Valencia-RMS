// Display historical duplicate festival prefixes without rewriting stored leave data.
export function formatLeaveReason(reason) {
  if (typeof reason !== "string" || !reason.startsWith("Festival: ")) return reason;
  const separator = " - ";
  const prefix = reason.split(separator)[0];
  let rest = reason;
  while (rest.startsWith(prefix + separator + prefix) &&
    (rest.length === 2 * prefix.length + separator.length ||
      rest.startsWith(separator, 2 * prefix.length + separator.length))) {
    rest = rest.slice(prefix.length + separator.length);
  }
  return rest;
}
