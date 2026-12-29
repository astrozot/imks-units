// The geology page, opened from a place's Rock row: more on the rock (group,
// texture, chemistry, minerals and their crystals) and the geological time
// scale with the rock's age on it. Loaded when opened.
import { t } from '../js/i18n.js';
import { TIME, UNITS, RANKS, pick, articleLink, unitsAt, unitOf } from './time-scale.js';
import { GROUPS, TEXTURES, MINERALS, SYSTEMS, OXIDES, ROCKS, SILICA, cellLines } from './rock-book.js';
import { rockText, timeText } from './rock-guide.js';

const LABELS = {
  rock: ['Rock', 'Roccia', 'Roche', 'Gestein', 'Roca'], time: ['Geological time', 'Tempo geologico', 'Temps géologiques', 'Erdzeitalter', 'Tiempo geológico'],
  group: ['Kind of rock', 'Tipo di roccia', 'Type de roche', 'Gesteinsart', 'Tipo de roca'], texture: ['Texture', 'Struttura', 'Texture', 'Gefüge', 'Textura'],
  from: ['Was once', 'Un tempo era', 'Était autrefois', 'War einst', 'Antes era'], tc: ['Transformed at', 'Trasformata a', 'Transformée à', 'Umgewandelt bei', 'Transformada a'],
  mantle: ['Peridotite, the rock of the Earth’s mantle', 'Peridotite, la roccia del mantello terrestre', 'Péridotite, la roche du manteau terrestre', 'Peridotit, das Gestein des Erdmantels', 'Peridotita, la roca del manto terrestre'],
  chemistry: ['Chemical composition', 'Composizione chimica', 'Composition chimique', 'Chemische Zusammensetzung', 'Composición química'],
  average: ['Typical average, % by weight; single rocks differ.', 'Media tipica, % in peso; le singole rocce differiscono.', 'Moyenne typique, % en poids ; chaque roche diffère.', 'Typischer Mittelwert, Gewichts-%; einzelne Gesteine weichen ab.', 'Media típica, % en peso; cada roca es distinta.'],
  main: ['Main minerals', 'Minerali principali', 'Minéraux principaux', 'Hauptminerale', 'Minerales principales'], minor: ['Often also', 'Spesso anche', 'Souvent aussi', 'Oft auch', 'A menudo también'],
  hardness: ['Hardness', 'Durezza', 'Dureté', 'Härte', 'Dureza'], crystal: ['Crystal system', 'Sistema cristallino', 'Système cristallin', 'Kristallsystem', 'Sistema cristalino'],
  mohs: ['Hardness on the Mohs scale, 1 to 10: a fingernail is about 2.5, a steel blade about 5.5. The drawings show the cell that, repeated, builds the crystal; its angles are exaggerated.', 'Durezza nella scala di Mohs, da 1 a 10: un’unghia è circa 2,5, una lama d’acciaio circa 5,5. I disegni mostrano la cella che, ripetuta, forma il cristallo; gli angoli sono esagerati.', 'Dureté sur l’échelle de Mohs, de 1 à 10 : un ongle vaut environ 2,5, une lame d’acier environ 5,5. Les dessins montrent la maille qui, répétée, forme le cristal ; les angles sont exagérés.', 'Härte nach Mohs, 1 bis 10: ein Fingernagel hat etwa 2,5, eine Stahlklinge etwa 5,5. Die Zeichnungen zeigen die Zelle, die wiederholt den Kristall aufbaut; ihre Winkel sind übertrieben.', 'Dureza en la escala de Mohs, de 1 a 10: una uña tiene unos 2,5 y una hoja de acero unos 5,5. Los dibujos muestran la celda que, repetida, forma el cristal; sus ángulos están exagerados.'],
  here: ['The rock here', 'La roccia qui', 'La roche d’ici', 'Das Gestein hier', 'La roca de aquí'], ago: ['million years ago', 'milioni di anni fa', 'millions d’années', 'Millionen Jahre', 'millones de años'],
  whole: ['The Earth’s history, to scale', 'La storia della Terra, in scala', 'L’histoire de la Terre, à l’échelle', 'Die Erdgeschichte, maßstäblich', 'La historia de la Tierra, a escala'],
  table: ['Tap a name to read about it. Numbers are millions of years ago; heights are not to scale.', 'Tocca un nome per saperne di più. I numeri sono milioni di anni fa; le altezze non sono in scala.', 'Touchez un nom pour en savoir plus. Les nombres sont en millions d’années ; les hauteurs ne sont pas à l’échelle.', 'Tippen Sie auf einen Namen, um mehr zu lesen. Zahlen in Millionen Jahren; Höhen nicht maßstäblich.', 'Toca un nombre para saber más. Los números son millones de años; las alturas no están a escala.'],
  unknown: ['The map does not say which rock this is.', 'La carta non dice di quale roccia si tratta.', 'La carte ne dit pas de quelle roche il s’agit.', 'Die Karte sagt nicht, welches Gestein es ist.', 'El mapa no dice qué roca es.'],
  varied: ['No typical minerals: it is made of whatever rocks were around.', 'Nessun minerale tipico: è fatto delle rocce che c’erano intorno.', 'Pas de minéraux typiques : il est fait des roches des environs.', 'Keine typischen Minerale: Es besteht aus den Gesteinen der Umgebung.', 'Sin minerales típicos: está hecho de las rocas de alrededor.'],
};
function node(tag, text, className) { const el = document.createElement(tag); if (text !== undefined) el.textContent = text; if (className) el.className = className; return el; }
const dark = hex => { const [r, g, b] = [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16)); return .3 * r + .59 * g + .11 * b < 130; };
const capital = text => text[0].toUpperCase() + text.slice(1);

