// À propos : ce que fait l'application, qui voit quoi, ce qui part vers l'IA. Lisible sans compte.
import { state } from '../state.js';
import { esc, icon } from '../ui.js';
import { paper, bow, palette, MOTIFS, motif } from '../paper.js';

const REPO = 'https://github.com/znvcx/giftfinder';
const out = (href, label) => `<a href="${href}" target="_blank" rel="noopener noreferrer">${label}</a>`;
const NAMES = {
  'video-games': 'Jeux vidéo',
  'games-toys': 'Jeux et jouets',
  reading: 'Lecture',
  music: 'Musique',
  screen: 'Films et séries',
  sports: 'Sport',
  nature: 'Plein air et animaux',
  crafts: 'Création',
  cooking: 'Cuisine',
  fashion: 'Mode et bien-être',
  home: 'Maison',
  science: 'Sciences',
  outings: 'Voyages et sorties',
  fandoms: 'Univers favoris',
  other: 'Autres intérêts',
};

const STAGES = [
  [{}, 'Au début, on ne sait rien.'],
  [{ music: 2, nature: 2, reading: 1 }, 'Quelques cartes triées.'],
  [{ music: 12, nature: 8, reading: 6, cooking: 5, outings: 4, crafts: 3 }, 'Après quelques mois de notes.'],
];

