// Onglet « Partage » : qui complète ce profil, les invitations, et les réglages de la fiche.
import { api } from '../api.js';
import { esc, icon, $, agoDate, busy, de, listWords, toast, copyText, appUrl, confirmBox } from '../ui.js';
import { getCfg } from '../runtime-config.js';
import { PALETTES } from '../paper.js';
import { personForm, readPersonForm } from './person-form.js';

export async function mount(root, ctx) {
  const { id, self } = ctx;
  let { invites, guest } = await api.get(`/people/${id}/invites`);
  const others = self ? [] : ((await api.get('/home').catch(() => ({ people: [] }))).people || []).filter((x) => x.id !== id);
  let { circle, groups = [] } = ctx;
  let link = null;
  let guestUrl = '';
  const n = esc(ctx.p.name);

  root.innerHTML = '<div class="circle"></div>';
  const box = $('.circle', root);

  const inviteCard = (kind, title, text, action) => {
    const live = invites.find((i) => i.kind === kind);
    const shown = link?.kind === kind;
    const defaultShareSelf = live ? !!live.shareSelf : ctx.p.relation !== 'collegue';
    const inGroups = kind === 'claim' ? groups.filter((g) => g.included) : [];
    return `<section class="card" data-kind="${kind}"><h2 class="h2">${title}</h2><p>${text}</p>
      ${inGroups.length ? `<p class="after">En reliant son compte, ${n} recevra aussi une bannière sur son accueil pour rejoindre ${inGroups.map((g) => `« ${esc(g.name)} »`).join(', ')}.</p>` : ''}
      ${kind === 'claim' && !shown ? `<label class="tick"><input type="checkbox" data-share-self ${defaultShareSelf ? 'checked' : ''}><span>Lui donner aussi accès à mon propre profil<small>${n} verra ma fiche sur son étagère dès son inscription.</small></span></label>` : ''}
      ${shown ? `<div class="linkbox"><input readonly value="${esc(link.url)}" aria-label="Lien d’invitation"><button type="button" class="btn btn-main btn-sm" data-copy>${icon('copy')}Copier</button></div><p class="after">Valable 14 jours${kind === 'claim' ? ', pour une seule personne' : ''}. Envoie-le par le moyen que tu veux.</p>` : ''}
      <div class="row">${shown ? '' : `<button type="button" class="btn btn-main" data-invite>${live ? 'Créer un nouveau lien' : action}</button>`}${live || shown ? '<button type="button" class="link" data-cancel>Annuler l’invitation</button>' : ''}</div></section>`;
  };

  const groupsCard = () => {
    const adminGroups = groups.filter((g) => g.isOwner);
    const memberGroups = groups.filter((g) => !g.isOwner && g.included);
    if (!adminGroups.length && !memberGroups.length) {
      return `<section class="card"><h2 class="h2">Groupes partagés</h2>
        <p>Réunis ta famille ou un cercle d’amis dans un groupe pour que chacun voie les fiches des autres sans tout recréer.</p>
        <a class="btn" href="#/groups">${icon('users')}Créer un groupe</a></section>`;
    }
    return `<section class="card"><h2 class="h2">Groupes partagés</h2>
      ${
        adminGroups.length
          ? `<div class="group-toggles">${adminGroups
              .map(
                (g) =>
                  `<label class="tick"><input type="checkbox" data-toggle-group="${esc(g.id)}" ${g.included ? 'checked' : ''}><span>Inclure dans « ${esc(g.name)} »<small>${self ? 'Les membres du groupe verront ton profil.' : `Tous les membres du groupe verront la fiche ${esc(de(ctx.p.name))}.`}</small></span></label>`
              )
              .join('')}</div>`
          : ''
      }
      ${memberGroups.length ? `<p class="after">Partagé via ${listWords(memberGroups.map((g) => `« ${esc(g.name)} »`))} (seul l’administrateur du groupe peut modifier ses membres).</p>` : ''}
      <a class="btn btn-sm" href="#/groups">${icon('users')}Gérer les groupes</a></section>`;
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
            : (getCfg('enableGuestLinks', true) ? guestCard() : '') + inviteCard('claim', `Inviter ${n}`, `${n} pourra dire ce qui lui plaît et ce qui existe déjà à la maison, depuis son propre compte, sans jamais voir tes idées ni tes notes. Si ${n} a déjà un profil ici, les deux seront réunis : les proches de chaque côté partageront leurs notes et leurs idées.`, `Créer le lien pour ${n}`)
      }
      ${inviteCard('contribute', self ? 'Inviter tes proches' : 'Inviter un proche à t’aider', self ? 'Ils verront tes goûts et ce que tu as déjà, et pourront préparer leurs surprises entre eux.' : `Un frère, une amie, un grand-parent : à plusieurs, on connaît mieux ${n}. Vous partagerez notes, idées et réservations, ce qui évite aussi d’offrir deux fois la même chose.`, 'Créer un lien à partager')}
      ${groupsCard()}
      <section class="card"><h2 class="h2">${self ? 'Qui prépare tes cadeaux' : 'Qui complète ce profil'}</h2>
        ${circle.length ? `<ul class="people">${circle.map((m) => `<li data-user="${m.id}"><span>${esc(m.name)}${m.me ? ' (toi)' : ''}${m.owner && !self ? '<small>a créé le profil</small>' : ''}</span>${ctx.canManage && !m.me ? `<button type="button" class="link" data-remove>Retirer</button>` : ''}</li>`).join('')}</ul>` : '<p>Personne pour l’instant.</p>'}
      </section>
      <section class="card"><h2 class="h2">La fiche</h2>
        <form data-edit>${personForm(ctx.p, { relation: !self })}
          ${self ? '' : `<label class="tick"><input type="checkbox" name="pinned" ${ctx.p.pinned ? 'checked' : ''}><span>Épingler sur l’accueil<small>Place ce paquet en tête de ton étagère.</small></span></label>`}
          <fieldset class="field"><legend>Papier</legend><div class="papers">${PALETTES.map((c, i) => `<label title="${c.name}"><input type="radio" name="palette" value="${i}" ${i === ctx.p.palette ? 'checked' : ''}><span style="--bg:${c.bg};--a:${c.a}"></span><span class="sr">${c.name}</span></label>`).join('')}</div></fieldset>
          <button class="btn btn-main">Enregistrer</button></form>
        ${self ? '' : `<p class="leave"><button type="button" class="link link-danger" data-leave>${circle.length > 1 || ctx.p.claimed ? 'Quitter ce profil' : `Supprimer le profil ${esc(de(ctx.p.name))}`}</button></p>`}
      </section>
      ${
        !self && others.length
          ? `<section class="card"><h2 class="h2">Fusionner un doublon</h2><p>Tu as créé deux fiches pour ${n} ? Regroupe les goûts, notes, objets et idées d’une autre fiche dans celle-ci.</p>
          <form class="row" data-merge><label class="sr" for="merge-src">Fiche à absorber</label><select id="merge-src" name="sourceId"><option value="">Choisir une fiche…</option>${others.map((x) => `<option value="${esc(x.id)}">${esc(x.name)}</option>`).join('')}</select><button class="btn">Fusionner ici</button></form></section>`
          : ''
      }`;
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
        const shareSelf = kind === 'claim' ? !!$('[data-share-self]', b.closest('[data-kind]'))?.checked : false;
        const r = await api.post(`/people/${id}/invites`, { kind, shareSelf });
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
  box.addEventListener('submit', async (e) => {
    e.preventDefault();
    const f = e.target;
    if (f.matches('[data-merge]')) {
      const srcId = f.sourceId.value;
      const src = others.find((x) => x.id === srcId);
      if (!src) return;
      if (!(await confirmBox(`Fusionner « ${src.name} » dans « ${ctx.p.name} » ? Toutes ses données seront transférées ici et la fiche en double sera supprimée.`, 'Fusionner'))) return;
      return busy($('button', f), async () => {
        await api.post(`/people/${id}/merge`, { sourceId: srcId });
        toast('Fiches fusionnées.');
        location.reload();
      });
    }
    busy($('.btn-main', f), async () => {
      const { person } = await api.patch(`/people/${id}`, { ...readPersonForm(f), palette: Number(f.palette.value), ...(f.pinned ? { pinned: f.pinned.checked } : {}) });
      ctx.update(person);
      paint();
      toast('Enregistré.');
    });
  });
  box.addEventListener('change', async (e) => {
    const cb = e.target.closest('[data-toggle-group]');
    if (!cb) return;
    const gid = cb.dataset.toggleGroup;
    const g = groups.find((x) => x.id === gid);
    if (!g) return;
    const add = cb.checked;
    if (!add && !self) {
      const ok = await confirmBox(`Retirer ${ctx.p.name} du groupe « ${g.name} » ? Ses accès liés uniquement à ce groupe seront retirés.`, 'Retirer');
      if (!ok) {
        cb.checked = true;
        return;
      }
    }
    cb.disabled = true;
    try {
      if (add) await api.post(`/groups/${gid}/people`, { personId: id });
      else await api.del(`/groups/${gid}/people/${id}`);
      ({ circle, groups } = await api.get(`/people/${id}`));
      ctx.circle = circle;
      ctx.groups = groups;
      paint();
      toast(add ? `Ajouté au groupe « ${g.name} ».` : `Retiré du groupe « ${g.name} ».`);
    } catch (err) {
      cb.checked = !add;
      toast(err?.message || String(err), { kind: 'error' });
    } finally {
      cb.disabled = false;
    }
  });
}
