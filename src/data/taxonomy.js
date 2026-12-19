// L’arbre des goûts : du plus large au plus fin. Une ligne = un goût, l’indentation fait la hiérarchie.
// « | 6-12 » : tranche d’âge où ce goût est le plus fréquent. Elle sert à estimer l’âge, jamais à interdire,
// sauf à partir de 18 ans (alcools) : ces goûts ne sont pas proposés à une personne peut-être mineure.
// L’identifiant vient du libellé ; « #id » le fixe. Ne renomme pas un libellé sans fixer son ancien identifiant.
import { norm } from '../lib/util.js';

const TREE = `
Jeux vidéo #video-games | 7-45
  Jeux de plateforme #platformers | 5-30
    Plateforme 3D colorée #colorful-3d-platformers | 5-25
    Plateforme exigeante #precision-platformers | 13-40
    Jeux coopératifs sur canapé #couch-coop-games | 6-40
  Jeux d’aventure et monde ouvert #adventure-open-world | 10-45
    Exploration et survie #exploration-survival | 10-40
    Aventures narratives #narrative-adventures | 14-50
    Jeux d’horreur #horror-games | 16-40
  Jeux de rôle (RPG) #rpg-games | 12-45
    RPG japonais #jrpg | 12-40
    RPG occidentaux #western-rpg | 15-50
    Jeux en ligne massifs #mmorpg | 13-45
  Jeux de construction et bac à sable #sandbox-games | 6-17
    Minecraft #minecraft | 6-16
    Roblox #roblox | 7-14
    Gestion de ville ou de ferme #city-farm-sim | 8-55
  Jeux de tir #shooter-games | 13-40
    Battle royale #battle-royale | 11-25
    Tir tactique en équipe #tactical-team-shooters | 15-35
  Stratégie et simulation #strategy-sim-games | 13-60
    Stratégie au tour par tour #turn-based-strategy | 14-60
    Stratégie en temps réel #real-time-strategy | 14-50
    Simulation de vol ou de train #flight-train-sim | 16-75
  Course et sport virtuels #racing-sports-games | 7-45
    Course arcade #arcade-racing | 5-40
    Simulation automobile #sim-racing | 14-55
    Football virtuel #virtual-football | 8-35
  Rétrogaming #retrogaming | 25-55
    Consoles anciennes #retro-consoles | 25-55
    Bornes et flippers #arcade-pinball | 25-60
  Matériel de joueur #gaming-gear | 12-45
    Périphériques PC #pc-peripherals | 13-40
    Réalité virtuelle #virtual-reality | 13-45
Jeux et jouets #games-toys | 2-99
  Jeux de société #board-games | 5-80
    Jeux d’ambiance #party-games | 10-65
    Jeux de stratégie experts #expert-strategy-games | 14-60
    Jeux coopératifs #coop-board-games | 7-60
    Jeux de lettres #word-games | 12-90
    Jeux d’enquête #detective-games | 10-65
    Échecs #chess | 7-90
  Jeux de cartes #card-games | 6-90
    Cartes à collectionner #trading-cards | 6-35
    Belote, tarot, bridge #classic-card-games | 25-95
  Construction en briques #brick-building | 4-50
    Briques techniques et mécaniques #technic-bricks | 9-50
    Grandes maquettes en briques #display-brick-sets | 14-60
    Premières briques #first-bricks | 2-5
  Puzzles #puzzles | 4-95
    Grands puzzles #jigsaw-puzzles | 14-95
    Casse-têtes #brain-teasers | 8-80
  Jouets d’imitation #pretend-play | 2-8
    Poupées et maisons de poupées #dolls-dollhouses | 3-9
    Dînette et marchande #play-kitchen-shop | 2-7
    Déguisements #costumes-dress-up | 3-9
  Figurines et petits mondes #figurines-playsets | 3-11
    Dinosaures #dinosaurs | 3-10
    Animaux miniatures #miniature-animals | 3-9
    Chevaliers, pirates et dragons #knights-pirates-dragons | 4-10
  Véhicules et circuits #vehicles-tracks | 2-12
    Petites voitures #toy-cars | 2-8
    Trains électriques #model-trains | 5-75
    Voitures télécommandées #rc-cars | 6-50
  Jeu de rôle sur table #tabletop-rpg | 12-55
  Magie et tours #magic-tricks | 7-16
Lecture #reading | 3-99
  Bandes dessinées #comics | 6-80
    BD franco-belge #european-comics | 7-85
    Romans graphiques #graphic-novels | 16-70
    Comics de super-héros #superhero-comics | 9-45
  Mangas #manga | 9-40
    Shonen #shonen | 9-25
    Seinen #seinen | 16-45
    Shojo et romance #shojo-romance | 11-25
  Romans #fiction-novels | 12-99
    Polars et thrillers #crime-thrillers | 16-95
    Science-fiction #sci-fi-books | 13-80
    Fantasy #fantasy-books | 11-55
    Romance #romance-novels | 14-80
    Grands classiques #classic-literature | 15-99
    Romans historiques #historical-fiction | 25-99
  Albums et premières lectures #picture-early-books | 2-8
    Histoires du soir #bedtime-stories | 2-7
    Livres à toucher et à rabats #touch-flap-books | 1-4
    Premiers romans #first-chapter-books | 7-11
  Essais et documentaires #non-fiction | 16-99
    Histoire #history | 16-99
    Biographies #biographies | 18-99
    Psychologie et développement personnel #psychology-self-help | 18-80
    Philosophie #philosophy | 17-95
  Beaux livres #coffee-table-books | 20-99
  Livres audio #audiobooks | 4-95
  Poésie #poetry | 15-99
Musique #music | 2-99
  Écouter de la musique #listening-music | 10-99
    Rock et metal #rock-metal | 13-70
    Rap et hip-hop #rap-hip-hop | 11-45
    Pop #pop-music | 8-50
    K-pop #k-pop | 10-28
    Jazz et blues #jazz-blues | 22-95
    Classique et opéra #classical-opera | 25-99
    Électro #electronic-music | 15-50
    Chanson française #french-chanson | 25-95
  Jouer d’un instrument #playing-instruments | 6-85
    Guitare et ukulélé #guitar-ukulele | 8-75
    Piano et clavier #piano-keyboard | 6-90
    Batterie et percussions #drums-percussion | 7-55
    Chant et karaoké #singing-karaoke | 5-70
    Instruments à vent #wind-instruments | 8-80
  Vinyles #vinyl-records | 18-75
  Concerts et festivals #concerts-festivals | 15-75
  Matériel audio #audio-gear | 14-75
    Casques et écouteurs #headphones-earbuds | 12-60
    Enceintes et hi-fi #speakers-hifi | 16-80
  Production musicale #music-production | 14-45
Films et séries #screen | 4-99
  Dessins animés #cartoons | 3-11
  Films d’animation #animated-films | 4-45
    Studios japonais #japanese-animation-studios | 8-50
  Anime #anime | 10-40
  Science-fiction à l’écran #sci-fi-screen | 11-70
  Fantastique et magie à l’écran #fantasy-screen | 8-50
  Films d’horreur #horror-films | 16-50
  Séries policières #crime-series | 22-95
  Comédies #comedies | 10-95
  Cinéma d’auteur et de patrimoine #arthouse-cinema | 22-99
  Documentaires #documentaries | 16-99
  Comédies musicales #musicals | 7-80
  Home cinéma #home-cinema | 18-70
Sport #sports | 4-90
  Sports collectifs #team-sports | 6-50
    Football #football-soccer | 5-60
    Basket #basketball | 8-45
    Rugby #rugby | 8-65
    Volley et handball #volleyball-handball | 10-45
    Hockey sur glace #ice-hockey | 6-60
  Course et endurance #running-endurance | 16-70
    Course sur route #road-running | 16-70
    Trail #trail-running | 18-65
    Triathlon #triathlon | 20-60
  Vélo #cycling | 5-80
    Vélo de route #road-cycling | 17-75
    VTT #mountain-biking | 10-60
    Gravel et voyage à vélo #gravel-bikepacking | 20-65
  Fitness et musculation #fitness-strength | 16-70
    Musculation à la maison #home-gym | 16-60
    Yoga et Pilates #yoga-pilates | 18-85
    Cross-training #cross-training | 18-50
  Sports de raquette #racket-sports | 7-80
    Tennis #tennis | 7-80
    Padel #padel | 16-65
    Badminton #badminton | 8-65
    Tennis de table #table-tennis | 7-75
  Sports de glisse #board-snow-sports | 6-60
    Ski et snowboard #ski-snowboard | 5-70
    Skate et trottinette #skate-scooter | 6-25
    Surf et paddle #surf-paddle | 10-60
  Natation #swimming | 4-85
  Escalade #climbing | 6-55
  Arts martiaux et boxe #martial-arts-boxing | 5-55
  Danse #dance | 4-70
  Équitation #horse-riding | 6-60
  Gymnastique #gymnastics | 4-18
  Golf #golf | 25-90
  Pétanque #petanque | 25-95
  Sports mécaniques #motorsports | 14-75
Plein air et animaux #nature | 2-99
  Randonnée #hiking | 12-85
    Randonnée à la journée #day-hiking | 12-90
    Trek et bivouac #trekking-bivouac | 18-60
    Haute montagne #mountaineering | 18-65
  Camping et van #camping-vanlife | 10-75
  Jardinage #gardening | 25-99
    Potager #vegetable-garden | 25-95
    Plantes d’intérieur #houseplants | 18-80
    Fleurs et rosiers #flowers-roses | 35-99
    Bonsaïs #bonsai | 18-80
  Pêche #fishing | 10-90
  Observer les oiseaux #birdwatching | 10-95
  Champignons et cueillette #foraging-mushrooms | 25-95
  Chiens #dogs | 5-95
  Chats #cats | 5-95
  Chevaux et poneys #horses-ponies | 5-40
  Aquariums et terrariums #aquariums-terrariums | 9-65
  Petites bêtes et insectes #bugs-insects | 3-11
  Survie et couteaux #bushcraft | 18-60
Création et bricolage #crafts | 3-99
  Dessin et peinture #drawing-painting | 4-95
    Dessin manga #manga-drawing | 9-25
    Aquarelle #watercolor | 14-95
    Coloriage et gommettes #coloring-stickers | 2-8
    Illustration numérique #digital-illustration | 12-45
    Lettrage et carnet créatif #lettering-journaling | 10-45
  Couture et fils #sewing-yarn | 9-95
    Tricot et crochet #knitting-crochet | 11-95
    Couture #sewing | 12-90
    Broderie et punch needle #embroidery-punch-needle | 14-85
  Céramique et modelage #ceramics-modeling | 8-85
    Pâte à modeler #modeling-clay | 2-8
    Poterie #pottery | 14-85
  Photo #photography | 11-90
    Photo argentique et instantanée #film-photography | 13-60
    Photo numérique #digital-photography | 16-85
  Vidéo et montage #video-editing | 11-45
  Bijoux et perles #jewelry-beading | 6-60
  Bricolage #diy-woodworking | 18-90
    Travail du bois #woodworking | 16-90
    Outillage #tools-hardware | 20-90
    Restauration de meubles #furniture-restoration | 25-85
  Maquettes et modélisme #scale-models | 9-85
    Peinture de figurines #miniature-painting | 12-55
    Avions et bateaux #model-planes-ships | 10-85
  Scrapbooking et papier #scrapbooking-papercraft | 8-80
  Écriture #creative-writing | 12-95
  Bougies et savons maison #diy-candles-soap | 14-70
Cuisine et table #cooking | 5-99
  Pâtisserie #baking-pastry | 7-90
    Gâteaux décorés #cake-decorating | 10-65
    Chocolat et confiseries #chocolate-sweets | 8-90
    Pain et levain #bread-sourdough | 20-85
  Cuisine du monde #world-cuisine | 16-90
    Cuisine japonaise #japanese-cuisine | 14-70
    Cuisine italienne #italian-cuisine | 14-90
    Cuisine indienne et épices #indian-cuisine-spices | 18-85
    Cuisine végétarienne #vegetarian-cooking | 15-80
  Barbecue et plancha #bbq-grilling | 22-85
  Café #coffee | 18-90
    Espresso #espresso | 20-85
    Café filtre et de spécialité #specialty-coffee | 20-65
  Thé et infusions #tea-infusions | 16-99
    Thés japonais et chinois #japanese-chinese-tea | 18-90
  Vin #wine | 18-99
    Vins naturels #natural-wine | 22-65
    Dégustation et œnologie #wine-tasting | 22-95
  Bières artisanales #craft-beer | 18-65
  Whisky et spiritueux #whisky-spirits | 18-95
  Cocktails #cocktails | 18-65
  Fromage et charcuterie #cheese-charcuterie | 18-99
  Ustensiles de cuisine #kitchenware | 20-95
  Petits chefs #kids-cooking | 4-11
  Restaurants #restaurants | 18-95
Mode et bien-être #fashion | 8-95
  Vêtements #clothing | 11-95
    Streetwear #streetwear | 12-35
    Vintage et seconde main #vintage-secondhand | 15-60
    Style classique #classic-style | 22-95
  Baskets et sneakers #sneakers | 11-45
  Bijoux #jewelry | 10-95
    Bijoux fins #fine-jewelry | 14-95
    Bijoux de créateur #designer-jewelry | 20-80
  Montres #watches | 14-90
  Sacs et maroquinerie #bags-leather-goods | 14-90
  Maquillage #makeup | 12-70
    Vernis et nail art #nail-polish-art | 9-45
  Soins de la peau #skincare | 14-85
  Parfums #perfumes | 14-95
  Barbe et rasage #beard-shaving | 18-75
  Cheveux et coiffure #haircare | 7-70
  Spa et massages #spa-massage | 20-90
  Méditation et relaxation #meditation-relaxation | 18-85
Maison et déco #home | 10-99
  Décoration #home-decor | 15-95
    Affiches et illustrations #posters-prints | 14-75
    Vaisselle et arts de la table #tableware | 24-95
    Luminaires #lighting | 18-85
    Style scandinave #scandinavian-style | 20-65
    Brocante et objets anciens #antiques-vintage-decor | 25-95
  Bougies et parfums d’intérieur #candles-home-fragrance | 15-90
  Linge et cocooning #home-textiles-cozy | 14-95
  Décorer sa chambre #room-decor | 8-19
  Rangement et organisation #storage-organization | 20-80
  Maison connectée #smart-home | 18-70
  Bureau et papeterie #desk-stationery | 8-80
    Stylos-plumes et encres #fountain-pens-inks | 15-90
    Papeterie mignonne #cute-stationery | 7-22
Sciences et technologie #science | 4-99
  Expériences scientifiques #science-experiments | 5-14
    Chimie amusante #fun-chemistry | 8-14
    Minéraux et fossiles #minerals-fossils | 5-75
  Espace et astronomie #space-astronomy | 5-90
    Observation du ciel #stargazing | 8-90
    Fusées et exploration spatiale #rockets-space-exploration | 6-70
  Robots et électronique #robotics-electronics | 8-60
    Robots programmables #programmable-robots | 7-15
    Arduino et Raspberry Pi #arduino-raspberry-pi | 13-65
  Programmation #programming | 10-60
  Impression 3D #3d-printing | 12-65
  Drones #drones | 12-60
  Gadgets high-tech #tech-gadgets | 12-70
  Montres connectées #smartwatches | 11-70
  Monter son PC #pc-building | 14-50
  Automobile et moto #cars-motorcycles | 14-85
    Voitures anciennes #classic-cars | 25-90
    Moto #motorcycles | 18-75
  Avions et aviation #aviation | 6-90
  Mathématiques et énigmes #math-puzzles | 8-90
Voyages et sorties #outings | 4-99
  Voyages #travel | 14-95
    Week-ends en ville #city-breaks | 18-90
    Voyages sac au dos #backpacking | 18-45
    Japon #japan | 14-65
    Road trips #road-trips | 18-70
    Cartes et globes #maps-globes | 6-90
  Musées et expositions #museums-exhibitions | 10-99
  Théâtre et spectacles #theater-shows | 8-99
    Humour et stand-up #comedy-standup | 14-75
    Cirque et magie sur scène #circus-stage-magic | 4-80
  Parcs d’attractions #theme-parks | 4-45
  Zoos et aquariums #zoos-aquariums | 2-60
  Escape games #escape-rooms | 10-55
  Sensations fortes #thrill-experiences | 16-60
  Ateliers et cours #workshops-classes | 8-90
Univers favoris #fandoms | 3-70
  Star Wars #star-wars | 6-60
  Harry Potter #harry-potter | 7-45
  Pokémon #pokemon | 5-38
  Marvel et DC #marvel-dc | 5-50
  Le Seigneur des anneaux #lord-of-the-rings | 11-70
  Princesses et reines des neiges #princesses | 3-8
  Licornes et arc-en-ciel #unicorns | 3-9
  Nintendo #nintendo | 5-50
  One Piece et Naruto #one-piece-naruto | 9-35
  Studio Ghibli #studio-ghibli | 7-55
  Astérix et Tintin #asterix-tintin | 7-90
  Kawaii #kawaii | 6-28
  Pat' Patrouille et compagnie #paw-patrol | 2-6
Autres centres d’intérêt #other
`;

