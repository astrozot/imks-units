// The geology page, opened from a place's Rock row: more on the rock (group,
// texture, chemistry, minerals and their crystals) and the geological time
// scale with the rock's age on it. Loaded when opened.
import { t } from '../js/i18n.js';
import { TIME, UNITS, RANKS, pick, articleLink, unitsAt, closestUnit } from './time-scale.js';
import { timeText } from './time-texts.js';
import { GROUPS, TEXTURES, MINERALS, CELLS, LATTICES, SYSTEMS, OXIDES, ROCKS, SILICA, latticeName, drawCell } from './rock-book.js';
import { rockText } from './rock-guide.js';

const LABELS = {
  rock: ['Rock', 'Roccia', 'Roche', 'Gestein', 'Roca'], time: ['Geological time', 'Tempo geologico', 'Temps géologiques', 'Erdzeitalter', 'Tiempo geológico'],
  group: ['Kind of rock', 'Tipo di roccia', 'Type de roche', 'Gesteinsart', 'Tipo de roca'], texture: ['Texture', 'Struttura', 'Texture', 'Gefüge', 'Textura'],
  from: ['Was once', 'Un tempo era', 'Était autrefois', 'War einst', 'Antes era'], tc: ['Transformed at', 'Trasformata a', 'Transformée à', 'Umgewandelt bei', 'Transformada a'],
  mantle: ['Peridotite, the rock of the Earth’s mantle', 'Peridotite, la roccia del mantello terrestre', 'Péridotite, la roche du manteau terrestre', 'Peridotit, das Gestein des Erdmantels', 'Peridotita, la roca del manto terrestre'],
  chemistry: ['Chemical composition', 'Composizione chimica', 'Composition chimique', 'Chemische Zusammensetzung', 'Composición química'],
  average: ['Typical average, % by weight; single rocks differ.', 'Media tipica, % in peso; le singole rocce differiscono.', 'Moyenne typique, % en poids ; chaque roche diffère.', 'Typischer Mittelwert, Gewichts-%; einzelne Gesteine weichen ab.', 'Media típica, % en peso; cada roca es distinta.'],
  main: ['Main minerals', 'Minerali principali', 'Minéraux principaux', 'Hauptminerale', 'Minerales principales'], minor: ['Often also', 'Spesso anche', 'Souvent aussi', 'Oft auch', 'A menudo también'],
  hardness: ['Hardness', 'Durezza', 'Dureté', 'Härte', 'Dureza'], crystal: ['Crystal', 'Cristallo', 'Cristal', 'Kristall', 'Cristal'],
  mohs: ['Hardness on the Mohs scale, 1 to 10: a fingernail is about 2.5, a steel blade about 5.5.', 'Durezza nella scala di Mohs, da 1 a 10: un’unghia è circa 2,5, una lama d’acciaio circa 5,5.', 'Dureté sur l’échelle de Mohs, de 1 à 10 : un ongle vaut environ 2,5, une lame d’acier environ 5,5.', 'Härte nach Mohs, 1 bis 10: ein Fingernagel hat etwa 2,5, eine Stahlklinge etwa 5,5.', 'Dureza en la escala de Mohs, de 1 a 10: una uña tiene unos 2,5 y una hoja de acero unos 5,5.'],
  cells: ['Each drawing is the unit cell, the box of atoms that, repeated, builds the crystal, in its true proportions. The dots are the lattice points: places where the same group of atoms returns (green: besides the corners). a, b, c are its edges and α, β, γ the angles between them; 1 Å is a ten-millionth of a millimetre. Values are typical and rounded.', 'Ogni disegno è la cella elementare, la scatola di atomi che, ripetuta, forma il cristallo, nelle sue vere proporzioni. I punti sono i nodi del reticolo: i posti in cui si ripete lo stesso gruppo di atomi (in verde quelli oltre ai vertici). a, b, c sono gli spigoli e α, β, γ gli angoli tra loro; 1 Å è un decimilionesimo di millimetro. Valori tipici e arrotondati.', 'Chaque dessin est la maille, la boîte d’atomes qui, répétée, forme le cristal, dans ses vraies proportions. Les points sont les nœuds du réseau : les endroits où revient le même groupe d’atomes (en vert, ceux qui s’ajoutent aux sommets). a, b, c sont les arêtes et α, β, γ les angles entre elles ; 1 Å est un dix-millionième de millimètre. Valeurs typiques et arrondies.', 'Jede Zeichnung zeigt die Elementarzelle, die Schachtel aus Atomen, die wiederholt den Kristall aufbaut, in wahren Proportionen. Die Punkte sind Gitterpunkte: Stellen, an denen dieselbe Atomgruppe wiederkehrt (grün: zusätzlich zu den Ecken). a, b, c sind die Kanten, α, β, γ die Winkel dazwischen; 1 Å ist ein Zehnmillionstel Millimeter. Typische, gerundete Werte.', 'Cada dibujo es la celda unidad, la caja de átomos que, repetida, forma el cristal, en sus proporciones reales. Los puntos son los nudos de la red: los lugares donde se repite el mismo grupo de átomos (en verde, los que se añaden a los vértices). a, b, c son las aristas y α, β, γ los ángulos entre ellas; 1 Å es una diezmillonésima de milímetro. Valores típicos y redondeados.'],
  here: ['The rock here', 'La roccia qui', 'La roche d’ici', 'Das Gestein hier', 'La roca de aquí'], ago: ['million years ago', 'milioni di anni fa', 'millions d’années', 'Millionen Jahre', 'millones de años'],
  whole: ['Each bar enlarges the part chosen in the one above. Tap a part to go into it.', 'Ogni barra ingrandisce la parte scelta in quella sopra. Tocca una parte per entrarci.', 'Chaque barre agrandit la partie choisie dans celle du dessus. Touchez une partie pour y entrer.', 'Jeder Balken vergrößert den gewählten Teil des Balkens darüber. Tippen Sie auf einen Teil, um hineinzugehen.', 'Cada barra amplía la parte elegida en la de arriba. Toca una parte para entrar en ella.'],
  today: ['today', 'oggi', 'aujourd’hui', 'heute', 'hoy'],
  table: ['Tap a name to read about it. Numbers are millions of years ago; heights are not to scale.', 'Tocca un nome per saperne di più. I numeri sono milioni di anni fa; le altezze non sono in scala.', 'Touchez un nom pour en savoir plus. Les nombres sont en millions d’années ; les hauteurs ne sont pas à l’échelle.', 'Tippen Sie auf einen Namen, um mehr zu lesen. Zahlen in Millionen Jahren; Höhen nicht maßstäblich.', 'Toca un nombre para saber más. Los números son millones de años; las alturas no están a escala.'],
  unknown: ['The map does not say which rock this is.', 'La carta non dice di quale roccia si tratta.', 'La carte ne dit pas de quelle roche il s’agit.', 'Die Karte sagt nicht, welches Gestein es ist.', 'El mapa no dice qué roca es.'],
  varied: ['No typical minerals: it is made of whatever rocks were around.', 'Nessun minerale tipico: è fatto delle rocce che c’erano intorno.', 'Pas de minéraux typiques : il est fait des roches des environs.', 'Keine typischen Minerale: Es besteht aus den Gesteinen der Umgebung.', 'Sin minerales típicos: está hecho de las rocas de alrededor.'],
};
const LANGUAGES = ['en', 'it', 'fr', 'de', 'es'];
function node(tag, text, className) { const el = document.createElement(tag); if (text !== undefined) el.textContent = text; if (className) el.className = className; return el; }
const dark = hex => { const [r, g, b] = [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16)); return .3 * r + .59 * g + .11 * b < 130; };
const capital = text => text[0].toUpperCase() + text.slice(1);

