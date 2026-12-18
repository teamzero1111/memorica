/** Arrival may be up to ten calendar days before the event's final day. */
export function arrivalDateBounds(startDate: string, endDate?: string | null) {
  const max = (endDate || startDate).slice(0, 10);
  const earliest = new Date(max + "T00:00:00Z");
  if (!Number.isFinite(earliest.getTime())) return undefined;
  earliest.setUTCDate(earliest.getUTCDate() - 10);
  return { min: earliest.toISOString().slice(0, 10), max };
}
