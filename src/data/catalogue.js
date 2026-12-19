// Catalogue de départ : des cadeaux génériques, rattachés aux goûts. Il sert de cartes dans « Découvrir »
// et de secours quand aucun moteur IA n’est disponible. Les prix sont des ordres de grandeur.
// Titre | goûts | âge | prix | type (objet, experience, maison)
import { BUILTIN, TOPICS, onTree, slug, isAdultTopic } from './taxonomy.js';

const ITEMS = `
Manette supplémentaire | jeux-cooperatifs-sur-canape, jeux-video, nintendo | 6-50 | 35-75 | objet
Carte cadeau pour sa console | jeux-video | 8-50 | 20-60 | objet
Casque de jeu avec micro | peripheriques-pc, battle-royale, jeux-en-ligne-massifs | 10-45 | 40-120 | objet
Clavier mécanique | peripheriques-pc, programmation | 13-60 | 60-150 | objet
Console portable rétro | retrogaming, consoles-anciennes | 12-60 | 50-110 | objet
Beau livre sur l’art d’un jeu vidéo | jeux-video, aventures-narratives, rpg-jv | 13-60 | 30-50 | objet
Guide de constructions Minecraft | minecraft | 7-14 | 12-25 | objet
Volant de course pour console ou PC | simulation-automobile, course-arcade | 12-60 | 80-300 | objet
Jeu de société coopératif | jeux-cooperatifs | 8-70 | 20-50 | objet
Grand jeu de stratégie | jeux-de-strategie-experts | 14-70 | 45-90 | objet
Jeu d’ambiance pour les soirées | jeux-d-ambiance | 12-70 | 15-35 | objet
Coffret d’enquêtes à résoudre | jeux-d-enquete, polars-et-thrillers, escape-games | 12-80 | 20-45 | objet
Échiquier en bois | echecs | 8-95 | 35-120 | objet
Classeur pour cartes à collectionner | cartes-a-collectionner, pokemon | 6-35 | 15-35 | objet
Robot en briques à motoriser | briques-techniques-et-mecaniques, robots-programmables | 9-16 | 60-180 | objet
Bouquet de fleurs en briques | grandes-maquettes-en-briques, decoration | 14-75 | 40-65 | objet
Puzzle d’artiste de 1000 pièces | grands-puzzles | 14-95 | 18-35 | objet
Boîte de casse-têtes en bois | casse-tetes, maths | 10-90 | 20-45 | objet
Établi d’enfant | jouets-d-imitation | 3-7 | 40-100 | objet
Maison de poupées en bois | poupees-et-maisons-de-poupees | 3-8 | 60-140 | objet
Cape et accessoires de héros | deguisements, super-heros | 3-8 | 20-40 | objet
Kit de fouille de dinosaure | dinosaures, mineraux-et-fossiles | 5-10 | 15-30 | objet
Château fort et ses figurines | chevaliers-pirates-et-dragons | 4-9 | 50-120 | objet
Voiture télécommandée tout-terrain | voitures-telecommandees | 7-50 | 40-180 | objet
Coffret de magie | magie-et-tours | 7-14 | 25-45 | objet
Boîte d’initiation au jeu de rôle | jeu-de-role-sur-table, fantasy | 12-55 | 25-50 | objet
Édition intégrale d’une BD culte | bd-franco-belge, asterix-et-tintin | 8-90 | 30-70 | objet
Roman graphique primé | romans-graphiques | 16-80 | 22-40 | objet
Coffret des premiers tomes d’un manga | shonen, mangas, one-piece | 10-35 | 20-60 | objet
Coffret de polars scandinaves | polars-et-thrillers | 18-95 | 20-45 | objet
Édition illustrée d’un roman de fantasy | fantasy, le-seigneur-des-anneaux, harry-potter | 10-70 | 30-60 | objet
Grand classique relié | grands-classiques | 15-99 | 25-55 | objet
Veilleuse à histoires | histoires-du-soir, albums-et-premieres-lectures | 2-7 | 30-70 | objet
Lampe de lecture | romans, lecture | 9-99 | 20-50 | objet
Abonnement de livres audio | livres-audio | 14-95 | 30-120 | objet
Box de livres surprise | lecture, romans | 12-95 | 20-60 | objet
Platine vinyle | vinyles, enceintes-et-hi-fi | 16-80 | 120-350 | objet
Vinyle de son album préféré | vinyles, rock-et-metal, jazz-et-blues | 15-80 | 22-40 | objet
Places de concert | concerts-et-festivals, ecouter | 14-80 | 35-120 | experience
Enceinte portable | ecouter, pop, electro | 11-70 | 40-150 | objet
Casque à réduction de bruit | casques-et-ecouteurs, voyages | 14-80 | 100-350 | objet
Ukulélé pour débuter | guitare-et-ukulele, jouer-d-un-instrument | 8-75 | 40-90 | objet
Micro de karaoké | chant-et-karaoke | 5-30 | 25-60 | objet
Cours d’instrument à l’essai | jouer-d-un-instrument | 7-85 | 30-80 | experience
Album officiel et photocards | k-pop | 10-28 | 20-45 | objet
Mini-synthétiseur | production-musicale, piano-et-clavier | 13-55 | 60-200 | objet
Affiche de film en grand format | cinema-auteur, science-fiction-a-l-ecran, affiches-et-illustrations | 14-75 | 15-50 | objet
Carnet de places de cinéma | ecran, comedies, films-d-animation | 10-95 | 30-60 | experience
Mini-projecteur | home-cinema, comedies | 16-70 | 90-300 | objet
Coffret Blu-ray d’un réalisateur | cinema-auteur, studio-ghibli | 16-95 | 35-90 | objet
Maillot de son équipe | football, basket, rugby, hockey-sur-glace | 5-60 | 50-110 | objet
Places pour un match | football, basket, rugby, hockey-sur-glace, tennis | 7-85 | 25-100 | experience
Ceinture de course à pied | course-sur-route, trail | 16-70 | 20-40 | objet
Dossard pour une course | course-et-endurance, course-sur-route, trail | 18-70 | 25-80 | experience
Lampe frontale rechargeable | trail, trek-et-bivouac, camping-et-van | 10-75 | 35-90 | objet
Multi-outil de vélo | velo-de-route, vtt, gravel-et-voyage-a-velo | 14-80 | 20-50 | objet
Sacoche de cadre pour vélo | gravel-et-voyage-a-velo | 18-70 | 40-100 | objet
Tapis de yoga épais | yoga-et-pilates | 16-85 | 30-90 | objet
Haltères réglables | musculation-a-la-maison | 17-65 | 80-250 | objet
Sac pour raquettes | tennis, padel, badminton | 10-75 | 35-90 | objet
Cours de padel à deux | padel, sports-de-raquette | 15-65 | 40-80 | experience
Masque de ski | ski-et-snowboard | 6-70 | 40-150 | objet
Skateboard complet | skate-et-trottinette | 7-25 | 50-120 | objet
Initiation au surf | surf-et-paddle | 10-55 | 40-90 | experience
Carnet d’entrées à la salle d’escalade | escalade | 8-55 | 60-120 | experience
Sac de danse et chaussons | danse | 4-16 | 25-50 | objet
Trousse de pansage | equitation, chevaux-et-poneys | 6-40 | 20-45 | objet
Boules de pétanque gravées | petanque | 20-95 | 50-120 | objet
Stage de pilotage | sports-mecaniques, simulation-automobile, sensations-fortes | 18-80 | 90-300 | experience
Gourde isotherme | randonnee-a-la-journee, randonnee, sport | 6-85 | 20-45 | objet
Hamac de voyage | camping-et-van, trek-et-bivouac | 10-65 | 30-80 | objet
Nuit en refuge | randonnee, haute-montagne | 10-70 | 50-130 | experience
Coffret de graines anciennes | potager, jardinage | 20-95 | 15-40 | objet
Plante rare et son cache-pot | plantes-d-interieur | 18-85 | 25-70 | objet
Sécateur japonais | fleurs-et-rosiers, bonsais, jardinage | 25-95 | 30-80 | objet
Mangeoire avec caméra | observer-les-oiseaux, gadgets-high-tech | 20-95 | 80-200 | objet
Jumelles compactes | observer-les-oiseaux, randonnee | 8-95 | 50-200 | objet
Portrait illustré de son animal | chiens, chats | 8-95 | 30-90 | objet
Fontaine à eau pour chat | chats | 16-90 | 25-60 | objet
Harnais de randonnée pour chien | chiens, randonnee | 16-80 | 30-70 | objet
Vivarium d’observation des fourmis | petites-betes-et-insectes, aquariums-et-terrariums | 6-14 | 25-60 | objet
Coffret d’aquarelle | aquarelle, dessin-et-peinture | 10-95 | 30-90 | objet
Feutres à alcool pour illustration | dessin-manga, illustration-numerique | 10-35 | 30-80 | objet
Chevalet et grandes feuilles | coloriage-et-gommettes, dessin-et-peinture | 3-9 | 40-80 | objet
Tablette graphique | illustration-numerique, dessin-manga | 12-50 | 50-130 | objet
Pelotes de belle laine et patron | tricot-et-crochet | 12-95 | 30-70 | objet
Kit de broderie contemporaine | broderie-et-punch-needle | 13-85 | 20-40 | objet
Atelier de poterie | poterie, ateliers-et-cours | 8-85 | 45-90 | experience
Appareil photo instantané | argentique, photo | 9-60 | 70-150 | objet
Sac photo discret | photo-numerique | 18-85 | 50-150 | objet
Ciseaux à bois et leur étui | travail-du-bois | 18-90 | 40-120 | objet
Kit de perles et fils | bijoux-et-perles | 6-25 | 15-35 | objet
Set de peinture pour figurines | peinture-de-figurines | 11-55 | 30-60 | objet
Maquette d’avion à coller | avions-et-bateaux, avions-et-aviation | 10-90 | 20-70 | objet
Carnet relié à la main | ecriture, lettrage-et-carnet-creatif | 12-95 | 20-45 | objet
Coffret pour fabriquer ses bougies | bougies-et-savons-maison | 14-70 | 25-45 | objet
Moule à gâteau sculpté | patisserie, gateaux-decores | 10-90 | 25-45 | objet
Ballotin d’un bon chocolatier | chocolat-et-confiseries | 5-99 | 20-50 | objet
Panier de fermentation et grigne | pain-et-levain | 18-85 | 25-45 | objet
Couteau japonais | cuisine-japonaise, ustensiles-de-cuisine | 20-90 | 70-200 | objet
Machine à pâtes | cuisine-italienne | 14-90 | 35-90 | objet
Coffret d’épices du monde | epices, cuisine-du-monde | 16-90 | 25-50 | objet
Thermomètre de cuisson connecté | barbecue-et-plancha | 20-80 | 40-100 | objet
Café de spécialité en abonnement | cafe-specialite, espresso, cafe | 18-85 | 30-90 | objet
Moulin à café manuel | cafe-specialite, cafe | 18-85 | 50-150 | objet
Théière en fonte ou en grès | thes-japonais-et-chinois, the-et-infusions | 18-95 | 35-100 | objet
Cours d'œnologie | degustation-et-oenologie, vin | 18-95 | 45-100 | experience
Coffret de vins de vigneron | vin, vins-naturels | 18-95 | 40-120 | objet
Coffret de bières de microbrasserie | bieres-artisanales | 18-70 | 25-50 | objet
Set à cocktails | cocktails | 18-65 | 30-80 | objet
Coffret de whiskies à comparer | whisky-et-spiritueux | 18-95 | 40-90 | objet
Plateau de fromages affinés | fromage | 16-99 | 30-70 | objet
Tablier et ustensiles à sa taille | petits-chefs | 4-10 | 20-40 | objet
Dîner dans un restaurant repéré exprès | restaurants, cuisine-du-monde | 18-95 | 60-200 | experience
Kit d’entretien pour sneakers | sneakers, streetwear | 12-45 | 20-40 | objet
Bonnet en laine mérinos | vetements, ski-et-snowboard, randonnee | 8-90 | 25-60 | objet
Collier à initiale | bijoux-fins, bijoux | 10-80 | 35-120 | objet
Rouleau de voyage pour bijoux | bijoux, voyages | 16-85 | 25-60 | objet
Bracelet de montre en cuir | montres | 18-90 | 30-100 | objet
Coffret découverte de parfums | parfums | 16-90 | 25-60 | objet
Coffret de vernis | vernis-et-nail-art | 9-45 | 15-35 | objet
Rasoir de sûreté et blaireau | barbe-et-rasage | 18-85 | 40-100 | objet
Massage ou journée au spa | spa-et-massages, meditation-et-relaxation | 20-90 | 60-150 | experience
Masques et soins du visage | soins-de-la-peau | 15-85 | 25-60 | objet
Tirage d’art numéroté | affiches-et-illustrations | 18-90 | 40-150 | objet
Bols en grès d’artisan | vaisselle-et-arts-de-la-table, cuisine-japonaise | 22-95 | 35-90 | objet
Bougie parfumée | bougies-et-parfums-d-interieur | 15-90 | 25-60 | objet
Plaid en laine | linge-et-cocooning, style-scandinave | 14-99 | 50-130 | objet
Guirlande lumineuse pour photos | decorer-sa-chambre | 9-19 | 12-25 | objet
Lampe d’ambiance | luminaires, decorer-sa-chambre, maison-connectee | 10-70 | 30-90 | objet
Stylo-plume et flacon d’encre | stylos-plumes-et-encres | 14-95 | 35-120 | objet
Lot de papeterie japonaise | papeterie-mignonne, kawaii, bureau-et-papeterie | 7-35 | 15-35 | objet
Coffret de chimie | chimie-amusante, experiences-scientifiques | 8-14 | 25-50 | objet
Microscope d’enfant | experiences-scientifiques, petites-betes-et-insectes | 7-13 | 40-100 | objet
Télescope pour débuter | observation-du-ciel, espace-et-astronomie | 9-90 | 100-300 | objet
Entrée au planétarium | espace-et-astronomie, fusees-et-exploration-spatiale | 5-90 | 10-30 | experience
Robot à programmer | robots-programmables, programmation | 7-14 | 60-150 | objet
Kit de démarrage Arduino | arduino-et-raspberry-pi | 12-65 | 50-100 | objet
Bobines de filament colorées | impression-3d | 12-65 | 25-60 | objet
Mini-drone | drones | 12-60 | 40-120 | objet
Balise pour retrouver ses affaires | gadgets-high-tech, voyages | 14-85 | 25-40 | objet
Livre sur les voitures de légende | voitures-anciennes, auto-moto | 12-95 | 30-60 | objet
Vol en simulateur | avions-et-aviation, simulation-de-vol-ou-de-train | 12-85 | 90-200 | experience
Recueil d’énigmes illustré | maths, casse-tetes | 8-90 | 15-30 | objet
Carte du monde à gratter | voyages, cartes-et-globes | 10-70 | 20-40 | objet
Globe lumineux | cartes-et-globes | 5-80 | 35-90 | objet
Week-end surprise | week-ends-en-ville, road-trips | 18-85 | 150-400 | experience
Carnet de voyage illustré sur le Japon | japon | 14-80 | 20-45 | objet
Pass annuel pour un musée | musees-et-expositions | 12-99 | 40-90 | experience
Soirée au théâtre | theatre-et-spectacles, comedies-musicales | 8-99 | 30-90 | experience
Places pour un humoriste | humour-et-stand-up | 14-80 | 30-60 | experience
Journée au parc d’attractions | parcs-d-attractions | 4-50 | 40-100 | experience
Soigneur d’un jour au zoo | zoos-et-aquariums | 8-60 | 60-180 | experience
Partie d’escape game | escape-games | 10-60 | 25-40 | experience
Baptême en parapente | sensations-fortes | 16-75 | 80-160 | experience
Vaisseau spatial en maquette | star-wars, fusees-et-exploration-spatiale | 9-60 | 30-160 | objet
Baguette et écharpe de sorcier | harry-potter | 7-35 | 25-60 | objet
Peluche géante de son personnage préféré | pokemon, kawaii, studio-ghibli | 4-25 | 25-60 | objet
Coffret licorne à créer | licornes | 4-9 | 15-30 | objet
Robe de reine des glaces | princesses, deguisements | 3-8 | 25-45 | objet
Figurine de collection | super-heros, one-piece, nintendo | 10-50 | 20-90 | objet
Livre de souvenirs à remplir ensemble | ecriture, scrapbooking-et-papier | 25-99 | 20-35 | maison
Bons pour des sorties à deux | sorties, musees-et-expositions | 6-99 | 0-20 | maison
Boîte de biscuits faits maison | patisserie, chocolat-et-confiseries, the-et-infusions | 3-99 | 5-15 | maison
Recueil de recettes de famille | cuisine, cuisine-du-monde | 18-99 | 0-25 | maison
Album photo de l’année | photo, scrapbooking-et-papier | 10-99 | 15-50 | maison
`;

const ALL = ITEMS.trim()
  .split('\n')
  .map((line) => {
    const [title, topics, age, price, kind] = line.split('|').map((s) => s.trim());
    const [minAge, maxAge] = age.split('-').map(Number);
    const [priceMin, priceMax] = price.split('-').map(Number);
    const ids = topics.split(',').map((s) => s.trim());
    for (const id of ids) if (!BUILTIN.has(id)) throw new Error(`Goût inconnu dans le catalogue : ${id} (${title})`);
    return { id: slug(title), title, ids, topics: ids, minAge, maxAge, priceMin, priceMax, kind, adult: ids.some((id) => isAdultTopic(BUILTIN.get(id))), root: BUILTIN.get(ids[0]).root };
  });
export const ITEM_BY_ID = new Map(ALL.map((i) => [i.id, i]));

/** Les cadeaux proposables : ceux dont au moins un goût existe encore dans l’arbre. */
export const CATALOGUE = [];
onTree(() => {
  for (const i of ALL) {
    i.topics = i.ids.filter((id) => TOPICS.has(id));
    if (i.topics.length) i.root = TOPICS.get(i.topics[0]).root;
  }
  CATALOGUE.splice(0, CATALOGUE.length, ...ALL.filter((i) => i.topics.length));
});
