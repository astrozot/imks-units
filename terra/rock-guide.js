// What a rock is, for people who are not geologists: how it formed, how to
// recognise it, what ground it makes; and what the world was like at its age.
// Keyed by the rock types of geology.js (tests/terra-guide.mjs checks that
// none is missing). Texts: [English, Italian, French, German, Spanish].
// Draft texts, general by nature: to be checked by a geologist.
const LANGUAGES = ['en', 'it', 'fr', 'de', 'es'];
export const ROCK_TEXTS = {
  'Limestone': [
    'Formed mostly in seas, from shells, corals and limy mud. Grey to whitish, scratched by a knife, and it fizzes with a drop of acid. Rain dissolves it into grooves, sinkholes and caves; fossils are common.',
    'Si è formato soprattutto in mare, da conchiglie, coralli e fango calcareo. Da grigio a biancastro, si riga con un coltello e frizza con una goccia di acido. La pioggia lo scioglie in solchi, doline e grotte; i fossili sono frequenti.',
    'Formé surtout en mer, à partir de coquilles, de coraux et de boue calcaire. Gris à blanchâtre, il se raye au couteau et mousse sous une goutte d’acide. La pluie le dissout en rigoles, dolines et grottes ; les fossiles sont fréquents.',
    'Meist im Meer aus Schalen, Korallen und Kalkschlamm entstanden. Grau bis weißlich, mit dem Messer ritzbar, schäumt mit einem Tropfen Säure. Regen löst Rillen, Dolinen und Höhlen heraus; Fossilien sind häufig.',
    'Formada sobre todo en el mar, a partir de conchas, corales y barro calizo. De gris a blanquecina, se raya con una navaja y burbujea con una gota de ácido. La lluvia la disuelve en surcos, dolinas y cuevas; los fósiles son frecuentes.'],
  'Dolomite': [
    'Limestone-like rock in which magnesium entered the original limy sediment. Pale grey to cream, often with a sugary surface, and it barely fizzes with acid. It makes steep walls and towers with scree at the foot, as in the Dolomites.',
    'Roccia simile al calcare, in cui il magnesio è entrato nel sedimento calcareo originario. Da grigio chiaro a crema, spesso con superficie zuccherina, frizza appena con l’acido. Forma pareti e torri ripide con ghiaioni ai piedi, come nelle Dolomiti.',
    'Roche proche du calcaire, dont le sédiment d’origine s’est enrichi en magnésium. Gris clair à crème, souvent d’aspect sucré, elle mousse à peine à l’acide. Elle forme des parois et des tours raides au-dessus d’éboulis, comme dans les Dolomites.',
    'Kalkähnliches Gestein, in dessen ursprüngliches Kalksediment Magnesium eindrang. Hellgrau bis cremefarben, oft mit zuckerkörniger Oberfläche, schäumt mit Säure kaum. Bildet steile Wände und Türme mit Schutthalden am Fuß, wie in den Dolomiten.',
    'Roca parecida a la caliza, en cuyo sedimento original entró magnesio. De gris claro a crema, a menudo con superficie azucarada, apenas burbujea con ácido. Forma paredes y torres escarpadas con canchales al pie, como en los Dolomitas.'],
  'Marl': [
    'A mixture of clay and lime, settled as mud in calm water. Grey, bluish or yellowish and soft: it crumbles into small flakes. It makes gentle or gullied slopes, slippery when wet and prone to slides.',
    'Miscela di argilla e calcare, depositata come fango in acque calme. Grigia, bluastra o giallastra e tenera: si sbriciola in scagliette. Forma pendii dolci o solcati da calanchi, scivolosi se bagnati e soggetti a frane.',
    'Mélange d’argile et de calcaire, déposé en boue dans des eaux calmes. Grise, bleutée ou jaunâtre et tendre, elle se délite en petits éclats. Elle forme des pentes douces ou ravinées, glissantes une fois mouillées et sujettes aux glissements.',
    'Gemisch aus Ton und Kalk, als Schlamm in ruhigem Wasser abgelagert. Grau, bläulich oder gelblich und weich: zerfällt in kleine Blättchen. Bildet sanfte oder zerfurchte Hänge, nass rutschig und anfällig für Rutschungen.',
    'Mezcla de arcilla y cal, depositada como barro en aguas tranquilas. Gris, azulada o amarillenta y blanda: se deshace en escamas. Forma laderas suaves o acarcavadas, resbaladizas si están mojadas y propensas a deslizamientos.'],
  'Sandstone': [
    'Sand from rivers, beaches, deserts or the sea floor, cemented into rock. It feels like sandpaper and the grains can be seen; grey, yellow or red. It often lies in clear layers that make ledges and steps.',
    'Sabbia di fiumi, spiagge, deserti o fondali marini, cementata in roccia. Al tatto sembra carta vetrata e i granelli si vedono; grigia, gialla o rossa. Spesso è in strati netti che formano cenge e gradini.',
    'Sable de rivières, de plages, de déserts ou de fonds marins, cimenté en roche. Au toucher il rappelle le papier de verre et les grains se voient ; gris, jaune ou rouge. Souvent en couches nettes qui forment vires et gradins.',
    'Sand aus Flüssen, Stränden, Wüsten oder vom Meeresgrund, zu Gestein verkittet. Fühlt sich wie Schleifpapier an, die Körner sind sichtbar; grau, gelb oder rot. Oft in klaren Schichten, die Bänder und Stufen bilden.',
    'Arena de ríos, playas, desiertos o fondos marinos, cementada en roca. Al tacto parece papel de lija y se ven los granos; gris, amarilla o roja. Suele estar en capas claras que forman repisas y escalones.'],
  'Conglomerate': [
    'River or beach gravel cemented into rock. Easy to recognise: rounded pebbles set in a finer matrix, like natural concrete. It can make bulging walls and towers from which pebbles come loose.',
    'Ghiaia di fiume o di spiaggia cementata in roccia. Facile da riconoscere: ciottoli arrotondati in una matrice più fine, come un calcestruzzo naturale. Può formare pareti e torri bombate da cui si staccano ciottoli.',
    'Gravier de rivière ou de plage cimenté en roche. Facile à reconnaître : des galets arrondis dans une matrice plus fine, comme un béton naturel. Il peut former des parois et des tours bombées d’où se détachent des galets.',
    'Zu Gestein verkitteter Fluss- oder Strandkies. Leicht zu erkennen: gerundete Kiesel in feinerer Masse, wie natürlicher Beton. Kann bauchige Wände und Türme bilden, aus denen sich Kiesel lösen.',
    'Grava de río o de playa cementada en roca. Fácil de reconocer: cantos redondeados en una matriz más fina, como un hormigón natural. Puede formar paredes y torres abombadas de las que se sueltan cantos.'],
  'Breccia': [
    'Broken rock cemented together again, after a rockfall, along a fault or in an eruption. Like conglomerate, but the pieces have sharp corners: they did not travel far.',
    'Roccia spezzata e poi ricementata, dopo una frana, lungo una faglia o in un’eruzione. Simile al conglomerato, ma i pezzi hanno spigoli vivi: non hanno viaggiato lontano.',
    'Roche brisée puis recimentée, après un éboulement, le long d’une faille ou lors d’une éruption. Proche du conglomérat, mais les morceaux sont anguleux : ils n’ont pas voyagé loin.',
    'Zerbrochenes und wieder verkittetes Gestein, nach einem Felssturz, an einer Störung oder bei einem Ausbruch. Ähnlich wie Konglomerat, aber die Stücke sind kantig: Sie wurden nicht weit transportiert.',
    'Roca rota y vuelta a cementar, tras un desprendimiento, a lo largo de una falla o en una erupción. Parecida al conglomerado, pero los fragmentos tienen aristas vivas: no viajaron lejos.'],
  'Shale and claystone': [
    'Mud pressed into rock at the bottom of seas and lakes. Very fine-grained, dark grey, brown or reddish; it splits or crumbles easily. It makes soft, often damp slopes and hollows between harder rocks.',
    'Fango compresso in roccia sul fondo di mari e laghi. A grana finissima, grigio scuro, marrone o rossastra; si sfalda o si sbriciola facilmente. Forma pendii teneri, spesso umidi, e conche tra rocce più dure.',
    'Boue comprimée en roche au fond des mers et des lacs. À grain très fin, gris foncé, brune ou rougeâtre ; elle se délite ou s’effrite facilement. Elle forme des pentes tendres, souvent humides, et des creux entre des roches plus dures.',
    'Am Grund von Meeren und Seen zu Gestein gepresster Schlamm. Sehr feinkörnig, dunkelgrau, braun oder rötlich; spaltet oder zerbröckelt leicht. Bildet weiche, oft feuchte Hänge und Mulden zwischen härteren Gesteinen.',
    'Barro comprimido en roca en el fondo de mares y lagos. De grano muy fino, gris oscuro, marrón o rojiza; se abre en láminas o se desmenuza con facilidad. Forma laderas blandas, a menudo húmedas, y hondonadas entre rocas más duras.'],
  'Chert and radiolarite': [
    'Made of silica, often from the skeletons of microscopic sea creatures on a deep sea floor. Red, green, grey or black, with sharp edges; a knife does not scratch it. Found as thin hard layers or lumps in limestone.',
    'Fatte di silice, spesso dagli scheletri di microscopici organismi marini su fondali profondi. Rosse, verdi, grigie o nere, con spigoli taglienti; il coltello non le riga. Si trovano in straterelli duri o noduli nel calcare.',
    'Faites de silice, souvent issue des squelettes d’organismes marins microscopiques sur des fonds profonds. Rouges, vertes, grises ou noires, à arêtes coupantes ; le couteau ne les raye pas. En minces couches dures ou en nodules dans le calcaire.',
    'Bestehen aus Kieselsäure, oft aus den Skeletten winziger Meereslebewesen am Tiefseeboden. Rot, grün, grau oder schwarz, scharfkantig; mit dem Messer nicht ritzbar. Als dünne harte Lagen oder Knollen im Kalk.',
    'Hechas de sílice, a menudo de los esqueletos de organismos marinos microscópicos en fondos profundos. Rojas, verdes, grises o negras, de aristas cortantes; la navaja no las raya. Aparecen en capas finas y duras o en nódulos dentro de la caliza.'],
  'Gypsum': [
    'Left behind where sea water evaporated in shallow lagoons. White or grey and so soft that a fingernail scratches it. Water dissolves it quickly, leaving sinkholes and unstable ground.',
    'Rimasto dove l’acqua di mare evaporava in lagune poco profonde. Bianco o grigio e così tenero che si riga con l’unghia. L’acqua lo scioglie in fretta, lasciando doline e terreno instabile.',
    'Déposé là où l’eau de mer s’évaporait dans des lagunes peu profondes. Blanc ou gris, si tendre que l’ongle le raye. L’eau le dissout vite, laissant des dolines et un terrain instable.',
    'Zurückgeblieben, wo Meerwasser in flachen Lagunen verdunstete. Weiß oder grau und so weich, dass ihn der Fingernagel ritzt. Wasser löst ihn rasch, es bleiben Dolinen und instabiler Boden.',
    'Quedó donde el agua del mar se evaporaba en lagunas poco profundas. Blanco o gris y tan blando que se raya con la uña. El agua lo disuelve deprisa y deja dolinas y terreno inestable.'],
  'Flysch': [
    'Sand and mud that slid down the sea floor in underwater avalanches, often while mountains were rising nearby. Look for a regular stack of hard and soft layers, repeated many times. Its slopes are rounded and slide easily.',
    'Sabbia e fango scesi sul fondo del mare in valanghe sottomarine, spesso mentre vicino si alzavano le montagne. Si riconosce dalla pila regolare di strati duri e teneri, ripetuti molte volte. I suoi versanti sono arrotondati e franano facilmente.',
    'Sable et boue descendus sur le fond marin en avalanches sous-marines, souvent pendant que des montagnes s’élevaient tout près. On le reconnaît à l’empilement régulier de couches dures et tendres. Ses versants sont arrondis et glissent facilement.',
    'Sand und Schlamm, die in Unterwasserlawinen den Meeresboden hinabglitten, oft während nahe Gebirge aufstiegen. Erkennbar am regelmäßigen, vielfach wiederholten Wechsel harter und weicher Schichten. Seine Hänge sind rundlich und rutschen leicht.',
    'Arena y barro que bajaron por el fondo del mar en avalanchas submarinas, a menudo mientras cerca se alzaban montañas. Se reconoce por la pila regular de capas duras y blandas, repetidas muchas veces. Sus laderas son redondeadas y se deslizan con facilidad.'],
  'Granite': [
    'Magma that cooled slowly, kilometres below the surface. Speckled, with crystals you can see: glassy grey quartz, white or pink feldspar and dark mica. Hard and rough, it makes slabs, towers and rounded blocks.',
    'Magma raffreddato lentamente, chilometri sotto la superficie. Punteggiato, con cristalli visibili: quarzo grigio vetroso, feldspato bianco o rosa e mica scura. Duro e ruvido, forma placche, guglie e blocchi arrotondati.',
    'Magma refroidi lentement, à des kilomètres sous la surface. Moucheté, à cristaux visibles : quartz gris vitreux, feldspath blanc ou rose et mica sombre. Dur et rugueux, il forme des dalles, des aiguilles et des blocs arrondis.',
    'Magma, das Kilometer unter der Oberfläche langsam abkühlte. Gesprenkelt, mit sichtbaren Kristallen: glasig-grauer Quarz, weißer oder rosa Feldspat und dunkler Glimmer. Hart und rau, bildet Platten, Türme und runde Blöcke.',
    'Magma enfriado lentamente, kilómetros bajo la superficie. Moteado, con cristales visibles: cuarzo gris vítreo, feldespato blanco o rosa y mica oscura. Duro y áspero, forma placas, agujas y bloques redondeados.'],
  'Granodiorite': [
    'A close relative of granite, cooled slowly at depth, with a little more dark mineral. Grey and speckled black and white, with visible crystals. It makes the same hard slabs, walls and large blocks.',
    'Parente stretta del granito, raffreddata lentamente in profondità, con un po’ più di minerali scuri. Grigia, punteggiata di bianco e nero, con cristalli visibili. Forma le stesse placche dure, pareti e grandi blocchi.',
    'Proche parente du granite, refroidie lentement en profondeur, un peu plus riche en minéraux sombres. Grise, mouchetée de noir et de blanc, à cristaux visibles. Elle forme les mêmes dalles dures, parois et gros blocs.',
    'Naher Verwandter des Granits, langsam in der Tiefe abgekühlt, mit etwas mehr dunklen Mineralen. Grau, schwarz-weiß gesprenkelt, mit sichtbaren Kristallen. Bildet ebenso harte Platten, Wände und große Blöcke.',
    'Pariente cercana del granito, enfriada lentamente en profundidad, con algo más de minerales oscuros. Gris, moteada en blanco y negro, con cristales visibles. Forma las mismas placas duras, paredes y grandes bloques.'],
  'Tonalite': [
    'Magma cooled slowly at depth, like granite but without pink feldspar. Bright grey-white with well-shaped black crystals, a “salt and pepper” look. The Adamello massif is largely made of it.',
    'Magma raffreddato lentamente in profondità, come il granito ma senza feldspato rosa. Bianco-grigia con cristalli neri ben formati, un aspetto “sale e pepe”. Ne è fatto in gran parte il massiccio dell’Adamello.',
    'Magma refroidi lentement en profondeur, comme le granite mais sans feldspath rose. Blanc-gris à cristaux noirs bien formés, un aspect « poivre et sel ». Le massif de l’Adamello en est largement constitué.',
    'Langsam in der Tiefe abgekühltes Magma, wie Granit, aber ohne rosa Feldspat. Hell grauweiß mit gut geformten schwarzen Kristallen, „Pfeffer und Salz“. Das Adamello-Massiv besteht großteils daraus.',
    'Magma enfriado lentamente en profundidad, como el granito pero sin feldespato rosa. Blanco grisácea con cristales negros bien formados, aspecto de “sal y pimienta”. El macizo del Adamello está hecho en gran parte de ella.'],
  'Diorite': [
    'Magma cooled slowly at depth, with little or no quartz. Darker than granite: an even mix of white and black crystals. Tough and heavy, it breaks into angular blocks.',
    'Magma raffreddato lentamente in profondità, con poco o niente quarzo. Più scura del granito: una miscela uniforme di cristalli bianchi e neri. Tenace e pesante, si rompe in blocchi spigolosi.',
    'Magma refroidi lentement en profondeur, avec peu ou pas de quartz. Plus sombre que le granite : un mélange régulier de cristaux blancs et noirs. Tenace et lourde, elle se casse en blocs anguleux.',
    'Langsam in der Tiefe abgekühltes Magma mit wenig oder keinem Quarz. Dunkler als Granit: gleichmäßige Mischung weißer und schwarzer Kristalle. Zäh und schwer, bricht in kantige Blöcke.',
    'Magma enfriado lentamente en profundidad, con poco o ningún cuarzo. Más oscura que el granito: una mezcla uniforme de cristales blancos y negros. Tenaz y pesada, se rompe en bloques angulosos.'],
  'Gabbro': [
    'The slowly cooled, deep counterpart of basalt; much of the lower ocean crust is made of it. Dark, greenish or nearly black, with coarse crystals, and heavy in the hand.',
    'L’equivalente profondo, raffreddato lentamente, del basalto; ne è fatta gran parte della crosta oceanica inferiore. Scuro, verdastro o quasi nero, a cristalli grossi, e pesante in mano.',
    'L’équivalent profond, refroidi lentement, du basalte ; une grande partie de la croûte océanique inférieure en est faite. Sombre, verdâtre ou presque noir, à gros cristaux, et lourd en main.',
    'Das langsam in der Tiefe erstarrte Gegenstück zum Basalt; ein großer Teil der unteren Ozeankruste besteht daraus. Dunkel, grünlich oder fast schwarz, grobkörnig und schwer in der Hand.',
    'El equivalente profundo, enfriado lentamente, del basalto; gran parte de la corteza oceánica inferior está hecha de él. Oscuro, verdoso o casi negro, de cristales gruesos y pesado en la mano.'],
  'Syenite': [
    'Magma cooled slowly at depth, like granite but with little or no quartz. Mostly pink, grey or violet feldspar crystals with a few dark ones. A fairly rare rock, prized for buildings.',
    'Magma raffreddato lentamente in profondità, come il granito ma con poco o niente quarzo. Soprattutto cristalli di feldspato rosa, grigi o violetti, con pochi scuri. Roccia piuttosto rara, pregiata in edilizia.',
    'Magma refroidi lentement en profondeur, comme le granite mais avec peu ou pas de quartz. Surtout des cristaux de feldspath roses, gris ou violets, avec quelques-uns sombres. Roche assez rare, appréciée en construction.',
    'Langsam in der Tiefe abgekühltes Magma, wie Granit, aber mit wenig oder keinem Quarz. Vor allem rosa, graue oder violette Feldspatkristalle mit wenigen dunklen. Ein eher seltenes, als Baustein geschätztes Gestein.',
    'Magma enfriado lentamente en profundidad, como el granito pero con poco o ningún cuarzo. Sobre todo cristales de feldespato rosa, grises o violetas, con algunos oscuros. Roca bastante rara, apreciada en construcción.'],
  'Rhyolite (porphyry)': [
    'Lava or hot ash from explosive volcanoes, rich in silica. Reddish, grey or violet, very fine-grained with scattered visible crystals. It splits into slabs and columns; the porphyry of paving stones is often this rock.',
    'Lava o ceneri ardenti di vulcani esplosivi, ricche di silice. Rossastra, grigia o violacea, a grana finissima con cristalli sparsi visibili. Si divide in lastre e colonne; il porfido delle pavimentazioni è spesso questa roccia.',
    'Lave ou cendres brûlantes de volcans explosifs, riches en silice. Rougeâtre, grise ou violacée, à grain très fin avec des cristaux visibles épars. Elle se débite en dalles et colonnes ; le porphyre des pavés est souvent cette roche.',
    'Lava oder glühende Asche explosiver Vulkane, reich an Kieselsäure. Rötlich, grau oder violett, sehr feinkörnig mit verstreuten sichtbaren Kristallen. Spaltet in Platten und Säulen; der Porphyr der Pflastersteine ist oft dieses Gestein.',
    'Lava o cenizas ardientes de volcanes explosivos, ricas en sílice. Rojiza, gris o violácea, de grano muy fino con cristales visibles dispersos. Se divide en losas y columnas; el pórfido de los adoquines suele ser esta roca.'],
  'Andesite': [
    'Lava typical of volcanoes above sinking ocean plates, as in the Andes that gave it its name. Grey, brown or greenish, fine-grained, often dotted with white and black crystals.',
    'Lava tipica dei vulcani sopra le placche oceaniche in subduzione, come nelle Ande da cui prende il nome. Grigia, marrone o verdastra, a grana fine, spesso punteggiata di cristalli bianchi e neri.',
    'Lave typique des volcans situés au-dessus de plaques océaniques qui plongent, comme dans les Andes qui lui ont donné son nom. Grise, brune ou verdâtre, à grain fin, souvent piquetée de cristaux blancs et noirs.',
    'Typische Lava von Vulkanen über abtauchenden Ozeanplatten, wie in den Anden, nach denen sie benannt ist. Grau, braun oder grünlich, feinkörnig, oft mit weißen und schwarzen Kristallen.',
    'Lava típica de los volcanes situados sobre placas oceánicas que se hunden, como en los Andes, que le dan nombre. Gris, marrón o verdosa, de grano fino, a menudo salpicada de cristales blancos y negros.'],
  'Basalt': [
    'Runny lava that cooled quickly at the surface or on the sea floor. Dark grey to black, fine-grained and heavy, sometimes with gas bubbles. Thick flows can split into six-sided columns.',
    'Lava fluida raffreddata in fretta in superficie o sul fondo del mare. Da grigio scuro a nero, a grana fine e pesante, a volte con bolle di gas. Le colate spesse possono dividersi in colonne a sei lati.',
    'Lave fluide refroidie rapidement en surface ou au fond de la mer. Gris foncé à noir, à grain fin et lourd, parfois avec des bulles de gaz. Les coulées épaisses peuvent se fendre en colonnes à six côtés.',
    'Dünnflüssige Lava, die an der Oberfläche oder am Meeresboden schnell abkühlte. Dunkelgrau bis schwarz, feinkörnig und schwer, manchmal mit Gasblasen. Dicke Ströme können in sechseckige Säulen zerfallen.',
    'Lava fluida enfriada deprisa en la superficie o en el fondo del mar. De gris oscuro a negro, de grano fino y pesado, a veces con burbujas de gas. Las coladas gruesas pueden dividirse en columnas de seis lados.'],
  'Tuff': [
    'Volcanic ash and fragments, fallen or swept along by an eruption and hardened into rock. Light and often porous, yellow, grey or reddish, with bits of pumice or lava inside. Soft enough to carve cellars and paths into.',
    'Ceneri e frammenti vulcanici, caduti o trascinati da un’eruzione e induriti in roccia. Leggero e spesso poroso, giallo, grigio o rossastro, con pezzetti di pomice o lava. Abbastanza tenero da scavarci cantine e sentieri.',
    'Cendres et fragments volcaniques, retombés ou emportés par une éruption et durcis en roche. Léger et souvent poreux, jaune, gris ou rougeâtre, avec des morceaux de ponce ou de lave. Assez tendre pour y creuser caves et chemins.',
    'Vulkanasche und Bruchstücke, bei einem Ausbruch gefallen oder mitgerissen und zu Gestein verfestigt. Leicht und oft porös, gelb, grau oder rötlich, mit Bims- oder Lavastückchen. Weich genug, um Keller und Wege hineinzugraben.',
    'Cenizas y fragmentos volcánicos, caídos o arrastrados por una erupción y endurecidos en roca. Ligera y a menudo porosa, amarilla, gris o rojiza, con trocitos de pómez o lava. Lo bastante blanda para excavar bodegas y senderos.'],
  'Gneiss': [
    'Older rock, such as granite or sandstone, transformed by great heat and pressure deep under mountains. Look for light and dark bands, sometimes with eye-shaped crystals. Hard; it makes solid slabs and big blocks.',
    'Roccia più antica, come granito o arenaria, trasformata da forte calore e pressione sotto le montagne. Si riconosce dalle bande chiare e scure, a volte con cristalli a forma di occhio. Duro, forma placche solide e grandi blocchi.',
    'Roche plus ancienne, comme un granite ou un grès, transformée par une forte chaleur et pression sous les montagnes. On le reconnaît à ses bandes claires et sombres, parfois avec des cristaux en forme d’œil. Dur, il forme des dalles solides et de gros blocs.',
    'Älteres Gestein, etwa Granit oder Sandstein, unter Gebirgen durch große Hitze und Druck umgewandelt. Erkennbar an hellen und dunklen Bändern, manchmal mit augenförmigen Kristallen. Hart, bildet feste Platten und große Blöcke.',
    'Roca más antigua, como granito o arenisca, transformada por gran calor y presión bajo las montañas. Se reconoce por sus bandas claras y oscuras, a veces con cristales en forma de ojo. Duro, forma placas sólidas y grandes bloques.'],
  'Mica schist': [
    'Clay-rich rock transformed by heat and pressure deep under mountains. It glitters with mica flakes and splits into wavy sheets; small dark red garnets are not rare. It weathers into rusty, crumbly slopes.',
    'Roccia argillosa trasformata da calore e pressione sotto le montagne. Luccica di scaglie di mica e si divide in fogli ondulati; non sono rari piccoli granati rosso scuro. Si altera in pendii rugginosi e friabili.',
    'Roche argileuse transformée par la chaleur et la pression sous les montagnes. Il scintille de paillettes de mica et se débite en feuillets ondulés ; de petits grenats rouge sombre ne sont pas rares. Il s’altère en pentes rouillées et friables.',
    'Tonreiches Gestein, unter Gebirgen durch Hitze und Druck umgewandelt. Es glitzert von Glimmerschuppen und spaltet in wellige Lagen; kleine dunkelrote Granate sind nicht selten. Verwittert zu rostigen, bröckeligen Hängen.',
    'Roca arcillosa transformada por el calor y la presión bajo las montañas. Brilla por las escamas de mica y se abre en láminas onduladas; no son raros pequeños granates rojo oscuro. Se altera en laderas herrumbrosas y desmenuzables.'],
  'Calcschist': [
    'Limy mud from an ancient ocean floor, transformed while mountains formed. Grey-brown, layered and shiny with mica, and it fizzes with acid. It crumbles easily into good soil: often green, flowery slopes that also slide.',
    'Fango calcareo di un antico fondo oceanico, trasformato mentre si formavano le montagne. Grigio-bruno, a strati, lucente di mica, frizza con l’acido. Si sbriciola facilmente in buon suolo: spesso pendii verdi e fioriti, ma anche franosi.',
    'Boue calcaire d’un ancien fond océanique, transformée pendant la formation des montagnes. Gris-brun, feuilleté, brillant de mica, il mousse à l’acide. Il s’effrite facilement en bon sol : souvent des pentes vertes et fleuries, mais instables.',
    'Kalkiger Schlamm eines alten Ozeanbodens, bei der Gebirgsbildung umgewandelt. Graubraun, schiefrig, glimmerglänzend, schäumt mit Säure. Zerfällt leicht zu gutem Boden: oft grüne, blumenreiche, aber rutschige Hänge.',
    'Barro calizo de un antiguo fondo oceánico, transformado mientras se formaban las montañas. Gris pardo, en láminas, brillante de mica, burbujea con ácido. Se deshace con facilidad en buen suelo: a menudo laderas verdes y floridas, pero inestables.'],
  'Phyllite': [
    'Clay rock transformed by moderate heat and pressure, between slate and mica schist. Silvery grey or greenish with a silky sheen, often finely wrinkled. It breaks into thin, slippery sheets.',
    'Roccia argillosa trasformata da calore e pressione moderati, tra ardesia e micascisto. Grigio argento o verdastra, con lucentezza setosa e spesso finemente pieghettata. Si rompe in fogli sottili e scivolosi.',
    'Roche argileuse transformée par une chaleur et une pression modérées, entre l’ardoise et le micaschiste. Gris argenté ou verdâtre, à l’éclat soyeux, souvent finement plissée. Elle se casse en feuillets minces et glissants.',
    'Durch mäßige Hitze und Druck umgewandeltes Tongestein, zwischen Tonschiefer und Glimmerschiefer. Silbergrau oder grünlich mit Seidenglanz, oft fein gefältelt. Bricht in dünne, rutschige Blätter.',
    'Roca arcillosa transformada por calor y presión moderados, entre la pizarra y el micaesquisto. Gris plateada o verdosa, con brillo sedoso y a menudo finamente plegada. Se rompe en láminas finas y resbaladizas.'],
  'Schist': [
    'Rock transformed by heat and pressure, its minerals lined up in parallel sheets. It splits along them and often shines. Slopes facing along the layers are smooth; across them they are stepped and loose.',
    'Roccia trasformata da calore e pressione, con i minerali allineati in fogli paralleli. Si divide lungo di essi e spesso luccica. I versanti lungo gli strati sono lisci; quelli di traverso sono gradinati e friabili.',
    'Roche transformée par la chaleur et la pression, aux minéraux alignés en feuillets parallèles. Il se fend le long de ceux-ci et brille souvent. Les pentes dans le sens des feuillets sont lisses ; en travers, elles sont en gradins et instables.',
    'Durch Hitze und Druck umgewandeltes Gestein, dessen Minerale in parallelen Lagen liegen. Es spaltet entlang dieser Lagen und glänzt oft. Hänge längs der Schieferung sind glatt, quer dazu stufig und brüchig.',
    'Roca transformada por el calor y la presión, con los minerales alineados en láminas paralelas. Se abre a lo largo de ellas y a menudo brilla. Las laderas que siguen las láminas son lisas; las transversales, escalonadas y sueltas.'],
  'Greenstone': [
    'Basalt and similar rocks of the ocean floor, transformed during mountain building. Dull to bright green from minerals such as chlorite and epidote. Harder than the schists around it, it often stands out as knobs and crests.',
    'Basalti e rocce simili del fondo oceanico, trasformati durante la formazione delle montagne. Verde, da spento a vivo, per minerali come clorite ed epidoto. Più dura degli scisti intorno, spesso sporge in dossi e creste.',
    'Basaltes et roches semblables du fond océanique, transformés lors de la formation des montagnes. Vert terne à vif, à cause de minéraux comme la chlorite et l’épidote. Plus dure que les schistes voisins, elle ressort souvent en bosses et en crêtes.',
    'Basalt und ähnliche Gesteine des Ozeanbodens, bei der Gebirgsbildung umgewandelt. Matt- bis leuchtend grün durch Minerale wie Chlorit und Epidot. Härter als die Schiefer ringsum, ragt es oft als Kuppen und Grate heraus.',
    'Basaltos y rocas similares del fondo oceánico, transformados al formarse las montañas. Verde, de apagado a vivo, por minerales como la clorita y la epidota. Más dura que los esquistos de alrededor, suele sobresalir en lomas y crestas.'],
  'Amphibolite': [
    'Basalt-like rock transformed at high temperature. Dark green to black, heavy and tough, with small needle-like crystals that glint in the sun. It often makes dark bands in lighter gneiss.',
    'Roccia simile al basalto trasformata ad alta temperatura. Da verde scuro a nera, pesante e tenace, con piccoli cristalli aghiformi che brillano al sole. Spesso forma fasce scure nello gneiss più chiaro.',
    'Roche proche du basalte transformée à haute température. Vert foncé à noire, lourde et tenace, à petits cristaux en aiguilles qui brillent au soleil. Elle forme souvent des bandes sombres dans le gneiss plus clair.',
    'Basaltähnliches, bei hoher Temperatur umgewandeltes Gestein. Dunkelgrün bis schwarz, schwer und zäh, mit kleinen nadeligen Kristallen, die in der Sonne glitzern. Bildet oft dunkle Bänder in hellerem Gneis.',
    'Roca parecida al basalto transformada a alta temperatura. De verde oscuro a negra, pesada y tenaz, con pequeños cristales en forma de aguja que brillan al sol. Suele formar bandas oscuras en el gneis más claro.'],
  'Serpentinite': [
    'A piece of the Earth’s mantle, altered by water and brought up as mountains formed. Dark green to black, smooth and waxy, with rusty weathered surfaces. Few plants like its soil, so the ground is often bare. It can contain asbestos: do not break it.',
    'Un pezzo del mantello terrestre, alterato dall’acqua e portato in alto con la formazione delle montagne. Da verde scuro a nera, liscia e cerosa, con superfici alterate color ruggine. Poche piante amano il suo suolo, perciò il terreno è spesso spoglio. Può contenere amianto: non romperla.',
    'Un morceau du manteau terrestre, altéré par l’eau et remonté lors de la formation des montagnes. Vert foncé à noire, lisse et cireuse, à surfaces altérées couleur rouille. Peu de plantes aiment son sol, souvent nu. Elle peut contenir de l’amiante : ne pas la casser.',
    'Ein Stück Erdmantel, durch Wasser verändert und bei der Gebirgsbildung heraufgebracht. Dunkelgrün bis schwarz, glatt und wachsartig, rostig verwittert. Wenige Pflanzen mögen diesen Boden, daher ist er oft kahl. Kann Asbest enthalten: nicht zerbrechen.',
    'Un trozo del manto terrestre, alterado por el agua y elevado al formarse las montañas. De verde oscuro a negra, lisa y cerosa, con superficies alteradas de color óxido. A pocas plantas les gusta su suelo, a menudo desnudo. Puede contener amianto: no la rompas.'],
  'Marble': [
    'Limestone or dolomite recrystallised by heat and pressure. White, grey or veined, with sparkling, sugar-like crystals; a knife scratches it. Water rounds and dissolves it as it does limestone.',
    'Calcare o dolomia ricristallizzati da calore e pressione. Bianco, grigio o venato, con cristalli scintillanti simili a zucchero; si riga con il coltello. L’acqua lo arrotonda e lo scioglie come il calcare.',
    'Calcaire ou dolomie recristallisés par la chaleur et la pression. Blanc, gris ou veiné, à cristaux scintillants comme du sucre ; il se raye au couteau. L’eau l’arrondit et le dissout comme le calcaire.',
    'Durch Hitze und Druck umkristallisierter Kalk oder Dolomit. Weiß, grau oder geädert, mit funkelnden, zuckerartigen Kristallen; mit dem Messer ritzbar. Wasser rundet und löst ihn wie Kalk.',
    'Caliza o dolomía recristalizada por el calor y la presión. Blanco, gris o veteado, con cristales brillantes como azúcar; se raya con una navaja. El agua lo redondea y lo disuelve como a la caliza.'],
  'Quartzite': [
    'Quartz sandstone fused by heat and pressure. White, grey, pink or greenish, very hard: it scratches steel and breaks with sharp edges. It makes steep bright ledges and blocky scree with poor, acid soil.',
    'Arenaria di quarzo saldata da calore e pressione. Bianca, grigia, rosa o verdastra, durissima: riga l’acciaio e si rompe con spigoli taglienti. Forma balze chiare e ripide e ghiaioni a blocchi, con suolo povero e acido.',
    'Grès quartzeux soudé par la chaleur et la pression. Blanc, gris, rose ou verdâtre, très dur : il raye l’acier et se casse en arêtes vives. Il forme des ressauts clairs et raides et des éboulis de blocs, au sol pauvre et acide.',
    'Durch Hitze und Druck verschweißter Quarzsandstein. Weiß, grau, rosa oder grünlich, sehr hart: ritzt Stahl und bricht scharfkantig. Bildet helle steile Stufen und blockigen Schutt mit kargem, saurem Boden.',
    'Arenisca de cuarzo soldada por el calor y la presión. Blanca, gris, rosa o verdosa, durísima: raya el acero y se rompe con aristas cortantes. Forma resaltes claros y escarpados y canchales de bloques, con suelo pobre y ácido.'],
  'Granulite': [
    'Rock transformed at very high temperature, deep in the Earth’s crust. Even-grained and compact, light or dark, often with red garnets. Where it is at the surface, you are walking on what was once deep crust.',
    'Roccia trasformata ad altissima temperatura, in profondità nella crosta terrestre. A grana uniforme e compatta, chiara o scura, spesso con granati rossi. Dove affiora si cammina su quella che un tempo era crosta profonda.',
    'Roche transformée à très haute température, dans la croûte terrestre profonde. À grain régulier et compacte, claire ou sombre, souvent à grenats rouges. Là où elle affleure, on marche sur une ancienne croûte profonde.',
    'Bei sehr hoher Temperatur tief in der Erdkruste umgewandeltes Gestein. Gleichkörnig und kompakt, hell oder dunkel, oft mit roten Granaten. Wo es an der Oberfläche liegt, geht man auf einstiger tiefer Kruste.',
    'Roca transformada a muy alta temperatura, en lo profundo de la corteza terrestre. De grano uniforme y compacta, clara u oscura, a menudo con granates rojos. Donde aflora, se camina sobre lo que fue corteza profunda.'],
  'Eclogite': [
    'Ocean-floor or similar rock pushed tens of kilometres down and brought back up. Striking and rare: red garnets in a bright green ground. Very heavy and tough.',
    'Roccia di fondo oceanico o simile, spinta a decine di chilometri di profondità e poi risalita. Vistosa e rara: granati rossi su fondo verde vivo. Molto pesante e tenace.',
    'Roche de fond océanique ou semblable, enfoncée à des dizaines de kilomètres puis remontée. Spectaculaire et rare : des grenats rouges sur un fond vert vif. Très lourde et tenace.',
    'Gestein vom Ozeanboden oder ähnliches, Dutzende Kilometer hinabgedrückt und wieder heraufgebracht. Auffällig und selten: rote Granate in leuchtend grüner Masse. Sehr schwer und zäh.',
    'Roca de fondo oceánico o similar, empujada a decenas de kilómetros de profundidad y devuelta arriba. Llamativa y rara: granates rojos sobre fondo verde vivo. Muy pesada y tenaz.'],
  'Migmatite': [
    'Rock heated until it began to melt, then frozen again: half gneiss, half granite. Look for light and dark bands swirled like marble cake.',
    'Roccia scaldata fino a iniziare a fondere, poi solidificata di nuovo: metà gneiss, metà granito. Si riconosce dalle bande chiare e scure attorcigliate come in una torta marmorizzata.',
    'Roche chauffée jusqu’à commencer à fondre, puis figée de nouveau : mi-gneiss, mi-granite. On la reconnaît à ses bandes claires et sombres tourbillonnantes, comme un gâteau marbré.',
    'Gestein, das bis zum beginnenden Schmelzen erhitzt wurde und wieder erstarrte: halb Gneis, halb Granit. Erkennbar an hellen und dunklen Bändern, verwirbelt wie Marmorkuchen.',
    'Roca calentada hasta empezar a fundirse y solidificada de nuevo: mitad gneis, mitad granito. Se reconoce por sus bandas claras y oscuras arremolinadas, como un bizcocho marmolado.'],
  'Slate': [
    'Mud rock squeezed as mountains formed. Dark grey, sometimes greenish or violet, it splits into flat, thin, even sheets, used for roofs. Its scree slides and clinks underfoot.',
    'Roccia fangosa schiacciata durante la formazione delle montagne. Grigio scuro, a volte verdastra o violetta, si divide in lastre piane, sottili e regolari, usate per i tetti. I suoi ghiaioni scivolano e tintinnano sotto i piedi.',
    'Roche argileuse comprimée lors de la formation des montagnes. Gris foncé, parfois verdâtre ou violette, elle se fend en feuilles plates, minces et régulières, utilisées pour les toits. Ses éboulis glissent et tintent sous les pieds.',
    'Bei der Gebirgsbildung gepresstes Tongestein. Dunkelgrau, manchmal grünlich oder violett, spaltet in ebene, dünne, gleichmäßige Platten für Dächer. Sein Schutt rutscht und klirrt unter den Füßen.',
    'Roca arcillosa comprimida al formarse las montañas. Gris oscura, a veces verdosa o violeta, se abre en láminas planas, finas y regulares, usadas en tejados. Sus canchales resbalan y tintinean bajo los pies.'],
  'Moraine (glacial deposit)': [
    'Debris carried and dropped by a glacier. Stones of every size and kind, mixed with fine earth and not sorted in layers. Often a long ridge that marks where the ice once stood; its sides can be steep and loose.',
    'Detriti trasportati e lasciati da un ghiacciaio. Sassi di ogni dimensione e tipo, mescolati a terra fine e non ordinati in strati. Spesso è un lungo argine che segna dove arrivava il ghiaccio; i fianchi possono essere ripidi e instabili.',
    'Débris transportés et abandonnés par un glacier. Des pierres de toutes tailles et natures, mêlées de terre fine et non triées en couches. Souvent une longue crête qui marque l’ancienne limite de la glace ; ses flancs peuvent être raides et instables.',
    'Vom Gletscher mitgeführter und abgelagerter Schutt. Steine jeder Größe und Art, mit feiner Erde vermischt und nicht geschichtet. Oft ein langer Wall, der den einstigen Eisrand zeigt; die Flanken können steil und locker sein.',
    'Derrubios transportados y dejados por un glaciar. Piedras de todos los tamaños y tipos, mezcladas con tierra fina y sin ordenar en capas. A menudo es una larga cresta que marca hasta dónde llegaba el hielo; sus flancos pueden ser empinados y sueltos.'],
  'Scree': [
    'Stones fallen from the walls above, mostly split off by frost, and still being added to. Angular pieces, the largest usually at the bottom. Loose underfoot: watch for falling stones.',
    'Sassi caduti dalle pareti sovrastanti, staccati soprattutto dal gelo, e che si accumulano tuttora. Pezzi spigolosi, i più grandi di solito in basso. Instabile sotto i piedi: attenzione alla caduta di sassi.',
    'Pierres tombées des parois au-dessus, détachées surtout par le gel, et qui s’accumulent encore. Des morceaux anguleux, les plus gros en général en bas. Instable sous les pieds : attention aux chutes de pierres.',
    'Von den Wänden darüber gefallene Steine, meist vom Frost abgesprengt; es kommen weiter neue hinzu. Kantige Stücke, die größten meist unten. Locker unter den Füßen: auf Steinschlag achten.',
    'Piedras caídas de las paredes de arriba, desprendidas sobre todo por el hielo, y que siguen acumulándose. Fragmentos angulosos, los mayores normalmente abajo. Inestable bajo los pies: cuidado con la caída de piedras.'],
  'Landslide deposit': [
    'Ground that slid or fell from the slope above, all at once or slowly over centuries. Look for hummocky terrain, jumbled blocks, tilted trees and wet hollows. Some landslides still move.',
    'Terreno scivolato o crollato dal versante sovrastante, tutto insieme o lentamente nei secoli. Si riconosce da gobbe, blocchi alla rinfusa, alberi inclinati e conche umide. Alcune frane si muovono ancora.',
    'Terrain qui a glissé ou s’est écroulé du versant au-dessus, d’un coup ou lentement au fil des siècles. On le reconnaît à ses bosses, ses blocs en désordre, ses arbres penchés et ses creux humides. Certains glissements bougent encore.',
    'Vom Hang darüber abgerutschter oder gestürzter Boden, auf einmal oder langsam über Jahrhunderte. Erkennbar an buckligem Gelände, wirren Blöcken, schiefen Bäumen und feuchten Mulden. Manche Rutschungen bewegen sich noch.',
    'Terreno deslizado o caído de la ladera de arriba, de golpe o lentamente durante siglos. Se reconoce por las jorobas, los bloques revueltos, los árboles inclinados y las hondonadas húmedas. Algunos deslizamientos aún se mueven.'],
  'River deposits': [
    'Gravel, sand and silt brought by rivers and streams, mostly since the last ice age. Rounded stones, often sorted in layers. Flat and fertile valley floors, or fans where a side stream comes out.',
    'Ghiaia, sabbia e limo portati da fiumi e torrenti, perlopiù dopo l’ultima glaciazione. Sassi arrotondati, spesso ordinati in strati. Fondivalle piatti e fertili, o conoidi dove sbocca un torrente laterale.',
    'Graviers, sables et limons apportés par les rivières et torrents, surtout depuis la dernière glaciation. Des pierres arrondies, souvent triées en couches. Fonds de vallée plats et fertiles, ou cônes au débouché d’un torrent latéral.',
    'Kies, Sand und Schluff, von Flüssen und Bächen gebracht, meist seit der letzten Eiszeit. Gerundete Steine, oft in Schichten sortiert. Flache, fruchtbare Talböden oder Schwemmkegel an der Mündung eines Seitenbachs.',
    'Grava, arena y limo traídos por ríos y torrentes, sobre todo desde la última glaciación. Piedras redondeadas, a menudo ordenadas en capas. Fondos de valle llanos y fértiles, o conos donde sale un torrente lateral.'],
  'Lake deposits': [
    'Fine mud and sand settled on the bottom of a lake that has shrunk or vanished. Thin, even layers, sometimes one pair for each year. The ground is flat, and often wet.',
    'Fango e sabbia fini depositati sul fondo di un lago ridotto o scomparso. Strati sottili e regolari, a volte una coppia per ogni anno. Il terreno è piatto e spesso umido.',
    'Boue et sable fins déposés au fond d’un lac réduit ou disparu. Des couches minces et régulières, parfois une paire par an. Le terrain est plat, et souvent humide.',
    'Feiner Schlamm und Sand vom Grund eines geschrumpften oder verschwundenen Sees. Dünne, gleichmäßige Schichten, manchmal ein Paar pro Jahr. Das Gelände ist flach und oft nass.',
    'Barro y arena finos depositados en el fondo de un lago reducido o desaparecido. Capas finas y regulares, a veces un par por cada año. El terreno es llano y a menudo húmedo.'],
  'Glacier': [
    'Snow pressed into ice over many years, flowing slowly downhill. The map may be older than today’s ice edge: many glaciers have shrunk a lot. Crevasses can be hidden by snow; crossing needs experience and equipment.',
    'Neve compressa in ghiaccio nel corso di molti anni, che scorre lentamente verso valle. La carta può essere più vecchia del limite attuale: molti ghiacciai si sono ritirati molto. La neve può nascondere i crepacci; per attraversare servono esperienza e attrezzatura.',
    'Neige comprimée en glace au fil des années, qui s’écoule lentement vers le bas. La carte peut être plus ancienne que la limite actuelle : beaucoup de glaciers ont fortement reculé. La neige peut cacher des crevasses ; la traversée demande expérience et équipement.',
    'Über viele Jahre zu Eis gepresster Schnee, der langsam talwärts fließt. Die Karte kann älter sein als der heutige Eisrand: Viele Gletscher sind stark geschrumpft. Schnee kann Spalten verdecken; eine Überquerung erfordert Erfahrung und Ausrüstung.',
    'Nieve comprimida en hielo durante muchos años, que fluye lentamente cuesta abajo. El mapa puede ser más antiguo que el borde actual: muchos glaciares han retrocedido mucho. La nieve puede ocultar grietas; cruzar exige experiencia y equipo.'],
  'Peat': [
    'Dead plants, mostly mosses, that piled up in wet ground without rotting completely. Dark brown, light and spongy. It grows very slowly, stores much carbon and is easily damaged: keep to the path.',
    'Piante morte, soprattutto muschi, accumulate in terreno umido senza decomporsi del tutto. Marrone scuro, leggera e spugnosa. Cresce molto lentamente, conserva molto carbonio e si danneggia facilmente: restare sul sentiero.',
    'Plantes mortes, surtout des mousses, accumulées en terrain humide sans se décomposer entièrement. Brun foncé, légère et spongieuse. Elle croît très lentement, stocke beaucoup de carbone et s’abîme facilement : rester sur le sentier.',
    'Abgestorbene Pflanzen, vor allem Moose, die sich in nassem Boden ansammelten, ohne ganz zu verrotten. Dunkelbraun, leicht und schwammig. Wächst sehr langsam, speichert viel Kohlenstoff und ist empfindlich: auf dem Weg bleiben.',
    'Plantas muertas, sobre todo musgos, acumuladas en suelo húmedo sin descomponerse del todo. Marrón oscura, ligera y esponjosa. Crece muy despacio, almacena mucho carbono y se daña con facilidad: no salgas del sendero.'],
  'Travertine': [
    'Lime left by springs and streams, often around moss and leaves. Cream to brown, full of holes, sometimes with plant prints. Where water still flows it goes on growing, as terraces and curtains.',
    'Calcare depositato da sorgenti e ruscelli, spesso intorno a muschi e foglie. Da crema a marrone, pieno di buchi, a volte con impronte di piante. Dove l’acqua scorre ancora continua a crescere, in terrazze e cortine.',
    'Calcaire déposé par des sources et des ruisseaux, souvent autour de mousses et de feuilles. Crème à brun, plein de trous, parfois avec des empreintes de plantes. Là où l’eau coule encore, il continue de croître en terrasses et en rideaux.',
    'Kalk, den Quellen und Bäche abgesetzt haben, oft um Moos und Blätter herum. Cremefarben bis braun, löchrig, manchmal mit Pflanzenabdrücken. Wo noch Wasser fließt, wächst er weiter, als Terrassen und Vorhänge.',
    'Cal depositada por manantiales y arroyos, a menudo alrededor de musgos y hojas. De crema a marrón, lleno de agujeros, a veces con huellas de plantas. Donde el agua aún fluye sigue creciendo, en terrazas y cortinas.'],
  'Loose sediments': [
    'Clay, sand, gravel or stones not yet turned into rock, left by water, ice, wind or gravity. Geologically young. Soil and plants usually cover them; stream banks show what they are made of.',
    'Argilla, sabbia, ghiaia o sassi non ancora diventati roccia, lasciati da acqua, ghiaccio, vento o gravità. Geologicamente giovani. Di solito sono coperti da suolo e piante; le sponde dei torrenti mostrano di che cosa sono fatti.',
    'Argile, sable, gravier ou pierres pas encore devenus roche, laissés par l’eau, la glace, le vent ou la gravité. Géologiquement jeunes. Sol et plantes les couvrent d’ordinaire ; les berges des ruisseaux montrent leur composition.',
    'Ton, Sand, Kies oder Steine, noch nicht zu Gestein verfestigt, von Wasser, Eis, Wind oder Schwerkraft abgelagert. Geologisch jung. Meist von Boden und Pflanzen bedeckt; Bachufer zeigen, woraus sie bestehen.',
    'Arcilla, arena, grava o piedras que aún no son roca, dejadas por el agua, el hielo, el viento o la gravedad. Geológicamente jóvenes. Suelen estar cubiertas por suelo y plantas; las orillas de los arroyos muestran de qué están hechas.'],
  'Carbonate rock': [
    'Limestone, dolomite or a mixture, formed mostly in warm, shallow seas from shells, corals and limy mud. Pale and often layered. Water sinks into its cracks, so the surface is dry, with sinkholes and caves.',
    'Calcare, dolomia o una miscela, formati soprattutto in mari caldi e poco profondi da conchiglie, coralli e fango calcareo. Chiara e spesso a strati. L’acqua scende nelle fessure, perciò la superficie è asciutta, con doline e grotte.',
    'Calcaire, dolomie ou mélange des deux, formés surtout dans des mers chaudes et peu profondes à partir de coquilles, de coraux et de boue calcaire. Claire et souvent en couches. L’eau s’enfonce dans ses fissures : la surface est sèche, avec dolines et grottes.',
    'Kalk, Dolomit oder ein Gemisch, meist in warmen, flachen Meeren aus Schalen, Korallen und Kalkschlamm entstanden. Hell und oft geschichtet. Wasser versickert in Klüften, daher ist die Oberfläche trocken, mit Dolinen und Höhlen.',
    'Caliza, dolomía o una mezcla, formadas sobre todo en mares cálidos y poco profundos a partir de conchas, corales y barro calizo. Clara y a menudo en capas. El agua se cuela por las grietas, así que la superficie es seca, con dolinas y cuevas.'],
  'Volcanic rock': [
    'Lava or ash from a volcano, often one that vanished long ago. Usually fine-grained because it cooled fast, sometimes with small bubbles or scattered crystals.',
    'Lava o cenere di un vulcano, spesso scomparso da molto tempo. Di solito a grana fine perché raffreddata in fretta, a volte con bollicine o cristalli sparsi.',
    'Lave ou cendre d’un volcan, souvent disparu depuis longtemps. En général à grain fin, car refroidie vite, parfois avec de petites bulles ou des cristaux épars.',
    'Lava oder Asche eines Vulkans, der oft längst verschwunden ist. Meist feinkörnig, weil rasch abgekühlt, manchmal mit kleinen Blasen oder verstreuten Kristallen.',
    'Lava o ceniza de un volcán, a menudo desaparecido hace mucho. Suele ser de grano fino porque se enfrió deprisa, a veces con burbujitas o cristales dispersos.'],
  'Metamorphic rock': [
    'Older rock changed by heat and pressure inside the Earth, usually while mountains formed, without melting. Its minerals are often lined up in bands or shiny sheets.',
    'Roccia più antica trasformata da calore e pressione all’interno della Terra, di solito durante la formazione delle montagne, senza fondere. I minerali sono spesso allineati in bande o fogli lucenti.',
    'Roche plus ancienne transformée par la chaleur et la pression à l’intérieur de la Terre, en général lors de la formation de montagnes, sans fondre. Ses minéraux sont souvent alignés en bandes ou en feuillets brillants.',
    'Älteres Gestein, im Erdinneren durch Hitze und Druck verändert, meist bei der Gebirgsbildung, ohne zu schmelzen. Die Minerale liegen oft in Bändern oder glänzenden Lagen.',
    'Roca más antigua transformada por el calor y la presión en el interior de la Tierra, normalmente al formarse montañas, sin fundirse. Sus minerales suelen estar alineados en bandas o láminas brillantes.'],
  'Sedimentary rock': [
    'Mud, sand, gravel or shells that settled in layers, in water or on land, and slowly turned into rock. Look for the layers, and sometimes for fossils between them.',
    'Fango, sabbia, ghiaia o conchiglie depositati a strati, in acqua o sulla terraferma, e diventati lentamente roccia. Si riconosce dagli strati, tra i quali a volte ci sono fossili.',
    'Boue, sable, gravier ou coquilles déposés en couches, dans l’eau ou sur terre, et lentement devenus roche. On la reconnaît à ses couches, avec parfois des fossiles entre elles.',
    'Schlamm, Sand, Kies oder Schalen, die sich im Wasser oder an Land schichtweise ablagerten und langsam zu Gestein wurden. Erkennbar an den Schichten, manchmal mit Fossilien dazwischen.',
    'Barro, arena, grava o conchas depositados en capas, en el agua o en tierra, que poco a poco se hicieron roca. Se reconoce por las capas, a veces con fósiles entre ellas.'],
};
// General types show the picture of a common example.
const PICTURE_OF = { 'Carbonate rock': 'Limestone', 'Volcanic rock': 'Basalt', 'Metamorphic rock': 'Gneiss', 'Sedimentary rock': 'Sandstone' };