const SVG = 'http://www.w3.org/2000/svg';
const shape = (name, attributes) => { const el = document.createElementNS(SVG, name); for (const [k, v] of Object.entries(attributes)) el.setAttribute(k, typeof v === 'number' ? v.toFixed(3) : v); return el; };
function drawing(mineral) {
  if (!CELLS[mineral]) return null;
  const { lines, points } = drawCell(CELLS[mineral]), size = Math.max(...lines.flatMap(l => l.slice(0, 4).map(Math.abs))), box = size * 1.12;
  const svg = shape('svg', { viewBox: `${-box} ${-box} ${2 * box} ${2 * box}`, class: 'cell', 'aria-hidden': 'true' });
  for (const [x1, y1, x2, y2, hidden] of lines) svg.append(shape('line', { x1, y1, x2, y2, ...(hidden ? { class: 'hidden-edge' } : {}) }));
  for (const [cx, cy, centring] of points) svg.append(shape('circle', { cx, cy, r: size * (centring ? .085 : .06), ...(centring ? { class: 'centring' } : {}) }));
  return svg;
}
// ["a = b = 4.99 Å, c = 17.06 Å", "α = β = 90°, γ = 120°"]: equal ones together.
function cellSize([, a, b, c, ...angles], number) {
  const list = (names, values, unit) => { const groups = []; names.forEach((n, i) => { const g = groups.find(x => x.value === values[i]); if (g) g.names.push(n); else groups.push({ names: [n], value: values[i] }); }); return groups.map(g => `${g.names.join(' = ')} = ${number(g.value)}${unit}`).join(', '); };
  return [list(['a', 'b', 'c'], [a, b, c], ' Å'), list(['α', 'β', 'γ'], angles, '°')];
}

