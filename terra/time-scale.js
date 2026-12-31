// The geological time scale: eons, eras, periods, epochs, ages. Dates (millions
// of years) and colours are those of the International Chronostratigraphic
// Chart, version 2026-06, taken from the commission's own data file
// (github.com/i-c-stratigraphy/chart, chart.ttl); geology.js has the same
// dates. (The Ludlow ends where the Pridoli begins, 422.7; the file has 419.62.)
// Left out: the parts of the Mississippian and Pennsylvanian. Names: [English, Italian, French, German, Spanish].
// A unit: { id, rank, from, to, color, names, parent }.
const LANGUAGES = ['en', 'it', 'fr', 'de', 'es'];
export const pick = (texts, language) => texts ? texts[Math.max(0, LANGUAGES.indexOf(language))] : null;
const U = (rank, from, to, color, names, parts = []) => ({ rank, from, to, color, names: names.split('|'), parts });
const A = (from, to, color, names) => U('age', from, to, color, names);
const LOWER = ['Lower', 'inferiore', 'inférieur', 'Unter', 'Inferior'], MIDDLE = ['Middle', 'medio', 'moyen', 'Mittel', 'Medio'], UPPER = ['Upper', 'superiore', 'supérieur', 'Ober', 'Superior'];
// "Upper Triassic | Triassico superiore | Trias supérieur | Obertrias | Triásico Superior".
const part = (which, from, to, color, period, parts) => { const [en, it, fr, de, es] = period.split('|'); return U('epoch', from, to, color, `${which[0]} ${en}|${it} ${which[1]}|${fr} ${which[2]}|${which[3]}${de.toLowerCase()}|${es} ${which[4]}`, parts); };
const CRET = 'Cretaceous|Cretaceo|Crétacé|Kreide|Cretácico', JURA = 'Jurassic|Giurassico|Jurassique|Jura|Jurásico', TRIAS = 'Triassic|Triassico|Trias|Trias|Triásico', DEV = 'Devonian|Devoniano|Dévonien|Devon|Devónico', ORD = 'Ordovician|Ordoviciano|Ordovicien|Ordovizium|Ordovícico';

