// The geology page, opened from a place's Rock row: more on the rock (group,
// texture, chemistry, minerals and their crystals) and the geological time
// scale with the rock's age on it, with maps of the Earth then; and the shapes
// of the crystals, linked from the minerals. Opened without a rock (from the
// options), it starts from a list of all rocks. Loaded when opened.
import { t } from '../js/i18n.js';
import { TIME, UNITS, RANKS, pick, articleLink, unitsAt, closestUnit } from './time-scale.js';
import { timeText } from './time-texts.js';
import { GROUPS, TEXTURES, MINERALS, CELLS, LATTICES, SYSTEMS, OXIDES, ROCKS, SILICA, SCHEMES, latticeName, schemeOf, rhombohedral } from './rock-book.js';
import { rockText, rockFigure, rockPictureURL } from './rock-guide.js';
import { ROCK_PICTURES } from './rock-pictures.js';
import { WIDTH, HEIGHT, OLDEST, paleoTime, placeAt, namesAt, project, pictureURL } from './paleo.js';
import { openWorld } from './paleo-view.js';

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
  crystals: ['Crystals', 'Cristalli', 'Cristaux', 'Kristalle', 'Cristales'],
  cells: ['A crystal is one small box of atoms, the unit cell, repeated millions of times in every direction. The dots are the lattice points: places where the same group of atoms returns. *a*, *b* and *c* are the lengths of the box’s edges, in ångström (1 Å is a ten-millionth of a millimetre); *α* is the angle between *b* and *c*, *β* between *a* and *c*, *γ* between *a* and *b*.', 'Un cristallo è una piccola scatola di atomi, la cella elementare, ripetuta milioni di volte in ogni direzione. I punti sono i nodi del reticolo: i posti in cui si ripete lo stesso gruppo di atomi. *a*, *b* e *c* sono le lunghezze degli spigoli della scatola, in ångström (1 Å è un decimilionesimo di millimetro); *α* è l’angolo tra *b* e *c*, *β* tra *a* e *c*, *γ* tra *a* e *b*.', 'Un cristal est une petite boîte d’atomes, la maille, répétée des millions de fois dans toutes les directions. Les points sont les nœuds du réseau : les endroits où revient le même groupe d’atomes. *a*, *b* et *c* sont les longueurs des arêtes de la boîte, en ångströms (1 Å est un dix-millionième de millimètre) ; *α* est l’angle entre *b* et *c*, *β* entre *a* et *c*, *γ* entre *a* et *b*.', 'Ein Kristall ist eine kleine Schachtel aus Atomen, die Elementarzelle, millionenfach in alle Richtungen wiederholt. Die Punkte sind Gitterpunkte: Stellen, an denen dieselbe Atomgruppe wiederkehrt. *a*, *b* und *c* sind die Kantenlängen der Schachtel in Ångström (1 Å ist ein Zehnmillionstel Millimeter); *α* ist der Winkel zwischen *b* und *c*, *β* zwischen *a* und *c*, *γ* zwischen *a* und *b*.', 'Un cristal es una pequeña caja de átomos, la celda unidad, repetida millones de veces en todas las direcciones. Los puntos son los nudos de la red: los lugares donde se repite el mismo grupo de átomos. *a*, *b* y *c* son las longitudes de las aristas de la caja, en ångström (1 Å es una diezmillonésima de milímetro); *α* es el ángulo entre *b* y *c*, *β* entre *a* y *c*, *γ* entre *a* y *b*.'],
  lattices: ['Only 14 kinds of lattice are possible, the Bravais lattices: here are all of them, each with some of its minerals.', 'I tipi di reticolo possibili sono solo 14, i reticoli di Bravais: eccoli tutti, ciascuno con alcuni dei suoi minerali.', 'Il n’y a que 14 types de réseau possibles, les réseaux de Bravais : les voici tous, chacun avec quelques-uns de ses minéraux.', 'Nur 14 Arten von Gittern sind möglich, die Bravais-Gitter: Hier sind alle, jedes mit einigen seiner Minerale.', 'Solo hay 14 tipos de red posibles, las redes de Bravais: aquí están todas, cada una con algunos de sus minerales.'],
  regrouped: ['Not one more lattice: its points are those of the primitive triclinic one, grouped in a larger box, as is usual for these minerals.', 'Non è un reticolo in più: i nodi sono quelli del triclino primitivo, raggruppati in una scatola più grande, come si usa per questi minerali.', 'Ce n’est pas un réseau de plus : ses nœuds sont ceux du triclinique primitif, groupés dans une boîte plus grande, comme il est d’usage pour ces minéraux.', 'Kein weiteres Gitter: Die Punkte sind die des primitiven triklinen, zu einer größeren Schachtel zusammengefasst, wie bei diesen Mineralen üblich.', 'No es una red más: sus nudos son los de la triclínica primitiva, agrupados en una caja mayor, como es costumbre para estos minerales.'],
  scheme: ['The drawings show the shape, not each mineral’s true proportions; angles not marked are right angles. Sizes are typical and rounded.', 'I disegni mostrano la forma, non le vere proporzioni di ogni minerale; gli angoli non segnati sono retti. Le misure sono tipiche e arrotondate.', 'Les dessins montrent la forme, pas les vraies proportions de chaque minéral ; les angles non marqués sont droits. Dimensions typiques et arrondies.', 'Die Zeichnungen zeigen die Form, nicht die wahren Proportionen der einzelnen Minerale; nicht markierte Winkel sind rechte Winkel. Typische, gerundete Maße.', 'Los dibujos muestran la forma, no las proporciones reales de cada mineral; los ángulos sin marcar son rectos. Medidas típicas y redondeadas.'],
  rhomb: ['A cube pulled or pushed along a line between opposite corners: three equal edges, three equal angles. Points at the corners only.', 'Un cubo allungato o schiacciato lungo la linea tra due vertici opposti: tre spigoli uguali, tre angoli uguali. Punti solo ai vertici.', 'Un cube étiré ou aplati le long de la ligne entre deux sommets opposés : trois arêtes égales, trois angles égaux. Nœuds aux sommets seulement.', 'Ein Würfel, entlang der Linie zwischen zwei gegenüberliegenden Ecken gestreckt oder gestaucht: drei gleiche Kanten, drei gleiche Winkel. Punkte nur an den Ecken.', 'Un cubo estirado o aplastado a lo largo de la línea entre dos vértices opuestos: tres aristas iguales, tres ángulos iguales. Puntos solo en los vértices.'],
  larger: ['often given for a larger, hexagonal box:', 'spesso si indica una scatola esagonale più grande:', 'souvent donné pour une boîte hexagonale plus grande :', 'oft für eine größere, hexagonale Schachtel angegeben:', 'a menudo se da para una caja hexagonal mayor:'],
  drawing: ['Drawing', 'Disegno', 'Dessin', 'Zeichnung', 'Dibujo'], changed: ['with points added', 'con punti aggiunti', 'points ajoutés', 'mit ergänzten Punkten', 'con puntos añadidos'],
  rocks: ['Rocks', 'Rocce', 'Roches', 'Gesteine', 'Rocas'], all: ['All rocks', 'Tutte le rocce', 'Toutes les roches', 'Alle Gesteine', 'Todas las rocas'],
  browse: ['Tap a rock to read how it formed, how to recognise it and what it is made of.', 'Tocca una roccia per leggere come si è formata, come riconoscerla e di che cosa è fatta.', 'Touchez une roche pour lire comment elle s’est formée, comment la reconnaître et de quoi elle est faite.', 'Tippen Sie auf ein Gestein, um zu lesen, wie es entstand, woran man es erkennt und woraus es besteht.', 'Toca una roca para leer cómo se formó, cómo reconocerla y de qué está hecha.'],
  back: ['Back to the rock', 'Torna alla roccia', 'Retour à la roche', 'Zurück zum Gestein', 'Volver a la roca'],
  world: ['The world {n} million years ago', 'Il mondo {n} milioni di anni fa', 'Le monde il y a {n} millions d’années', 'Die Welt vor {n} Millionen Jahren', 'El mundo hace {n} millones de años'],
  now: ['The world was almost as today', 'Il mondo era quasi come oggi', 'Le monde était presque comme aujourd’hui', 'Die Welt war fast wie heute', 'El mundo era casi como hoy'],
  enlarge: ['Enlarge the map', 'Ingrandisci la mappa', 'Agrandir la carte', 'Karte vergrößern', 'Ampliar el mapa'],
  you: ['Here', 'Qui', 'Ici', 'Hier', 'Aquí'],
  lay: ['This place lay at about {n}.', 'Questo luogo era a circa {n}.', 'Ce lieu se trouvait à environ {n}.', 'Dieser Ort lag bei etwa {n}.', 'Este lugar estaba a unos {n}.'],
  north: ['{n}° north', '{n}° di latitudine nord', '{n}° de latitude nord', '{n}° nördlicher Breite', '{n}° de latitud norte'], south: ['{n}° south', '{n}° di latitudine sud', '{n}° de latitude sud', '{n}° südlicher Breite', '{n}° de latitud sur'],
  nowhere: ['This place is not marked: its crust did not exist yet, or nobody knows where it was.', 'Questo luogo non è segnato: la sua crosta non esisteva ancora, o nessuno sa dove fosse.', 'Ce lieu n’est pas indiqué : sa croûte n’existait pas encore, ou personne ne sait où elle était.', 'Dieser Ort ist nicht eingezeichnet: Seine Kruste gab es noch nicht, oder niemand weiß, wo sie lag.', 'Este lugar no está marcado: su corteza aún no existía, o nadie sabe dónde estaba.'],
  crust: ['Only the pieces of old continental crust are drawn: nobody knows the coasts of that time, and the positions are uncertain.', 'Sono disegnati solo i pezzi di antica crosta continentale: nessuno conosce le coste di allora, e le posizioni sono incerte.', 'Seuls les morceaux de vieille croûte continentale sont dessinés : personne ne connaît les côtes de l’époque, et les positions sont incertaines.', 'Gezeichnet sind nur die Stücke alter kontinentaler Kruste: Die damaligen Küsten kennt niemand, und die Lagen sind unsicher.', 'Solo se dibujan los trozos de corteza continental antigua: nadie conoce las costas de entonces, y las posiciones son inciertas.'],
  tooOld: ['No reliable map of the world goes this far back.', 'Nessuna mappa affidabile del mondo arriva così indietro.', 'Aucune carte fiable du monde ne remonte aussi loin.', 'So weit zurück reicht keine verlässliche Weltkarte.', 'Ningún mapa fiable del mundo llega tan atrás.'],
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
// "a = b = 4.99 Å, c = 17.06 Å" and "α = β = 90°, γ = 120°": equal ones
// together, the letters in italics as in the drawings.
function sizeOf(names, values, unit, language) {
  const groups = [], out = node('span'); unit = unit.replace(' ', '\u00a0');
  names.forEach((name, i) => { const same = groups.find(g => g.value === values[i]); if (same) same.names.push(name); else groups.push({ names: [name], value: values[i] }); });
  groups.forEach((g, i) => { if (i) out.append(', '); const one = node('span', undefined, 'size'); for (const name of g.names) one.append(node('i', name, 'axis'), ' = '); one.append(`${g.value.toLocaleString(language, { maximumFractionDigits: 2 })}${unit}`); out.append(one); });
  return out;
}
// A paragraph; the quantities, "*a*" in the texts, in the same italics.
function mathText(text) { const p = node('p'); p.append(...text.split('*').map((part, i) => i % 2 ? node('i', part, 'axis') : part)); return p; }
const cellSize = ([, a, b, c, ...angles], language) => [sizeOf(['a', 'b', 'c'], [a, b, c], ' Å', language), sizeOf(['α', 'β', 'γ'], angles, '°', language)];

