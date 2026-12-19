// Caller passes only older archive names, newest first. Weeks start Monday UTC.
export function expiredArchives(older, keep, weeks) {
  if (keep === 0) return [];
  const retainedWeeks = new Set();
  return older.slice(keep - 1).filter((name) => {
    const date = name.slice("ud-nexus-".length, "ud-nexus-".length + 10);
    const stamp = Date.parse(date + "T00:00:00Z");
    if (!Number.isFinite(stamp) || new Date(stamp).toISOString().slice(0, 10) !== date) return false;
    const week = Math.floor((stamp / 86400000 + 3) / 7);
    if (retainedWeeks.has(week) || retainedWeeks.size >= weeks) return true;
    retainedWeeks.add(week);
    return false;
  });
}