// The world at an age (Ma: from, to).
export const AGE_TEXTS = [
  [2.58, 0, ['The time of the ice ages and of humans.', 'Il tempo delle glaciazioni e degli esseri umani.', 'Le temps des glaciations et des humains.', 'Die Zeit der Eiszeiten und des Menschen.', 'El tiempo de las glaciaciones y de los seres humanos.']],
  [23.03, 2.58, ['Grasslands spread, and the first human ancestors appeared near the end.', 'Si diffondevano le praterie e verso la fine comparvero i primi antenati dell’uomo.', 'Les prairies s’étendaient, et les premiers ancêtres de l’homme apparurent vers la fin.', 'Grasländer breiteten sich aus, gegen Ende erschienen die ersten Vorfahren des Menschen.', 'Se extendían las praderas y hacia el final aparecieron los primeros antepasados humanos.']],
  [66, 23.03, ['The dinosaurs were gone, except for birds, and mammals took over.', 'I dinosauri erano scomparsi, tranne gli uccelli, e i mammiferi presero il loro posto.', 'Les dinosaures avaient disparu, sauf les oiseaux, et les mammifères prirent la relève.', 'Die Dinosaurier waren bis auf die Vögel verschwunden, die Säugetiere breiteten sich aus.', 'Los dinosaurios habían desaparecido, salvo las aves, y los mamíferos tomaron el relevo.']],
  [145, 66, ['The last age of the great dinosaurs; flowering plants spread.', 'L’ultima epoca dei grandi dinosauri; si diffondevano le piante con fiori.', 'La dernière époque des grands dinosaures ; les plantes à fleurs se répandaient.', 'Das letzte Zeitalter der großen Dinosaurier; Blütenpflanzen breiteten sich aus.', 'La última época de los grandes dinosaurios; se extendían las plantas con flores.']],
  [201.4, 145, ['Dinosaurs ruled the land, ammonites filled the seas and the Atlantic began to open.', 'I dinosauri dominavano la terraferma, le ammoniti riempivano i mari e l’Atlantico iniziava ad aprirsi.', 'Les dinosaures régnaient sur terre, les ammonites peuplaient les mers et l’Atlantique commençait à s’ouvrir.', 'Dinosaurier beherrschten das Land, Ammoniten füllten die Meere, der Atlantik begann sich zu öffnen.', 'Los dinosaurios dominaban la tierra, los ammonites llenaban los mares y el Atlántico empezaba a abrirse.']],
  [251.9, 201.4, ['The time of the first dinosaurs, when all continents were joined in one, Pangaea.', 'Il tempo dei primi dinosauri, quando tutti i continenti erano uniti in uno solo, la Pangea.', 'Le temps des premiers dinosaures, quand tous les continents n’en formaient qu’un, la Pangée.', 'Die Zeit der ersten Dinosaurier, als alle Kontinente zu einem vereint waren, Pangäa.', 'El tiempo de los primeros dinosaurios, cuando todos los continentes estaban unidos en uno, Pangea.']],
  [298.9, 251.9, ['Before the dinosaurs; it ended with the greatest extinction known.', 'Prima dei dinosauri; finì con la più grande estinzione conosciuta.', 'Avant les dinosaures ; cette période s’acheva par la plus grande extinction connue.', 'Vor den Dinosauriern; endete mit dem größten bekannten Massenaussterben.', 'Antes de los dinosaurios; acabó con la mayor extinción conocida.']],
  [358.9, 298.9, ['The time of vast swamp forests, which became coal, and of giant insects.', 'Il tempo di vaste foreste paludose, divenute carbone, e di insetti giganti.', 'Le temps de vastes forêts marécageuses, devenues charbon, et d’insectes géants.', 'Die Zeit riesiger Sumpfwälder, aus denen Kohle wurde, und riesiger Insekten.', 'El tiempo de los grandes bosques pantanosos, hoy carbón, y de los insectos gigantes.']],
  [419.2, 358.9, ['The age of fishes: the first forests grew and the first animals with legs appeared.', 'L’età dei pesci: crescevano le prime foreste e comparvero i primi animali con le zampe.', 'L’âge des poissons : les premières forêts poussaient et les premiers vertébrés à pattes apparurent.', 'Das Zeitalter der Fische: Die ersten Wälder wuchsen, die ersten Wirbeltiere mit Beinen erschienen.', 'La edad de los peces: crecían los primeros bosques y aparecieron los primeros vertebrados con patas.']],
  [538.8, 419.2, ['Life was almost all in the sea, among trilobites and the first fishes.', 'La vita era quasi tutta in mare, tra trilobiti e primi pesci.', 'La vie était presque toute dans la mer, parmi les trilobites et les premiers poissons.', 'Das Leben war fast nur im Meer, mit Trilobiten und den ersten Fischen.', 'La vida estaba casi toda en el mar, entre trilobites y los primeros peces.']],
  [4567, 538.8, ['Very old: for most of this time life was only microscopic.', 'Antichissima: per gran parte di questo tempo la vita era solo microscopica.', 'Très ancien : pendant la plus grande partie de ce temps, la vie n’était que microscopique.', 'Sehr alt: Die meiste Zeit gab es nur mikroskopisches Leben.', 'Muy antigua: durante la mayor parte de este tiempo la vida era solo microscópica.']],
];
const pick = (texts, language) => texts ? texts[Math.max(0, LANGUAGES.indexOf(language))] : null;
export const rockText = (rock, language = 'en') => pick(ROCK_TEXTS[rock], language);
// Only when most (80 %) of the age range lies in one period; none for
// "Mesozoic" and the like.
export function ageText(age, language = 'en') {
  if (!age || !(age.from >= age.to)) return null;
  const length = age.from - age.to;
  const row = AGE_TEXTS.find(([from, to]) => length ? Math.min(from, age.from) - Math.max(to, age.to) >= .8 * length : age.from <= from && age.from >= to);
  return row ? pick(row[2], language) : null;
}
export const pictureName = rock => PICTURE_OF[rock] || rock;

