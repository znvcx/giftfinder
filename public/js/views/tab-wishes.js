// « Mes envies », sur son propre profil : ce qu'on aimerait recevoir, idée vague ou objet précis.
import { api } from '../api.js';
import { esc, icon, $, busy, toast, appUrl, copyText, fold, keepFolds, menu, menuItem } from '../ui.js';
import { getCfg } from '../runtime-config.js';
import { tellLearned } from '../notes.js';
import { wishFields, bindWish, wishPicture, wishPrice, wishLink, criteriaList, editWish } from '../wish.js';

export async function mount(root, ctx) {
  const { id } = ctx;
  let { wishes } = await api.get(`/people/${id}/wishes`);
  let { wishlistLink } = await api.get(`/people/${id}/invites`).catch(() => ({ wishlistLink: null }));
  let shareUrl = '';
  const open = new Set();
  const alone = !ctx.circle.length;
  root.innerHTML = `
    <div class="block-head"><h2 class="h2">Ce que j’aimerais recevoir</h2><p class="block-say">Tes proches voient cette liste. Pour garder la surprise, rien ne te dit si l’un d’eux s’en occupe.</p></div>
    <form class="inline-form wish-form"><label class="field"><span>Ajouter une envie</span><input name="title" maxlength="2000" required autocomplete="off" placeholder="Une idée vague, un titre exact ou un lien"></label><button class="btn btn-main">Ajouter</button>${wishFields({ priority: true })}</form>
    <p class="jot-out" role="status" data-learned></p>
    ${alone ? `<p class="notice">Personne ne complète encore ton profil : tes envies ne sont vues de personne. <a href="#/p/${id}/circle">Inviter un proche</a></p>` : ''}
    <div data-list></div>
    <section class="folds" data-share-box ${getCfg('enablePublicWishlists', true) ? '' : 'hidden'}></section>`;
  const list = $('[data-list]', root);
  const shareBox = $('[data-share-box]', root);
  const paintShare = () => {
    shareBox.innerHTML = fold('share', 'Envoyer ma liste à quelqu’un qui n’a pas de compte', shareUrl || wishlistLink ? 'Un lien est actif' : '', `<p>Envoie ce lien à un proche qui n’utilise pas l’application : il pourra lire ta liste et cocher ce qu’il prend, sans jamais te le révéler.</p>
      ${shareUrl ? `<div class="linkbox"><input readonly value="${esc(shareUrl)}" aria-label="Lien de liste publique"><button type="button" class="btn btn-main btn-sm" data-share-copy>${icon('copy')}Copier</button></div>` : wishlistLink ? '<p class="after">Un lien de partage est actif.</p>' : ''}
      <div class="row">${shareUrl ? '' : `<button type="button" class="btn" data-share-new>${wishlistLink ? 'Créer un nouveau lien' : 'Créer le lien de partage'}</button>`}${wishlistLink || shareUrl ? '<button type="button" class="link" data-share-off>Désactiver</button>' : ''}</div>`, open);
  };
  keepFolds(shareBox, open);
  paintShare();
  const precise = (w) => w.price != null || w.url;
  const paint = () => {
    list.innerHTML = wishes.length
      ? `<ul class="things">${wishes
          .map(
            (w) => `<li class="wish ${w.priority ? 'wish-prio-item' : ''}" data-id="${w.id}">${wishPicture(id, w)}<div class="kept-main"><span>${w.priority ? `<b class="badge-prio">${icon('heart')}Coup de cœur</b> ` : ''}${esc(w.title)}</span>${precise(w) ? `<p class="idea-facts">${wishPrice(w)}${wishLink(w)}</p>` : ''}${w.details ? `<p class="wish-details">${esc(w.details)}</p>` : ''}${criteriaList(w.criteria)}</div><span class="things-do"><button type="button" class="btn btn-sm" data-edit aria-label="Modifier ${esc(w.title)}">Modifier</button>${menu([menuItem('data-have', 'check', 'Je l’ai maintenant'), menuItem('data-drop', 'trash', 'Retirer de ma liste', true)], w.title)}</span></li>`
          )
          .join('')}</ul>`
      : '<div class="empty-in"><p>Ta liste est vide. Une idée vague suffit ; pour un objet précis, colle son lien.</p></div>';
  };
  paint();
  const form = $('form', root);
  const wish = bindWish(form, 'title');
  form.addEventListener('submit', (e) => {
    e.preventDefault();
    const f = e.currentTarget;
    busy($('button', f), async () => {
      const r = await api.post(`/people/${id}/wishes`, wish.body());
      wishes = r.wishes;
      ctx.update(r.person);
      tellLearned($('[data-learned]', root), id, 'Ajouté.', r, ctx.update);
      wish.reset();
      f.title.focus();
      paint();
    });
  });
  list.addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    if (b.hasAttribute('data-edit')) {
      const w = wishes.find((x) => x.id === b.closest('[data-id]').dataset.id);
      editWish(id, w, (r) => {
        wishes = r.wishes;
        ctx.update(r.person);
        paint();
        $(`[data-id="${w.id}"] [data-edit]`, list)?.focus({ preventScroll: true });
        if (r.wishes.find((x) => x.id === w.id)?.title === w.title) toast('Envie modifiée.');
        else tellLearned($('[data-learned]', root), id, 'Envie modifiée.', r, ctx.update);
      });
      return;
    }
    const have = b.hasAttribute('data-have');
    busy(b, async () => {
      ({ wishes } = await api.del(`/people/${id}/wishes/${b.closest('[data-id]').dataset.id}`, { have }));
      paint();
      toast(have ? 'Noté dans ce que tu as déjà.' : 'Retiré de ta liste.');
    });
  });
  shareBox.addEventListener('click', async (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    if (b.hasAttribute('data-share-new')) {
      busy(b, async () => {
        shareUrl = appUrl((await api.post(`/people/${id}/wishlist-link`)).path);
        wishlistLink = { expiresAt: '' };
        paintShare();
        $('.linkbox input', shareBox)?.select();
      });
    } else if (b.hasAttribute('data-share-copy')) {
      toast((await copyText(shareUrl)) ? 'Lien copié.' : 'Sélectionne le lien et copie-le à la main.');
    } else if (b.hasAttribute('data-share-off')) {
      busy(b, async () => {
        await api.del(`/people/${id}/wishlist-link`);
        wishlistLink = null;
        shareUrl = '';
        paintShare();
        toast('Le lien est désactivé.');
      });
    }
  });
}
