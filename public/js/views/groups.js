// Groupes partagés (ex. « Famille ») : réunir les fiches d'un cercle sans doublon, et bannière d'invitation.
import { api } from '../api.js';
import { esc, icon, $, $$, busy, listWords, toast, dialog, confirmBox } from '../ui.js';

const FAMILY_RELATIONS = new Set(['conjoint', 'enfant', 'parent', 'fratrie', 'petit-enfant', 'grand-parent', 'famille']);

const STATUS_LABEL = {
  joined: 'membre du groupe',
  pending: 'invitation sur son accueil',
  declined: 'invitation ignorée',
};

/** Affiche les bannières d'invitation à un groupe (sur l'accueil comme sur la page Groupes). */
export function mountGroupInvites(box, invites, onJoined) {
  if (!invites?.length) {
    box.replaceChildren();
    return;
  }
  box.innerHTML = `<div class="group-banners">${invites
    .map(
      (inv) => `<section class="group-banner" data-group-invite="${esc(inv.id)}" aria-label="Invitation au groupe ${esc(inv.name)}">
        <div class="group-banner-body">
          <p class="group-banner-title">${icon('users')}<span><b>${esc(inv.from)}</b> partage le groupe <b>« ${esc(inv.name)} »</b> avec toi</span></p>
          <p class="group-banner-sub">${
            inv.people.length
              ? `Tu retrouveras ${esc(listWords(inv.people))} sur ton étagère pour préparer vos cadeaux sans doublon (ce que l’on prépare pour toi reste secret).`
              : 'Tu retrouveras les membres de ce groupe sur ton étagère (ce que l’on prépare pour toi reste secret).'
          }</p>
          ${
            inv.duplicates?.length
              ? `<div class="group-dups">${inv.duplicates
                  .map(
                    (d) =>
                      `<label class="tick"><input type="checkbox" data-merge-from="${esc(d.fromId)}" data-merge-into="${esc(d.intoId)}" checked><span>Fusionner ma fiche « ${esc(d.fromName)} » existante avec celle du groupe<small>Conserve tes notes et tes idées sur une seule fiche commune.</small></span></label>`
                  )
                  .join('')}</div>`
              : ''
          }
        </div>
        <div class="row row-tight">
          <button type="button" class="btn btn-main" data-join-group>Rejoindre</button>
          <button type="button" class="btn" data-decline-group>Ignorer</button>
        </div>
      </section>`
    )
    .join('')}</div>`;

  box.onclick = (e) => {
    const joinBtn = e.target.closest('[data-join-group]');
    const declineBtn = e.target.closest('[data-decline-group]');
    const card = (joinBtn || declineBtn)?.closest('[data-group-invite]');
    if (!card) return;
    const id = card.dataset.groupInvite;
    const inv = invites.find((x) => x.id === id);
    if (joinBtn) {
      const merges = $$('input[data-merge-from]:checked', card).map((el) => ({
        fromId: el.dataset.mergeFrom,
        intoId: el.dataset.mergeInto,
      }));
      busy(joinBtn, async () => {
        await api.post(`/groups/${id}/join`, { merges });
        toast(`Tu as rejoint le groupe « ${inv?.name || ''} ».`);
        await onJoined();
      });
    } else if (declineBtn) {
      busy(declineBtn, async () => {
        await api.post(`/groups/${id}/decline`);
        card.remove();
        if (!$('[data-group-invite]', box)) box.replaceChildren();
        toast('Invitation ignorée.');
      });
    }
  };
}

