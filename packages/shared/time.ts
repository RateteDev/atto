const formats = new Map<string, Intl.DateTimeFormat>();

function formatOf(timeZone: string): Intl.DateTimeFormat {
  let format = formats.get(timeZone);
  if (!format) {
    format = new Intl.DateTimeFormat("en-US", { timeZone, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23", timeZoneName: "longOffset" });
    formats.set(timeZone, format);
  }
  return format;
}

export function zonedParts(ms: number, timeZone: string) {
  const parts = Object.fromEntries(formatOf(timeZone).formatToParts(ms).map((p) => [p.type, p.value]));
  const offset = parts.timeZoneName!.replace("GMT", "") || "+00:00";
  return { year: parts.year!, month: parts.month!, day: parts.day!, hour: parts.hour!, minute: parts.minute!, offset };
}

export function zonedTime(ms: number, timeZone: string): string {
  const p = zonedParts(ms, timeZone);
  return `${p.year}-${p.month}-${p.day}T${p.hour}:${p.minute}${p.offset}`;
}

export function isTimeZone(value: string): boolean {
  try {
    formatOf(value);
    return true;
  } catch {
    return false;
  }
}
