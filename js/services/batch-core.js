export async function settledMap(items, action, concurrency = 3) {
  const results = new Array(items.length);
  let index = 0;
  async function worker() {
    while (index < items.length) {
      const current = index++;
      try { results[current] = { status: 'fulfilled', value: await action(items[current]) }; }
      catch (reason) { results[current] = { status: 'rejected', reason }; }
    }
  }
  await Promise.all(Array.from({ length: Math.min(Math.max(1, concurrency), items.length) }, worker));
  return results;
}