export async function render(root) {
  const name = esc(state.about.name);
  const ai = state.me?.ai;
  const heroPaper = { id: 'about-hero', palette: 0, motifs: { music: 9, reading: 7, cooking: 6, outings: 5, crafts: 4, nature: 3 } };
  const c = palette(heroPaper.palette);

  root.innerHTML = `<article class="about">
    <section class="about-hero">
      <div class="about-hero-copy">
        <p class="about-kicker">À propos de ${name}</p>
        <h1 class="h1">Des cadeaux qui tombent juste, sans jamais perdre le fil.</h1>
        <p class="lede">${name} retient ce que tes proches aiment et ce qu’ils ont déjà, puis t’aide à choisir un cadeau. Chaque personne a son papier cadeau, imprimé avec ses goûts.</p>
        <div class="about-actions">
          <a class="btn btn-main" href="#/">${state.me ? 'Voir mes proches' : 'Commencer'}</a>
          <a class="btn" href="#/changelog">Voir les nouveautés</a>
        </div>
      </div>
      <div class="about-parcel" style="--ribbon:${c.r}" aria-hidden="true">
        ${paper(heroPaper, { scale: 1.05 })}
        <span class="about-ribbon-h"></span>
        <span class="about-ribbon-v"></span>
        ${bow(heroPaper)}
      </div>
    </section>

    <section class="about-pillars">
      <div class="about-pillar">
        <span class="about-step">1</span>
        <h2 class="h3">Note au fil de l’eau</h2>
        <p>Une envie entendue au détour d’une conversation, un objet déjà possédé ou quelques cartes triées : chaque ajout enrichit le profil.</p>
      </div>
      <div class="about-pillar">
        <span class="about-step">2</span>
        <h2 class="h3">Des idées sans doublon</h2>
        <p>Un moteur d’IA (ou le catalogue intégré) propose selon les goûts et le budget. ${name} retire automatiquement ce qui est déjà là ou écarté.</p>
      </div>
      <div class="about-pillar">
        <span class="about-step">3</span>
        <h2 class="h3">À plusieurs, en secret</h2>
        <p>Partage un profil entre proches pour éviter les doublons. La personne concernée ne voit jamais tes notes, tes idées ni qui prépare quoi.</p>
      </div>
    </section>

    <section class="about-section">
      <h2 class="h2">Un papier qui raconte la personne</h2>
      <p class="about-lead">Les goûts vont du plus large au plus fin : « Jeux vidéo », puis « Stratégie », puis le nom d’un jeu. Plus on en sait, plus le papier se remplit.</p>
      <div class="stages">${STAGES.map(([m, t]) => `<figure><div>${paper({ id: 'about', palette: 5, motifs: m })}</div><figcaption>${t}</figcaption></figure>`).join('')}</div>
      <ul class="legend">${MOTIFS.map((m) => `<li>${motif(m, 'var(--encre)', 'var(--choix)')}<span>${NAMES[m]}</span></li>`).join('')}</ul>
    </section>

    <section class="about-section about-grid-2">
      <div class="about-card">
        <h2 class="h2">Comment les idées sont trouvées</h2>
        <p>Un moteur d’IA lit le profil de goûts et les notes, et propose des idées dans ton budget. ${name} retire ensuite lui-même tout ce qui ressemble à un objet déjà possédé, à une idée écartée ou à un cadeau déjà offert.</p>
        <p>Chaque ajout nourrit ce profil : une demande, un objet déjà possédé, une carte triée ou une note. Un goût mal deviné se corrige, se range ailleurs ou se supprime dans « Ce que je sais », et une déduction ne remplace jamais un « non ».</p>
        <p>Sans moteur d’IA, les goûts sont reconnus à leurs mots, et les idées viennent d’un catalogue intégré, classé selon les goûts connus.</p>
      </div>
      <div class="about-card">
        <h2 class="h2">L’âge n’est jamais demandé</h2>
        <p>Il est estimé d’après les goûts, pour éviter un cadeau trop enfantin ou trop ardu. Un enfant qui joue aux échecs et programme un robot recevra des idées à son niveau.</p>
        <p>C’est une simple estimation : tu peux la corriger d’un clic sur chaque fiche. Pour un anniversaire, seuls le jour et le mois sont gardés.</p>
      </div>
    </section>

    <section class="about-section">
      <h2 class="h2">Qui voit quoi</h2>
      <dl class="sees">
        <div><dt>Les proches qui complètent un profil</dt><dd>Presque tout : goûts, notes, objets, idées, qui s’occupe de quel cadeau, et la part de chacun dans un cadeau commun. Le prix que tu as payé, ton budget et le mot que tu prépares restent à toi.</dd></div>
        <div><dt>La personne qui répond sans compte</dt><dd>Son prénom, celui de la personne qui a envoyé le lien, et ses propres réponses. Rien d’autre. Le lien vaut un mois et se désactive dans « Partage et réglages ».</dd></div>
        <div><dt>La personne concernée</dt><dd>Uniquement ce qu’elle a écrit elle-même. Ni les notes des autres, ni les goûts qu’ils ont ajoutés, ni aucune idée. Pour un cadeau qu’elle a demandé, rien ne lui dit si quelqu’un s’en occupe, ni si un proche y a ajouté des critères.</dd></div>
        <div><dt>Le moteur d’IA</dt><dd>Le lien de parenté, l’âge estimé, les goûts, les objets, les cadeaux demandés et leurs critères, les idées passées et leur accueil, les notes et ta demande. Le prénom de la personne est remplacé avant l’envoi ; les autres noms que tu écris dans une note partent tels quels.</dd></div>
        <div><dt>La recherche en ligne</dt><dd>Rien tant que tu ne cliques pas. « Chercher en ligne » ouvre Google avec le nom de l’idée. Aucun lien n’est affilié.</dd></div>
        <div><dt>Le site d’un cadeau demandé</dt><dd>Quand tu colles un lien, le serveur lit la page pour en tirer le nom, le prix et l’image, sans dire qui demande. L’image est copiée sur le serveur : ton navigateur ne contacte le site que si tu ouvres le lien.</dd></div>
        <div><dt>Ton appareil</dt><dd>Pour noter sans réseau, il garde les prénoms de tes proches et les notes pas encore envoyées. Te déconnecter les efface.</dd></div>
        <div><dt>La personne qui gère cette instance</dt><dd>Elle administre la base de données, et pourrait donc la lire.</dd></div>
      </dl>
      ${ai ? `<p class="notice">${ai.available ? (ai.own ? 'En ce moment, tes demandes passent par ton propre moteur IA.' : 'En ce moment, tes demandes passent par le moteur IA de cette instance.') : 'En ce moment, rien n’est envoyé à une IA : les idées viennent du catalogue intégré.'}</p>` : ''}
      <p class="about-trust">Pas de publicité, pas de traceur, pas de script venu d’ailleurs. Si la personne qui l’administre l’a accepté, cette instance envoie chaque semaine sa version et son nombre de comptes à ping.zrx.one. Rien sur toi.</p>
    </section>

    <section class="about-section about-project">
      <div>
        <h2 class="h2">Le projet</h2>
        <p>${name} est un logiciel libre (licence MIT), petit frère de ${out('https://github.com/znvcx/moviefinder', 'MovieFinder')}. Polices : Anybody et Wix Madefor Text. <a href="#/changelog">Version ${esc(state.about.version)}</a>.</p>
      </div>
      <div class="about-actions">
        <a class="btn" href="${REPO}" target="_blank" rel="noopener noreferrer">Lire le code${icon('external')}</a>
        <a class="btn" href="#/changelog">Change Logs</a>
        <a class="btn" href="${REPO}/issues" target="_blank" rel="noopener noreferrer">Signaler un problème${icon('external')}</a>
      </div>
    </section>
  </article>`;
}
