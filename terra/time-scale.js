// The geological time scale: eons, eras, periods, epochs. Ages in millions of
// years and colours of the International Chronostratigraphic Chart (the same
// boundaries as geology.js). Names: [English, Italian, French, German, Spanish].
// A unit: { id, rank, from, to, color, names, parent }.
const LANGUAGES = ['en', 'it', 'fr', 'de', 'es'];
export const pick = (texts, language) => texts ? texts[Math.max(0, LANGUAGES.indexOf(language))] : null;
const U = (rank, from, to, color, names, parts = []) => ({ rank, from, to, color, names: names.split('|'), parts });
const LOWER = ['Lower', 'inferiore', 'inférieur', 'Unter', 'Inferior'], MIDDLE = ['Middle', 'medio', 'moyen', 'Mittel', 'Medio'], UPPER = ['Upper', 'superiore', 'supérieur', 'Ober', 'Superior'];
// "Upper Triassic | Triassico superiore | Trias supérieur | Obertrias | Triásico Superior".
const part = (which, from, to, color, period) => { const [en, it, fr, de, es] = period.split('|'); return U('epoch', from, to, color, `${which[0]} ${en}|${it} ${which[1]}|${fr} ${which[2]}|${which[3]}${de.toLowerCase()}|${es} ${which[4]}`); };
const CRET = 'Cretaceous|Cretaceo|Crétacé|Kreide|Cretácico', JURA = 'Jurassic|Giurassico|Jurassique|Jura|Jurásico', TRIAS = 'Triassic|Triassico|Trias|Trias|Triásico', DEV = 'Devonian|Devoniano|Dévonien|Devon|Devónico', ORD = 'Ordovician|Ordoviciano|Ordovicien|Ordovizium|Ordovícico';

