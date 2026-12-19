// Onglet « Carnet » : ce qu'on remarque au fil du temps.
import { api } from '../api.js';
import { state } from '../state.js';
import { verbAnd, esc, icon, $, busy, confirmBox, toast } from '../ui.js';
import { NOTE_LABELS, readAgain } from '../notes.js';

const today = () => new Date(Date.now() - new Date().getTimezoneOffset() * 60_000).toISOString().slice(0, 10);

export async function mount(root, ctx) {
  const { id, self } = ctx;
  let { notes } = await api.get(`/people/${id}/notes`);
  const MINE = { bought: 'J’ai acheté ou reçu', talked: 'J’aimerais essayer', likes: 'Je m’intéresse à', dislikes: 'Je n’aime pas, ou plus,', other: 'À savoir :' };
  const THEIRS = { bought: 'a acheté ou reçu', talked: 'aimerait essayer', likes: 's’intéresse à', dislikes: 'n’aime pas, ou plus,', other: 'précise :' };
  /** Début de la phrase, selon qui parle et de qui. */
  const opening = (n) => (self ? MINE[n.kind] : `${ctx.p.name} ${n.bySelf ? THEIRS[n.kind] : NOTE_LABELS[n.kind].verb}`);
  let reading = null;

  root.innerHTML = `
    <form class="note-form">
      <p class="note-say">${self ? '' : `<b>${esc(ctx.p.name)}</b>`}
        <label class="sr" for="n-kind">Ce qui s’est passé</label>
        <select id="n-kind" name="kind">${Object.keys(NOTE_LABELS).map((k) => `<option value="${k}">${esc(self ? MINE[k] : NOTE_LABELS[k].verb)}</option>`).join('')}</select></p>
      <label class="sr" for="n-text">La note</label>
      <textarea id="n-text" name="text" rows="2" maxlength="600" required></textarea>
      <div class="row"><label class="field field-date"><span>Le</span><input type="date" name="on" value="${today()}" max="${today()}"></label><button class="btn btn-main">Noter</button></div>
    </form>
    <div class="log"></div>`;
  const form = $('.note-form', root);
  const log = $('.log', root);
  const hint = () => (form.text.placeholder = NOTE_LABELS[form.kind.value].hint);
  form.kind.addEventListener('change', hint);
  hint();

  const entry = (n) => {
    const d = new Date(`${n.on}T12:00:00`);
    const [verb, text] = verbAnd(opening(n), n.text);
    const learned = n.learned.map((l) => `<span class="chip chip-${l.type === 'own' ? 'own' : l.level < 0 ? 'no' : 'yes'}">${l.type === 'own' ? 'Possède : ' : l.level < 0 ? 'N’aime pas : ' : 'Goût : '}${esc(l.label)}${n.mine ? `<button type="button" data-unlearn="${esc(l.id)}" aria-label="Retirer ${esc(l.label)} du profil">${icon('x')}</button>` : ''}</span>`).join('');
    return `<li class="entry" data-note="${n.id}">
      <time datetime="${n.on}"><b>${d.getDate()}</b>${d.toLocaleDateString('fr-FR', { month: 'short' })}${d.getFullYear() !== new Date().getFullYear() ? ` ${d.getFullYear()}` : ''}</time>
      <div><p class="entry-text"><span>${esc(verb)}</span> ${esc(text)}</p>
        ${reading === n.id ? '<p class="entry-wait">L’IA relit la note…</p>' : ''}
        ${learned ? `<p class="chips">${learned}</p>` : ''}
        ${n.mine ? '' : `<p class="entry-by">${n.bySelf ? `Écrit par ${esc(ctx.p.name)} en personne` : `Noté par ${esc(n.author)}`}</p>`}</div>
      ${n.mine ? `<button type="button" class="icon-btn" data-del aria-label="Supprimer cette note">${icon('trash')}</button>` : ''}</li>`;
  };
  const paint = () => {
    log.innerHTML = notes.length
      ? `<ol class="entries">${notes.map(entry).join('')}</ol>`
      : `<div class="empty-in"><p>Le carnet est vide. Une phrase suffit : un achat, une envie lancée en passant, un livre laissé de côté. Au moment de choisir un cadeau, tout sera là.</p></div>`;
  };
  paint();
  const swap = (r) => {
    notes = notes.map((n) => (n.id === r.note.id ? r.note : n));
    if (r.person) ctx.update(r.person);
    paint();
  };

  form.addEventListener('submit', (e) => {
    e.preventDefault();
    busy($('.btn-main', form), async () => {
      const r = await api.post(`/people/${id}/notes`, { kind: form.kind.value, text: form.text.value, on: form.on.value });
      form.text.value = '';
      notes = [r.note, ...notes].sort((a, b) => b.on.localeCompare(a.on));
      if (state.me.ai.available) reading = r.note.id;
      ctx.update(r.person);
      paint();
      if (!reading) return;
      const again = await readAgain(id, r.note);
      reading = null;
      swap(again);
    });
  });
  log.addEventListener('click', async (e) => {
    const b = e.target.closest('button');
    const note = b?.closest('[data-note]')?.dataset.note;
    if (!note) return;
    if (b.dataset.unlearn) busy(b, async () => swap(await api.del(`/people/${id}/notes/${note}/learned/${encodeURIComponent(b.dataset.unlearn)}`)));
    else if (b.hasAttribute('data-del') && (await confirmBox('Supprimer cette note ? Ce qu’elle a appris au profil y reste.', 'Supprimer la note')))
      busy(b, async () => {
        await api.del(`/people/${id}/notes/${note}`);
        notes = notes.filter((n) => n.id !== note);
        paint();
        toast('Note supprimée.');
      });
  });
}