function rockTab(rock, language) {
  const box = node('div'), L = key => pick(LABELS[key], language), info = ROCKS[rock?.rock];
  if (!info) { box.append(node('p', L('unknown'))); return box; }
  box.append(node('h2', t(rock.rock, language)), node('p', rockText(rock.rock, language)));
  const [groupName, groupText] = GROUPS[info.g], facts = node('dl', undefined, 'rows');
  const fact = (key, text) => facts.append(node('dt', L(key)), node('dd', text));
  fact('group', pick(groupName, language));
  if (info.t) fact('texture', pick(TEXTURES[info.t], language));
  if (info.from) fact('from', info.from.map(r => t(r, language)).join(', '));
  if (rock.rock === 'Serpentinite') fact('from', L('mantle'));
  if (info.tc) fact('tc', `${info.tc} °C`);
  box.append(facts, node('p', pick(groupText, language), 'hint'));
  if (info.ox) {
    const chart = node('div', undefined, 'oxides'), silica = SILICA.find(([least]) => info.ox[0] >= least);
    info.ox.forEach((share, i) => { const bar = node('span', undefined, 'bar'), fill = node('i'); fill.style.width = `${share}%`; bar.append(fill); chart.append(node('span', OXIDES[i]), bar, node('span', share ? `${share} %` : '< 1 %')); });
    box.append(node('h3', L('chemistry')), node('p', `SiO₂: ${pick(silica[1], language)}.`), chart, node('p', `${L('average')} Le Maitre (1976).`, 'hint'));
  }
  const minerals = (key, ids) => {
    if (!ids?.length) return;
    box.append(node('h3', L(key)));
    for (const id of ids) {
      const m = MINERALS[id], system = SYSTEMS[m.system], cell = CELLS[id], card = node('div', undefined, 'mineral'), text = node('div'), svg = drawing(id);
      const name = node('p'); name.append(node('b', pick(m.names, language)), ' ', node('span', m.formula, 'formula'));
      const hardness = language === 'en' ? m.hardness : m.hardness.replaceAll('.', ',');
      text.append(name, node('p', pick(m.look, language)), node('p', `${L('hardness')} ${hardness}`, 'hint'));
      const crystal = node('p', undefined, 'crystal'); crystal.append(`${L('crystal')}: `, node('b', (cell ? latticeName(id, LANGUAGES.indexOf(language)) : pick(system.names, language)).toLowerCase())); text.append(crystal);
      if (cell) { const size = node('p', undefined, 'cell-size'); size.append(...cellSize(cell, v => v.toLocaleString(language)).map(x => node('span', x))); text.append(size); }
      text.append(node('p', `${pick(system.text, language)}${cell ? `; ${pick(LATTICES[cell[0]].text, language)}` : ''}.`, 'hint'));
      card.append(text); if (svg) card.append(svg);
      box.append(card);
    }
  };
  minerals('main', info.m); minerals('minor', info.x);
  if (info.m?.length || info.x?.length) box.append(node('p', L('mohs'), 'hint'), node('p', L('cells'), 'hint')); else box.append(node('p', L('varied')));
  return box;
}

