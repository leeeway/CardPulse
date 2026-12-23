function matchesDescription(entry, needle) {
  return (
    !needle ||
    (entry.transaction.description || '').toLowerCase().includes(needle)
  );
}

export function filterExplanations(
  entries,
  { status = 'all', reason = 'all', query = '' } = {},
) {
  const needle = query.trim().toLowerCase();
  return entries.filter(
    (entry) =>
      (status === 'all' || entry.included === (status === 'included')) &&
      (reason === 'all' || entry.reason === reason) &&
      matchesDescription(entry, needle),
  );
}

export function filterMonthlyExclusions(
  entries = [],
  { reason = 'all', query = '' } = {},
) {
  const needle = query.trim().toLowerCase();
  const reasonCounts = new Map();
  const rows = [];
  let total = 0;
  for (const entry of entries) {
    // Keep the month's options stable. Counts reflect the search before
    // applying the selected reason, so other reasons remain comparable.
    const key = entry.reason;
    if (!reasonCounts.has(key)) reasonCounts.set(key, 0);
    if (!matchesDescription(entry, needle)) continue;
    reasonCounts.set(key, reasonCounts.get(key) + 1);
    total++;
    if (reason === 'all' || reason === key) rows.push(entry);
  }
  return { rows, reasonCounts, total };
}