export const TIME = [
  U('eon', 538.8, 0, '#9ad9dd', 'Phanerozoic|Fanerozoico|Phanérozoïque|Phanerozoikum|Fanerozoico', [
    U('era', 66, 0, '#f2f91d', 'Cenozoic|Cenozoico|Cénozoïque|Känozoikum|Cenozoico', [
      U('period', 2.58, 0, '#f9f97f', 'Quaternary|Quaternario|Quaternaire|Quartär|Cuaternario', [
        U('epoch', .0117, 0, '#fef2e0', 'Holocene|Olocene|Holocène|Holozän|Holoceno'),
        U('epoch', 2.58, .0117, '#fff2ae', 'Pleistocene|Pleistocene|Pléistocène|Pleistozän|Pleistoceno')]),
      U('period', 23.03, 2.58, '#ffe619', 'Neogene|Neogene|Néogène|Neogen|Neógeno', [
        U('epoch', 5.333, 2.58, '#ffff99', 'Pliocene|Pliocene|Pliocène|Pliozän|Plioceno'),
        U('epoch', 23.03, 5.333, '#ffff00', 'Miocene|Miocene|Miocène|Miozän|Mioceno')]),
      U('period', 66, 23.03, '#fd9a52', 'Paleogene|Paleogene|Paléogène|Paläogen|Paleógeno', [
        U('epoch', 33.9, 23.03, '#fdc07a', 'Oligocene|Oligocene|Oligocène|Oligozän|Oligoceno'),
        U('epoch', 56, 33.9, '#fdb46c', 'Eocene|Eocene|Éocène|Eozän|Eoceno'),
        U('epoch', 66, 56, '#fda75f', 'Paleocene|Paleocene|Paléocène|Paläozän|Paleoceno')])]),
    U('era', 251.9, 66, '#67c5ca', 'Mesozoic|Mesozoico|Mésozoïque|Mesozoikum|Mesozoico', [
      U('period', 145, 66, '#7fc64e', CRET, [part(UPPER, 100.5, 66, '#a6d84a', CRET), part(LOWER, 145, 100.5, '#8ccd57', CRET)]),
      U('period', 201.4, 145, '#34b2c9', JURA, [part(UPPER, 161.5, 145, '#b3e3ee', JURA), part(MIDDLE, 174.7, 161.5, '#80cfd8', JURA), part(LOWER, 201.4, 174.7, '#42aed0', JURA)]),
      U('period', 251.9, 201.4, '#812b92', TRIAS, [part(UPPER, 237, 201.4, '#bd8cc3', TRIAS), part(MIDDLE, 247.2, 237, '#b168b1', TRIAS), part(LOWER, 251.9, 247.2, '#983999', TRIAS)])]),
    U('era', 538.8, 251.9, '#99c08d', 'Paleozoic|Paleozoico|Paléozoïque|Paläozoikum|Paleozoico', [
      U('period', 298.9, 251.9, '#f04028', 'Permian|Permiano|Permien|Perm|Pérmico', [
        U('epoch', 259.5, 251.9, '#fba794', 'Lopingian|Lopingiano|Lopingien|Lopingium|Lopingiense'),
        U('epoch', 273, 259.5, '#fb745c', 'Guadalupian|Guadalupiano|Guadalupien|Guadalupium|Guadalupiense'),
        U('epoch', 298.9, 273, '#ef5845', 'Cisuralian|Cisuraliano|Cisuralien|Cisuralium|Cisuraliense')]),
      U('period', 358.9, 298.9, '#67a599', 'Carboniferous|Carbonifero|Carbonifère|Karbon|Carbonífero', [
        U('epoch', 323.2, 298.9, '#99c2b5', 'Pennsylvanian|Pennsylvaniano|Pennsylvanien|Pennsylvanium|Pensilvánico'),
        U('epoch', 358.9, 323.2, '#678f66', 'Mississippian|Mississippiano|Mississippien|Mississippium|Misisípico')]),
      U('period', 419.2, 358.9, '#cb8c37', DEV, [part(UPPER, 382.7, 358.9, '#f1e19d', DEV), part(MIDDLE, 393.3, 382.7, '#f1c868', DEV), part(LOWER, 419.2, 393.3, '#e5ac4d', DEV)]),
      U('period', 443.8, 419.2, '#b3e1b6', 'Silurian|Siluriano|Silurien|Silur|Silúrico', [
        U('epoch', 423, 419.2, '#e6f5e1', 'Pridoli|Pridoli|Pridoli|Pridolium|Pridoli'),
        U('epoch', 427.4, 423, '#bfe6cf', 'Ludlow|Ludlow|Ludlow|Ludlow|Ludlow'),
        U('epoch', 433.4, 427.4, '#b3e1c2', 'Wenlock|Wenlock|Wenlock|Wenlock|Wenlock'),
        U('epoch', 443.8, 433.4, '#99d7b3', 'Llandovery|Llandovery|Llandovery|Llandovery|Llandovery')]),
      U('period', 485.4, 443.8, '#009270', ORD, [part(UPPER, 458.4, 443.8, '#7fca93', ORD), part(MIDDLE, 470, 458.4, '#4db47e', ORD), part(LOWER, 485.4, 470, '#1a9d6f', ORD)]),
      U('period', 538.8, 485.4, '#7fa056', 'Cambrian|Cambriano|Cambrien|Kambrium|Cámbrico', [
        U('epoch', 497, 485.4, '#b3e095', 'Furongian|Furongiano|Furongien|Furongium|Furongiense'),
        U('epoch', 509, 497, '#a6cf86', 'Miaolingian|Miaolingiano|Miaolingien|Miaolingium|Miaolingiense'),
        U('epoch', 521, 509, '#99c078', 'Cambrian Series 2|Cambriano, serie 2|Cambrien, série 2|Kambrium, Serie 2|Cámbrico, serie 2'),
        U('epoch', 538.8, 521, '#8cb06c', 'Terreneuvian|Terreneuviano|Terreneuvien|Terreneuvium|Terreneuviense')])])]),
  U('eon', 2500, 538.8, '#f73563', 'Proterozoic|Proterozoico|Protérozoïque|Proterozoikum|Proterozoico', [
    U('era', 1000, 538.8, '#feb342', 'Neoproterozoic|Neoproterozoico|Néoprotérozoïque|Neoproterozoikum|Neoproterozoico', [
      U('period', 635, 538.8, '#fed96a', 'Ediacaran|Ediacarano|Édiacarien|Ediacarium|Ediacárico'),
      U('period', 720, 635, '#fecc5c', 'Cryogenian|Cryogeniano|Cryogénien|Cryogenium|Criogénico'),
      U('period', 1000, 720, '#febf4e', 'Tonian|Toniano|Tonien|Tonium|Tónico')]),
    U('era', 1600, 1000, '#fdb462', 'Mesoproterozoic|Mesoproterozoico|Mésoprotérozoïque|Mesoproterozoikum|Mesoproterozoico', [
      U('period', 1200, 1000, '#fed99a', 'Stenian|Steniano|Sténien|Stenium|Esténico'),
      U('period', 1400, 1200, '#fdcc8a', 'Ectasian|Ectasiano|Ectasien|Ectasium|Ectásico'),
      U('period', 1600, 1400, '#fdc07a', 'Calymmian|Calymmiano|Calymmien|Calymmium|Calímico')]),
    U('era', 2500, 1600, '#f74370', 'Paleoproterozoic|Paleoproterozoico|Paléoprotérozoïque|Paläoproterozoikum|Paleoproterozoico', [
      U('period', 1800, 1600, '#f875a7', 'Statherian|Statheriano|Stathérien|Statherium|Estatérico'),
      U('period', 2050, 1800, '#f76898', 'Orosirian|Orosiriano|Orosirien|Orosirium|Orosírico'),
      U('period', 2300, 2050, '#f75b89', 'Rhyacian|Rhyaciano|Rhyacien|Rhyacium|Riásico'),
      U('period', 2500, 2300, '#f74f7c', 'Siderian|Sideriano|Sidérien|Siderium|Sidérico')])]),
  U('eon', 4031, 2500, '#f0047f', 'Archean|Archeano|Archéen|Archaikum|Arcaico', [
    U('era', 2800, 2500, '#f99bc1', 'Neoarchean|Neoarcheano|Néoarchéen|Neoarchaikum|Neoarcaico'),
    U('era', 3200, 2800, '#f768a9', 'Mesoarchean|Mesoarcheano|Mésoarchéen|Mesoarchaikum|Mesoarcaico'),
    U('era', 3600, 3200, '#f4449f', 'Paleoarchean|Paleoarcheano|Paléoarchéen|Paläoarchaikum|Paleoarcaico'),
    U('era', 4031, 3600, '#da037f', 'Eoarchean|Eoarcheano|Éoarchéen|Eoarchaikum|Eoarcaico')]),
  U('eon', 4567, 4031, '#ae027e', 'Hadean|Adeano|Hadéen|Hadaikum|Hádico'),
];
export const UNITS = [];
(function walk(units, parent) { for (const u of units) { u.parent = parent; u.id = u.names[0]; UNITS.push(u); walk(u.parts, u); } })(TIME, null);
export const RANKS = { eon: ['Eon', 'Eone', 'Éon', 'Äon', 'Eón'], era: ['Era', 'Era', 'Ère', 'Ära', 'Era'], period: ['Period', 'Periodo', 'Période', 'Periode', 'Periodo'], epoch: ['Epoch', 'Epoca', 'Époque', 'Epoche', 'Época'] };

