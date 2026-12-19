// L’arbre des goûts : du plus large au plus fin. Une ligne = un goût, l’indentation fait la hiérarchie.
// « | 6-12 » : tranche d’âge où ce goût est le plus fréquent. Elle sert à estimer l’âge, jamais à interdire,
// sauf à partir de 18 ans (alcools) : ces goûts ne sont pas proposés à une personne peut-être mineure.
// L’identifiant vient du libellé ; « #id » le fixe. Ne renomme pas un libellé sans fixer son ancien identifiant.
import { norm } from '../lib/util.js';

const TREE = `
Jeux vidéo #jeux-video | 7-45
  Jeux de plateforme | 5-30
    Plateforme 3D colorée | 5-25
    Plateforme exigeante | 13-40
    Jeux coopératifs sur canapé | 6-40
  Jeux d’aventure et monde ouvert #aventure-jv | 10-45
    Exploration et survie | 10-40
    Aventures narratives | 14-50
    Jeux d’horreur | 16-40
  Jeux de rôle (RPG) #rpg-jv | 12-45
    RPG japonais | 12-40
    RPG occidentaux | 15-50
    Jeux en ligne massifs | 13-45
  Jeux de construction et bac à sable #bac-a-sable | 6-17
    Minecraft | 6-16
    Roblox | 7-14
    Gestion de ville ou de ferme #gestion-jv | 8-55
  Jeux de tir | 13-40
    Battle royale | 11-25
    Tir tactique en équipe | 15-35
  Stratégie et simulation #strategie-jv | 13-60
    Stratégie au tour par tour | 14-60
    Stratégie en temps réel | 14-50
    Simulation de vol ou de train | 16-75
  Course et sport virtuels #course-jv | 7-45
    Course arcade | 5-40
    Simulation automobile | 14-55
    Football virtuel | 8-35
  Rétrogaming | 25-55
    Consoles anciennes | 25-55
    Bornes et flippers | 25-60
  Matériel de joueur | 12-45
    Périphériques PC | 13-40
    Réalité virtuelle | 13-45
Jeux et jouets #jeux | 2-99
  Jeux de société | 5-80
    Jeux d’ambiance | 10-65
    Jeux de stratégie experts | 14-60
    Jeux coopératifs | 7-60
    Jeux de lettres | 12-90
    Jeux d’enquête | 10-65
    Échecs | 7-90
  Jeux de cartes | 6-90
    Cartes à collectionner | 6-35
    Belote, tarot, bridge | 25-95
  Construction en briques | 4-50
    Briques techniques et mécaniques | 9-50
    Grandes maquettes en briques | 14-60
    Premières briques | 2-5
  Puzzles | 4-95
    Grands puzzles | 14-95
    Casse-têtes | 8-80
  Jouets d’imitation | 2-8
    Poupées et maisons de poupées | 3-9
    Dînette et marchande | 2-7
    Déguisements | 3-9
  Figurines et petits mondes | 3-11
    Dinosaures | 3-10
    Animaux miniatures | 3-9
    Chevaliers, pirates et dragons | 4-10
  Véhicules et circuits | 2-12
    Petites voitures | 2-8
    Trains électriques | 5-75
    Voitures télécommandées | 6-50
  Jeu de rôle sur table | 12-55
  Magie et tours | 7-16
Lecture #lecture | 3-99
  Bandes dessinées | 6-80
    BD franco-belge | 7-85
    Romans graphiques | 16-70
    Comics de super-héros | 9-45
  Mangas | 9-40
    Shonen | 9-25
    Seinen | 16-45
    Shojo et romance | 11-25
  Romans | 12-99
    Polars et thrillers | 16-95
    Science-fiction | 13-80
    Fantasy | 11-55
    Romance | 14-80
    Grands classiques | 15-99
    Romans historiques | 25-99
  Albums et premières lectures | 2-8
    Histoires du soir | 2-7
    Livres à toucher et à rabats | 1-4
    Premiers romans | 7-11
  Essais et documentaires #essais | 16-99
    Histoire | 16-99
    Biographies | 18-99
    Psychologie et développement personnel #psycho | 18-80
    Philosophie | 17-95
  Beaux livres | 20-99
  Livres audio | 4-95
  Poésie | 15-99
Musique #musique | 2-99
  Écouter de la musique #ecouter | 10-99
    Rock et metal | 13-70
    Rap et hip-hop | 11-45
    Pop | 8-50
    K-pop | 10-28
    Jazz et blues | 22-95
    Classique et opéra | 25-99
    Électro | 15-50
    Chanson française | 25-95
  Jouer d’un instrument | 6-85
    Guitare et ukulélé | 8-75
    Piano et clavier | 6-90
    Batterie et percussions | 7-55
    Chant et karaoké | 5-70
    Instruments à vent | 8-80
  Vinyles | 18-75
  Concerts et festivals | 15-75
  Matériel audio | 14-75
    Casques et écouteurs | 12-60
    Enceintes et hi-fi | 16-80
  Production musicale | 14-45
Films et séries #ecran | 4-99
  Dessins animés | 3-11
  Films d’animation | 4-45
    Studios japonais | 8-50
  Anime | 10-40
  Science-fiction à l’écran | 11-70
  Fantastique et magie à l’écran #fantastique-ecran | 8-50
  Films d’horreur | 16-50
  Séries policières | 22-95
  Comédies | 10-95
  Cinéma d’auteur et de patrimoine #cinema-auteur | 22-99
  Documentaires | 16-99
  Comédies musicales | 7-80
  Home cinéma | 18-70
Sport #sport | 4-90
  Sports collectifs | 6-50
    Football | 5-60
    Basket | 8-45
    Rugby | 8-65
    Volley et handball | 10-45
    Hockey sur glace | 6-60
  Course et endurance | 16-70
    Course sur route | 16-70
    Trail | 18-65
    Triathlon | 20-60
  Vélo | 5-80
    Vélo de route | 17-75
    VTT | 10-60
    Gravel et voyage à vélo | 20-65
  Fitness et musculation | 16-70
    Musculation à la maison | 16-60
    Yoga et Pilates | 18-85
    Cross-training | 18-50
  Sports de raquette | 7-80
    Tennis | 7-80
    Padel | 16-65
    Badminton | 8-65
    Tennis de table | 7-75
  Sports de glisse | 6-60
    Ski et snowboard | 5-70
    Skate et trottinette | 6-25
    Surf et paddle | 10-60
  Natation | 4-85
  Escalade | 6-55
  Arts martiaux et boxe | 5-55
  Danse | 4-70
  Équitation | 6-60
  Gymnastique | 4-18
  Golf | 25-90
  Pétanque | 25-95
  Sports mécaniques | 14-75
Plein air et animaux #nature | 2-99
  Randonnée | 12-85
    Randonnée à la journée | 12-90
    Trek et bivouac | 18-60
    Haute montagne | 18-65
  Camping et van | 10-75
  Jardinage | 25-99
    Potager | 25-95
    Plantes d’intérieur | 18-80
    Fleurs et rosiers | 35-99
    Bonsaïs | 18-80
  Pêche | 10-90
  Observer les oiseaux | 10-95
  Champignons et cueillette | 25-95
  Chiens | 5-95
  Chats | 5-95
  Chevaux et poneys | 5-40
  Aquariums et terrariums | 9-65
  Petites bêtes et insectes | 3-11
  Survie et couteaux #bushcraft | 18-60
Création et bricolage #creation | 3-99
  Dessin et peinture | 4-95
    Dessin manga | 9-25
    Aquarelle | 14-95
    Coloriage et gommettes | 2-8
    Illustration numérique | 12-45
    Lettrage et carnet créatif | 10-45
  Couture et fils #fils | 9-95
    Tricot et crochet | 11-95
    Couture | 12-90
    Broderie et punch needle | 14-85
  Céramique et modelage | 8-85
    Pâte à modeler | 2-8
    Poterie | 14-85
  Photo | 11-90
    Photo argentique et instantanée #argentique | 13-60
    Photo numérique | 16-85
  Vidéo et montage | 11-45
  Bijoux et perles | 6-60
  Bricolage | 18-90
    Travail du bois | 16-90
    Outillage | 20-90
    Restauration de meubles | 25-85
  Maquettes et modélisme | 9-85
    Peinture de figurines | 12-55
    Avions et bateaux | 10-85
  Scrapbooking et papier | 8-80
  Écriture | 12-95
  Bougies et savons maison | 14-70
Cuisine et table #cuisine | 5-99
  Pâtisserie | 7-90
    Gâteaux décorés | 10-65
    Chocolat et confiseries | 8-90
    Pain et levain | 20-85
  Cuisine du monde | 16-90
    Cuisine japonaise | 14-70
    Cuisine italienne | 14-90
    Cuisine indienne et épices #epices | 18-85
    Cuisine végétarienne | 15-80
  Barbecue et plancha | 22-85
  Café | 18-90
    Espresso | 20-85
    Café filtre et de spécialité #cafe-specialite | 20-65
  Thé et infusions | 16-99
    Thés japonais et chinois | 18-90
  Vin | 18-99
    Vins naturels | 22-65
    Dégustation et œnologie | 22-95
  Bières artisanales | 18-65
  Whisky et spiritueux | 18-95
  Cocktails | 18-65
  Fromage et charcuterie #fromage | 18-99
  Ustensiles de cuisine | 20-95
  Petits chefs | 4-11
  Restaurants | 18-95
Mode et bien-être #mode | 8-95
  Vêtements | 11-95
    Streetwear | 12-35
    Vintage et seconde main | 15-60
    Style classique | 22-95
  Baskets et sneakers #sneakers | 11-45
  Bijoux | 10-95
    Bijoux fins | 14-95
    Bijoux de créateur | 20-80
  Montres | 14-90
  Sacs et maroquinerie | 14-90
  Maquillage | 12-70
    Vernis et nail art | 9-45
  Soins de la peau | 14-85
  Parfums | 14-95
  Barbe et rasage | 18-75
  Cheveux et coiffure | 7-70
  Spa et massages | 20-90
  Méditation et relaxation | 18-85
Maison et déco #maison | 10-99
  Décoration | 15-95
    Affiches et illustrations | 14-75
    Vaisselle et arts de la table | 24-95
    Luminaires | 18-85
    Style scandinave | 20-65
    Brocante et objets anciens | 25-95
  Bougies et parfums d’intérieur | 15-90
  Linge et cocooning | 14-95
  Décorer sa chambre | 8-19
  Rangement et organisation | 20-80
  Maison connectée | 18-70
  Bureau et papeterie | 8-80
    Stylos-plumes et encres | 15-90
    Papeterie mignonne | 7-22
Sciences et technologie #sciences | 4-99
  Expériences scientifiques | 5-14
    Chimie amusante | 8-14
    Minéraux et fossiles | 5-75
  Espace et astronomie | 5-90
    Observation du ciel | 8-90
    Fusées et exploration spatiale | 6-70
  Robots et électronique | 8-60
    Robots programmables | 7-15
    Arduino et Raspberry Pi | 13-65
  Programmation | 10-60
  Impression 3D | 12-65
  Drones | 12-60
  Gadgets high-tech | 12-70
  Montres connectées | 11-70
  Monter son PC | 14-50
  Automobile et moto #auto-moto | 14-85
    Voitures anciennes | 25-90
    Moto | 18-75
  Avions et aviation | 6-90
  Mathématiques et énigmes #maths | 8-90
Voyages et sorties #sorties | 4-99
  Voyages | 14-95
    Week-ends en ville | 18-90
    Voyages sac au dos | 18-45
    Japon | 14-65
    Road trips | 18-70
    Cartes et globes | 6-90
  Musées et expositions | 10-99
  Théâtre et spectacles | 8-99
    Humour et stand-up | 14-75
    Cirque et magie sur scène | 4-80
  Parcs d’attractions | 4-45
  Zoos et aquariums | 2-60
  Escape games | 10-55
  Sensations fortes | 16-60
  Ateliers et cours | 8-90
Univers favoris #univers | 3-70
  Star Wars | 6-60
  Harry Potter | 7-45
  Pokémon | 5-38
  Marvel et DC #super-heros | 5-50
  Le Seigneur des anneaux | 11-70
  Princesses et reines des neiges #princesses | 3-8
  Licornes et arc-en-ciel #licornes | 3-9
  Nintendo | 5-50
  One Piece et Naruto #one-piece | 9-35
  Studio Ghibli | 7-55
  Astérix et Tintin | 7-90
  Kawaii | 6-28
  Pat' Patrouille et compagnie #pat-patrouille | 2-6
Autres centres d’intérêt #autres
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
  ROOTS.sort((a, b) => (a.id === 'autres') - (b.id === 'autres'));
  for (const fn of watchers) fn();
}
setTree();

/** Chemin lisible d’un goût, du plus large au plus fin. */
export function pathOf(id) {
  const out = [];
  for (let n = TOPICS.get(id); n; n = TOPICS.get(n.parent)) out.unshift(n.label);
  return out;
}
const ADULT = new Set(['vin', 'bieres-artisanales', 'whisky-et-spiritueux', 'cocktails', 'bushcraft']);
export function isAdultTopic(n) {
  if (!n?.age || n.age[0] < 18) return false;
  for (let k = n; k; k = TOPICS.get(k.parent)) if (ADULT.has(k.id)) return true;
  return false;
}

/** Version allégée pour le navigateur. */
const slim = (n) => ({ id: n.id, label: n.label, ...(isAdultTopic(n) ? { adult: true } : {}), children: n.children.map(slim) });
export let PUBLIC_TREE = [];
onTree(() => (PUBLIC_TREE = ROOTS.map(slim)));
