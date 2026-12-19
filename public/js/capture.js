// La barre de saisie de l'accueil : une phrase, et l'application comprend de qui et de quoi il s'agit.
import { state } from './state.js';
import { esc, icon, $, busy, de, listWords, verbAnd } from './ui.js';
import { learnedLine, readAgain, tellLearned } from './notes.js';
import { wishFields, bindWish } from './wish.js';
import { parsePhrase } from './parse.js';
import { forget, pending, send } from './outbox.js';

const THEIRS = { talked: 'a parlé de', wish: 'voudrait recevoir', likes: 's’intéresse à', bought: 'a acheté ou reçu', dislikes: 'n’aime pas, ou plus', idea: 'j’ai une idée', other: 'à savoir' };
const MINE = { wish: 'j’aimerais recevoir', likes: 'je m’intéresse à', bought: 'j’ai acheté ou reçu', dislikes: 'je n’aime pas, ou plus' };
const today = () => new Date(Date.now() - new Date().getTimezoneOffset() * 60_000).toISOString().slice(0, 10);

/** people : proches, self : son propre profil. onPerson, onWishes : appelés quand un profil ou ses demandes changent. onSort : bouton de tri des cartes à côté du champ. */
export function mountCapture(box, { people, self, onPerson = () => {}, onWishes = () => {}, onSort = null }) {
  const only = people.length === 1 ? people[0].id : people.length ? null : 'me';
  box.innerHTML = `<form class="jot" autocomplete="off">
      <label class="jot-ask" for="jot-text">${people.length ? 'Quelque chose à retenir ?' : 'Et toi, qu’est-ce qui te ferait plaisir ?'}</label>
      <div class="jot-row">
        <div class="jot-line">
          <input id="jot-text" name="text" maxlength="600" enterkeyhint="send" required placeholder="${esc(people.length ? `${people[0].name} a parlé d’un couteau japonais` : 'J’aimerais recevoir un vélo')}">
          <button class="btn btn-main">Noter</button>
        </div>
        ${people.length ? `<button type="button" class="btn jot-sort" data-mine>${icon('heart')}Mes intérêts</button>` : ''}
        ${onSort ? `<button type="button" class="btn jot-sort" data-sort>${icon('cards')}Trier des cartes</button>` : ''}
      </div>
      <div class="jot-read" hidden>
        <label class="sr" for="jot-who">De qui parles-tu ?</label>
        <select id="jot-who" name="who"><option value="">De qui parles-tu ?</option>${people.map((p) => `<option value="${p.id}">${esc(p.name)}</option>`).join('')}<option value="me">Moi</option></select>
        <label class="sr" for="jot-kind">Ce que tu veux noter</label>
        <select id="jot-kind" name="kind"></select>
        <b class="jot-what"></b>
      </div>
      ${wishFields()}
      <p class="jot-out" role="status"></p>
      <ul class="waiting" data-waiting></ul>
    </form>`;
  const form = $('form', box);
  const out = $('.jot-out', form);
  const line = $('.jot-read', form);
  const { text, who, kind } = form.elements;
  const wish = bindWish(form, 'text');
  // Choisi à la main : la phrase ne le change plus, jusqu'à l'envoi.
  let fixed = {};
  let what = '';

  const kinds = (value) => {
    const list = who.value === 'me' ? MINE : THEIRS;
    const next = Object.hasOwn(list, value) ? value : who.value === 'me' ? 'wish' : 'other';
    kind.innerHTML = Object.entries(list).map(([k, label]) => `<option value="${k}">${label}</option>`).join('');
    kind.value = next;
  };
  function understand() {
    const r = parsePhrase(text.value, people);
    if (!fixed.who) who.value = r.who || only || '';
    kinds(fixed.kind ? kind.value : r.kind || 'other');
    what = r.text;
    $('.jot-what', form).textContent = what;
    line.hidden = !text.value.trim() && !$('.wish-more', form).open;
    wish.show(kind.value === 'wish' && !line.hidden);
  }
  text.addEventListener('input', understand);
  who.addEventListener('change', () => {
    fixed.who = true;
    who.setCustomValidity('');
    understand();
  });
  kind.addEventListener('change', () => {
    fixed.kind = true;
    understand();
  });
  // Un clic : ce qui est tapé est un centre d'intérêt de soi-même, rangé tout seul dans l'arbre des goûts.
  // Le mode reste actif après l'envoi : on peut enchaîner plusieurs centres d'intérêt.
  let mine = false;
  const pinMine = () => {
    fixed = { who: true, kind: true };
    who.value = 'me';
    kinds('likes');
    understand();
  };
  $('[data-mine]', form)?.addEventListener('click', () => {
    mine = true;
    text.placeholder = 'airsoft, cuisine japonaise, jardinage…';
    $('.jot-ask', form).textContent = 'Qu’est-ce qui t’intéresse ?';
    pinMine();
    text.focus();
  });
  $('[data-sort]', form)?.addEventListener('click', () => {
    onSort(text.value.trim() || fixed.who ? who.value : '');
  });

  const waiting = () => {
    $('[data-waiting]', form).innerHTML = pending()
      .map((x) => `<li><span>${esc(x.label)}<small>${x.error ? esc(x.error) : 'Attend le réseau, gardé sur cet appareil.'}</small></span><button type="button" class="icon-btn" data-forget="${x.ref}" aria-label="Abandonner : ${esc(x.label)}">${icon('x')}</button></li>`)
      .join('');
  };
  waiting();
  $('[data-waiting]', form).addEventListener('click', (e) => {
    const b = e.target.closest('[data-forget]');
    if (!b) return;
    forget(b.dataset.forget);
    waiting();
  });

  const clear = () => {
    wish.reset();
    text.value = '';
    fixed = {};
    understand();
    if (mine) pinMine();
    text.focus();
  };
  const tell = (html) => {
    out.dataset.turn = Number(out.dataset.turn || 0) + 1;
    out.innerHTML = html;
  };

  form.addEventListener('submit', (e) => {
    e.preventDefault();
    understand();
    if (!who.value) {
      line.hidden = false;
      who.focus();
      return tell('De qui parles-tu ? Choisis une personne dans la liste.');
    }
    const link = form.elements.url.value.trim();
    const k = kind.value;
    if (what.length < 2 && !(k === 'wish' && link)) return tell('Il manque la fin de la phrase.');
    const me = who.value === 'me';
    const p = me ? null : people.find((x) => x.id === who.value);
    const id = me ? self.id : p.id;
    const label = `${me ? 'Moi' : p.name}${k === 'idea' || k === 'other' ? '\u00a0:' : ''} ${verbAnd((me ? MINE : THEIRS)[k], what || link).join(k === 'idea' || k === 'other' ? ', ' : ' ')}`;
    return busy($('.btn-main', form), async () => {
      const body = k === 'wish' ? { ...wish.body(), title: what } : k === 'idea' ? { title: what } : me && k === 'likes' ? { label: what } : { kind: k, text: what, on: today() };
      const path = `/people/${id}/${k === 'wish' ? 'wishes' : k === 'idea' ? 'ideas/own' : me && k === 'likes' ? 'tastes/quick' : 'notes'}`;
      const r = await send(path, body, label);
      clear();
      if (r.queued) {
        tell('Pas de réseau : c’est gardé sur cet appareil, et partira tout seul à ton retour en ligne.');
        return waiting();
      }
      if (r.person && !me) onPerson(r.person);
      if (k === 'wish' && me) {
        onWishes(r.wishes);
        const base = self.followed ? 'Ajouté. Tes proches le verront en tête de leurs idées.' : `Ajouté. Personne ne complète encore ton profil : <a href="#/p/${id}/circle">invite un proche</a> pour qu’il le voie.`;
        return tellLearned(out, id, base, r);
      }
      if (k === 'wish') return tellLearned(out, id, `Ajouté aux cadeaux demandés. <a href="#/p/${id}/ideas">Voir les idées pour ${esc(p.name)}</a>.`, r, onPerson);
      if (k === 'idea') return tell(`Idée gardée. <a href="#/p/${id}/ideas">Voir les idées pour ${esc(p.name)}</a>.`);
      if (me && k === 'likes') {
        const names = r.added.map((x) => r.tastes.find((t) => t.id === x)?.label).filter(Boolean);
        const base = `Ajouté à tes goûts : ${listWords(names.map((n) => `<b>${esc(n)}</b>`))}. <a href="#/p/${id}/tastes">Voir mes goûts</a>.`;
        // Déjà dans l'arbre : rien de plus à comprendre.
        return r.added.some((x) => x.startsWith('c:')) ? tellLearned(out, id, base, {}) : tell(base);
      }
      const where = `Noté dans ${me ? 'ton carnet' : `le carnet ${esc(de(p.name))}`}.`;
      const ai = state.me.ai.available;
      tell(`${where} ${ai ? 'L’IA relit la note…' : learnedLine(r.note)}`);
      if (!ai) return undefined;
      const { turn } = out.dataset;
      const again = await readAgain(id, r.note);
      if (out.dataset.turn === turn) tell(`${where} ${learnedLine(again.note)}`);
      if (again.person && !me) onPerson(again.person);
      return undefined;
    });
  });
  understand();
  return { waiting, busy: () => !!text.value.trim() };
}