// All rocks with a picture, by kind; first the one here, if any.
function rockList(here, language, openRock) {
  const box = node('div'), L = key => pick(LABELS[key], language);
  const card = name => {
    const b = node('button', undefined, 'rock-card'), img = node('img'), picture = ROCK_PICTURES[name];
    b.type = 'button'; b.dataset.rock = name; img.loading = 'lazy'; img.alt = ''; img.src = rockPictureURL(picture); b.append(img, node('span', t(name, language))); b.onclick = () => openRock(name); return b;
  };
  const cards = names => { const grid = node('div', undefined, 'rock-cards'); grid.append(...names.map(card)); return grid; };
  box.append(node('p', L('browse'), 'hint'));
  if (ROCK_PICTURES[here]) box.append(node('h3', L('here')), cards([here]));
  for (const [group, [name, text]] of Object.entries(GROUPS)) {
    const names = Object.keys(ROCKS).filter(r => ROCKS[r].g === group && ROCK_PICTURES[r]);
    if (names.length) box.append(node('h3', pick(name, language)), node('p', pick(text, language), 'hint'), cards(names));
  }
  return box;
}
function rockTab(rock, language, openCrystal, openRock) {
  const box = node('div'), L = key => pick(LABELS[key], language), info = ROCKS[rock?.rock], all = node('button', `‹ ${L('all')}`, 'scheme-back'); all.type = 'button'; all.onclick = () => openRock(null); box.append(all);
  if (!info) { box.append(node('p', L('unknown'))); return box; }
  const figure = rockFigure(rock.rock, t(rock.rock, language), t('A typical example, not this place', language)); if (figure) figure.className = 'rock-picture';
  box.append(node('h2', t(rock.rock, language)), ...(figure ? [figure] : []), node('p', rockText(rock.rock, language)));
  const [groupName, groupText] = GROUPS[info.g], facts = node('dl', undefined, 'rows');
  const fact = (key, text) => facts.append(node('dt', L(key)), node('dd', text));
  fact('group', pick(groupName, language));
  if (info.t) fact('texture', pick(TEXTURES[info.t], language));
  const link = (text, onclick) => { const b = node('button', text, 'geo-link'); b.type = 'button'; b.onclick = onclick; return b; };
  if (info.from) { fact('from', ''); facts.lastChild.append(...info.from.flatMap((r, i) => [...(i ? [', '] : []), link(t(r, language), () => openRock(r))])); }
  if (rock.rock === 'Serpentinite') { fact('from', ''); facts.lastChild.append(link(L('mantle'), () => openRock('Peridotite'))); }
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
      const m = MINERALS[id], cell = CELLS[id], card = node('div', undefined, 'mineral'), name = node('p');
      name.append(node('b', pick(m.names, language)), ' ', node('span', m.formula, 'formula'));
      const hardness = language === 'en' ? m.hardness : m.hardness.replaceAll('.', ',');
      card.append(name, node('p', pick(m.look, language)), node('p', `${L('hardness')} ${hardness}`, 'hint'));
      const crystal = node('p', undefined, 'crystal'); crystal.append(`${L('crystal')}: `);
      // Its shape is drawn once, in the crystals' tab.
      if (cell) { const link = node('button', latticeName(id, LANGUAGES.indexOf(language)).toLowerCase()); link.type = 'button'; link.onclick = () => openCrystal(id); crystal.append(link); }
      else { const system = SYSTEMS[m.system]; crystal.append(node('b', pick(system.names, language).toLowerCase()), `. ${pick(system.text, language)}.`); }
      card.append(crystal);
      box.append(card);
    }
  };
  minerals('main', info.m); minerals('minor', info.x);
  if (info.m?.length || info.x?.length) box.append(node('p', L('mohs'), 'hint')); else box.append(node('p', L('varied')));
  return box;
}