export async function render(root) {
  let data = await api.get('/groups');

  root.innerHTML = `<div class="narrow">
    <h1 class="h1">Groupes partagés</h1>
    <p class="lede">Réunis les fiches d’une famille ou d’un cercle d’amis : chaque personne qui relie son compte retrouve automatiquement les autres sur son étagère, sans doublon et sans jamais voir ses propres surprises.</p>
    <div data-invites></div>
    <div data-list></div>
    <section class="card" data-create-box></section>
  </div>`;

  const invitesBox = $('[data-invites]', root);
  const listBox = $('[data-list]', root);
  const createBox = $('[data-create-box]', root);

  const refresh = (next) => {
    data = next;
    paint();
  };

  const paint = () => {
    mountGroupInvites(invitesBox, data.invites, async () => refresh(await api.get('/groups')));

    listBox.innerHTML = data.groups.length
      ? data.groups
          .map((g) => {
            const inGroup = new Set(g.people.map((p) => p.id));
            const candidates = [
              ...(!inGroup.has(data.self.id) ? [{ id: data.self.id, label: `${data.self.name} (mon profil)` }] : []),
              ...data.people.filter((p) => !inGroup.has(p.id)).map((p) => ({ id: p.id, label: `${p.name}${p.relationLabel ? ` (${p.relationLabel})` : ''}` })),
            ];
            return `<section class="card" data-group="${esc(g.id)}">
              <div class="group-head">
                <div>
                  <h2 class="h2">${esc(g.name)}</h2>
                  <p class="after">${g.isOwner ? 'Tu administres ce groupe : toi seul peux y ajouter ou retirer des personnes.' : `Administré par ${esc(g.ownerName)}. Seul l’administrateur peut ajouter de nouvelles personnes.`}</p>
                </div>
                ${g.isOwner ? `<button type="button" class="btn btn-sm" data-rename>Renommer</button>` : ''}
              </div>
              ${
                g.people.length
                  ? `<ul class="people">${g.people
                      .map((p) => {
                        const status = p.isMe ? 'toi' : p.claimed ? STATUS_LABEL[p.memberStatus] || 'compte relié' : 'fiche sans compte';
                        return `<li data-person="${esc(p.id)}">
                          <span>${p.isMe ? esc(p.name) : `<a href="#/p/${esc(p.id)}">${esc(p.name)}</a>`}<small>${esc(status)}</small></span>
                          ${g.isOwner && !p.isMe ? `<button type="button" class="link" data-remove>Retirer</button>` : ''}
                        </li>`;
                      })
                      .join('')}</ul>`
                  : '<p>Aucune fiche dans ce groupe pour l’instant.</p>'
              }
              ${
                g.isOwner && candidates.length
                  ? `<form class="row" data-add-person>
                      <label class="sr" for="add-${esc(g.id)}">Ajouter une fiche au groupe</label>
                      <select id="add-${esc(g.id)}" name="personId">
                        <option value="">Ajouter une fiche existante…</option>
                        ${candidates.map((c) => `<option value="${esc(c.id)}">${esc(c.label)}</option>`).join('')}
                      </select>
                      <button class="btn">Ajouter</button>
                    </form>`
                  : ''
              }
              <p class="leave">
                ${
                  g.isOwner
                    ? `<button type="button" class="link link-danger" data-delete-group>Supprimer le groupe « ${esc(g.name)} »</button>`
                    : `<button type="button" class="link link-danger" data-leave-group>Quitter le groupe « ${esc(g.name)} »</button>`
                }
              </p>
            </section>`;
          })
          .join('')
      : '';

    const precheckFamily = !data.groups.length;
    createBox.innerHTML = `<h2 class="h2">${data.groups.length ? 'Créer un autre groupe' : 'Créer un premier groupe'}</h2>
      <form data-new-group>
        <label class="field"><span>Nom du groupe</span><input name="name" maxlength="50" required autocomplete="off" placeholder="Famille"></label>
        <fieldset class="field"><legend>Fiches à inclure</legend>
          <label class="tick"><input type="checkbox" name="includeSelf" checked><span>Mon propre profil (${esc(data.self.name)})<small>Permet aux membres du groupe de voir tes envies et de préparer tes cadeaux en secret.</small></span></label>
          ${data.people
            .map(
              (p) =>
                `<label class="tick"><input type="checkbox" name="personId" value="${esc(p.id)}" ${precheckFamily && FAMILY_RELATIONS.has(p.relation) ? 'checked' : ''}><span>${esc(p.name)}<small>${esc(p.relationLabel || 'Proche')}${p.claimed ? ' · recevra une bannière sur son accueil' : ' · fiche partagée avec le groupe'}</small></span></label>`
            )
            .join('')}
        </fieldset>
        <button class="btn btn-main">Créer le groupe</button>
      </form>`;
  };

  paint();

  listBox.addEventListener('click', async (e) => {
    const b = e.target.closest('button');
    const sec = b?.closest('[data-group]');
    if (!b || !sec) return;
    const gid = sec.dataset.group;
    const g = data.groups.find((x) => x.id === gid);
    if (!g) return;

    if (b.hasAttribute('data-rename')) {
      const d = dialog(
        `<h2 class="h2">Renommer le groupe</h2><form><label class="field"><span>Nom du groupe</span><input name="name" maxlength="50" required value="${esc(g.name)}"></label><button class="btn btn-main">Enregistrer</button></form>`,
        'Renommer le groupe'
      );
      $('input', d).select();
      $('form', d).addEventListener('submit', (ev) => {
        ev.preventDefault();
        busy($('button.btn-main', d), async () => {
          const next = await api.patch(`/groups/${gid}`, { name: $('input', d).value });
          d.close();
          refresh(next);
          toast('Groupe renommé.');
        });
      });
    } else if (b.hasAttribute('data-remove')) {
      const pid = b.closest('[data-person]')?.dataset.person;
      const p = g.people.find((x) => x.id === pid);
      if (!p) return;
      if (
        await confirmBox(
          `Retirer ${p.name} du groupe « ${g.name} » ? Ses accès liés uniquement à ce groupe seront retirés.`,
          'Retirer'
        )
      ) {
        busy(b, async () => {
          refresh(await api.del(`/groups/${gid}/people/${pid}`));
          toast(`${p.name} a été retiré du groupe.`);
        });
      }
    } else if (b.hasAttribute('data-delete-group')) {
      if (
        await confirmBox(
          `Supprimer le groupe « ${g.name} » ? Aucune fiche ni idée de cadeau ne sera effacée ; seules les futures fiches ne seront plus partagées automatiquement.`,
          'Supprimer'
        )
      ) {
        busy(b, async () => {
          refresh(await api.del(`/groups/${gid}`));
          toast('Groupe supprimé.');
        });
      }
    } else if (b.hasAttribute('data-leave-group')) {
      if (
        await confirmBox(
          `Quitter le groupe « ${g.name} » ? Les fiches auxquelles tu accédais uniquement par ce groupe quitteront ton étagère.`,
          'Quitter'
        )
      ) {
        busy(b, async () => {
          refresh(await api.post(`/groups/${gid}/leave`));
          toast(`Tu as quitté le groupe « ${g.name} ».`);
        });
      }
    }
  });

  listBox.addEventListener('submit', (e) => {
    const f = e.target.closest('[data-add-person]');
    if (!f) return;
    e.preventDefault();
    const gid = f.closest('[data-group]')?.dataset.group;
    const pid = f.personId.value;
    if (!gid || !pid) return;
    busy($('button', f), async () => {
      refresh(await api.post(`/groups/${gid}/people`, { personId: pid }));
      $(`[data-group="${CSS.escape(gid)}"] select[name="personId"]`, listBox)?.focus();
      toast('Fiche ajoutée au groupe.');
    });
  });

  createBox.addEventListener('submit', (e) => {
    const f = e.target.closest('[data-new-group]');
    if (!f) return;
    e.preventDefault();
    const name = f.name.value;
    const includeSelf = f.includeSelf.checked;
    const personIds = $$('input[name="personId"]:checked', f).map((x) => x.value);
    busy($('button.btn-main', f), async () => {
      const next = await api.post('/groups', { name, includeSelf, personIds });
      refresh(next);
      toast(`Le groupe « ${next.group.name} » est créé.`);
      window.scrollTo({ top: 0, behavior: 'smooth' });
    });
  });
}
