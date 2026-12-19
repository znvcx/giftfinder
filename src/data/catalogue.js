// Catalogue de départ : des cadeaux génériques, rattachés aux goûts. Il sert de cartes dans « Découvrir »
// et de secours quand aucun moteur IA n’est disponible. Les prix sont des ordres de grandeur.
// Titre | goûts | âge | prix | type (objet, experience, maison)
import { BUILTIN, TOPICS, onTree, slug, isAdultTopic } from './taxonomy.js';

const ITEMS = `
Manette supplémentaire | couch-coop-games, video-games, nintendo | 6-50 | 35-75 | objet
Carte cadeau pour sa console | video-games | 8-50 | 20-60 | objet
Casque de jeu avec micro | pc-peripherals, battle-royale, mmorpg | 10-45 | 40-120 | objet
Clavier mécanique | pc-peripherals, programming | 13-60 | 60-150 | objet
Console portable rétro | retrogaming, retro-consoles | 12-60 | 50-110 | objet
Beau livre sur l’art d’un jeu vidéo | video-games, narrative-adventures, rpg-games | 13-60 | 30-50 | objet
Guide de constructions Minecraft | minecraft | 7-14 | 12-25 | objet
Volant de course pour console ou PC | sim-racing, arcade-racing | 12-60 | 80-300 | objet
Jeu de société coopératif | coop-board-games | 8-70 | 20-50 | objet
Grand jeu de stratégie | expert-strategy-games | 14-70 | 45-90 | objet
Jeu d’ambiance pour les soirées | party-games | 12-70 | 15-35 | objet
Coffret d’enquêtes à résoudre | detective-games, crime-thrillers, escape-rooms | 12-80 | 20-45 | objet
Échiquier en bois | chess | 8-95 | 35-120 | objet
Classeur pour cartes à collectionner | trading-cards, pokemon | 6-35 | 15-35 | objet
Robot en briques à motoriser | technic-bricks, programmable-robots | 9-16 | 60-180 | objet
Bouquet de fleurs en briques | display-brick-sets, home-decor | 14-75 | 40-65 | objet
Puzzle d’artiste de 1000 pièces | jigsaw-puzzles | 14-95 | 18-35 | objet
Boîte de casse-têtes en bois | brain-teasers, math-puzzles | 10-90 | 20-45 | objet
Établi d’enfant | pretend-play | 3-7 | 40-100 | objet
Maison de poupées en bois | dolls-dollhouses | 3-8 | 60-140 | objet
Cape et accessoires de héros | costumes-dress-up, marvel-dc | 3-8 | 20-40 | objet
Kit de fouille de dinosaure | dinosaurs, minerals-fossils | 5-10 | 15-30 | objet
Château fort et ses figurines | knights-pirates-dragons | 4-9 | 50-120 | objet
Voiture télécommandée tout-terrain | rc-cars | 7-50 | 40-180 | objet
Coffret de magie | magic-tricks | 7-14 | 25-45 | objet
Boîte d’initiation au jeu de rôle | tabletop-rpg, fantasy-books | 12-55 | 25-50 | objet
Édition intégrale d’une BD culte | european-comics, asterix-tintin | 8-90 | 30-70 | objet
Roman graphique primé | graphic-novels | 16-80 | 22-40 | objet
Coffret des premiers tomes d’un manga | shonen, manga, one-piece-naruto | 10-35 | 20-60 | objet
Coffret de polars scandinaves | crime-thrillers | 18-95 | 20-45 | objet
Édition illustrée d’un roman de fantasy | fantasy-books, lord-of-the-rings, harry-potter | 10-70 | 30-60 | objet
Grand classique relié | classic-literature | 15-99 | 25-55 | objet
Veilleuse à histoires | bedtime-stories, picture-early-books | 2-7 | 30-70 | objet
Lampe de lecture | fiction-novels, reading | 9-99 | 20-50 | objet
Abonnement de livres audio | audiobooks | 14-95 | 30-120 | objet
Box de livres surprise | reading, fiction-novels | 12-95 | 20-60 | objet
Platine vinyle | vinyl-records, speakers-hifi | 16-80 | 120-350 | objet
Vinyle de son album préféré | vinyl-records, rock-metal, jazz-blues | 15-80 | 22-40 | objet
Places de concert | concerts-festivals, listening-music | 14-80 | 35-120 | experience
Enceinte portable | listening-music, pop-music, electronic-music | 11-70 | 40-150 | objet
Casque à réduction de bruit | headphones-earbuds, travel | 14-80 | 100-350 | objet
Ukulélé pour débuter | guitar-ukulele, playing-instruments | 8-75 | 40-90 | objet
Micro de karaoké | singing-karaoke | 5-30 | 25-60 | objet
Cours d’instrument à l’essai | playing-instruments | 7-85 | 30-80 | experience
Album officiel et photocards | k-pop | 10-28 | 20-45 | objet
Mini-synthétiseur | music-production, piano-keyboard | 13-55 | 60-200 | objet
Affiche de film en grand format | arthouse-cinema, sci-fi-screen, posters-prints | 14-75 | 15-50 | objet
Carnet de places de cinéma | screen, comedies, animated-films | 10-95 | 30-60 | experience
Mini-projecteur | home-cinema, comedies | 16-70 | 90-300 | objet
Coffret Blu-ray d’un réalisateur | arthouse-cinema, studio-ghibli | 16-95 | 35-90 | objet
Maillot de son équipe | football-soccer, basketball, rugby, ice-hockey | 5-60 | 50-110 | objet
Places pour un match | football-soccer, basketball, rugby, ice-hockey, tennis | 7-85 | 25-100 | experience
Ceinture de course à pied | road-running, trail-running | 16-70 | 20-40 | objet
Dossard pour une course | running-endurance, road-running, trail-running | 18-70 | 25-80 | experience
Lampe frontale rechargeable | trail-running, trekking-bivouac, camping-vanlife | 10-75 | 35-90 | objet
Multi-outil de vélo | road-cycling, mountain-biking, gravel-bikepacking | 14-80 | 20-50 | objet
Sacoche de cadre pour vélo | gravel-bikepacking | 18-70 | 40-100 | objet
Tapis de yoga épais | yoga-pilates | 16-85 | 30-90 | objet
Haltères réglables | home-gym | 17-65 | 80-250 | objet
Sac pour raquettes | tennis, padel, badminton | 10-75 | 35-90 | objet
Cours de padel à deux | padel, racket-sports | 15-65 | 40-80 | experience
Masque de ski | ski-snowboard | 6-70 | 40-150 | objet
Skateboard complet | skate-scooter | 7-25 | 50-120 | objet
Initiation au surf | surf-paddle | 10-55 | 40-90 | experience
Carnet d’entrées à la salle d’escalade | climbing | 8-55 | 60-120 | experience
Sac de danse et chaussons | dance | 4-16 | 25-50 | objet
Trousse de pansage | horse-riding, horses-ponies | 6-40 | 20-45 | objet
Boules de pétanque gravées | petanque | 20-95 | 50-120 | objet
Stage de pilotage | motorsports, sim-racing, thrill-experiences | 18-80 | 90-300 | experience
Gourde isotherme | day-hiking, hiking, sports | 6-85 | 20-45 | objet
Hamac de voyage | camping-vanlife, trekking-bivouac | 10-65 | 30-80 | objet
Nuit en refuge | hiking, mountaineering | 10-70 | 50-130 | experience
Coffret de graines anciennes | vegetable-garden, gardening | 20-95 | 15-40 | objet
Plante rare et son cache-pot | houseplants | 18-85 | 25-70 | objet
Sécateur japonais | flowers-roses, bonsai, gardening | 25-95 | 30-80 | objet
Mangeoire avec caméra | birdwatching, tech-gadgets | 20-95 | 80-200 | objet
Jumelles compactes | birdwatching, hiking | 8-95 | 50-200 | objet
Portrait illustré de son animal | dogs, cats | 8-95 | 30-90 | objet
Fontaine à eau pour chat | cats | 16-90 | 25-60 | objet
Harnais de randonnée pour chien | dogs, hiking | 16-80 | 30-70 | objet
Vivarium d’observation des fourmis | bugs-insects, aquariums-terrariums | 6-14 | 25-60 | objet
Coffret d’aquarelle | watercolor, drawing-painting | 10-95 | 30-90 | objet
Feutres à alcool pour illustration | manga-drawing, digital-illustration | 10-35 | 30-80 | objet
Chevalet et grandes feuilles | coloring-stickers, drawing-painting | 3-9 | 40-80 | objet
Tablette graphique | digital-illustration, manga-drawing | 12-50 | 50-130 | objet
Pelotes de belle laine et patron | knitting-crochet | 12-95 | 30-70 | objet
Kit de broderie contemporaine | embroidery-punch-needle | 13-85 | 20-40 | objet
Atelier de poterie | pottery, workshops-classes | 8-85 | 45-90 | experience
Appareil photo instantané | film-photography, photography | 9-60 | 70-150 | objet
Sac photo discret | digital-photography | 18-85 | 50-150 | objet
Ciseaux à bois et leur étui | woodworking | 18-90 | 40-120 | objet
Kit de perles et fils | jewelry-beading | 6-25 | 15-35 | objet
Set de peinture pour figurines | miniature-painting | 11-55 | 30-60 | objet
Maquette d’avion à coller | model-planes-ships, aviation | 10-90 | 20-70 | objet
Carnet relié à la main | creative-writing, lettering-journaling | 12-95 | 20-45 | objet
Coffret pour fabriquer ses bougies | diy-candles-soap | 14-70 | 25-45 | objet
Moule à gâteau sculpté | baking-pastry, cake-decorating | 10-90 | 25-45 | objet
Ballotin d’un bon chocolatier | chocolate-sweets | 5-99 | 20-50 | objet
Panier de fermentation et grigne | bread-sourdough | 18-85 | 25-45 | objet
Couteau japonais | japanese-cuisine, kitchenware | 20-90 | 70-200 | objet
Machine à pâtes | italian-cuisine | 14-90 | 35-90 | objet
Coffret d’épices du monde | indian-cuisine-spices, world-cuisine | 16-90 | 25-50 | objet
Thermomètre de cuisson connecté | bbq-grilling | 20-80 | 40-100 | objet
Café de spécialité en abonnement | specialty-coffee, espresso, coffee | 18-85 | 30-90 | objet
Moulin à café manuel | specialty-coffee, coffee | 18-85 | 50-150 | objet
Théière en fonte ou en grès | japanese-chinese-tea, tea-infusions | 18-95 | 35-100 | objet
Cours d'œnologie | wine-tasting, wine | 18-95 | 45-100 | experience
Coffret de vins de vigneron | wine, natural-wine | 18-95 | 40-120 | objet
Coffret de bières de microbrasserie | craft-beer | 18-70 | 25-50 | objet
Set à cocktails | cocktails | 18-65 | 30-80 | objet
Coffret de whiskies à comparer | whisky-spirits | 18-95 | 40-90 | objet
Plateau de fromages affinés | cheese-charcuterie | 16-99 | 30-70 | objet
Tablier et ustensiles à sa taille | kids-cooking | 4-10 | 20-40 | objet
Dîner dans un restaurant repéré exprès | restaurants, world-cuisine | 18-95 | 60-200 | experience
Kit d’entretien pour sneakers | sneakers, streetwear | 12-45 | 20-40 | objet
Bonnet en laine mérinos | clothing, ski-snowboard, hiking | 8-90 | 25-60 | objet
Collier à initiale | fine-jewelry, jewelry | 10-80 | 35-120 | objet
Rouleau de voyage pour bijoux | jewelry, travel | 16-85 | 25-60 | objet
Bracelet de montre en cuir | watches | 18-90 | 30-100 | objet
Coffret découverte de parfums | perfumes | 16-90 | 25-60 | objet
Coffret de vernis | nail-polish-art | 9-45 | 15-35 | objet
Rasoir de sûreté et blaireau | beard-shaving | 18-85 | 40-100 | objet
Massage ou journée au spa | spa-massage, meditation-relaxation | 20-90 | 60-150 | experience
Masques et soins du visage | skincare | 15-85 | 25-60 | objet
Tirage d’art numéroté | posters-prints | 18-90 | 40-150 | objet
Bols en grès d’artisan | tableware, japanese-cuisine | 22-95 | 35-90 | objet
Bougie parfumée | candles-home-fragrance | 15-90 | 25-60 | objet
Plaid en laine | home-textiles-cozy, scandinavian-style | 14-99 | 50-130 | objet
Guirlande lumineuse pour photos | room-decor | 9-19 | 12-25 | objet
Lampe d’ambiance | lighting, room-decor, smart-home | 10-70 | 30-90 | objet
Stylo-plume et flacon d’encre | fountain-pens-inks | 14-95 | 35-120 | objet
Lot de papeterie japonaise | cute-stationery, kawaii, desk-stationery | 7-35 | 15-35 | objet
Coffret de chimie | fun-chemistry, science-experiments | 8-14 | 25-50 | objet
Microscope d’enfant | science-experiments, bugs-insects | 7-13 | 40-100 | objet
Télescope pour débuter | stargazing, space-astronomy | 9-90 | 100-300 | objet
Entrée au planétarium | space-astronomy, rockets-space-exploration | 5-90 | 10-30 | experience
Robot à programmer | programmable-robots, programming | 7-14 | 60-150 | objet
Kit de démarrage Arduino | arduino-raspberry-pi | 12-65 | 50-100 | objet
Bobines de filament colorées | 3d-printing | 12-65 | 25-60 | objet
Mini-drone | drones | 12-60 | 40-120 | objet
Balise pour retrouver ses affaires | tech-gadgets, travel | 14-85 | 25-40 | objet
Livre sur les voitures de légende | classic-cars, cars-motorcycles | 12-95 | 30-60 | objet
Vol en simulateur | aviation, flight-train-sim | 12-85 | 90-200 | experience
Recueil d’énigmes illustré | math-puzzles, brain-teasers | 8-90 | 15-30 | objet
Carte du monde à gratter | travel, maps-globes | 10-70 | 20-40 | objet
Globe lumineux | maps-globes | 5-80 | 35-90 | objet
Week-end surprise | city-breaks, road-trips | 18-85 | 150-400 | experience
Carnet de voyage illustré sur le Japon | japan | 14-80 | 20-45 | objet
Pass annuel pour un musée | museums-exhibitions | 12-99 | 40-90 | experience
Soirée au théâtre | theater-shows, musicals | 8-99 | 30-90 | experience
Places pour un humoriste | comedy-standup | 14-80 | 30-60 | experience
Journée au parc d’attractions | theme-parks | 4-50 | 40-100 | experience
Soigneur d’un jour au zoo | zoos-aquariums | 8-60 | 60-180 | experience
Partie d’escape game | escape-rooms | 10-60 | 25-40 | experience
Baptême en parapente | thrill-experiences | 16-75 | 80-160 | experience
Vaisseau spatial en maquette | star-wars, rockets-space-exploration | 9-60 | 30-160 | objet
Baguette et écharpe de sorcier | harry-potter | 7-35 | 25-60 | objet
Peluche géante de son personnage préféré | pokemon, kawaii, studio-ghibli | 4-25 | 25-60 | objet
Coffret licorne à créer | unicorns | 4-9 | 15-30 | objet
Robe de reine des glaces | princesses, costumes-dress-up | 3-8 | 25-45 | objet
Figurine de collection | marvel-dc, one-piece-naruto, nintendo | 10-50 | 20-90 | objet
Livre de souvenirs à remplir ensemble | creative-writing, scrapbooking-papercraft | 25-99 | 20-35 | maison
Bons pour des sorties à deux | outings, museums-exhibitions | 6-99 | 0-20 | maison
Boîte de biscuits faits maison | baking-pastry, chocolate-sweets, tea-infusions | 3-99 | 5-15 | maison
Recueil de recettes de famille | cooking, world-cuisine | 18-99 | 0-25 | maison
Album photo de l’année | photography, scrapbooking-papercraft | 10-99 | 15-50 | maison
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
