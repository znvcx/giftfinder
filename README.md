# GiftFinder

Note toute l'année ce que tes proches aiment, achètent ou évoquent en passant. Le moment venu, GiftFinder te propose des cadeaux qui leur ressemblent et qu'ils n'ont pas déjà.

![L'accueil : un paquet par personne, imprimé avec ses goûts](docs/accueil.png)

Application web auto-hébergeable et multi-utilisateurs. Elle marche avec la clé d'IA de ton choix (Anthropic, OpenAI, Gemini, Mistral, ou tout serveur compatible OpenAI comme Ollama), et aussi sans IA, grâce à un catalogue intégré.

*English: GiftFinder is a self-hosted gift idea app. Each person gets a taste profile, filled in by their relatives and optionally by themselves, from broad categories down to fine details. An AI engine of your choice (bring your own key) suggests gifts that fit their tastes and estimated age, and the server removes anything they already own. People never see the surprises prepared for them. The interface is in French.*

## Ce que ça fait

- **Un profil par personne**, rempli par toi, par d'autres proches, ou par la personne elle-même avec son compte. Pas besoin qu'elle s'inscrive.
- **Des goûts écrits à la main** : dès l'ajout d'un proche, tape « parfum, jardinage » et c'est noté. Les mots connus se rangent dans la bonne famille, les autres sont gardés tels quels.
- **Des cartes à trier, si tu veux** : un thème ou un objet apparaît, tu réponds « non », « bof », « ça dépend », « oui », « avec plaisir » ou « l'a déjà ». « Ça dépend » amène des cartes plus précises sur la même branche. On commence large, puis les cartes se précisent selon les réponses.
- **Des goûts du plus large au plus fin** : 14 familles, plus de 300 goûts, et tes propres précisions en dessous (un auteur, une marque, un style). Un goût noté se renomme, change de catégorie ou se supprime.
- **Un carnet** : « a acheté… », « a parlé de… », « s'intéresse à… ». Chaque note complète le profil, et un achat rejoint ce que la personne possède.
- **Des cadeaux demandés** : depuis l'accueil, chacun note ce qu'il aimerait recevoir, ou tu le notes pour lui. Une idée vague suffit. Pour un objet précis, on ajoute un lien et un prix : le nom, le prix et l'image sont lus sur la page quand le site le permet. Chaque demande se modifie ensuite en entier. Ces demandes s'affichent en tête des idées. La personne ne sait pas si quelqu'un s'en occupe.
- **Des critères pour un cadeau réussi** : sur une demande ou une idée gardée, note ce qui compte (« accoudoirs réglables », « moins de 60 cm de large »). Les proches les ont sous les yeux au moment d'acheter. Ceux que tu ajoutes pour quelqu'un ne lui sont jamais montrés.
- **Un profil qui se remplit tout seul** : demandes, objets possédés, cartes et notes révèlent des goûts. L'IA reconnaît la catégorie, le genre, la marque ou la série ; sans IA, les mots courants sont reconnus. Une déduction ne contredit jamais un « non ».
- **Un âge estimé, jamais demandé** : il est déduit des goûts, pour éviter le trop enfantin et le trop ardu. Il se corrige d'un clic.
- **Des idées sans doublon** : occasion, budget, genre de cadeau, précision libre. Les objets possédés, les idées déjà vues et les cadeaux déjà offerts sont retirés par le serveur, sans compter sur la mémoire de l'IA.
- **À plusieurs** : les proches partagent notes et idées, et voient qui s'occupe de quel cadeau.
- **Un papier cadeau par personne** : ses motifs viennent de ses goûts, et il se remplit avec le profil.

Sur téléphone, GiftFinder s'installe comme une application (PWA). Sur Android, avec Chrome ou Edge : menu du compte, « Installer l'application ». Sur iPhone ou iPad, avec Safari : Partager, puis « Sur l'écran d'accueil ». L'adresse doit être en https. Thème sombre ou clair au choix.

| Trier des cartes | Les goûts |
| --- | --- |
| ![Une carte à trier](docs/cartes.png) | ![L'arbre des goûts](docs/gouts.png) |

## Les surprises restent des surprises

Une personne qui relie son compte à son profil ne reçoit du serveur que ce qu'elle a écrit elle-même. Les goûts ajoutés par ses proches, leurs notes, les objets qu'ils ont signalés et toutes les idées lui restent invisibles. Le filtre est côté serveur, et un test le vérifie.

Une limite : la personne qui administre l'instance a accès à la base de données, donc techniquement à tout.

## Essayer

Il faut [Node.js](https://nodejs.org) 22.13 ou plus récent.

```bash
git clone https://github.com/znvcx/giftfinder
cd giftfinder
npm install
npm run demo
```

Ouvre <http://127.0.0.1:3100> et connecte-toi avec `demo@exemple.org` et le mot de passe `papier ciseaux ruban`. La démonstration utilise une famille inventée et une base à part (`data-demo/`), recréée à chaque lancement.

## Installer

### YunoHost

Le paquet est dans [giftfinder_ynh](https://github.com/znvcx/giftfinder_ynh) :

```bash
sudo yunohost app install https://github.com/znvcx/giftfinder_ynh
```

Le code d'installation affiché à la fin permet de créer le compte administrateur.

### À la main

```bash
cp .env.example .env   # facultatif : les valeurs par défaut conviennent pour un usage local
npm start
```

Le premier compte créé devient administrateur. Sur un serveur accessible de l'extérieur, règle d'abord dans `.env` :

- `SETUP_CODE`, pour que personne d'autre ne puisse créer ce premier compte administrateur ;
- `SECURE_COOKIES=true`, derrière un reverse proxy en HTTPS ;
- `APP_SECRET`, ou garde une copie du fichier `.secret` créé au premier démarrage : sans lui, les clés d'IA enregistrées sont illisibles.

À sauvegarder : le dossier `data/` et, séparément, le secret.

```bash
npm run make-admin -- adresse@exemple.org   # nommer un administrateur
npm run reset-link -- adresse@exemple.org   # lien de mot de passe oublié
```

## Adapter les catégories

Dans **Administration**, « Catégories et goûts » : ajoute une grande famille ou un goût à n'importe quel niveau, renomme, déplace, supprime. Supprimer une catégorie n'efface rien dans les profils : les goûts déjà notés passent dans la catégorie au-dessus. Un goût d'origine supprimé peut être rétabli.

## Brancher une IA

Dans **Administration**, « Ajouter un moteur » : le moteur sert alors à toute l'instance, avec une limite d'appels par personne et un budget mensuel réglables. Chacun peut aussi brancher sa propre clé dans **Mon compte**. Les clés sont chiffrées dans la base et ne reviennent jamais au navigateur.

Une fois la clé collée, la liste des modèles est lue chez le fournisseur et le prix s'affiche dès qu'un modèle est choisi. Les fournisseurs ne donnent pas leurs prix par API : ils viennent du catalogue public d'OpenRouter, relu une fois par jour sans clé ni donnée personnelle (`PRICES_URL=` pour s'en passer). Un modèle absent du catalogue ou un serveur libre s'affiche en « tarif inconnu » : le prix peut alors se saisir à la main.

Ce qui part chez le fournisseur choisi : le lien de parenté, l'âge estimé, les goûts, les objets, les cadeaux demandés et leurs critères, les idées passées, les notes et ta demande. Le prénom de la personne est remplacé avant l'envoi. Les autres noms écrits dans une note partent tels quels.

Avec les modèles Claude récents, GiftFinder active le modèle de secours de l'API d'Anthropic : si un modèle refuse une demande, un autre y répond.

## Développer

```bash
npm run dev
npm test
```

Node, Express et SQLite (`node:sqlite`) côté serveur ; modules JavaScript sans cadriciel ni étape de construction côté navigateur.

| Dossier | Contenu |
| --- | --- |
| `src/data/` | l'arbre des goûts et le catalogue |
| `src/services/` | arbre des goûts modifié, âge, cartes, notes, idées, demandes et leurs liens, partage |
| `src/llm/` | les fournisseurs d'IA |
| `public/js/paper.js` | le papier cadeau génératif |
| `test/` | tests unitaires et de bout en bout, avec un faux moteur d'IA |

Chaque instance adapte l'arbre des goûts depuis **Administration**. La liste d'origine et le catalogue de cadeaux sont dans `src/data/`. Les tests signalent une référence cassée.

## Licence

[MIT](LICENSE). Polices [Anybody](https://github.com/Etcetera-Type-Co/Anybody) et [Wix Madefor Text](https://github.com/wix-incubator/wixmadefor), sous licence OFL. GiftFinder reprend la base technique de [MovieFinder](https://github.com/znvcx/moviefinder).
