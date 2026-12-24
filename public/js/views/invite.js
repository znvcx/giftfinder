// Page d'arrivée d'une invitation : dire qui invite et pourquoi, puis rejoindre.
import { api } from '../api.js';
import { state } from '../state.js';
import { getCfg } from '../runtime-config.js';
import { esc, $, busy, de, toast } from '../ui.js';
import { mountAuth } from './auth.js';

export async function render(root, token) {
  const i = await api.get(`/invites/${token}`);
  const claim = i.kind === 'claim';
  root.innerHTML = `<section class="door">
    <div class="door-text">
      <h1 class="h1">${claim ? `${esc(i.from)} aimerait mieux te connaître` : `${esc(i.from)} prépare des cadeaux pour ${esc(i.person)}`}</h1>
      <p class="lede">${
        claim
          ? `Un profil t’attend ici au nom ${esc(de(i.person))}. Dis ce que tu aimes, ce que tu as déjà, et les prochains cadeaux tomberont juste.`
          : `Aide à compléter le profil ${esc(de(i.person))} : ses goûts, ce qui existe déjà à la maison, les idées qui te viennent.`
      }</p>
      <ul class="plain">${
        claim
          ? `<li>Ce que tu écris est visible par les proches qui complètent ton profil.</li><li>Leurs idées de cadeaux et leurs notes te restent cachées, pour garder la surprise.</li>${i.shareSelf ? `<li>Tu retrouveras aussi le profil ${esc(de(i.from))} sur ton étagère.</li>` : ''}<li>Si tu as déjà un profil ici, les deux seront réunis.</li>`
          : `<li>Vous partagez les notes, les idées et qui s’occupe de quoi.</li><li>${esc(i.person)} ne voit rien de tout ça, même avec un compte.</li>`
      }</ul>
    </div>
    <div class="door-form"></div>
  </section>`;
  const box = $('.door-form', root);
  if (!state.me) return mountAuth(box, { invite: token });

  box.innerHTML = `<form class="panel"><h2 class="h2">${claim ? `C’est toi, ${esc(i.person)} ?` : `Rejoindre le profil ${esc(de(i.person))}`}</h2>
    <p>Compte utilisé : ${esc(state.me.user.name)} (${esc(state.me.user.email)}).</p>
    ${claim ? '' : `<label class="field"><span>Pour toi, c’est</span><select name="relation">${Object.entries(state.about.relations).map(([k, v]) => `<option value="${k}" ${k === getCfg('defaultRelation', 'autre') ? 'selected' : ''}>${esc(v)}</option>`).join('')}</select></label>`}
    <button class="btn btn-main btn-big">${claim ? 'Oui, c’est mon profil' : 'Rejoindre'}</button>
    ${claim ? '<p class="after">Si ce n’est pas toi, n’accepte pas : le lien ne sert qu’une fois.</p>' : ''}</form>`;
  $('form', box).addEventListener('submit', (e) => {
    e.preventDefault();
    const f = e.currentTarget;
    busy($('button', f), async () => {
      const { person, groupInvites } = await api.post(`/invites/${token}/accept`, { relation: f.relation?.value });
      if (claim && groupInvites > 0) {
        toast('Ton profil est relié. Une invitation de groupe t’attend sur l’accueil.');
        location.hash = '#/';
      } else {
        toast(claim ? 'Ton profil est relié à ton compte.' : `Tu complètes maintenant le profil ${de(i.person)}.`);
        location.hash = claim ? `#/p/${person}/sort` : `#/p/${person}`;
      }
    });
  });
}
