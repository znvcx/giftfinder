// Onglet « Carnet » : ce qu'on remarque au fil du temps.
import { api } from '../api.js';
import { state } from '../state.js';
import { verbAnd, esc, icon, $, busy, confirmBox, dialog, toast } from '../ui.js';
import { NOTE_LABELS, readAgain } from '../notes.js';
import { photoStrip, openPhoto, pickPhoto, uploadPhoto } from '../photos.js';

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
    return `<li class="entry ${n.pinned ? 'entry-pinned' : ''}" data-note="${n.id}">
      <time datetime="${n.on}"><b>${d.getDate()}</b>${d.toLocaleDateString('fr-FR', { month: 'short' })}${d.getFullYear() !== new Date().getFullYear() ? ` ${d.getFullYear()}` : ''}${n.pinned ? '<span class="pin-label" title="Épinglée">★</span>' : ''}</time>
      <div><p class="entry-text"><span>${esc(verb)}</span> ${esc(text)}</p>
        ${reading === n.id ? '<p class="entry-wait">L’IA relit la note…</p>' : ''}
        ${photoStrip(id, n.photos, { removable: n.mine || !self })}
        ${learned ? `<p class="chips">${learned}</p>` : ''}
        ${n.mine ? '' : `<p class="entry-by">${n.bySelf ? `Écrit par ${esc(ctx.p.name)} en personne` : `Noté par ${esc(n.author)}`}</p>`}</div>
      <div class="entry-do">
        <button type="button" class="icon-btn" data-pin aria-label="${n.pinned ? 'Détacher la note' : 'Épingler la note'}" title="${n.pinned ? 'Détacher' : 'Épingler'}">${n.pinned ? '★' : '☆'}</button>
        <button type="button" class="icon-btn" data-add-photo aria-label="Ajouter une photo" title="Ajouter une photo">${icon('plus')}</button>
        ${n.mine ? `<button type="button" class="icon-btn" data-edit aria-label="Modifier cette note" title="Modifier">${icon('pencil')}</button>` : ''}
        ${n.mine ? `<button type="button" class="icon-btn" data-del aria-label="Supprimer cette note" title="Supprimer">${icon('trash')}</button>` : ''}
      </div></li>`;
  };
  const paint = () => {
    log.innerHTML = notes.length
      ? `<ol class="entries">${notes.map(entry).join('')}</ol>`
      : `<div class="empty-in"><p>Le carnet est vide. Une phrase suffit : un achat, une envie lancée en passant, un livre laissé de côté. Au moment de choisir un cadeau, tout sera là.</p></div>`;
  };
  paint();
  const sortNotes = () => notes.sort((a, b) => (b.pinned ? 1 : 0) - (a.pinned ? 1 : 0) || b.on.localeCompare(a.on));
  const swap = (r) => {
    notes = notes.map((n) => (n.id === r.note.id ? r.note : n));
    sortNotes();
    if (r.person) ctx.update(r.person);
    paint();
  };

  form.addEventListener('submit', (e) => {
    e.preventDefault();
    busy($('.btn-main', form), async () => {
      const r = await api.post(`/people/${id}/notes`, { kind: form.kind.value, text: form.text.value, on: form.on.value });
      form.text.value = '';
      notes = [r.note, ...notes];
      sortNotes();
      if (state.me.ai.available) reading = r.note.id;
      ctx.update(r.person);
      paint();
      form.text.focus();
      if (!reading) return;
      const again = await readAgain(id, r.note);
      reading = null;
      swap(again);
    });
  });
  log.addEventListener('click', async (e) => {
    const b = e.target.closest('button');
    if (b?.dataset.photoOpen) return openPhoto(id, b.dataset.photoOpen);
    const note = b?.closest('[data-note]')?.dataset.note;
    if (!note) return;
    if (b.dataset.photoDel) {
      return busy(b, async () => {
        await api.del(`/people/${id}/photos/${b.dataset.photoDel}`);
        const n = notes.find((x) => x.id === note);
        if (n) n.photos = (n.photos || []).filter((ph) => ph.id !== b.dataset.photoDel);
        paint();
        toast('Photo supprimée.');
      });
    }
    if (b.hasAttribute('data-add-photo')) {
      return pickPhoto(async (file) => {
        toast('Envoi de la photo…');
        const photo = await uploadPhoto(id, 'note', note, file);
        const n = notes.find((x) => x.id === note);
        if (n) n.photos = [...(n.photos || []), photo];
        paint();
        toast('Photo ajoutée.');
      });
    }
    if (b.hasAttribute('data-pin')) {
      const n = notes.find((x) => x.id === note);
      return busy(b, async () => {
        swap(await api.patch(`/people/${id}/notes/${note}`, { pinned: !n.pinned }));
        toast(n.pinned ? 'Note détachée.' : 'Note épinglée en haut du carnet.');
      });
    }
    if (b.hasAttribute('data-edit')) {
      const n = notes.find((x) => x.id === note);
      const d = dialog(
        `<h2 class="h2">Modifier la note</h2><form><label class="field"><span>Type</span><select name="kind">${Object.keys(NOTE_LABELS).map((k) => `<option value="${k}" ${k === n.kind ? 'selected' : ''}>${esc(self ? MINE[k] : NOTE_LABELS[k].verb)}</option>`).join('')}</select></label><label class="field"><span>Note</span><textarea name="text" rows="3" maxlength="600" required>${esc(n.text)}</textarea></label><label class="field"><span>Date</span><input type="date" name="on" value="${esc(n.on)}"></label><button class="btn btn-main">Enregistrer</button></form>`,
        'Modifier la note'
      );
      $('textarea', d).focus();
      $('form', d).addEventListener('submit', (ev) => {
        ev.preventDefault();
        const f = ev.currentTarget;
        busy($('button', f), async () => {
          swap(await api.patch(`/people/${id}/notes/${note}`, { kind: f.kind.value, text: f.text.value, on: f.on.value }));
          d.close();
          toast('Note modifiée.');
        });
      });
      return;
    }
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
