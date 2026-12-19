// Onglet « Partage » : qui complète ce profil, les invitations, et les réglages de la fiche.
import { api } from '../api.js';
import { esc, icon, $, agoDate, busy, de, toast, copyText, appUrl, confirmBox } from '../ui.js';
import { PALETTES } from '../paper.js';
import { personForm, readPersonForm } from './person-form.js';

export async function mount(root, ctx) {
  const { id, self } = ctx;
  let { invites, guest } = await api.get(`/people/${id}/invites`);
  let { circle } = ctx;
  let link = null;
  let guestUrl = '';
  const n = esc(ctx.p.name);

  root.innerHTML = '<div class="circle"></div>';
  const box = $('.circle', root);

  const inviteCard = (kind, title, text, action) => {
    const live = invites.find((i) => i.kind === kind);
    const shown = link?.kind === kind;
    return `<section class="card" data-kind="${kind}"><h2 class="h2">${title}</h2><p>${text}</p>
      ${shown ? `<div class="linkbox"><input readonly value="${esc(link.url)}" aria-label="Lien d’invitation"><button type="button" class="btn btn-main btn-sm" data-copy>${icon('copy')}Copier</button></div><p class="after">Valable 14 jours${kind === 'claim' ? ', pour une seule personne' : ''}. Envoie-le par le moyen que tu veux.</p>` : ''}
      <div class="row">${shown ? '' : `<button type="button" class="btn btn-main" data-invite>${live ? 'Créer un nouveau lien' : action}</button>`}${live || shown ? '<button type="button" class="link" data-cancel>Annuler l’invitation</button>' : ''}</div></section>`;
  };

  const guestCard = () => `<section class="card"><h2 class="h2">Demander à ${n}, sans compte</h2>
      <p>Un lien ouvre une question et dix cartes à trier. Deux minutes, rien à installer, et ${n} ne voit aucune de tes idées.</p>
      ${guestUrl ? `<div class="linkbox"><input readonly value="${esc(guestUrl)}" aria-label="Lien pour répondre sans compte"><button type="button" class="btn btn-main btn-sm" data-guest-copy>${icon('copy')}Copier</button></div><p class="after">Valable un mois. Envoie-le seulement à ${n} : les réponses seront notées comme venant de sa part.</p>` : guest ? `<p class="after">${guest.usedAt ? `Des réponses sont arrivées le ${esc(agoDate(guest.usedAt))}.` : 'Un lien est en attente de réponse.'}</p>` : ''}
      <div class="row">${guestUrl ? '' : `<button type="button" class="btn btn-main" data-guest>${guest ? 'Créer un nouveau lien' : 'Créer le lien'}</button>`}${guest || guestUrl ? '<button type="button" class="link" data-guest-off>Désactiver le lien</button>' : ''}</div></section>`;

  const paint = () => {
    box.innerHTML = `
      ${
        self
          ? ''
          : ctx.p.claimed
            ? `<section class="card"><h2 class="h2">${n} a relié son compte</h2><p>${n} complète ses goûts de son côté. Ce que tu écris ici, tes idées et tes réservations lui restent invisibles.</p></section>`
            : guestCard() + inviteCard('claim', `Inviter ${n}`, `${n} pourra dire ce qui lui plaît et ce qui existe déjà à la maison, depuis son propre compte, sans jamais voir tes idées ni tes notes. Si ${n} a déjà un profil ici, les deux seront réunis : les proches de chaque côté partageront leurs notes et leurs idées.`, `Créer le lien pour ${n}`)
      }
      ${inviteCard('contribute', self ? 'Inviter tes proches' : 'Inviter un proche à t’aider', self ? 'Ils verront tes goûts et ce que tu as déjà, et pourront préparer leurs surprises entre eux.' : `Un frère, une amie, un grand-parent : à plusieurs, on connaît mieux ${n}. Vous partagerez notes, idées et réservations, ce qui évite aussi d’offrir deux fois la même chose.`, 'Créer un lien à partager')}
      <section class="card"><h2 class="h2">${self ? 'Qui prépare tes cadeaux' : 'Qui complète ce profil'}</h2>
        ${circle.length ? `<ul class="people">${circle.map((m) => `<li data-user="${m.id}"><span>${esc(m.name)}${m.me ? ' (toi)' : ''}${m.owner && !self ? '<small>a créé le profil</small>' : ''}</span>${ctx.canManage && !m.me ? `<button type="button" class="link" data-remove>Retirer</button>` : ''}</li>`).join('')}</ul>` : '<p>Personne pour l’instant.</p>'}
      </section>
      <section class="card"><h2 class="h2">La fiche</h2>
        <form data-edit>${personForm(ctx.p, { relation: !self })}
          <fieldset class="field"><legend>Papier</legend><div class="papers">${PALETTES.map((c, i) => `<label title="${c.name}"><input type="radio" name="palette" value="${i}" ${i === ctx.p.palette ? 'checked' : ''}><span style="--bg:${c.bg};--a:${c.a}"></span><span class="sr">${c.name}</span></label>`).join('')}</div></fieldset>
          <button class="btn btn-main">Enregistrer</button></form>
        ${self ? '' : `<p class="leave"><button type="button" class="link link-danger" data-leave>${circle.length > 1 || ctx.p.claimed ? 'Quitter ce profil' : `Supprimer le profil ${esc(de(ctx.p.name))}`}</button></p>`}
      </section>`;
  };
  paint();

  box.addEventListener('click', async (e) => {
    const b = e.target.closest('button');
    const kind = b?.closest('[data-kind]')?.dataset.kind;
    if (!b) return;
    if (b.hasAttribute('data-guest'))
      busy(b, async () => {
        guestUrl = appUrl((await api.post(`/people/${id}/guest`)).path);
        paint();
        $('.linkbox input', box).select();
      });
    else if (b.hasAttribute('data-guest-copy')) toast((await copyText(guestUrl)) ? 'Lien copié.' : 'La copie est bloquée par le navigateur : sélectionne le lien et copie-le à la main.');
    else if (b.hasAttribute('data-guest-off'))
      busy(b, async () => {
        await api.del(`/people/${id}/guest`);
        guest = null;
        guestUrl = '';
        paint();
        toast('Le lien ne marche plus. Les réponses déjà données restent.');
      });
    else if (b.hasAttribute('data-invite'))
      busy(b, async () => {
        const r = await api.post(`/people/${id}/invites`, { kind });
        invites = [...invites.filter((i) => i.kind !== kind), r];
        link = { kind, url: appUrl(r.path) };
        paint();
        const field = $(`[data-kind="${kind}"] .linkbox input`, box);
        field.focus();
        field.select();
      });
    else if (b.hasAttribute('data-copy')) toast((await copyText(link.url)) ? 'Lien copié.' : 'La copie est bloquée par le navigateur : sélectionne le lien et copie-le à la main.');
    else if (b.hasAttribute('data-cancel'))
      busy(b, async () => {
        await api.del(`/people/${id}/invites/${invites.find((i) => i.kind === kind).id}`);
        invites = invites.filter((i) => i.kind !== kind);
        if (link?.kind === kind) link = null;
        paint();
        toast('Invitation annulée : le lien ne marche plus.');
      });
    else if (b.hasAttribute('data-remove')) {
      const li = b.closest('[data-user]');
      const m = circle.find((x) => x.id === li.dataset.user);
      if (await confirmBox(`Retirer ${m.name} ? Ce profil ne lui sera plus accessible.`, 'Retirer'))
        busy(b, async () => {
          ({ circle } = await api.del(`/people/${id}/circle/${m.id}`));
          paint();
        });
    } else if (b.hasAttribute('data-leave')) {
      const alone = circle.length < 2 && !ctx.p.claimed;
      if (await confirmBox(alone ? `Supprimer le profil ${de(ctx.p.name)} ? Goûts, notes et idées seront effacés pour de bon.` : `Quitter le profil ${de(ctx.p.name)} ? Il reste accessible aux autres.`, alone ? 'Supprimer' : 'Quitter'))
        busy(b, async () => {
          await api.del(`/people/${id}`);
          toast(alone ? 'Profil supprimé.' : 'Tu as quitté ce profil.');
          location.hash = '#/';
        });
    }
  });
  box.addEventListener('submit', (e) => {
    e.preventDefault();
    const f = e.target;
    busy($('.btn-main', f), async () => {
      const { person } = await api.patch(`/people/${id}`, { ...readPersonForm(f), palette: Number(f.palette.value) });
      ctx.update(person);
      paint();
      toast('Enregistré.');
    });
  });
}