// Where Wikipedia's article has another title than the name here, or where
// that language has none (null: the English one is linked). Checked 2026-12-29.
export const ARTICLES = {
  en: {"Upper Cretaceous": "Late Cretaceous", "Lower Cretaceous": "Early Cretaceous", "Upper Jurassic": "Late Jurassic", "Lower Jurassic": "Early Jurassic", "Upper Triassic": "Late Triassic", "Lower Triassic": "Early Triassic", "Pennsylvanian": "Pennsylvanian (geology)", "Mississippian": "Mississippian (geology)", "Upper Devonian": "Devonian", "Lower Devonian": "Early Devonian", "Pridoli": "Přídolí Epoch", "Ludlow": "Ludlow Epoch", "Wenlock": "Wenlock Epoch", "Llandovery": "Llandovery Epoch", "Upper Ordovician": "Late Ordovician", "Middle Ordovician": "Ordovician", "Lower Ordovician": "Early Ordovician"},
  it: {"Cretaceous": "Cretacico", "Upper Cretaceous": "Cretacico superiore", "Lower Cretaceous": "Cretacico inferiore", "Upper Devonian": "Devoniano", "Ludlow": "Ludlow (geologia)", "Llandovery": "Llandovery (geologia)", "Middle Ordovician": "Ordoviciano", "Furongian": null, "Miaolingian": null, "Cambrian Series 2": null, "Terreneuvian": null},
  fr: {"Upper Devonian": "Dévonien", "Pridoli": "Pridoli (série)", "Ludlow": "Ludlow (série)", "Wenlock": "Wenlock (série)", "Llandovery": "Llandovery (série)", "Middle Ordovician": "Ordovicien", "Cambrian Series 2": "Série 2"},
  de: {"Quaternary": "Quartär (Geologie)", "Cretaceous": "Kreide (Geologie)", "Jurassic": "Jura (Geologie)", "Triassic": "Trias (Geologie)", "Permian": "Perm (Geologie)", "Devonian": "Devon (Geologie)", "Upper Devonian": "Devon (Geologie)", "Ludlow": "Ludlow (Geologie)", "Wenlock": "Wenlock (Geologie)", "Llandovery": "Llandovery (Geologie)", "Middle Ordovician": "Ordovizium", "Cambrian Series 2": null},
  es: {"Upper Devonian": "Devónico", "Pridoli": "Prídoli", "Ludlow": "Ludlow (geología)", "Wenlock": "Wenlock (geología)", "Llandovery": "Llandovery (geología)", "Middle Ordovician": "Ordovícico", "Cambrian Series 2": "Serie 2 (Cámbrico)", "Cryogenian": "Criogénico (geología)", "Tonian": "Tónico (geología)", "Archean": "Arcaico (geología)"},
};
export function articleLink(unit, language = 'en') {
  const lang = LANGUAGES.includes(language) ? language : 'en', own = ARTICLES[lang][unit.id];
  const [wiki, title] = own === null ? ['en', ARTICLES.en[unit.id] || unit.names[0]] : [lang, own || pick(unit.names, lang)];
  return `https://${wiki}.wikipedia.org/wiki/${encodeURIComponent(title.replace(/ /g, '_'))}`;
}

