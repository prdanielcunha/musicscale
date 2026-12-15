import assert from 'node:assert/strict';
import { performance } from 'node:perf_hooks';

function median(fn) {
  const times = [];
  for (let i = 0; i < 25; i++) {
    const start = performance.now();
    fn();
    if (i >= 4) times.push(performance.now() - start);
  }
  return times.sort((a,b) => a-b)[10].toFixed(3);
}

for (const size of [100, 500, 2500]) {
  const songs = Array.from({ length: size }, (_, i) => ({ id: String(i) }));
  const refs = Array.from({ length: size * 0.6 }, (_, i) => String((i * 71) % size));
  const baseline = () => refs.map(id => songs.find(song => song.id === id));
  const indexed = () => {
    const index = new Map(songs.map(song => [song.id, song]));
    return refs.map(id => index.get(id));
  };
  assert.deepEqual(baseline(), indexed());
  console.log(size, 'songs, ms find/index incl. construction', median(baseline), median(indexed));
}
for (const size of [10, 500, 5000]) {
  const rows = Array.from({ length: size }, (_, i) => ({ id: i, isRead: i % 2 === 0, createdAt: new Date((i * 71) % size * 1000).toISOString() }));
  let reads = 0;
  const parse = row => { reads++; return Date.parse(row.createdAt); };
  const baseline = () => rows.slice().sort((a,b) => parse(b) - parse(a));
  const indexed = () => rows.map(row => ({ row, time: parse(row) })).sort((a,b) => b.time - a.time).map(item => item.row);
  const expected = baseline();
  const before = reads;
  reads = 0;
  assert.deepEqual(indexed(), expected);
  console.log(size, 'notifications, unread', rows.filter(n => !n.isRead).length, 'date parses', before, reads, 'ms', median(baseline), median(indexed));
}