export const slug = (s) => norm(String(s).replace(/œ/gi, 'oe')).replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

function parse(src) {
  const roots = [];
  const stack = [];
  for (const line of src.split('\n')) {
    if (!line.trim()) continue;
    const depth = (line.length - line.trimStart().length) / 2;
    const m = /^(.+?)(?:\s+#([a-z0-9-]+))?(?:\s*\|\s*(\d+)-(\d+))?$/.exec(line.trim());
    const node = { id: m[2] || slug(m[1]), label: m[1], age: m[3] ? [Number(m[3]), Number(m[4])] : null, children: [] };
    stack.length = depth;
    const parent = stack[depth - 1] || null;
    node.parent = parent?.id || null;
    node.root = parent ? parent.root : node.id;
    node.depth = depth;
    (parent ? parent.children : roots).push(node);
    stack[depth] = node;
  }
  return roots;
}

/** La liste d’origine, telle qu’écrite ci-dessus : Map(id → goût). */
export const BUILTIN = new Map();
(function index(nodes) {
  for (const n of nodes) {
    if (BUILTIN.has(n.id)) throw new Error(`Goût en double : ${n.id}`);
    BUILTIN.set(n.id, n);
    index(n.children);
  }
})(parse(TREE));

/** L’arbre en service : la liste d’origine et les changements de l’administration (services/topics.js). */
export const ROOTS = [];
export const TOPICS = new Map();
const watchers = [];
/** Exécute fn maintenant, puis à chaque changement de l’arbre : pour ce qui en est déduit. */
export function onTree(fn) {
  watchers.push(fn);
  fn();
}

/** Reconstruit l’arbre. edits : lignes { id, label, parent, moved, hidden, added }. */
export function setTree(edits = []) {
  const changed = new Map(edits.map((e) => [e.id, e]));
  const below = new Map();
  const put = (parent, n) => below.set(parent, [...(below.get(parent) || []), n]);
  const late = []; // déplacés et ajoutés : après ceux d’origine
  for (const n of BUILTIN.values()) {
    const e = changed.get(n.id);
    if (e?.hidden) continue;
    if (e?.moved) late.push([e.parent, n.id, e.label || n.label, n.age]);
    else put(n.parent, [n.id, e?.label || n.label, n.age]);
  }
  for (const e of edits) if (e.added) late.push([e.parent, e.id, e.label, null]);
  for (const [parent, ...n] of late) put(parent, n);
  ROOTS.length = 0;
  TOPICS.clear();
  // On part des racines : un goût dont la catégorie n’existe plus est simplement absent.
  const grow = (parent) =>
    (below.get(parent?.id ?? null) || []).map(([id, label, age]) => {
      // Un goût ajouté n’a pas d’âge à lui : il prend celui de sa catégorie.
      const n = { id, label, age: age || (BUILTIN.has(id) ? null : parent?.age) || null, parent: parent?.id ?? null, root: parent ? parent.root : id, depth: parent ? parent.depth + 1 : 0, children: [] };
      TOPICS.set(id, n);
      n.children = grow(n);
      return n;
    });
  ROOTS.push(...grow(null));
  // « Autres » reste la dernière famille.
  ROOTS.sort((a, b) => (a.id === 'other') - (b.id === 'other'));
  for (const fn of watchers) fn();
}
setTree();

/** Chemin lisible d’un goût, du plus large au plus fin. */
export function pathOf(id) {
  const out = [];
  for (let n = TOPICS.get(id); n; n = TOPICS.get(n.parent)) out.unshift(n.label);
  return out;
}
const ADULT = new Set(['wine', 'craft-beer', 'whisky-spirits', 'cocktails', 'bushcraft']);
export function isAdultTopic(n) {
  if (!n?.age || n.age[0] < 18) return false;
  for (let k = n; k; k = TOPICS.get(k.parent)) if (ADULT.has(k.id)) return true;
  return false;
}

/** Version allégée pour le navigateur. */
const slim = (n) => ({ id: n.id, label: n.label, ...(isAdultTopic(n) ? { adult: true } : {}), children: n.children.map(slim) });
export let PUBLIC_TREE = [];
onTree(() => (PUBLIC_TREE = ROOTS.map(slim)));

/** Anciens identifiants français vers les slugs anglais (migration de base). */
export const LEGACY_TOPIC_IDS = {"jeux-video":"video-games","jeux-de-plateforme":"platformers","plateforme-3d-coloree":"colorful-3d-platformers","plateforme-exigeante":"precision-platformers","jeux-cooperatifs-sur-canape":"couch-coop-games","aventure-jv":"adventure-open-world","exploration-et-survie":"exploration-survival","aventures-narratives":"narrative-adventures","jeux-d-horreur":"horror-games","rpg-jv":"rpg-games","rpg-japonais":"jrpg","rpg-occidentaux":"western-rpg","jeux-en-ligne-massifs":"mmorpg","bac-a-sable":"sandbox-games","gestion-jv":"city-farm-sim","jeux-de-tir":"shooter-games","tir-tactique-en-equipe":"tactical-team-shooters","strategie-jv":"strategy-sim-games","strategie-au-tour-par-tour":"turn-based-strategy","strategie-en-temps-reel":"real-time-strategy","simulation-de-vol-ou-de-train":"flight-train-sim","course-jv":"racing-sports-games","course-arcade":"arcade-racing","simulation-automobile":"sim-racing","football-virtuel":"virtual-football","consoles-anciennes":"retro-consoles","bornes-et-flippers":"arcade-pinball","materiel-de-joueur":"gaming-gear","peripheriques-pc":"pc-peripherals","realite-virtuelle":"virtual-reality","jeux":"games-toys","jeux-de-societe":"board-games","jeux-d-ambiance":"party-games","jeux-de-strategie-experts":"expert-strategy-games","jeux-cooperatifs":"coop-board-games","jeux-de-lettres":"word-games","jeux-d-enquete":"detective-games","echecs":"chess","jeux-de-cartes":"card-games","cartes-a-collectionner":"trading-cards","belote-tarot-bridge":"classic-card-games","construction-en-briques":"brick-building","briques-techniques-et-mecaniques":"technic-bricks","grandes-maquettes-en-briques":"display-brick-sets","premieres-briques":"first-bricks","grands-puzzles":"jigsaw-puzzles","casse-tetes":"brain-teasers","jouets-d-imitation":"pretend-play","poupees-et-maisons-de-poupees":"dolls-dollhouses","dinette-et-marchande":"play-kitchen-shop","deguisements":"costumes-dress-up","figurines-et-petits-mondes":"figurines-playsets","dinosaures":"dinosaurs","animaux-miniatures":"miniature-animals","chevaliers-pirates-et-dragons":"knights-pirates-dragons","vehicules-et-circuits":"vehicles-tracks","petites-voitures":"toy-cars","trains-electriques":"model-trains","voitures-telecommandees":"rc-cars","jeu-de-role-sur-table":"tabletop-rpg","magie-et-tours":"magic-tricks","lecture":"reading","bandes-dessinees":"comics","bd-franco-belge":"european-comics","romans-graphiques":"graphic-novels","comics-de-super-heros":"superhero-comics","mangas":"manga","shojo-et-romance":"shojo-romance","romans":"fiction-novels","polars-et-thrillers":"crime-thrillers","science-fiction":"sci-fi-books","fantasy":"fantasy-books","romance":"romance-novels","grands-classiques":"classic-literature","romans-historiques":"historical-fiction","albums-et-premieres-lectures":"picture-early-books","histoires-du-soir":"bedtime-stories","livres-a-toucher-et-a-rabats":"touch-flap-books","premiers-romans":"first-chapter-books","essais":"non-fiction","histoire":"history","psycho":"psychology-self-help","philosophie":"philosophy","beaux-livres":"coffee-table-books","livres-audio":"audiobooks","poesie":"poetry","musique":"music","ecouter":"listening-music","rock-et-metal":"rock-metal","rap-et-hip-hop":"rap-hip-hop","pop":"pop-music","jazz-et-blues":"jazz-blues","classique-et-opera":"classical-opera","electro":"electronic-music","chanson-francaise":"french-chanson","jouer-d-un-instrument":"playing-instruments","guitare-et-ukulele":"guitar-ukulele","piano-et-clavier":"piano-keyboard","batterie-et-percussions":"drums-percussion","chant-et-karaoke":"singing-karaoke","instruments-a-vent":"wind-instruments","vinyles":"vinyl-records","concerts-et-festivals":"concerts-festivals","materiel-audio":"audio-gear","casques-et-ecouteurs":"headphones-earbuds","enceintes-et-hi-fi":"speakers-hifi","production-musicale":"music-production","ecran":"screen","dessins-animes":"cartoons","films-d-animation":"animated-films","studios-japonais":"japanese-animation-studios","science-fiction-a-l-ecran":"sci-fi-screen","fantastique-ecran":"fantasy-screen","films-d-horreur":"horror-films","series-policieres":"crime-series","cinema-auteur":"arthouse-cinema","documentaires":"documentaries","comedies-musicales":"musicals","sport":"sports","sports-collectifs":"team-sports","football":"football-soccer","basket":"basketball","volley-et-handball":"volleyball-handball","hockey-sur-glace":"ice-hockey","course-et-endurance":"running-endurance","course-sur-route":"road-running","trail":"trail-running","velo":"cycling","velo-de-route":"road-cycling","vtt":"mountain-biking","gravel-et-voyage-a-velo":"gravel-bikepacking","fitness-et-musculation":"fitness-strength","musculation-a-la-maison":"home-gym","yoga-et-pilates":"yoga-pilates","sports-de-raquette":"racket-sports","tennis-de-table":"table-tennis","sports-de-glisse":"board-snow-sports","ski-et-snowboard":"ski-snowboard","skate-et-trottinette":"skate-scooter","surf-et-paddle":"surf-paddle","natation":"swimming","escalade":"climbing","arts-martiaux-et-boxe":"martial-arts-boxing","danse":"dance","equitation":"horse-riding","gymnastique":"gymnastics","sports-mecaniques":"motorsports","randonnee":"hiking","randonnee-a-la-journee":"day-hiking","trek-et-bivouac":"trekking-bivouac","haute-montagne":"mountaineering","camping-et-van":"camping-vanlife","jardinage":"gardening","potager":"vegetable-garden","plantes-d-interieur":"houseplants","fleurs-et-rosiers":"flowers-roses","bonsais":"bonsai","peche":"fishing","observer-les-oiseaux":"birdwatching","champignons-et-cueillette":"foraging-mushrooms","chiens":"dogs","chats":"cats","chevaux-et-poneys":"horses-ponies","aquariums-et-terrariums":"aquariums-terrariums","petites-betes-et-insectes":"bugs-insects","creation":"crafts","dessin-et-peinture":"drawing-painting","dessin-manga":"manga-drawing","aquarelle":"watercolor","coloriage-et-gommettes":"coloring-stickers","illustration-numerique":"digital-illustration","lettrage-et-carnet-creatif":"lettering-journaling","fils":"sewing-yarn","tricot-et-crochet":"knitting-crochet","couture":"sewing","broderie-et-punch-needle":"embroidery-punch-needle","ceramique-et-modelage":"ceramics-modeling","pate-a-modeler":"modeling-clay","poterie":"pottery","photo":"photography","argentique":"film-photography","photo-numerique":"digital-photography","video-et-montage":"video-editing","bijoux-et-perles":"jewelry-beading","bricolage":"diy-woodworking","travail-du-bois":"woodworking","outillage":"tools-hardware","restauration-de-meubles":"furniture-restoration","maquettes-et-modelisme":"scale-models","peinture-de-figurines":"miniature-painting","avions-et-bateaux":"model-planes-ships","scrapbooking-et-papier":"scrapbooking-papercraft","ecriture":"creative-writing","bougies-et-savons-maison":"diy-candles-soap","cuisine":"cooking","patisserie":"baking-pastry","gateaux-decores":"cake-decorating","chocolat-et-confiseries":"chocolate-sweets","pain-et-levain":"bread-sourdough","cuisine-du-monde":"world-cuisine","cuisine-japonaise":"japanese-cuisine","cuisine-italienne":"italian-cuisine","epices":"indian-cuisine-spices","cuisine-vegetarienne":"vegetarian-cooking","barbecue-et-plancha":"bbq-grilling","cafe":"coffee","cafe-specialite":"specialty-coffee","the-et-infusions":"tea-infusions","thes-japonais-et-chinois":"japanese-chinese-tea","vin":"wine","vins-naturels":"natural-wine","degustation-et-oenologie":"wine-tasting","bieres-artisanales":"craft-beer","whisky-et-spiritueux":"whisky-spirits","fromage":"cheese-charcuterie","ustensiles-de-cuisine":"kitchenware","petits-chefs":"kids-cooking","mode":"fashion","vetements":"clothing","vintage-et-seconde-main":"vintage-secondhand","style-classique":"classic-style","bijoux":"jewelry","bijoux-fins":"fine-jewelry","bijoux-de-createur":"designer-jewelry","montres":"watches","sacs-et-maroquinerie":"bags-leather-goods","maquillage":"makeup","vernis-et-nail-art":"nail-polish-art","soins-de-la-peau":"skincare","parfums":"perfumes","barbe-et-rasage":"beard-shaving","cheveux-et-coiffure":"haircare","spa-et-massages":"spa-massage","meditation-et-relaxation":"meditation-relaxation","maison":"home","decoration":"home-decor","affiches-et-illustrations":"posters-prints","vaisselle-et-arts-de-la-table":"tableware","luminaires":"lighting","style-scandinave":"scandinavian-style","brocante-et-objets-anciens":"antiques-vintage-decor","bougies-et-parfums-d-interieur":"candles-home-fragrance","linge-et-cocooning":"home-textiles-cozy","decorer-sa-chambre":"room-decor","rangement-et-organisation":"storage-organization","maison-connectee":"smart-home","bureau-et-papeterie":"desk-stationery","stylos-plumes-et-encres":"fountain-pens-inks","papeterie-mignonne":"cute-stationery","sciences":"science","experiences-scientifiques":"science-experiments","chimie-amusante":"fun-chemistry","mineraux-et-fossiles":"minerals-fossils","espace-et-astronomie":"space-astronomy","observation-du-ciel":"stargazing","fusees-et-exploration-spatiale":"rockets-space-exploration","robots-et-electronique":"robotics-electronics","robots-programmables":"programmable-robots","arduino-et-raspberry-pi":"arduino-raspberry-pi","programmation":"programming","impression-3d":"3d-printing","gadgets-high-tech":"tech-gadgets","montres-connectees":"smartwatches","monter-son-pc":"pc-building","auto-moto":"cars-motorcycles","voitures-anciennes":"classic-cars","moto":"motorcycles","avions-et-aviation":"aviation","maths":"math-puzzles","sorties":"outings","voyages":"travel","week-ends-en-ville":"city-breaks","voyages-sac-au-dos":"backpacking","japon":"japan","cartes-et-globes":"maps-globes","musees-et-expositions":"museums-exhibitions","theatre-et-spectacles":"theater-shows","humour-et-stand-up":"comedy-standup","cirque-et-magie-sur-scene":"circus-stage-magic","parcs-d-attractions":"theme-parks","zoos-et-aquariums":"zoos-aquariums","escape-games":"escape-rooms","sensations-fortes":"thrill-experiences","ateliers-et-cours":"workshops-classes","univers":"fandoms","super-heros":"marvel-dc","le-seigneur-des-anneaux":"lord-of-the-rings","licornes":"unicorns","one-piece":"one-piece-naruto","asterix-et-tintin":"asterix-tintin","pat-patrouille":"paw-patrol","autres":"other"};
