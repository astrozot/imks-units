// The share of the full resolution to draw with while the view moves: in
// steps, from the times between frames, ms. Lower when most frames are slow (a
// few long ones do not count); higher again when the frames, with that many
// more pixels, would still be fast enough.
export const QUALITIES = [1, .8, .6];
export function createQuality() {
  const COUNT = 12, SLOW = 55, SPARE = 45;
  let step = 0, gaps = [];
  return {
    get share() { return QUALITIES[step]; },
    get lowest() { return step === QUALITIES.length - 1; },
    add(gap) {
      gaps.push(gap); if (gaps.length > COUNT) gaps.shift();
      if (gaps.length < COUNT) return;
      const usual = [...gaps].sort((a, b) => a - b)[COUNT / 2];
      if (usual > SLOW && step < QUALITIES.length - 1) step++;
      else if (step && usual * (QUALITIES[step - 1] / QUALITIES[step]) ** 2 < SPARE) step--;
      else return;
      gaps = [];
    },
  };
}
