// À propos : ce que fait l'application, qui voit quoi, ce qui part vers l'IA. Lisible sans compte.
import { state } from '../state.js';
import { esc, icon } from '../ui.js';
import { paper, MOTIFS, motif } from '../paper.js';

const REPO = 'https://github.com/znvcx/giftfinder';
const out = (href, label) => `<a href="${href}" target="_blank" rel="noopener noreferrer">${label}</a>`;
const NAMES = { 'jeux-video': 'Jeux vidéo', jeux: 'Jeux et jouets', lecture: 'Lecture', musique: 'Musique', ecran: 'Films et séries', sport: 'Sport', nature: 'Plein air et animaux', creation: 'Création', cuisine: 'Cuisine', mode: 'Mode et bien-être', maison: 'Maison', sciences: 'Sciences', sorties: 'Voyages et sorties', univers: 'Univers favoris', autres: 'Autres intérêts' };

const STAGES = [
  [{}, 'Au début, on ne sait rien.'],
  [{ musique: 2, nature: 2, lecture: 1 }, 'Quelques cartes triées.'],
  [{ musique: 12, nature: 8, lecture: 6, cuisine: 5, sorties: 4, creation: 3 }, 'Après quelques mois de notes.'],
];

export async function render(root) {
  const name = esc(state.about.name);
  const ai = state.me?.ai;
  root.innerHTML = `<article class="about">
    <h1 class="h1">À propos de ${name}</h1>
    <p class="lede">${name} retient ce que tes proches aiment et ce qu’ils ont déjà, puis t’aide à choisir un cadeau. Chaque personne a son papier cadeau, imprimé avec ses goûts.</p>

    <div class="stages">${STAGES.map(([m, t], i) => `<figure><div>${paper({ id: 'a-propos', palette: 5, motifs: m })}</div><figcaption>${t}</figcaption></figure>`).join('')}</div>
    <ul class="legend">${MOTIFS.map((m) => `<li>${motif(m, 'var(--encre)', 'var(--choix)')}${NAMES[m]}</li>`).join('')}</ul>

    <h2 class="h2">Comment les idées sont trouvées</h2>
    <p>Les goûts vont du plus large au plus fin : « Jeux vidéo », puis « Stratégie », puis « Stratégie au tour par tour », puis le nom d’un jeu. Un moteur d’IA lit ce profil et les notes du carnet, et propose des idées dans ton budget. ${name} retire ensuite lui-même tout ce qui ressemble à un objet déjà possédé, à une idée écartée ou à un cadeau déjà offert.</p>
    <p>Chaque ajout nourrit ce profil : une demande, un objet déjà possédé, une carte triée ou une note du carnet. Demander un jeu vidéo fait par exemple connaître son genre, sa console et sa série. Un goût mal deviné se corrige, se range ailleurs ou se supprime dans « Goûts », et une déduction ne remplace jamais un « non ».</p>
    <p>Sans moteur d’IA, les goûts sont reconnus à leurs mots, et les idées viennent d’un catalogue intégré, classé selon les goûts connus.</p>

    <h2 class="h2">L’âge n’est jamais demandé</h2>
    <p>Il est estimé d’après les goûts, pour éviter un cadeau trop enfantin ou trop ardu. Un enfant qui joue aux échecs et programme un robot recevra des idées à son niveau. C’est une estimation : tu peux la corriger d’un clic sur chaque fiche. Pour un anniversaire, seuls le jour et le mois sont gardés.</p>

    <h2 class="h2">Qui voit quoi</h2>
    <dl class="sees">
      <div><dt>Les proches qui complètent un profil</dt><dd>Tout : goûts, carnet, objets, idées, et qui s’occupe de quel cadeau.</dd></div>
      <div><dt>La personne concernée</dt><dd>Uniquement ce qu’elle a écrit elle-même. Ni les notes des autres, ni les goûts qu’ils ont ajoutés, ni aucune idée. Pour un cadeau qu’elle a demandé, rien ne lui dit si quelqu’un s’en occupe, ni si un proche y a ajouté des critères.</dd></div>
      <div><dt>Le moteur d’IA</dt><dd>Le lien de parenté, l’âge estimé, les goûts, les objets, les cadeaux demandés et leurs critères, les idées passées, les notes et ta demande. Le prénom de la personne est remplacé avant l’envoi ; les autres noms que tu écris dans une note partent tels quels.</dd></div>
      <div><dt>La recherche en ligne</dt><dd>Rien tant que tu ne cliques pas. « Chercher en ligne » ouvre Google avec le nom de l’idée. Aucun lien n’est affilié.</dd></div>
      <div><dt>Le site d’un cadeau demandé</dt><dd>Quand tu colles un lien, le serveur lit la page pour en tirer le nom, le prix et l’image, sans dire qui demande. L’image est copiée sur le serveur : ton navigateur ne contacte le site que si tu ouvres le lien.</dd></div>
      <div><dt>La personne qui gère cette instance</dt><dd>Elle administre la base de données, et pourrait donc la lire.</dd></div>
    </dl>
    ${ai ? `<p class="notice">${ai.available ? (ai.own ? 'En ce moment, tes demandes passent par ton propre moteur IA.' : 'En ce moment, tes demandes passent par le moteur IA de cette instance.') : 'En ce moment, rien n’est envoyé à une IA : les idées viennent du catalogue intégré.'}</p>` : ''}
    <p>Pas de publicité, pas de traceur, pas de script venu d’ailleurs.</p>

    <h2 class="h2">Le projet</h2>
    <p>${name} est un logiciel libre (licence MIT), petit frère de ${out('https://github.com/znvcx/moviefinder', 'MovieFinder')}. Polices : Anybody et Wix Madefor Text. Version ${esc(state.about.version)}.</p>
    <div class="row"><a class="btn" href="${REPO}" target="_blank" rel="noopener noreferrer">Lire le code${icon('external')}</a><a class="btn" href="${REPO}/issues" target="_blank" rel="noopener noreferrer">Signaler un problème${icon('external')}</a></div>
  </article>`;
}
