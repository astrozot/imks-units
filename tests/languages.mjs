import assert from 'node:assert/strict';
import { messages } from '../js/translations.js';
import { LANGUAGES, initialLanguage, setLanguage, getLanguage, t, languageOptions, addMessages } from '../js/i18n.js';
import { messages as terraMessages, translatedParts as terraParts } from '../terra/translations.js';
import { placeLabels, skyFrame, searchSky } from '../js/coelum.js';
import { BINARY_SYSTEMS } from '../js/binarydata.js';
import { skyTimeParts, parseSkyInput, formatSkyTime } from '../js/coelumtime.js';

for (const [device, expected] of [['it-IT', 'it'], ['fr-CA', 'fr'], ['de-DE', 'de'], ['DE-at', 'de'], ['es-ES', 'es'], ['es-MX', 'es'], ['en-GB', 'en'], ['pt-PT', 'en'], ['', 'en'], [null, 'en']]) {
  assert.equal(initialLanguage(device), expected, String(device));
}
for (const [key, translations] of Object.entries(messages)) {
  assert.equal(translations.length, 4, key);
  const placeholders = text => [...text.matchAll(/\{\d+\}/g)].map(match => match[0]).sort();
  for (const translation of translations) {
    assert.ok(translation.trim(), key);
    assert.deepEqual(placeholders(translation), placeholders(key), key);
  }
}
for (const [language, label] of Object.entries(LANGUAGES)) {
  setLanguage(language, { persist: false });
  assert.equal(getLanguage(), language);
  assert.ok(languageOptions().includes(`value="${language}" selected>${label}`));
  assert.equal(t('100 km/h @ m/s'), '100 km/h @ m/s');
  assert.equal(t('HIP 1234'), 'HIP 1234');
  assert.equal(t('Unknown new text'), 'Unknown new text');
}
setLanguage('it', { persist: false });
assert.equal(t(' Settings '), ' Impostazioni ');
assert.equal(t('Daylight · Sun −12.3°'), 'Luce diurna · Sole −12.3°');
assert.equal(t('Moons of Jupiter'), 'Lune di Giove');
assert.equal(t('1 calculation'), '1 calcolo');
assert.equal(t('2 calculations'), '2 calcoli');
assert.equal(t('2 calculations · Current session'), '2 calcoli · Sessione attuale');
assert.equal(t('Show milky way'), 'Mostra: Via Lattea');
assert.equal(t('History · Settings'), 'Cronologia · Settings');
assert.equal(t('Choose the place · Sun'), 'Scegli il luogo · Sun');
assert.equal(t('Layers · Hold to configure'), 'Livelli · Tieni premuto per configurare');
assert.equal(t('Settings', 'de'), 'Einstellungen');
assert.equal(t('Moons of Jupiter', 'es'), 'Lunas de Júpiter');
assert.equal(t('Zoom in · Hold to brighten stars continuously'), 'Ingrandisci · Tieni premuto per aumentare continuamente la luminosità delle stelle');
assert.equal(t('Ground: Local terrain. Next: flat · Hold to configure'), 'Terreno: terreno locale. Successivo: piatto · Tieni premuto per configurare');
assert.equal(t('Tap to switch AZ / EQ; tap again within 1 second for the third mount', 'fr'), 'Toucher pour basculer entre AZ / EQ ; toucher à nouveau dans la seconde pour la troisième monture');
assert.equal(t('Unlock Sun', 'de'), 'Fixierung von Sun lösen', 'object identity remains literal');
// The more specific message wins; some substitutions are UI words themselves.
assert.equal(t("Events of Jupiter's moons"), 'Eventi delle lune di Giove');
assert.equal(t('Events of the day'), 'Eventi del giorno');
assert.equal(t('Show Jupiter in sky', 'fr'), 'Afficher Jupiter dans le ciel');
assert.equal(t('Align with Moon'), 'Allinea con Luna');
assert.equal(t('Field of view 63.2° × 48.1° · 1920×1080 · measured by panning'), 'Campo visivo 63.2° × 48.1° · 1920×1080 · misurato ruotando');
assert.equal(t('June solstice sunrise', 'de'), 'Sonnenaufgang zur Junisonnenwende');
// Lines Coelum assembles from several messages leave no English behind.
for (const [source, it, de] of [
  ['March equinox', 'Equinozio di marzo', null],
  ['Sun rises at 90.1°, sets at 270.2° (azimuths)', 'Il Sole sorge a 90.1°, tramonta a 270.2° (azimut)', 'Die Sonne geht bei 90.1° auf, bei 270.2° unter (Azimute)'],
  ['Sun rises at 90.1°, sets at 270.2° over the skyline (azimuths)', 'Il Sole sorge a 90.1°, tramonta a 270.2° sul profilo dell’orizzonte (azimut)', 'Die Sonne geht bei 90.1° auf, bei 270.2° unter (Azimute über der Horizontlinie)'],
  ['rises 64.1° to 116.8°, sets 243.2° to 295.9° (azimuths)', 'sorge da 64.1° a 116.8°, tramonta da 243.2° a 295.9° (azimut)', 'geht zwischen 64.1° und 116.8° auf, zwischen 243.2° und 295.9° unter (Azimute)'],
  ['rises 73.1° to 127.4°, sets 232.6° to 286.9° over the skyline (azimuths)', 'sorge da 73.1° a 127.4°, tramonta da 232.6° a 286.9° sul profilo dell’orizzonte (azimut)', 'geht zwischen 73.1° und 127.4° auf, zwischen 232.6° und 286.9° unter (Azimute über der Horizontlinie)'],
  ['never rises, sets 243.2° to 295.9° over the skyline (azimuths)', null, null],
  ['never rises, sets 243.2° to 295.9° (azimuths)', 'non sorge mai, tramonta da 243.2° a 295.9° (azimut)', null],
  ['rises 64.1° to 116.8°, never sets over the skyline (azimuths)', 'sorge da 64.1° a 116.8°, non tramonta mai sul profilo dell’orizzonte (azimut)', null],
  ['Jupiter trajectory relative to Moon.', null, null],
  ['Sirius barycenter · binary barycenter · Below horizon', 'baricentro di Sirius · baricentro binario · Sotto l’orizzonte', null],
  ['Equatorial coordinates of date · altitude without refraction · azimuth from north through east · below the horizon.', 'Coordinate equatoriali della data · altezza senza rifrazione · azimut da nord verso est · sotto l’orizzonte.', null],
]) {
  if (it) assert.equal(t(source, 'it'), it);
  if (de) assert.equal(t(source, 'de'), de);
  for (const lang of ['it', 'fr', 'de', 'es']) assert.doesNotMatch(t(source, lang), /azimuths|skyline|relative|barycenter|the horizon|\b(?:rises|sets|Moon)\b/, `${lang}: ${source}`);
}
assert.match(t('0 satellites; updated once a day when online, kept for offline use. Could not reach CelesTrak (Failed to fetch).', 'it'), /Impossibile raggiungere CelesTrak/);
assert.match(t('150 satellites, from CelesTrak 5 hours ago; updated once a day when online, kept for offline use. Could not reach CelesTrak (Failed to fetch).', 'it'), /Impossibile raggiungere CelesTrak/);
for (const system of BINARY_SYSTEMS) if (system.note) assert.notEqual(t(system.note, 'it'), system.note, `orbit note: ${system.name}`);

