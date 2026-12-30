# GiftFinder

Note toute l'année ce que tes proches aiment, achètent ou évoquent en passant. Le moment venu, GiftFinder te propose des cadeaux qui leur ressemblent et qu'ils n'ont pas déjà.

![L'accueil : un paquet par personne, imprimé avec ses goûts](docs/accueil.png)

Application web auto-hébergeable et multi-utilisateurs. Elle marche avec la clé d'IA de ton choix (Anthropic, OpenAI, Gemini, Mistral, ou tout serveur compatible OpenAI comme Ollama), et aussi sans IA, grâce à un catalogue intégré.

*English: GiftFinder is a self-hosted gift idea app. Each person gets a taste profile, filled in by their relatives and optionally by themselves, from broad categories down to fine details. An AI engine of your choice (bring your own key) suggests gifts that fit their tastes and estimated age, and the server removes anything they already own. People never see the surprises prepared for them. The interface is in French.*

## Ce que ça fait

- **Un profil par personne**, rempli par toi, par d'autres proches, ou par la personne elle-même avec son compte. Pas besoin qu'elle s'inscrive.
- **Des goûts écrits à la main** : dès l'ajout d'un proche, tape « parfum, jardinage » et c'est noté. Les mots connus se rangent dans la bonne famille, les autres sont gardés tels quels.
- **Des cartes à trier, si tu veux** : un thème ou un objet apparaît, tu réponds « non », « je ne sais pas », « ça dépend », « oui », « avec plaisir » ou « l'a déjà ». « Ça dépend » amène des cartes plus précises sur la même branche. On commence large, puis les cartes se précisent selon les réponses.
- **Des goûts du plus large au plus fin** : 15 familles, plus de 300 goûts, et tes propres précisions en dessous (un auteur, une marque, un style). Un goût noté se renomme, change de catégorie ou se supprime.
- **Des notes** : « a acheté… », « a parlé de… », « s'intéresse à… ». Chaque note complète le profil, et un achat rejoint ce que la personne possède.
- **Des cadeaux demandés** : depuis l'accueil, chacun note ce qu'il aimerait recevoir, ou tu le notes pour lui. Une idée vague suffit. Pour un objet précis, on ajoute un lien et un prix : le nom, le prix et l'image sont lus sur la page quand le site le permet. Chaque demande se modifie ensuite en entier. Ces demandes s'affichent en tête des idées. La personne ne sait pas si quelqu'un s'en occupe.
- **Des critères pour un cadeau réussi** : sur une demande ou une idée gardée, note ce qui compte (« accoudoirs réglables », « moins de 60 cm de large »). Les proches les ont sous les yeux au moment d'acheter. Ceux que tu ajoutes pour quelqu'un ne lui sont jamais montrés.
- **Un profil qui se remplit tout seul** : demandes, objets possédés, cartes et notes révèlent des goûts. L'IA reconnaît la catégorie, le genre, la marque ou la série ; sans IA, les mots courants sont reconnus. Une déduction ne contredit jamais un « non ».
- **Un âge estimé, jamais demandé** : il est déduit des goûts, pour éviter le trop enfantin et le trop ardu. Il se corrige d'un clic.
- **Des idées sans doublon** : occasion, budget, genre de cadeau, précision libre. Les objets possédés, les idées déjà vues et les cadeaux déjà offerts sont retirés par le serveur, sans compter sur la mémoire de l'IA.
- **Des idées qui s'ajustent** : sur une idée, demande « moins cher », « plus original » ou « à faire ensemble », ou écarte-la en disant pourquoi. À cinq jours ou moins d'une fête, « Sans livraison » se coche tout seul : magasin, bon à imprimer ou fait maison.
- **Les fêtes d'un coup d'œil** : une page montre qui a son cadeau pour Noël et les anniversaires, à quelle étape (choisi, acheté, emballé, offert), et ce que tu as dépensé. La vue « Budget » donne le détail par fête et par proche.
- **« Ça lui a plu ? »** : après la fête, ta réponse confirme des goûts et guide les idées suivantes.
- **Le mot qui va avec** : un brouillon de carte à reprendre, copier ou imprimer, avec un « Bon pour » si besoin.
- **À plusieurs** : les proches partagent notes et idées, et voient qui s'occupe de quel cadeau. Un gros cadeau peut s'offrir en commun, chacun indiquant sa part.
- **Répondre sans compte** : un lien ouvre une question et dix cartes à trier, pour une grand-mère ou un ado qui ne veut pas s'inscrire. Il vaut un mois et se désactive.
- **Une phrase suffit** : sur l'accueil, tape « Papa a parlé d'un couteau japonais », et GiftFinder comprend de qui et de quoi il s'agit. Sans réseau, la note attend sur l'appareil et part au retour de la connexion.
- **Un papier cadeau par personne** : ses motifs viennent de ses goûts, et il se remplit avec le profil.

Sur téléphone, GiftFinder s'installe comme une application (PWA). Sur Android, avec Chrome ou Edge : menu du compte, « Installer l'application ». Sur iPhone ou iPad, avec Safari : Partager, puis « Sur l'écran d'accueil ». L'adresse doit être en https. Thème sombre ou clair au choix.

| Trier des cartes | Les goûts |
| --- | --- |
| ![Une carte à trier](docs/cartes.png) | ![L'arbre des goûts](docs/gouts.png) |

## Les surprises restent des surprises

Une personne qui relie son compte à son profil ne reçoit du serveur que ce qu'elle a écrit elle-même. Les goûts ajoutés par ses proches, leurs notes, les objets qu'ils ont signalés et toutes les idées lui restent invisibles. Le filtre est côté serveur, et un test le vérifie.

**Entre proches aussi.** Sur une idée que tu as ajoutée, « Qui la voit » la réserve aux personnes que tu coches, ou à toi seul : utile quand un frère ou une sœur risque de vendre la mèche. Les autres ne la reçoivent pas du serveur, ni dans les listes, ni dans la recherche, ni dans les totaux, et qui rejoint le profil plus tard non plus. Qui s'en occupe ou participe à un cadeau commun la voit toujours. Comme les autres ne la voient pas, ils peuvent avoir la même idée de leur côté.

Le lien pour répondre sans compte suit la même règle. Les réponses sont notées comme venant de la personne : ne l'envoie qu'à elle.

Pour pouvoir noter sans réseau, l'appareil garde les prénoms de tes proches et les notes en attente. La déconnexion les efface.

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

Dans **Administration**, « Ajouter un moteur » : le moteur sert alors à toute l'instance, avec une limite d'appels par personne et un budget mensuel réglables. Chacun peut aussi brancher sa propre clé dans **Mon compte**. Elle sert alors en premier. Les inscriptions peuvent être fermées, ouvertes, ou ouvertes avec clé IA personnelle (sans accès aux moteurs de l'instance) ; ce droit se change ensuite pour chaque personne dans « Comptes ». Les clés sont chiffrées dans la base et ne reviennent jamais au navigateur.

Une fois la clé collée, la liste des modèles est lue chez le fournisseur et le prix s'affiche dès qu'un modèle est choisi. Les fournisseurs ne donnent pas leurs prix par API : ils viennent du catalogue public d'OpenRouter, relu une fois par jour sans clé ni donnée personnelle (`PRICES_URL=` pour s'en passer). Un modèle absent du catalogue ou un serveur libre s'affiche en « tarif inconnu » : le prix peut alors se saisir à la main.

Ce qui part chez le fournisseur choisi : le lien de parenté, l'âge estimé, les goûts, les objets, les cadeaux demandés et leurs critères, les idées passées avec leur raison de refus ou leur accueil, les notes et ta demande. Pour écrire un mot, seulement le lien de parenté, le cadeau, la raison du choix et tes propres notes. Le prénom de la personne est remplacé avant l'envoi. Les autres noms écrits dans une note partent tels quels.

Avec les modèles Claude récents, GiftFinder active le modèle de secours de l'API d'Anthropic : si un modèle refuse une demande, un autre y répond.

## Envoyer des e-mails (facultatif)

Dans **Administration**, section « E-mail (Mailgun) » : un guide pas à pas explique où créer le domaine d'envoi et la clé API, quoi saisir, et un bouton envoie un message d'essai à ton adresse. La clé est chiffrée dans la base. Sans cela, l'application n'envoie jamais d'e-mail.

Une fois l'envoi configuré, renseigne aussi **l'adresse publique** de l'application (champ du même panneau) : elle sert aux liens des e-mails. Chaque personne peut alors demander ses rappels d'anniversaires et de fêtes par e-mail dans Mon compte (aucun envoi par défaut, confirmation par lien, désinscription en un clic).

## Participation aux statistiques

À sa première visite, l'administrateur voit un écran qui lui demande si son instance peut être comptée. Sans son accord, rien n'est envoyé. S'il accepte, l'instance envoie une fois par semaine à [ping.zrx.one](https://ping.zrx.one/) : un numéro tiré au hasard, le nom et la version de l'application, le nombre de comptes et le nombre de comptes actifs depuis 30 jours. Aucun nom, aucune adresse, aucun contenu.

Le choix se change à tout moment dans **Administration**, « Participation » ; l'instance est alors retirée des chiffres. `TELEMETRY_URL=` (vide) supprime la question et tout envoi.

## Moteurs de recherche

Seule la page d'accueil est publique : elle porte un titre, une description, des données structurées et `robots.txt`. Renseigne **l'adresse publique** (Administration, section « E-mail ») pour ajouter l'adresse canonique, l'image d'aperçu des liens et `sitemap.xml`. `robots.txt` et `sitemap.xml` ne sont lus que si l'application est à la racine d'un domaine ; sous un sous-chemin, déclare le plan du site dans les outils du moteur de recherche.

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