const overlap = (unit, age) => { const length = age.from - age.to; return length ? (Math.min(unit.from, age.from) - Math.max(unit.to, age.to)) / length : +(age.from <= unit.from && age.from >= unit.to); };
// The units an age touches (more than a sliver of 2 %), and the one to name it
// by: the period holding most of it (80 %), else the era, else the eon.
export const unitsAt = age => age && age.from >= age.to ? UNITS.filter(u => overlap(u, age) > .02) : [];
export function unitOf(age) {
  if (!age || !(age.from >= age.to)) return null;
  for (const rank of ['period', 'era', 'eon']) { const unit = UNITS.find(u => u.rank === rank && overlap(u, age) >= .8); if (unit) return unit; }
  return null;
}

// What happened in each, in short. Drafts, like the texts on rocks.
export const EVENTS = {
  Phanerozoic: ['“Visible life”: the time of animals and plants large enough to leave plenty of fossils. Only the last eighth of the Earth’s history.', '“Vita visibile”: il tempo di animali e piante abbastanza grandi da lasciare molti fossili. Solo l’ultimo ottavo della storia della Terra.', '« Vie visible » : le temps des animaux et des plantes assez grands pour laisser de nombreux fossiles. Seulement le dernier huitième de l’histoire de la Terre.', '„Sichtbares Leben“: die Zeit der Tiere und Pflanzen, die groß genug für viele Fossilien sind. Nur das letzte Achtel der Erdgeschichte.', '«Vida visible»: el tiempo de animales y plantas lo bastante grandes para dejar muchos fósiles. Solo el último octavo de la historia de la Tierra.'],
  Cenozoic: ['The era of mammals and birds. Africa and India pushed against Eurasia, raising the Alps and the Himalaya; at its end came the ice ages.', 'L’era dei mammiferi e degli uccelli. Africa e India spinsero contro l’Eurasia, sollevando le Alpi e l’Himalaya; alla fine arrivarono le glaciazioni.', 'L’ère des mammifères et des oiseaux. L’Afrique et l’Inde ont poussé contre l’Eurasie, soulevant les Alpes et l’Himalaya ; à la fin vinrent les glaciations.', 'Das Zeitalter der Säugetiere und Vögel. Afrika und Indien schoben sich gegen Eurasien und hoben Alpen und Himalaya; am Ende kamen die Eiszeiten.', 'La era de los mamíferos y las aves. África y la India empujaron contra Eurasia y levantaron los Alpes y el Himalaya; al final llegaron las glaciaciones.'],
  Mesozoic: ['The era of the dinosaurs, warm and mostly without polar ice. Pangaea broke up. In warm seas between Europe and Africa grew the limestones and dolomites that are now Alpine walls.', 'L’era dei dinosauri, calda e quasi senza ghiacci polari. La Pangea si divise. Nei mari caldi tra Europa e Africa si formarono i calcari e le dolomie che oggi sono pareti alpine.', 'L’ère des dinosaures, chaude et presque sans glaces polaires. La Pangée se disloqua. Dans les mers chaudes entre l’Europe et l’Afrique se formèrent les calcaires et dolomies qui sont aujourd’hui des parois alpines.', 'Das Zeitalter der Dinosaurier, warm und meist ohne Polareis. Pangäa zerbrach. In warmen Meeren zwischen Europa und Afrika entstanden die Kalke und Dolomite, die heute Alpenwände sind.', 'La era de los dinosaurios, cálida y casi sin hielo polar. Pangea se dividió. En los mares cálidos entre Europa y África se formaron las calizas y dolomías que hoy son paredes alpinas.'],
  Paleozoic: ['Life spread through the seas and then onto land: fishes, plants, insects, amphibians, reptiles. Continents joined into Pangaea, raising mountains whose roots are now gneisses and granites of the Alps.', 'La vita si diffuse nei mari e poi sulla terraferma: pesci, piante, insetti, anfibi, rettili. I continenti si unirono nella Pangea, sollevando montagne le cui radici sono oggi gneiss e graniti delle Alpi.', 'La vie se répandit dans les mers puis sur terre : poissons, plantes, insectes, amphibiens, reptiles. Les continents s’unirent en Pangée, soulevant des montagnes dont les racines sont aujourd’hui des gneiss et granites des Alpes.', 'Das Leben breitete sich in den Meeren und dann an Land aus: Fische, Pflanzen, Insekten, Amphibien, Reptilien. Die Kontinente vereinten sich zu Pangäa; die Wurzeln der damaligen Gebirge sind heute Gneise und Granite der Alpen.', 'La vida se extendió por los mares y luego por tierra: peces, plantas, insectos, anfibios, reptiles. Los continentes se unieron en Pangea y levantaron montañas cuyas raíces son hoy gneises y granitos de los Alpes.'],
  Proterozoic: ['Oxygen built up in the air; the first complex cells and, near the end, the first animals appeared. At times ice covered most of the planet.', 'L’ossigeno si accumulò nell’aria; comparvero le prime cellule complesse e, verso la fine, i primi animali. A volte il ghiaccio coprì gran parte del pianeta.', 'L’oxygène s’accumula dans l’air ; les premières cellules complexes et, vers la fin, les premiers animaux apparurent. Par moments, la glace couvrit la majeure partie de la planète.', 'Sauerstoff sammelte sich in der Luft; die ersten komplexen Zellen und gegen Ende die ersten Tiere erschienen. Zeitweise bedeckte Eis den größten Teil des Planeten.', 'El oxígeno se acumuló en el aire; aparecieron las primeras células complejas y, hacia el final, los primeros animales. A veces el hielo cubrió la mayor parte del planeta.'],
  Archean: ['The first lasting continents and the oldest sure traces of life, all microscopic. The air had almost no oxygen.', 'I primi continenti duraturi e le più antiche tracce certe di vita, tutta microscopica. L’aria era quasi priva di ossigeno.', 'Les premiers continents durables et les plus anciennes traces sûres de vie, toute microscopique. L’air n’avait presque pas d’oxygène.', 'Die ersten dauerhaften Kontinente und die ältesten sicheren Spuren von Leben, alles mikroskopisch. Die Luft enthielt fast keinen Sauerstoff.', 'Los primeros continentes duraderos y las huellas seguras de vida más antiguas, toda microscópica. El aire casi no tenía oxígeno.'],
  Hadean: ['The Earth formed, the Moon after it, and the surface cooled. Almost no rocks of this time are left.', 'Si formò la Terra, poi la Luna, e la superficie si raffreddò. Di questo tempo non restano quasi rocce.', 'La Terre se forma, puis la Lune, et la surface refroidit. Il ne reste presque aucune roche de ce temps.', 'Die Erde entstand, danach der Mond, und die Oberfläche kühlte ab. Aus dieser Zeit gibt es fast keine Gesteine mehr.', 'Se formó la Tierra, después la Luna, y la superficie se enfrió. Casi no quedan rocas de ese tiempo.'],
};
