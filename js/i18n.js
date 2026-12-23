import { messages as shared } from './translations.js';

// Shared messages, plus those an app adds for its own interface (addMessages).
const messages = { ...shared };

export const LANGUAGES = Object.freeze({ en: 'English', it: 'Italiano', fr: 'Français', de: 'Deutsch', es: 'Español' });
const index = { it: 0, fr: 1, de: 2, es: 3 };
let language = 'en', app = 'imks';
const preferenceKey = () => app === 'imks' ? 'imks.language' : `imks.${app}.language`;
const listeners = new Set();
export const getLanguage = () => language;
export const getLocale = () => language === 'en' ? undefined : language;
const valid = value => Object.hasOwn(LANGUAGES, value);
export function initialLanguage(device = typeof navigator === 'undefined' ? '' : navigator.language) {
  const base = String(device || '').toLowerCase().split(/[-_]/)[0];
  return valid(base) ? base : 'en';
}

// English messages are stable keys. Unknown text stays in English; do not
// translate arbitrary words inside expressions, catalogue IDs or user data.
export function t(source, lang = language) {
  if (!source || lang === 'en') return source;
  const trimmed = source.trim();
  let translated = messages[trimmed]?.[index[lang]];
  if (!translated && /^(?:Show|Close) /.test(trimmed)) {
    const [, verb, rest] = /^(Show|Close) (.+)$/.exec(trimmed);
    const key = foldedKeys.get(rest.toLowerCase());
    if (key) translated = messages[`${verb} {1}`]?.[index[lang]]?.replace('{1}', t(key, lang));
  }
  if (!translated) {
    for (const [pattern, key] of patterns) {
      const match = pattern.exec(trimmed);
      // A substitution never spans a " · " separator the message itself
      // lacks: such a line is translated part by part (below).
      if (match && !(match.slice(1).some(part => part.includes(' · ')) && !key.includes(' · '))) {
        translated = messages[key]?.[index[lang]]?.replace(/\{(\d+)\}/g, (_, n) => translatedParts.has(key) ? t(match[Number(n)], lang) : match[Number(n)]);
        break;
      }
    }
  }
  if (!translated && trimmed.includes(' · ')) {
    const parts = trimmed.split(' · ');
    const result = parts.map(part => t(part, lang));
    if (result.some((part, i) => part !== parts[i])) translated = result.join(' · ');
  }
  return translated ? source.slice(0, source.indexOf(trimmed)) + translated + source.slice(source.indexOf(trimmed) + trimmed.length) : source;
}
// Compile parameterized messages once. Only whole messages are matched;
// substitutions never rewrite words inside a source expression or identifier.
// The more specific message (more fixed text) is tried first, so that
// "Events of {1}'s moons" wins over "Events of {1}".
let patterns, foldedKeys;
function compile() {
  patterns = Object.keys(messages).filter(key => key.includes('{1}') && key !== 'Show {1}' && key !== 'Close {1}').map(key => {
    const escaped = key.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    return [new RegExp('^' + escaped.replace(/\\\{\d+\\\}/g, '(.+?)') + '$'), key];
  }).sort((a, b) => b[1].replace(/\{\d+\}/g, '').length - a[1].replace(/\{\d+\}/g, '').length);
  foldedKeys = new Map(Object.keys(messages).map(key => [key.toLowerCase(), key]));
}
compile();
// Messages whose substitutions are themselves UI words (a planet's or a
// Moon phase's name, a settings path), translated in turn.
const translatedParts = new Set(['{1} stays in place on the screen.', 'Heading aligned with {1}.', 'Point the phone toward {1}. Follow the red arrow; pinch to zoom if needed.', 'Point the phone toward {1}. Follow the red arrow; pinch to zoom if needed. Find {2} on {3}.', 'Moons of {1}', 'Close-up of {1}', 'Events of {1}\'s moons', '{1} visibility details', 'Show {1} in sky', 'Align with {1}', '{1}, {2}% illuminated; lunar surface at local midday', 'estimated: choose the phone model in {1}']);
// An app's own messages (Terra's, for example), in the same form as the
// shared ones; substitutions listed in translated are translated in turn.
// Call before initLanguage.
export function addMessages(extra, { translated = [] } = {}) {
  Object.assign(messages, extra);
  for (const key of translated) translatedParts.add(key);
  compile();
}
export const onLanguageChange = listener => { listeners.add(listener); return () => listeners.delete(listener); };
export function setLanguage(value, { persist = true } = {}) {
  if (!valid(value)) value = 'en';
  language = value;
  if (persist) {
    try { localStorage.setItem(preferenceKey(), value); } catch { /* private mode */ }
  }
  if (typeof document !== 'undefined') {
    document.documentElement.lang = value;
    localize(document.body);
    for (const select of document.querySelectorAll('[data-language]')) select.value = value;
  }
  for (const listener of listeners) listener(value);
}
export function languageOptions() {
  return Object.entries(LANGUAGES).map(([value, label]) => `<option value="${value}"${value === language ? ' selected' : ''}>${label}</option>`).join('');
}