function timeTab(age, language, place) {
  const box = node('div'), L = key => pick(LABELS[key], language), touched = new Set(unitsAt(age)), buttons = new Map();
  const locale = language === 'en' ? 'en' : language, number = ma => ma.toLocaleString(locale, { maximumFractionDigits: ma < 1 ? 4 : 1 });
  // Names wider than their part of a bar are cut short, but the chosen part's
  // is then written in full below it (in `link`).
  const width = Math.min(innerWidth, 640) - 36, fits = (name, share) => share / 100 * width >= name.length * 6.4 + 8;
  const zoom = node('div', undefined, 'time-zoom'), info = node('div', undefined, 'time-info'); info.setAttribute('aria-live', 'polite');
  // One bar: `units` side by side, to scale, oldest left; the rock's age above
  // it as a triangle (and a line as long as the age, where that can be seen).
  const bar = (units, chosen) => {
    const row = node('div', undefined, 'time-bar'), old = Math.max(...units.map(u => u.from)), young = Math.min(...units.map(u => u.to)), at = ma => (old - ma) / (old - young) * 100;
    for (const unit of [...units].sort((a, b) => b.from - a.from)) {
      const part = node('button'), name = pick(unit.names, language), share = at(unit.to) - at(unit.from);
      part.type = 'button'; part.style.width = `${share}%`; part.style.background = unit.color; part.style.color = dark(unit.color) ? '#fff' : '#1c1c1c';
      part.title = name; part.setAttribute('aria-label', `${pick(RANKS[unit.rank], language)}: ${name}`); part.setAttribute('aria-pressed', String(unit === chosen));
      part.append(node('span', share / 100 * width >= 26 ? name : '')); part.onclick = () => show(unit); row.append(part);
    }
    const marks = node('div', undefined, 'time-mark');
    if (age && age.from >= young && age.to <= old) {
      const from = at(Math.min(old, age.from)), to = at(Math.max(young, age.to)), line = node('i'), tip = node('b', '▼');
      line.style.left = `${from}%`; line.style.width = `${to - from}%`; tip.style.left = `${(from + to) / 2}%`; tip.title = L('here'); marks.append(line, tip);
    }
    return [marks, row];
  };
  // From the bar above to the part of it enlarged below: its name, if the bar
  // has no room for it, and its dates. (A last part is only named.)
  const link = (unit, above) => {
    const old = Math.max(...above.map(u => u.from)), young = Math.min(...above.map(u => u.to)), at = ma => (old - ma) / (old - young) * 100;
    const box = node('div', undefined, 'time-link'), name = pick(unit.names, language), middle = (at(unit.from) + at(unit.to)) / 2, last = !unit.parts.length;
    if (!fits(name, at(unit.to) - at(unit.from))) { const label = node('b', name); label.style.left = `${middle}%`; label.style.transform = `translateX(-${middle}%)`; box.classList.add('named'); box.append(label); }
    else if (last) return null;
    if (last) { box.classList.add('last'); return box; }
    const svg = shape('svg', { viewBox: '0 0 100 10', preserveAspectRatio: 'none', 'aria-hidden': 'true' });
    svg.append(shape('polygon', { points: `${at(unit.from)},0 ${at(unit.to)},0 100,10 0,10`, fill: unit.color }));
    box.prepend(svg); box.append(node('small', number(unit.from)), node('small', unit.to ? number(unit.to) : L('today'))); return box;
  };
  // The Earth in the middle of that time, with the names of its continents and
  // seas and where this place was. A tap opens it over the whole screen, to zoom
  // or to play them all: the sign in its empty corner says so.
  const world = unit => {
    const time = paleoTime(unit);
    if (time === null) return unit.from > OLDEST && unit.rank !== 'eon' ? node('p', L('tooOld'), 'hint') : null;
    const figure = node('figure', undefined, 'paleo'), map = node('button', undefined, 'paleo-map'), img = node('img'), svg = shape('svg', { viewBox: `0 0 ${WIDTH} ${HEIGHT}`, 'aria-hidden': 'true' }), title = time < 5 ? L('now') : L('world').replace('{n}', number(time));
    img.src = pictureURL(time); img.alt = title; img.width = WIDTH; img.height = HEIGHT; img.onerror = () => figure.remove();
    for (const { name, x, y, sea } of namesAt(time, LANGUAGES.indexOf(language))) { const text = shape('text', { x, y, ...(sea ? { class: 'sea' } : {}) }); text.textContent = name; svg.append(text); }
    const sign = node('span', undefined, 'paleo-open'), corners = shape('svg', { viewBox: '0 0 24 24', 'aria-hidden': 'true' }); corners.append(shape('path', { d: 'M4 9V4h5M15 4h5v5M20 15v5h-5M9 20H4v-5' })); sign.append(corners);
    map.append(img, svg, sign);
    map.type = 'button'; map.title = L('enlarge'); map.setAttribute('aria-label', `${title}. ${L('enlarge')}`);
    map.onclick = () => openWorld({ time, language, place, texts: Object.fromEntries(['you', 'lay', 'north', 'south', 'nowhere', 'crust'].map(key => [key, L(key)])), onUnit: u => { show(u); zoom.scrollIntoView({ block: 'start' }); } });
    figure.append(node('p', title, 'paleo-title'), map);
    if (place) placeAt(...place, time).then(at => {
      if (!at) return;
      const [x, y] = project(...at), mark = shape('g', { class: 'paleo-mark', transform: `translate(${x.toFixed(1)} ${y.toFixed(1)})` }), label = shape('text', { x: x > WIDTH - 90 ? -28 : 28, y: 1, style: `text-anchor: ${x > WIDTH - 90 ? 'end' : 'start'}` });
      // (A name under the mark moves above it.)
      for (const text of svg.querySelectorAll('text')) if (Math.abs(text.getAttribute('x') - x) < 75 && Math.abs(text.getAttribute('y') - y) < 30) text.setAttribute('y', y > 60 ? y - 38 : y + 38);
      label.textContent = L('you'); mark.append(shape('circle', { r: 22, class: 'halo' }), shape('circle', { r: 11, class: 'dot' }), label); svg.append(mark);
    }).catch(() => {});
    return figure;
  };
  function show(unit) {
    const chain = []; for (let u = unit; u; u = u.parent) chain.unshift(u);
    for (const [u, b] of buttons) b.setAttribute('aria-pressed', String(u === unit || (unit.rank === 'age' && u === unit.parent)));
    zoom.replaceChildren(...bar(TIME, chain[0]));
    chain.forEach((u, i) => { const from = link(u, i ? chain[i - 1].parts : TIME); if (from) zoom.append(from); if (u.parts.length) zoom.append(...bar(u.parts, chain[i + 1])); });
    const title = node('p', undefined, 'time-title'), more = node('a', 'Wikipedia'), said = timeText(unit, language); more.href = articleLink(unit, language); more.target = '_blank'; more.rel = 'noopener';
    title.append(node('span', `${pick(RANKS[unit.rank], language)}: `), node('b', pick(unit.names, language)));
    const dates = node('p', undefined, 'hint'); dates.append(`${number(unit.from)}–${number(unit.to)} ${L('ago')} · `, more);
    info.style.borderColor = unit.color; info.replaceChildren(title, dates);
    if (chain.length > 1) { const path = node('p', undefined, 'time-path'); chain.slice(0, -1).forEach((u, i) => { const b = node('button', pick(u.names, language)); b.type = 'button'; b.onclick = () => show(u); path.append(...(i ? [' › '] : []), b); }); info.append(path); }
    // An age has its epoch's text, under the epoch's name.
    if (unit.rank === 'age') info.append(node('p', pick(unit.parent.names, language), 'time-of'));
    const map = world(unit);
    info.append(node('p', said.short, 'time-short'), ...(map ? [map] : []), ...said.more.split(/(?<=[.!?…»“”)]) (?=(?:In the Alps|Life|Climate|Earth|Nelle Alpi|Vita|Clima|Terra|Dans les Alpes|Vie|Climat|Terre|In den Alpen|Leben|Klima|Erde|En los Alpes|Vida|Tierra) ?:)/).map(text => {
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

// The shapes of the crystals, one for each kind of lattice, with its minerals.
function crystalTab(language) {
  const box = node('div'), L = key => pick(LABELS[key], language), at = LANGUAGES.indexOf(language);
  // (Minerals of none of the rocks, there for their lattice, are described here.)
  const inRocks = new Set(Object.values(ROCKS).flatMap(r => [...r.m || [], ...r.x || []]));
  box.append(mathText(L('cells')), node('p', L('lattices')), node('p', L('scheme'), 'hint'));
  for (const [scheme, { file, page, author, changed }] of Object.entries(SCHEMES)) {
    const minerals = Object.keys(CELLS).filter(id => schemeOf(id) === scheme), part = node('section', undefined, 'scheme'), systems = [...new Set(minerals.map(id => MINERALS[id].system))];
    const img = node('img'), credit = node('a', `${L('drawing')}: ${author}${changed ? ` (${L('changed')})` : ''}, CC BY-SA 3.0`), figure = node('figure'), words = node('div');
    img.src = new URL(`crystals/${file}`, import.meta.url).href; img.alt = ''; credit.href = page; credit.target = '_blank'; credit.rel = 'noopener'; figure.append(img, credit);
    if (scheme === 'trigonal R') words.append(node('p', L('rhomb')));
    else for (const system of systems) words.append(mathText(`${systems.length > 1 ? `${pick(SYSTEMS[system].names, language)}: ` : ''}${pick(SYSTEMS[system].text, language)}.`));
    const lattice = scheme.split(' ')[1]; if (lattice !== 'R') words.append(node('p', `${capital(pick(LATTICES[lattice].text, language))}.`));
    if (scheme === 'triclinic C') words.append(node('p', L('regrouped')));
    const list = node('dl');
    for (const id of minerals) {
      const size = node('dd'), name = node('dt', pick(MINERALS[id].names, language)); name.dataset.mineral = id;
      if (lattice === 'R') { const [a, alpha] = rhombohedral(CELLS[id]); size.append(sizeOf(['a'], [a], ' Å', language), sizeOf(['α'], [Math.round(alpha * 10) / 10], '°', language), node('span', L('larger'), 'aside')); }
      size.append(...cellSize(CELLS[id], language)); if (!inRocks.has(id)) size.append(node('span', `${pick(MINERALS[id].look, language)}.`, 'aside')); list.append(name, size);
    }
    const heading = node('h3', [...new Set(minerals.map(id => latticeName(id, at)))].join(' · ')), pair = node('div', undefined, 'scheme-pair'); pair.append(figure, words);
    part.append(heading, pair, list); box.append(part);
  }
  return box;
}

// Fills and opens the dialog; `rock`: the one here, or null to look around;
// `tab`: 'rock', 'time' or 'crystals'; `place`: [lat, lon].
export function openGeology(dialog, rock, { language = 'en', tab = 'rock', place = null } = {}) {
  const body = dialog.querySelector('.geo-body'), tabs = dialog.querySelector('.geo-tabs'), pages = {}, left = {}, L = key => capital(pick(LABELS[key], language));
  let shown = null, current = rock?.rock || null, listed = 0, unknown = rock && !ROCKS[rock.rock];
  // Another rock, or (null) the list of all, found again where it was left.
  const openRock = name => {
    if (!current) listed = body.scrollTop;
    current = name; unknown = false; delete pages.rock; show('rock'); body.scrollTop = name ? 0 : listed;
  };
  // (Each tab is found again where it was left.)
  const show = which => {
    if (shown) left[shown] = body.scrollTop;
    for (const b of tabs.children) b.setAttribute('aria-selected', String(b.dataset.tab === which));
    body.replaceChildren(pages[which] ||= which === 'rock' ? current || unknown ? rockTab({ rock: current }, language, openCrystal, openRock) : rockList(rock?.rock, language, openRock) : which === 'time' ? timeTab(rock?.age, language, place) : crystalTab(language));
    body.scrollTop = left[which] || 0; shown = which;
  };
  // From a mineral to its shape, and back.
  function openCrystal(id) {
    show('crystals');
    const page = pages.crystals, name = page.querySelector(`[data-mineral="${id}"]`), section = name.closest('.scheme');
    for (const el of page.querySelectorAll('.chosen, .scheme-back')) if (el.matches('.scheme-back')) el.remove(); else el.classList.remove('chosen');
    name.classList.add('chosen'); name.nextElementSibling.classList.add('chosen');
    const back = node('button', `‹ ${L('back')}`, 'scheme-back'); back.type = 'button'; back.onclick = () => show('rock'); section.prepend(back);
    body.scrollTop = 0; body.scrollTop = section.getBoundingClientRect().top - body.getBoundingClientRect().top - 4;
  }
  tabs.replaceChildren(...['rock', 'time', 'crystals'].map(which => { const b = node('button', L(which === 'rock' ? 'rocks' : which)); b.type = 'button'; b.role = 'tab'; b.dataset.tab = which; b.onclick = () => show(which); return b; }));
  dialog.querySelector('[data-geo-close]').onclick = () => dialog.close();
  show(tab);
  // (Else the browser puts its focus ring on the first tab, as if that were chosen.)
  if (!dialog.open) dialog.showModal();
  body.focus({ preventScroll: true }); body.scrollTop = 0;
}
