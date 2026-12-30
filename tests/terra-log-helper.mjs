// All recorded points, from both of Terra's storages (terra/trip-log.js).
export const wholeLog = page => page.evaluate(async () => {
  const { smallStorage, largeStorage, byTrip } = await import('/terra/trip-log.js'), small = JSON.parse(smallStorage.get('log') ?? '[]'), mine = byTrip(small);
  return [...(await largeStorage.load()).filter(r => !mine.has(r.id)).flatMap(r => r.fixes), ...small].sort((a, b) => a[0] - b[0]);
});
// Trips (ids, or all) taken out of them.
export const dropTrips = (page, ids) => page.evaluate(async ids => {
  const { smallStorage, largeStorage } = await import('/terra/trip-log.js');
  smallStorage.set('log', JSON.stringify(JSON.parse(smallStorage.get('log') ?? '[]').filter(e => ids && !ids.includes(e[4]))));
  await largeStorage.write([], ids ?? (await largeStorage.load()).map(r => r.id));
}, ids);