// Localize the presentation layer, including asynchronously rendered sheets and
// status messages. Keep original messages in weak maps so switching languages is
// reversible and doesn't replace elements, focus, handlers or the active sky.
// Numerical output, source code, user expressions and catalogue identifiers are
// deliberately excluded. The sky SVG is handled at its label-rendering boundary
// rather than traversed on every animation frame.
const excluded = 'script, style, code, pre, textarea, svg, canvas, [translate="no"], [data-language], #expr, #math2d, .entry .in, .entry:not(.error) .out, .entry .list, .history-reuse, .session-title span, .session-choice > span, .coelum-place-label, .coelum-place-results, .coelum-map-body, #loc-found[translate="no"], #preview:not(.error), .x, .it, .num, .vl, .defs-editor, .errors';
const texts = new WeakMap(), attributes = new WeakMap();
export const sourceText = element => [...element.childNodes].map(node => node.nodeType === 3 ? texts.get(node)?.source ?? node.nodeValue : sourceText(node)).join('');
const attributeNames = ['aria-label', 'title', 'placeholder', 'alt'];
function message(value, records, key, write) {
  const record = records.get(key);
  const source = record && value === record.rendered ? record.source : value;
  const rendered = t(source);
  records.set(key, { source, rendered });
  if (value !== rendered) write(rendered);
}
function localizeText(node) {
  if (!node.parentElement || node.parentElement.closest(excluded)) return;
  const value = node.nodeValue;
  if (!value?.trim()) return;
  message(value, texts, node, translated => { node.nodeValue = translated; });
}
function localizeElement(el) {
  if (el.closest('[translate="no"]') || el.matches('.entry .in, .history-reuse') || el.parentElement?.closest(excluded)) return false;
  let records = attributes.get(el);
  if (!records) { records = new Map(); attributes.set(el, records); }
  for (const name of attributeNames) {
    const value = el.getAttribute(name);
    if (value) message(value, records, name, translated => el.setAttribute(name, translated));
  }
  // HTML option text is also its implicit value. Preserve the original value
  // before translating its caption (theme names and unit systems, for example).
  if (el.tagName === 'OPTION' && !el.hasAttribute('value')) el.setAttribute('value', el.textContent);
  return !el.matches(excluded);
}
export function localize(root) {
  if (!root) return;
  if (root.nodeType === 3) { localizeText(root); return; }
  if (root.nodeType !== 1 || !localizeElement(root)) return;
  // Explicit stack lets us translate an excluded element's own accessibility
  // label while skipping its protected contents (e.g. the expression editor).
  const pending = [...root.childNodes];
  while (pending.length) {
    const node = pending.pop();
    if (node.nodeType === 3) localizeText(node);
    else if (node.nodeType === 1 && localizeElement(node)) pending.push(...node.childNodes);
  }
}
let observer;
export function initLanguage(application) {
  app = application;
  let saved;
  try { saved = localStorage.getItem(preferenceKey()); } catch { /* storage unavailable */ }
  observer?.disconnect();
  setLanguage(valid(saved) ? saved : initialLanguage(), { persist: false });
  observer = new MutationObserver(records => {
    // Translate only changed subtrees, never rescan the sky or the document for
    // each update. Writes settle after one extra callback (no observer loop).
    const roots = new Set();
    for (const record of records) {
      const target = record.target.nodeType === 1 ? record.target : record.target.parentElement;
      if (target?.closest(excluded)) continue;
      if (record.type === 'characterData') roots.add(record.target);
      else if (record.type === 'attributes') roots.add(record.target);
      else for (const node of record.addedNodes) roots.add(node);
    }
    for (const node of roots) {
      if (!node.isConnected) continue;
      let parent = node.parentNode;
      while (parent && !roots.has(parent)) parent = parent.parentNode;
      if (parent) continue;
      localize(node);
    }
  });
  observer.observe(document.body, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: attributeNames });
  document.addEventListener('change', event => {
    if (event.target.matches('[data-language]')) setLanguage(event.target.value);
  });
  window.addEventListener('storage', event => {
    if (event.key === preferenceKey()) setLanguage(event.newValue, { persist: false });
  });
}