setLanguage('xx', { persist: false });
assert.equal(getLanguage(), 'en');

const time = Date.UTC(2026, 10, 30, 12) / 1000;
const frame = skyFrame(time, [45.46, 9.19, 120]);
for (const [query, name] of [['Sole', 'Sun'], ['Soleil', 'Sun'], ['Sonne', 'Sun'], ['Luna', 'Moon'], ['Lune', 'Moon'], ['Mond', 'Moon'], ['Giove', 'Jupiter'], ['Júpiter', 'Jupiter']]) {
  assert.equal(searchSky(frame, query)[0]?.name, name, query);
}
setLanguage('de', { persist: false });
let drawn;
const hit = placeLabels([{ labelKind: 'solar', name: 'Sun', x: 30, y: 50, r: 2, priority: 1 }], {
  W: 400, H: 300, size: 14, symbols: [], draw: label => { drawn = label; },
});
assert.equal(drawn.text, 'Sonne');
assert.equal(drawn.name, 'Sun', 'canonical picking identity survives translation');
assert.equal(hit[0].name, 'Sun');
assert.equal(parseSkyInput('2026-11-30 12:00', 'UTC'), time);
assert.equal(skyTimeParts(time, 'UTC').month, 11);
assert.match(formatSkyTime(time, 'Europe/Rome'), /Nov/);

// Terra's own messages: same form, none repeating a shared one; added on top.
for (const [key, translations] of Object.entries(terraMessages)) {
  assert.ok(!Object.hasOwn(messages, key), `Terra repeats a shared message: ${key}`);
  assert.equal(translations.length, 4, key);
  const placeholders = text => [...text.matchAll(/\{\d+\}/g)].map(match => match[0]).sort();
  for (const translation of translations) {
    assert.ok(translation.trim(), key);
    assert.deepEqual(placeholders(translation), placeholders(key), key);
  }
}
for (const key of terraParts) assert.ok(Object.hasOwn(terraMessages, key) || Object.hasOwn(messages, key), key);
setLanguage('it', { persist: false });
assert.equal(t('Show my location'), 'Show my location', 'Terra messages only once added');
addMessages(terraMessages, { translated: terraParts });
assert.equal(t('Show my location'), terraMessages['Show my location'][0]);
assert.equal(t('Settings', 'de'), 'Einstellungen', 'shared messages remain');
setLanguage('en', { persist: false });
console.log(`Language checks passed (${Object.keys(messages).length} shared and ${Object.keys(terraMessages).length} Terra messages in four languages)`);