// The Wikipedia article of a formation, in its map's language: only when the
// title is the formation's name and the article is about rocks ("Corniola" is
// also a gem and a fruit, so names of one word are not looked up). null if none.
const WIKI_LANGUAGE = { it: 'it', ch: 'de', macrostrat: 'en' };
const same = text => String(text).normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/\bfm\.?(?=\s|$)/g, 'formation').replace(/\s*\(.*?\)\s*$/, '').replace(/[-–'’\s]+/g, ' ').trim();
export async function formationArticle({ name, sourceId }, fetchImpl = (...args) => fetch(...args)) {
  const wiki = WIKI_LANGUAGE[sourceId], wanted = same(name);
  if (!wiki || !wanted.includes(' ') || wanted.length > 60) return null;
  const url = new URL(`https://${wiki}.wikipedia.org/w/api.php`);
  for (const [k, v] of Object.entries({ action: 'query', generator: 'search', gsrsearch: `intitle:"${wanted.replace(/"/g, '')}"`, gsrlimit: 5, prop: 'extracts', exintro: 1, explaintext: 1, exlimit: 5, format: 'json', origin: '*' })) url.searchParams.set(k, v);
  const response = await fetchImpl(url, { signal: AbortSignal.timeout(8000) });
  if (!response.ok) return null;
  const page = Object.values((await response.json()).query?.pages || {}).find(p => same(p.title) === wanted && /geolog|rocci|sediment|stratigra|gestein|\brocks?\b|calcar|dolomi/i.test(p.extract || ''));
  return page ? `https://${wiki}.wikipedia.org/wiki/${encodeURIComponent(page.title.replace(/ /g, '_'))}` : null;
}