function timeTab(age, language) {
  const box = node('div'), L = key => pick(LABELS[key], language), touched = new Set(unitsAt(age)), buttons = new Map();
  const locale = language === 'en' ? 'en' : language, number = ma => ma.toLocaleString(locale, { maximumFractionDigits: ma < 1 ? 4 : 1 });
  const zoom = node('div', undefined, 'time-zoom'), info = node('div', undefined, 'time-info'); info.setAttribute('aria-live', 'polite');
  // One bar: `units` side by side, to scale, oldest left; the rock's age above
  // it as a triangle (and a line as long as the age, where that can be seen).
  const bar = (units, chosen) => {
    const row = node('div', undefined, 'time-bar'), old = Math.max(...units.map(u => u.from)), young = Math.min(...units.map(u => u.to)), at = ma => (old - ma) / (old - young) * 100;
    for (const unit of [...units].sort((a, b) => b.from - a.from)) {
      const part = node('button'), name = pick(unit.names, language), share = at(unit.to) - at(unit.from);
      part.type = 'button'; part.style.width = `${share}%`; part.style.background = unit.color; part.style.color = dark(unit.color) ? '#fff' : '#1c1c1c';
      part.title = name; part.setAttribute('aria-label', `${pick(RANKS[unit.rank], language)}: ${name}`); part.setAttribute('aria-pressed', String(unit === chosen));
      part.append(node('span', share * 3.4 > name.length * 6 ? name : '')); part.onclick = () => show(unit); row.append(part);
    }
    const marks = node('div', undefined, 'time-mark');
    if (age && age.from >= young && age.to <= old) {
      const from = at(Math.min(old, age.from)), to = at(Math.max(young, age.to)), line = node('i'), tip = node('b', '▼');
      line.style.left = `${from}%`; line.style.width = `${to - from}%`; tip.style.left = `${(from + to) / 2}%`; tip.title = L('here'); marks.append(line, tip);
    }
    return [marks, row];
  };
  // From the bar above to the part of it enlarged below.
  const link = (unit, above) => {
    const old = Math.max(...above.map(u => u.from)), young = Math.min(...above.map(u => u.to)), at = ma => (old - ma) / (old - young) * 100;
    const box = node('div', undefined, 'time-link'), svg = shape('svg', { viewBox: '0 0 100 10', preserveAspectRatio: 'none', 'aria-hidden': 'true' });
    svg.append(shape('polygon', { points: `${at(unit.from)},0 ${at(unit.to)},0 100,10 0,10`, fill: unit.color }));
    box.append(svg, node('small', number(unit.from)), node('small', unit.to ? number(unit.to) : L('today'))); return box;
  };
  function show(unit) {
    const chain = []; for (let u = unit; u; u = u.parent) chain.unshift(u);
    for (const [u, b] of buttons) b.setAttribute('aria-pressed', String(u === unit || (unit.rank === 'age' && u === unit.parent)));
    zoom.replaceChildren(...bar(TIME, chain[0]));
    chain.forEach((u, i) => { if (u.parts.length) zoom.append(link(u, i ? chain[i - 1].parts : TIME), ...bar(u.parts, chain[i + 1])); });
    const title = node('p', undefined, 'time-title'), more = node('a', 'Wikipedia'), said = timeText(unit, language); more.href = articleLink(unit, language); more.target = '_blank'; more.rel = 'noopener';
    title.append(node('span', `${pick(RANKS[unit.rank], language)}: `), node('b', pick(unit.names, language)));
    const dates = node('p', undefined, 'hint'); dates.append(`${number(unit.from)}–${number(unit.to)} ${L('ago')} · `, more);
    info.style.borderColor = unit.color; info.replaceChildren(title, dates);
    if (chain.length > 1) { const path = node('p', undefined, 'time-path'); chain.slice(0, -1).forEach((u, i) => { const b = node('button', pick(u.names, language)); b.type = 'button'; b.onclick = () => show(u); path.append(...(i ? [' › '] : []), b); }); info.append(path); }
    // An age has its epoch's text, under the epoch's name.
    if (unit.rank === 'age') info.append(node('p', pick(unit.parent.names, language), 'time-of'));
    info.append(node('p', said.short, 'time-short'), ...said.more.split(/(?<=[.!?…»“”)]) (?=(?:In the Alps|Life|Climate|Earth|Nelle Alpi|Vita|Clima|Terra|Dans les Alpes|Vie|Climat|Terre|In den Alpen|Leben|Klima|Erde|En los Alpes|Vida|Tierra) ?:)/).map(text => {
      const p = node('p'), head = /^([^:.]{3,16}?) ?: /.exec(text); if (head) p.append(node('b', head[1]), ` ${text.slice(head[0].length)[0].toUpperCase()}${text.slice(head[0].length + 1)}`); else p.textContent = text; return p; }));
  }
  box.append(zoom, node('p', L('whole'), 'hint'));
  if (age) { const line = node('p', undefined, 'time-here'); line.append(node('span', '▼ '), node('b', `${L('here')}: `), `${number(age.from)}–${number(age.to)} ${L('ago')}`); box.append(line); }
  // (The ages are in the bars, not in the table.)
  const draw = unit => {
    const leaf = !unit.parts.some(u => u.rank !== 'age'), row = node('div', undefined, `unit ${unit.rank}${leaf ? ' leaf' : ''}`), button = node('button'), name = node('span', pick(unit.names, language));
    button.type = 'button'; button.style.background = unit.color; button.style.color = dark(unit.color) ? '#fff' : '#1c1c1c'; button.append(name);
    button.setAttribute('aria-label', `${pick(RANKS[unit.rank], language)}: ${pick(unit.names, language)}, ${number(unit.from)}–${number(unit.to)}`);
    if (leaf) button.append(node('small', `${number(unit.from)}–${number(unit.to)}`));
    if (touched.has(unit)) button.classList.add('here');
    button.onclick = () => { show(unit); zoom.scrollIntoView({ block: 'start', behavior: 'smooth' }); }; buttons.set(unit, button);
    row.append(button);
    if (!leaf) { const parts = node('div'); parts.append(...unit.parts.map(draw)); row.append(parts); }
    return row;
  };
  const table = node('div', undefined, 'time-table'); table.append(...TIME.map(draw));
  box.append(info, node('p', L('table'), 'hint'), table);
  show(closestUnit(age) || UNITS[0]);
  return box;
}

// Fills and opens the dialog; `tab`: 'rock' or 'time'.
export function openGeology(dialog, rock, { language = 'en', tab = 'rock' } = {}) {
  const body = dialog.querySelector('.geo-body'), tabs = dialog.querySelector('.geo-tabs'), pages = {}, L = key => capital(pick(LABELS[key], language));
  const show = which => {
    for (const b of tabs.children) b.setAttribute('aria-selected', String(b.dataset.tab === which));
    body.replaceChildren(pages[which] ||= which === 'rock' ? rockTab(rock, language) : timeTab(rock?.age, language)); body.scrollTop = 0;
  };
  tabs.replaceChildren(...['rock', 'time'].map(which => { const b = node('button', L(which)); b.type = 'button'; b.role = 'tab'; b.dataset.tab = which; b.onclick = () => show(which); return b; }));
  dialog.querySelector('[data-geo-close]').onclick = () => dialog.close();
  if (!dialog.open) dialog.showModal();
  show(tab);
}
