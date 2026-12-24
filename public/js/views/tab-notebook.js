// Les notes, dans « Ce que je sais » : ce qu'on remarque au fil du temps.
import { api } from '../api.js';
import { state } from '../state.js';
import { verbAnd, esc, icon, $, busy, confirmBox, dialog, menu, menuItem, plural, toast } from '../ui.js';
import { NOTE_LABELS, readAgain } from '../notes.js';
import { subHead } from './tab-profile.js';
import { photoStrip, openPhoto, pickPhoto, uploadPhoto } from '../photos.js';

const SHOWN = 5; // les plus récentes ; les autres s'ouvrent à la demande
const today = () => new Date(Date.now() - new Date().getTimezoneOffset() * 60_000).toISOString().slice(0, 10);

export async function mount(root, ctx) {
  const { id, self } = ctx;
  let { notes } = await api.get(`/people/${id}/notes`);
  const MINE = { bought: 'J’ai acheté ou reçu', talked: 'J’aimerais essayer', likes: 'Je m’intéresse à', dislikes: 'Je n’aime pas, ou plus,', other: 'À savoir :' };
  const THEIRS = { bought: 'a acheté ou reçu', talked: 'aimerait essayer', likes: 's’intéresse à', dislikes: 'n’aime pas, ou plus,', other: 'précise :' };
  /** Début de la phrase, selon qui parle et de qui. */
  const opening = (n) => (self ? MINE[n.kind] : `${ctx.p.name} ${n.bySelf ? THEIRS[n.kind] : NOTE_LABELS[n.kind].verb}`);
  let reading = null;
  let all = false;

  root.innerHTML = `${subHead(ctx, self ? 'Mes notes' : 'Notes', self ? 'Ce que tu veux garder en tête, ou dire à tes proches.' : 'Un achat, une envie lancée en passant : une phrase suffit.')}
    <form class="note-form">
      <p class="note-say">${self ? '' : `<b>${esc(ctx.p.name)}</b>`}
        <label class="sr" for="n-kind">Ce qui s’est passé</label>
        <select id="n-kind" name="kind">${Object.keys(NOTE_LABELS).map((k) => `<option value="${k}">${esc(self ? MINE[k] : NOTE_LABELS[k].verb)}</option>`).join('')}</select></p>
      <label class="sr" for="n-text">La note</label>
      <textarea id="n-text" name="text" rows="2" maxlength="600" required></textarea>
      <div class="row"><details class="note-date"><summary>C’était un autre jour</summary><input type="date" name="on" aria-label="Date de la note" value="${today()}" max="${today()}"></details><button class="btn">Noter</button></div>
    </form>
    <div class="note-log"></div>`;
  const form = $('.note-form', root);
  const log = $('.note-log', root);
  const hint = () => (form.text.placeholder = NOTE_LABELS[form.kind.value].hint);
  form.kind.addEventListener('change', hint);
  hint();

  const entry = (n) => {
    const d = new Date(`${n.on}T12:00:00`);
    const [verb, text] = verbAnd(opening(n), n.text);
    const learned = esc(n.learned.map((l) => `${l.type === 'own' ? 'Possède' : l.level < 0 ? 'N’aime pas' : 'Goût'} : ${l.label}`).join(', '));
    return `<li class="entry ${n.pinned ? 'entry-pinned' : ''}" data-note="${n.id}">
      <time datetime="${n.on}"><b>${d.getDate()}</b>${d.toLocaleDateString('fr-FR', { month: 'short' })}${d.getFullYear() !== new Date().getFullYear() ? ` ${d.getFullYear()}` : ''}</time>
      <div>${n.pinned ? `<p class="pin-label">${icon('pin')}Épinglée</p>` : ''}<p class="entry-text"><span>${esc(verb)}</span> ${esc(text)}</p>
        ${reading === n.id ? '<p class="entry-wait">L’IA relit la note…</p>' : ''}
        ${photoStrip(id, n.photos, { removable: n.mine || !self })}
        ${learned ? `<p class="entry-by">${learned}</p>` : ''}
        ${n.mine ? '' : `<p class="entry-by">${n.bySelf ? `Écrit par ${esc(ctx.p.name)} en personne` : `Noté par ${esc(n.author)}`}</p>`}</div>
      ${menu(
        [
          n.mine && menuItem('data-edit', 'pencil', 'Modifier'),
          menuItem('data-add-photo', 'camera', 'Ajouter une photo'),
          menuItem('data-pin', 'pin', n.pinned ? 'Ne plus épingler' : 'Épingler en haut'),
          ...(n.mine ? n.learned.map((l) => menuItem(`data-unlearn="${esc(l.id)}"`, 'x', `Retirer « ${l.label} » du profil`)) : []),
          n.mine && menuItem('data-del', 'trash', 'Supprimer', true),
        ],
        n.text
      )}</li>`;
  };
  const paint = () => {
    log.innerHTML = notes.length
      ? `<ol class="entries">${(all ? notes : notes.slice(0, SHOWN)).map(entry).join('')}</ol>${!all && notes.length > SHOWN ? `<button type="button" class="btn btn-sm" data-all>Voir les ${plural(notes.length - SHOWN, 'autre note', 'autres notes')}</button>` : ''}`
      : `<p class="hint-text">Aucune note pour l’instant.</p>`;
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
    busy($('.btn', form), async () => {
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
    if (b?.hasAttribute('data-all')) {
      all = true;
      return paint();
    }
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
        toast(n.pinned ? 'Note détachée.' : 'Note épinglée en haut de la liste.');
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
