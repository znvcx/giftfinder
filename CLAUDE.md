# GiftFinder : règles de travail

## Changelog (obligatoire)
- Chaque commit `feat` ou `fix` contient, dans le même commit, une entrée dans `public/changelog.json` :
  `node scripts/changelog.mjs "Résumé simple du changement"` puis `git add public/changelog.json`.
- Tout ajout de fonctionnalité ou modification visible est consigné, même petit. Un seul commit par sujet, une entrée par sujet.
- Une entrée décrit ce que l'utilisateur voit, en une phrase claire, sans jargon, à la deuxième personne (« ta », « tes »).
- Avant un push, vérifier que `git log origin/main..HEAD` ne contient aucun `feat`/`fix` sans entrée.
- Le numéro de version se donne à la publication : `node scripts/changelog.mjs --release X.Y.Z` (commit `chore: release vX.Y.Z`).
- Le contrôle est automatique : `.githooks/commit-msg` refuse un `feat`/`fix` sans changelog. Activation après un clone : `git config core.hooksPath .githooks`.

## Autres
- Vocabulaire : voir la mémoire du projet (jamais « adorer », dire « coup de cœur »). Un test vérifie les verbes bannis.
- Lancer `npm test` avant de commiter.
