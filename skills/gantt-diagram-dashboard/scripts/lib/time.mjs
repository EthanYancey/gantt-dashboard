export function asDate(value, fallback = new Date()) {
  const date = value instanceof Date ? value : new Date(value ?? fallback);
  return Number.isNaN(date.getTime()) ? fallback : date;
}

export function dayKey(value) {
  return asDate(value).toISOString().slice(0, 10);
}

export function addUtcDays(value, days) {
  const date = asDate(value);
  const base = Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate());
  return new Date(base + days * 86_400_000).toISOString().slice(0, 10);
}

export function earliestIso(values, fallback = null) {
  const timestamps = values
    .filter((value) => value != null)
    .map((value) => Date.parse(value))
    .filter(Number.isFinite);
  if (!timestamps.length) return fallback;
  return new Date(Math.min(...timestamps)).toISOString();
}

export function latestIso(values, fallback = null) {
  const timestamps = values
    .filter((value) => value != null)
    .map((value) => Date.parse(value))
    .filter(Number.isFinite);
  if (!timestamps.length) return fallback;
  return new Date(Math.max(...timestamps)).toISOString();
}

export function secondsBetween(start, end) {
  return Math.max(0, Math.floor((asDate(end).getTime() - asDate(start).getTime()) / 1000));
}
