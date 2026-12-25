// Red night mode of Coelum: the whole page in shades of red, so that the eyes
// stay adapted to the dark. styles.css does it with one filter on the page and
// on the dialogs above it; coelum/index.html sets the class before the first
// paint, so that opening the app does not flash. Pictures that are saved or
// shared keep their colours.
const KEY = 'imks-coelum-red', CLASS = 'coelum-red';

export const redMode = () => document.documentElement.classList.contains(CLASS);
export function setRedMode(on) {
  document.documentElement.classList.toggle(CLASS, on);
  try { localStorage.setItem(KEY, String(on)); } catch { /* private mode */ }
}