export const TIME = [
  U('eon', 538.8, 0, '#9ad9dd', 'Phanerozoic|Fanerozoico|Phanérozoïque|Phanerozoikum|Fanerozoico', [
    U('era', 66, 0, '#f2f91d', 'Cenozoic|Cenozoico|Cénozoïque|Känozoikum|Cenozoico', [
      U('period', 2.58, 0, '#f9f97f', 'Quaternary|Quaternario|Quaternaire|Quartär|Cuaternario', [
        U('epoch', .0117, 0, '#feebd2', 'Holocene|Olocene|Holocène|Holozän|Holoceno', [
          A(.0042, 0, '#fdedec', 'Meghalayan|Meghalayano|Meghalayen|Meghalayum|Megalayense'),
          A(.0082, .0042, '#fdece4', 'Northgrippian|Nordgrippiano|Northgrippien|Northgrippium|Norgripiense'),
          A(.0117, .0082, '#feecdb', 'Greenlandian|Groenlandiano|Greenlandien|Grönlandium|Groenlandiense')]),
        U('epoch', 2.58, .0117, '#ffefaf', 'Pleistocene|Pleistocene|Pléistocène|Pleistozän|Pleistoceno', [
          A(.129, .0117, '#fff2d3', 'Upper Pleistocene|Pleistocene superiore|Pléistocène supérieur|Oberpleistozän|Pleistoceno Superior'),
          A(.774, .129, '#fff2c7', 'Chibanian|Chibaniano|Chibanien|Chibanium|Chibaniense'),
          A(1.8, .774, '#fff2ba', 'Calabrian|Calabriano|Calabrien|Calabrium|Calabriense'),
          A(2.58, 1.8, '#ffedb3', 'Gelasian|Gelasiano|Gélasien|Gelasium|Gelasiense')])]),
      U('period', 23.04, 2.58, '#ffe619', 'Neogene|Neogene|Néogène|Neogen|Neógeno', [
        U('epoch', 5.333, 2.58, '#ffff99', 'Pliocene|Pliocene|Pliocène|Pliozän|Plioceno', [
          A(3.6, 2.58, '#ffffbf', 'Piacenzian|Piacenziano|Plaisancien|Piacenzium|Piacenziense'),
          A(5.333, 3.6, '#ffffb3', 'Zanclean|Zancleano|Zancléen|Zancleum|Zancliense')]),
        U('epoch', 23.04, 5.333, '#ffff00', 'Miocene|Miocene|Miocène|Miozän|Mioceno', [
          A(7.246, 5.333, '#ffff73', 'Messinian|Messiniano|Messinien|Messinium|Messiniense'),
          A(11.63, 7.246, '#ffff66', 'Tortonian|Tortoniano|Tortonien|Tortonium|Tortoniense'),
          A(13.82, 11.63, '#ffff59', 'Serravallian|Serravalliano|Serravallien|Serravallium|Serravalliense'),
          A(15.98, 13.82, '#ffff4d', 'Langhian|Langhiano|Langhien|Langhium|Langhiense'),
          A(20.45, 15.98, '#ffff41', 'Burdigalian|Burdigaliano|Burdigalien|Burdigalium|Burdigaliense'),
          A(23.04, 20.45, '#ffff33', 'Aquitanian|Aquitaniano|Aquitanien|Aquitanium|Aquitaniense')])]),
      U('period', 66, 23.04, '#fd9a52', 'Paleogene|Paleogene|Paléogène|Paläogen|Paleógeno', [
        U('epoch', 33.9, 23.04, '#fec07a', 'Oligocene|Oligocene|Oligocène|Oligozän|Oligoceno', [
          A(27.3, 23.04, '#fee6aa', 'Chattian|Cattiano|Chattien|Chattium|Chattiense'),
          A(33.9, 27.3, '#fed99a', 'Rupelian|Rupeliano|Rupélien|Rupelium|Rupeliense')]),
        U('epoch', 56, 33.9, '#fdb46c', 'Eocene|Eocene|Éocène|Eozän|Eoceno', [
          A(37.71, 33.9, '#fdcda1', 'Priabonian|Priaboniano|Priabonien|Priabonium|Priaboniense'),
          A(41.03, 37.71, '#fdc091', 'Bartonian|Bartoniano|Bartonien|Bartonium|Bartoniense'),
          A(48.07, 41.03, '#fdb482', 'Lutetian|Luteziano|Lutétien|Lutetium|Luteciense'),
          A(56, 48.07, '#fca773', 'Ypresian|Ypresiano|Yprésien|Ypresium|Ypresiense')]),
        U('epoch', 66, 56, '#fda75f', 'Paleocene|Paleocene|Paléocène|Paläozän|Paleoceno', [
          A(59.24, 56, '#fdbf6f', 'Thanetian|Thanetiano|Thanétien|Thanetium|Thanetiense'),
          A(61.66, 59.24, '#febf65', 'Selandian|Selandiano|Sélandien|Seelandium|Selandiense'),
          A(66, 61.66, '#fdb462', 'Danian|Daniano|Danien|Danium|Daniense')])])]),
    U('era', 251.902, 66, '#67c5ca', 'Mesozoic|Mesozoico|Mésozoïque|Mesozoikum|Mesozoico', [
      U('period', 143.1, 66, '#7fc64e', CRET, [part(UPPER, 100.5, 66, '#a6d84a', CRET, [
          A(72.2, 66, '#f2fa8c', 'Maastrichtian|Maastrichtiano|Maastrichtien|Maastrichtium|Maastrichtiense'),
          A(83.6, 72.2, '#e6f47f', 'Campanian|Campaniano|Campanien|Campanium|Campaniense'),
          A(85.7, 83.6, '#d9ef74', 'Santonian|Santoniano|Santonien|Santonium|Santoniense'),
          A(89.8, 85.7, '#cce968', 'Coniacian|Coniaciano|Coniacien|Coniacium|Coniaciense'),
          A(93.9, 89.8, '#bfe35d', 'Turonian|Turoniano|Turonien|Turonium|Turoniense'),
          A(100.5, 93.9, '#b3de53', 'Cenomanian|Cenomaniano|Cénomanien|Cenomanium|Cenomaniense')]), part(LOWER, 143.1, 100.5, '#8ccd57', CRET, [
          A(113.2, 100.5, '#ccea97', 'Albian|Albiano|Albien|Albium|Albiense'),
          A(121.4, 113.2, '#bfe48a', 'Aptian|Aptiano|Aptien|Aptium|Aptiense'),
          A(125.77, 121.4, '#b3df7f', 'Barremian|Barremiano|Barrémien|Barremium|Barremiense'),
          A(132.6, 125.77, '#a6d975', 'Hauterivian|Hauteriviano|Hauterivien|Hauterivium|Hauteriviense'),
          A(137.05, 132.6, '#99d36a', 'Valanginian|Valanginiano|Valanginien|Valanginium|Valanginiense'),
          A(143.1, 137.05, '#8ccd60', 'Berriasian|Berriasiano|Berriasien|Berriasium|Berriasiense')])]),
      U('period', 201.4, 143.1, '#34b2c9', JURA, [part(UPPER, 161.5, 143.1, '#b3e3ee', JURA, [
          A(149.2, 143.1, '#d9f1f7', 'Tithonian|Titoniano|Tithonien|Tithonium|Titoniense'),
          A(154.8, 149.2, '#ccecf4', 'Kimmeridgian|Kimmeridgiano|Kimméridgien|Kimmeridgium|Kimmeridgiense'),
          A(161.5, 154.8, '#bfe7f1', 'Oxfordian|Oxfordiano|Oxfordien|Oxfordium|Oxfordiense')]), part(MIDDLE, 174.7, 161.5, '#80cfd8', JURA, [
          A(165.3, 161.5, '#bfe7e5', 'Callovian|Calloviano|Callovien|Callovium|Calloviense'),
          A(168.2, 165.3, '#b3e2e3', 'Bathonian|Bathoniano|Bathonien|Bathonium|Bathoniense'),
          A(170.9, 168.2, '#a6dde0', 'Bajocian|Bajociano|Bajocien|Bajocium|Bajociense'),
          A(174.7, 170.9, '#9ad9dd', 'Aalenian|Aaleniano|Aalénien|Aalenium|Aaleniense')]), part(LOWER, 201.4, 174.7, '#42aed0', JURA, [
          A(184.2, 174.7, '#99cee3', 'Toarcian|Toarciano|Toarcien|Toarcium|Toarciense'),
          A(192.9, 184.2, '#80c5dd', 'Pliensbachian|Pliensbachiano|Pliensbachien|Pliensbachium|Pliensbachiense'),
          A(199.5, 192.9, '#67bcd8', 'Sinemurian|Sinemuriano|Sinémurien|Sinemurium|Sinemuriense'),
          A(201.4, 199.5, '#4eb3d3', 'Hettangian|Hettangiano|Hettangien|Hettangium|Hettangiense')])]),
      U('period', 251.902, 201.4, '#812b92', TRIAS, [part(UPPER, 237, 201.4, '#bd8cc3', TRIAS, [
          A(205.7, 201.4, '#e3b9db', 'Rhaetian|Retico|Rhétien|Rhaetium|Rhaetiense'),
          A(227.3, 205.7, '#d6aad3', 'Norian|Norico|Norien|Norium|Noriense'),
          A(237, 227.3, '#c99bcb', 'Carnian|Carnico|Carnien|Karnium|Carniense')]), part(MIDDLE, 247, 237, '#b168b1', TRIAS, [
          A(241.464, 237, '#c983bf', 'Ladinian|Ladinico|Ladinien|Ladinium|Ladiniense'),
          A(247, 241.464, '#bc75b7', 'Anisian|Anisico|Anisien|Anisium|Anisiense')]), part(LOWER, 251.902, 247, '#983999', TRIAS, [
          A(250.8, 247, '#b051a5', 'Olenekian|Olenekiano|Olénékien|Olenekium|Olenekiense'),
          A(251.902, 250.8, '#a4469f', 'Induan|Induano|Indusien|Indusium|Induense')])])]),
    U('era', 538.8, 251.902, '#99c08d', 'Paleozoic|Paleozoico|Paléozoïque|Paläozoikum|Paleozoico', [
      U('period', 298.9, 251.902, '#f04028', 'Permian|Permiano|Permien|Perm|Pérmico', [
        U('epoch', 259.857, 251.902, '#fba794', 'Lopingian|Lopingiano|Lopingien|Lopingium|Lopingiense', [
          A(254.14, 251.902, '#fcc0b2', 'Changhsingian|Changhsingiano|Changhsingien|Changhsingium|Changhsingiense'),
          A(259.857, 254.14, '#fcb4a2', 'Wuchiapingian|Wuchiapingiano|Wuchiapingien|Wuchiapingium|Wuchiapingiense')]),
        U('epoch', 274.4, 259.857, '#fb745c', 'Guadalupian|Guadalupiano|Guadalupien|Guadalupium|Guadalupiense', [
          A(264.28, 259.857, '#fb9a85', 'Capitanian|Capitaniano|Capitanien|Capitanium|Capitaniense'),
          A(266.9, 264.28, '#fb8d76', 'Wordian|Wordiano|Wordien|Wordium|Wordiense'),
          A(274.4, 266.9, '#fb8069', 'Roadian|Roadiano|Roadien|Roadium|Roadiense')]),
        U('epoch', 298.9, 274.4, '#ef5845', 'Cisuralian|Cisuraliano|Cisuralien|Cisuralium|Cisuraliense', [
          A(283.3, 274.4, '#e38776', 'Kungurian|Kunguriano|Koungourien|Kungurium|Kunguriense'),
          A(290.1, 283.3, '#e37b68', 'Artinskian|Artinskiano|Artinskien|Artinskium|Artinskiense'),
          A(293.52, 290.1, '#e36f5c', 'Sakmarian|Sakmariano|Sakmarien|Sakmarium|Sakmariense'),
          A(298.9, 293.52, '#e36350', 'Asselian|Asseliano|Assélien|Asselium|Asseliense')])]),
      U('period', 358.86, 298.9, '#67a599', 'Carboniferous|Carbonifero|Carbonifère|Karbon|Carbonífero', [
        U('epoch', 323.4, 298.9, '#7ebcc6', 'Pennsylvanian|Pennsylvaniano|Pennsylvanien|Pennsylvanium|Pensilvánico', [
          A(303.7, 298.9, '#ccd4c7', 'Gzhelian|Gzheliano|Gzhélien|Gzhelium|Gzheliense'),
          A(307, 303.7, '#bfd0c5', 'Kasimovian|Kasimoviano|Kasimovien|Kasimovium|Kasimoviense'),
          A(315.2, 307, '#b3cbb9', 'Moscovian|Moscoviano|Moscovien|Moskovium|Moscoviense'),
          A(323.4, 315.2, '#99c2b5', 'Bashkirian|Bashkiriano|Bashkirien|Bashkirium|Bashkiriense')]),
        U('epoch', 358.86, 323.4, '#678f66', 'Mississippian|Mississippiano|Mississippien|Mississippium|Misisípico', [
          A(330.3, 323.4, '#bfc26b', 'Serpukhovian|Serpukhoviano|Serpukhovien|Serpukhovium|Serpukhoviense'),
          A(346.7, 330.3, '#a6b96c', 'Visean|Viseano|Viséen|Viseum|Viseense'),
          A(358.86, 346.7, '#8cb06c', 'Tournaisian|Tournaisiano|Tournaisien|Tournaisium|Tournaisiense')])]),
      U('period', 419.62, 358.86, '#cb8c37', DEV, [part(UPPER, 382.31, 358.86, '#f1e19d', DEV, [
          A(372.15, 358.86, '#f2edb3', 'Famennian|Famenniano|Famennien|Famennium|Fameniense'),
          A(382.31, 372.15, '#f2edad', 'Frasnian|Frasniano|Frasnien|Frasnium|Frasniense')]), part(MIDDLE, 393.47, 382.31, '#f1c868', DEV, [
          A(387.95, 382.31, '#f1e185', 'Givetian|Givetiano|Givétien|Givetium|Givetiense'),
          A(393.47, 387.95, '#f1d576', 'Eifelian|Eifeliano|Eifélien|Eifelium|Eifeliense')]), part(LOWER, 419.62, 393.47, '#e5ac4d', DEV, [
          A(410.62, 393.47, '#e5d075', 'Emsian|Emsiano|Emsien|Emsium|Emsiense'),
          A(413.02, 410.62, '#e5c468', 'Pragian|Pragiano|Pragien|Pragium|Pragiense'),
          A(419.62, 413.02, '#e5b75a', 'Lochkovian|Lochkoviano|Lochkovien|Lochkovium|Lochkoviense')])]),
      U('period', 443.1, 419.62, '#b3e1b6', 'Silurian|Siluriano|Silurien|Silur|Silúrico', [
        U('epoch', 422.7, 419.62, '#e6f5e1', 'Pridoli|Pridoli|Pridoli|Pridolium|Pridoli'),
        U('epoch', 426.7, 422.7, '#bfe6cf', 'Ludlow|Ludlow|Ludlow|Ludlow|Ludlow', [
          A(425, 422.7, '#d9f0df', 'Ludfordian|Ludfordiano|Ludfordien|Ludfordium|Ludfordiense'),
          A(426.7, 425, '#ccecdd', 'Gorstian|Gorstiano|Gorstien|Gorstium|Gorstiense')]),
        U('epoch', 432.9, 426.7, '#b3e1c2', 'Wenlock|Wenlock|Wenlock|Wenlock|Wenlock', [
          A(430.6, 426.7, '#ccebd1', 'Homerian|Homeriano|Homérien|Homerium|Homeriense'),
          A(432.9, 430.6, '#bfe6c3', 'Sheinwoodian|Sheinwoodiano|Sheinwoodien|Sheinwoodium|Sheinwoodiense')]),
        U('epoch', 443.1, 432.9, '#99d7b3', 'Llandovery|Llandovery|Llandovery|Llandovery|Llandovery', [
          A(438.6, 432.9, '#bfe6cf', 'Telychian|Telychiano|Télychien|Telychium|Telychiense'),
          A(440.5, 438.6, '#b3e1c2', 'Aeronian|Aeroniano|Aéronien|Aeronium|Aeroniense'),
          A(443.1, 440.5, '#a6dcb5', 'Rhuddanian|Rhuddaniano|Rhuddanien|Rhuddanium|Rhuddaniense')])]),
      U('period', 486.85, 443.1, '#009270', ORD, [part(UPPER, 458.2, 443.1, '#7fca93', ORD, [
          A(445.2, 443.1, '#a6dbab', 'Hirnantian|Hirnantiano|Hirnantien|Hirnantium|Hirnantiense'),
          A(452.8, 445.2, '#99d69f', 'Katian|Katiano|Katien|Katium|Katiense'),
          A(458.2, 452.8, '#8cd094', 'Sandbian|Sandbiano|Sandbien|Sandbium|Sandbiense')]), part(MIDDLE, 471.3, 458.2, '#4db47e', ORD, [
          A(469.4, 458.2, '#74c69c', 'Darriwilian|Darriwiliano|Darriwilien|Darriwilium|Darriwiliense'),
          A(471.3, 469.4, '#66c092', 'Dapingian|Dapingiano|Dapingien|Dapingium|Dapingiense')]), part(LOWER, 486.85, 471.3, '#1a9d6f', ORD, [
          A(477.1, 471.3, '#41b087', 'Floian|Floiano|Floien|Floium|Floiense'),
          A(486.85, 477.1, '#33a97e', 'Tremadocian|Tremadociano|Trémadocien|Tremadocium|Tremadociense')])]),
      U('period', 538.8, 486.85, '#7fa056', 'Cambrian|Cambriano|Cambrien|Kambrium|Cámbrico', [
        U('epoch', 497, 486.85, '#b3e095', 'Furongian|Furongiano|Furongien|Furongium|Furongiense', [
          A(491, 486.85, '#e6f5c9', 'Stage 10|Piano 10|Étage 10|Stufe 10|Piso 10'),
          A(494.2, 491, '#d9f0bb', 'Jiangshanian|Jiangshaniano|Jiangshanien|Jiangshanium|Jiangshaniense'),
          A(497, 494.2, '#ccebae', 'Paibian|Paibiano|Paibien|Paibium|Paibiense')]),
        U('epoch', 506.5, 497, '#a6cf86', 'Miaolingian|Miaolingiano|Miaolingien|Miaolingium|Miaolingiense', [
          A(500.5, 497, '#ccdfaa', 'Guzhangian|Guzhangiano|Guzhangien|Guzhangium|Guzhangiense'),
          A(504.5, 500.5, '#bfd99d', 'Drumian|Drumiano|Drumien|Drumium|Drumiense'),
          A(506.5, 504.5, '#b3d492', 'Wuliuan|Wuliuano|Wuliuen|Wuliuum|Wuliuense')]),
        U('epoch', 521, 506.5, '#99c078', 'Cambrian Series 2|Cambriano, serie 2|Cambrien, série 2|Kambrium, Serie 2|Cámbrico, serie 2', [
          A(514.5, 506.5, '#b3ca8e', 'Stage 4|Piano 4|Étage 4|Stufe 4|Piso 4'),
          A(521, 514.5, '#a6c583', 'Stage 3|Piano 3|Étage 3|Stufe 3|Piso 3')]),
        U('epoch', 538.8, 521, '#8cb06c', 'Terreneuvian|Terreneuviano|Terreneuvien|Terreneuvium|Terreneuviense', [
          A(529, 521, '#a6ba80', 'Stage 2|Piano 2|Étage 2|Stufe 2|Piso 2'),
          A(538.8, 529, '#99b575', 'Fortunian|Fortuniano|Fortunien|Fortunium|Fortuniense')])])])]),
  U('eon', 2500, 538.8, '#f73563', 'Proterozoic|Proterozoico|Protérozoïque|Proterozoikum|Proterozoico', [
    U('era', 1000, 538.8, '#feb342', 'Neoproterozoic|Neoproterozoico|Néoprotérozoïque|Neoproterozoikum|Neoproterozoico', [
      U('period', 635, 538.8, '#fed96a', 'Ediacaran|Ediacarano|Édiacarien|Ediacarium|Ediacárico'),
      U('period', 720, 635, '#fecc5c', 'Cryogenian|Criogeniano|Cryogénien|Cryogenium|Criogénico'),
      U('period', 1000, 720, '#febf4e', 'Tonian|Toniano|Tonien|Tonium|Tónico')]),
    U('era', 1600, 1000, '#fdb462', 'Mesoproterozoic|Mesoproterozoico|Mésoprotérozoïque|Mesoproterozoikum|Mesoproterozoico', [
      U('period', 1200, 1000, '#fed99a', 'Stenian|Steniano|Sténien|Stenium|Esténico'),
      U('period', 1400, 1200, '#fdcc8a', 'Ectasian|Ectasiano|Ectasien|Ectasium|Ectásico'),
      U('period', 1600, 1400, '#fdc07a', 'Calymmian|Calimmiano|Calymmien|Calymmium|Calímico')]),
    U('era', 2500, 1600, '#f74370', 'Paleoproterozoic|Paleoproterozoico|Paléoprotérozoïque|Paläoproterozoikum|Paleoproterozoico', [
      U('period', 1800, 1600, '#f875a7', 'Statherian|Statheriano|Stathérien|Statherium|Estatérico'),
      U('period', 2050, 1800, '#f76898', 'Orosirian|Orosiriano|Orosirien|Orosirium|Orosírico'),
      U('period', 2300, 2050, '#f75b89', 'Rhyacian|Riaciano|Rhyacien|Rhyacium|Riácico'),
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
export const RANKS = { eon: ['Eon', 'Eone', 'Éon', 'Äon', 'Eón'], era: ['Era', 'Era', 'Ère', 'Ära', 'Era'], period: ['Period', 'Periodo', 'Période', 'Periode', 'Periodo'], epoch: ['Epoch', 'Epoca', 'Époque', 'Epoche', 'Época'], age: ['Age', 'Età', 'Âge', 'Alter', 'Edad'] };

// Where Wikipedia's article has another title than the name here, or where
// that language has none (null: the English one is linked). Checked 2026-12-29.
export const ARTICLES = {
  en: {"Upper Cretaceous": "Late Cretaceous", "Lower Cretaceous": "Early Cretaceous", "Upper Jurassic": "Late Jurassic", "Lower Jurassic": "Early Jurassic", "Upper Triassic": "Late Triassic", "Lower Triassic": "Early Triassic", "Pennsylvanian": "Pennsylvanian (geology)", "Mississippian": "Mississippian (geology)", "Upper Devonian": "Devonian", "Lower Devonian": "Early Devonian", "Pridoli": "Přídolí Epoch", "Ludlow": "Ludlow Epoch", "Wenlock": "Wenlock Epoch", "Llandovery": "Llandovery Epoch", "Upper Ordovician": "Late Ordovician", "Middle Ordovician": "Ordovician", "Lower Ordovician": "Early Ordovician", "Chibanian": "Middle Pleistocene", "Upper Pleistocene": "Late Pleistocene", "Stage 10": "Cambrian Stage 10", "Stage 2": "Cambrian Stage 2", "Stage 3": "Cambrian Stage 3", "Stage 4": "Cambrian Stage 4", "Visean": "Viséan", "Aquitanian": "Aquitanian (stage)", "Moscovian": "Moscovian age", "Calabrian": "Calabrian (stage)", "Oxfordian": "Oxfordian (stage)"},
  it: {"Cretaceous": "Cretacico", "Upper Cretaceous": "Cretacico superiore", "Lower Cretaceous": "Cretacico inferiore", "Upper Devonian": "Devoniano", "Ludlow": "Ludlow (geologia)", "Llandovery": "Llandovery (geologia)", "Middle Ordovician": "Ordoviciano", "Furongian": null, "Miaolingian": null, "Cambrian Series 2": null, "Terreneuvian": null, "Albian": "Albiano (geologia)", "Aquitanian": "Aquitaniano", "Moscovian": "Moscoviano", "Calabrian": "Calabriano", "Stage 10": null, "Jiangshanian": null, "Stage 2": null, "Fortunian": null, "Stage 3": null, "Stage 4": null, "Norian": "Norico (geologia)", "Rhaetian": "Retico (geologia)", "Chattian": "Chattiano", "Drumian": null, "Guzhangian": null, "Wuliuan": null, "Pragian": "Praghiano", "Oxfordian": "Oxfordiano", "Visean": "Viséano"},
  fr: {"Upper Devonian": "Dévonien", "Pridoli": "Pridoli (série)", "Ludlow": "Ludlow (série)", "Wenlock": "Wenlock (série)", "Llandovery": "Llandovery (série)", "Middle Ordovician": "Ordovicien", "Cambrian Series 2": "Série 2", "Aquitanian": "Aquitanien", "Moscovian": "Moscovien", "Calabrian": "Calabrien", "Stage 10": "Étage 10 du Cambrien", "Stage 2": "Étage 2 du Cambrien", "Stage 3": "Étage 3 du Cambrien", "Stage 4": "Étage 4 du Cambrien", "Pragian": "Praguien", "Meghalayan": "Méghalayen", "Oxfordian": "Oxfordien"},
  de: {"Quaternary": "Quartär (Geologie)", "Cretaceous": "Kreide (Geologie)", "Jurassic": "Jura (Geologie)", "Triassic": "Trias (Geologie)", "Permian": "Perm (Geologie)", "Devonian": "Devon (Geologie)", "Upper Devonian": "Devon (Geologie)", "Ludlow": "Ludlow (Geologie)", "Wenlock": "Wenlock (Geologie)", "Llandovery": "Llandovery (Geologie)", "Middle Ordovician": "Ordovizium", "Cambrian Series 2": null, "Aquitanian": "Aquitanium", "Lutetian": "Lutetium (Geologie)", "Moscovian": "Moskovium", "Calabrian": "Calabrium", "Upper Pleistocene": "Tarantium", "Stage 10": null, "Stage 2": null, "Stage 3": null, "Stage 4": null, "Northgrippian": "Nordgrippium", "Induan": "Indusium (Geologie)", "Oxfordian": "Oxfordium", "Visean": "Viséum"},
  es: {"Upper Devonian": "Devónico", "Pridoli": "Prídoli", "Ludlow": "Ludlow (geología)", "Wenlock": "Wenlock (geología)", "Llandovery": "Llandovery (geología)", "Middle Ordovician": "Ordovícico", "Cambrian Series 2": "Serie 2 (Cámbrico)", "Cryogenian": "Criogénico (geología)", "Tonian": "Tónico (geología)", "Archean": "Arcaico (geología)", "Aquitanian": "Aquitaniense", "Moscovian": "Moscoviense", "Calabrian": "Calabriense", "Upper Pleistocene": "Tarantiense", "Stage 10": "Piso 10 (Cámbrico)", "Stage 2": "Piso 2 (Cámbrico)", "Stage 3": "Piso 3 (Cámbrico)", "Stage 4": "Piso 4 (Cámbrico)", "Oxfordian": "Oxfordiense"},
};
export function articleLink(unit, language = 'en') {
  const lang = LANGUAGES.includes(language) ? language : 'en', own = ARTICLES[lang][unit.id];
  const [wiki, title] = own === null ? ['en', ARTICLES.en[unit.id] || unit.names[0]] : [lang, own || pick(unit.names, lang)];
  return `https://${wiki}.wikipedia.org/wiki/${encodeURIComponent(title.replace(/ /g, '_'))}`;
}

const overlap = (unit, age) => { const length = age.from - age.to; return length ? (Math.min(unit.from, age.from) - Math.max(unit.to, age.to)) / length : +(age.from <= unit.from && age.from >= unit.to); };
// The units an age touches: more than a sliver (2 %) of the age, or at least half
// of the unit (short ones, such as the Pridoli, are slivers of a whole era).
export const unitsAt = age => age && age.from >= age.to ? UNITS.filter(u => overlap(u, age) > .02 || overlap(age, u) >= .5) : [];
// The unit to name an age by: the period holding most of it (80 %), else the era, else the eon.
export function unitOf(age) {
  if (!age || !(age.from >= age.to)) return null;
  for (const rank of ['period', 'era', 'eon']) { const unit = UNITS.find(u => u.rank === rank && overlap(u, age) >= .8); if (unit) return unit; }
  return null;
}
// Where the scale opens: the epoch holding most of an age, else the period…
export function closestUnit(age) {
  if (!age || !(age.from >= age.to)) return null;
  return UNITS.find(u => u.rank === 'epoch' && overlap(u, age) >= .8) || unitOf(age);
}
