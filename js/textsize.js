// The size of the small text of Aer and Terra: 'normal', where hardly any is under 13 px, or
// 'small', as designed at first. The page says which in data-text of its root; the stylesheets
// take it from there (--least, --least-tight), what is drawn from here. Without it, small.
export const TEXT_SIZES = ['small', 'normal'];
export const larger = () => globalThis.document?.documentElement?.dataset?.text === 'normal';
// A size in px, or the least there is where text is larger.
export const atLeast = (px, least = 13) => larger() ? Math.max(px, least) : px;
// One measure for the small text, another for the larger.
export const sized = (small, normal) => larger() ? normal : small;