function drawing(system) {
  if (system === SYSTEMS.amorphous) return null;
  const lines = cellLines(system), size = Math.max(...lines.flatMap(l => l.slice(0, 4).map(Math.abs))) * 1.08, ns = 'http://www.w3.org/2000/svg', svg = document.createElementNS(ns, 'svg');
  svg.setAttribute('viewBox', [-size, -size, 2 * size, 2 * size].join(' ')); svg.setAttribute('class', 'cell'); svg.setAttribute('aria-hidden', 'true');
  for (const [x1, y1, x2, y2, hidden] of lines) { const line = document.createElementNS(ns, 'line'); for (const [k, v] of Object.entries({ x1, y1, x2, y2 })) line.setAttribute(k, v.toFixed(3)); if (hidden) line.setAttribute('class', 'hidden-edge'); svg.append(line); }
  return svg;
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
      const m = MINERALS[id], system = SYSTEMS[m.system], card = node('div', undefined, 'mineral'), text = node('div'), svg = drawing(system);
      const name = node('p'); name.append(node('b', pick(m.names, language)), ' ', node('span', m.formula, 'formula'));
      text.append(name, node('p', pick(m.look, language)), node('p', `${L('hardness')} ${language === 'en' ? m.hardness : m.hardness.replaceAll('.', ',')} · ${L('crystal')}: ${pick(system.names, language).toLowerCase()}. ${pick(system.text, language)}.`, 'hint'));
      card.append(text); if (svg) card.append(svg);
      box.append(card);
    }
  };
  minerals('main', info.m); minerals('minor', info.x);
  if (info.m?.length || info.x?.length) box.append(node('p', L('mohs'), 'hint')); else box.append(node('p', L('varied')));
  return box;
}

function timeTab(age, language) {
  const box = node('div'), L = key => pick(LABELS[key], language), touched = new Set(unitsAt(age)), buttons = new Map();
  const locale = language === 'en' ? 'en' : language, number = ma => ma.toLocaleString(locale, { maximumFractionDigits: ma < 1 ? 4 : 1 });
  const total = TIME.at(-1).from, scale = node('div', undefined, 'time-bar');
  for (const eon of [...TIME].reverse()) { const part = node('span'); part.style.width = `${(eon.from - eon.to) / total * 100}%`; part.style.background = eon.color; part.title = pick(eon.names, language); scale.append(part); }
  box.append(node('p', L('whole'), 'hint'), scale);
  if (age) {
    const mark = node('i'); mark.style.left = `${(1 - age.from / total) * 100}%`; mark.style.width = `${(age.from - age.to) / total * 100}%`; scale.append(mark);
    const line = node('p', undefined, 'time-here'); line.append(node('b', `${L('here')}: `), `${number(age.from)}–${number(age.to)} ${L('ago')}`); box.append(line);
  }
  const info = node('div', undefined, 'time-info'); info.setAttribute('aria-live', 'polite');
  const show = unit => {
    for (const [u, b] of buttons) b.setAttribute('aria-pressed', String(u === unit));
    const chain = []; for (let u = unit; u; u = u.parent) chain.unshift(pick(u.names, language));
    const title = node('p'), link = node('a', 'Wikipedia'); link.href = articleLink(unit, language); link.target = '_blank'; link.rel = 'noopener';
    title.append(node('span', `${pick(RANKS[unit.rank], language)}: `), node('b', pick(unit.names, language)), ` · ${number(unit.from)}–${number(unit.to)} · `, link);
    info.style.borderColor = unit.color;
    info.replaceChildren(title); if (chain.length > 1) info.append(node('p', chain.join(' › '), 'hint'));
    info.append(node('p', timeText(unit, language)));
  };
  const draw = unit => {
    const row = node('div', undefined, `unit ${unit.rank}${unit.parts.length ? '' : ' leaf'}`), button = node('button'), name = node('span', pick(unit.names, language));
    button.type = 'button'; button.style.background = unit.color; button.style.color = dark(unit.color) ? '#fff' : '#1c1c1c'; button.append(name);
    button.setAttribute('aria-label', `${pick(RANKS[unit.rank], language)}: ${pick(unit.names, language)}, ${number(unit.from)}–${number(unit.to)}`);
    if (!unit.parts.length) button.append(node('small', `${number(unit.from)}–${number(unit.to)}`));
    if (touched.has(unit)) button.classList.add('here');
    button.onclick = () => show(unit); buttons.set(unit, button);
    row.append(button);
    if (unit.parts.length) { const parts = node('div'); parts.append(...unit.parts.map(draw)); row.append(parts); }
    return row;
  };
  const table = node('div', undefined, 'time-table'); table.append(...TIME.map(draw));
  box.append(info, node('p', L('table'), 'hint'), table);
  show(unitOf(age) || UNITS[0]);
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
