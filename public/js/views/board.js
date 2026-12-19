// « Les fêtes » : pour chaque fête, qui a son cadeau, où ça en est, ce que ça coûte, fêtes personnalisées, .ics et liste de courses.
import { api } from '../api.js';
import { esc, icon, $, busy, amount, dayMonth, inDays, plural, toast, dialog, confirmBox } from '../ui.js';
import { STAGES, FEEDBACK, eventLabel, options } from '../gifts.js';

const when = (n) => (n < 0 ? (n === -1 ? 'hier' : `il y a ${-n} jours`) : inDays(n));

export async function render(root) {
  let data = await api.get('/board');

  const gift = (p, g) => {
    if (!g.mine) return `<li class="fest-gift"><span class="fest-title">${esc(g.title)}</span><span class="fest-by">${g.status === 'given' ? `Offert par ${esc(g.holder || 'un proche')}` : `${esc(g.holder)} s’en occupe${g.shared ? ', cadeau commun' : ''}`}</span></li>`;
    const label = esc(`${g.title}, pour ${p.name}`);
    const stage = g.status === 'given' ? 'given' : g.progress;
    return `<li class="fest-gift" data-person="${p.id}" data-id="${g.id}">
      <span class="fest-title">${esc(g.title)}${g.shared ? '<small>Cadeau commun</small>' : ''}${g.feedback && FEEDBACK[g.feedback] ? `<small>${FEEDBACK[g.feedback]}</small>` : ''}</span>
      <select data-stage aria-label="Étape : ${label}">${options([...Object.entries(STAGES), ['given', 'Offert']], stage)}</select>
      <label class="fest-paid"><span class="sr">Payé pour ${label}, en ${esc(data.currency)}</span><input data-paid inputmode="decimal" maxlength="12" autocomplete="off" placeholder="${g.planned ? `environ ${Math.round(g.planned)}` : 'Prix'}" value="${g.paid ?? ''}" ${g.shared ? 'hidden' : ''}></label></li>`;
  };
  const line = (r, s) => `<li class="fest-row ${r.gifts.length ? '' : 'fest-todo'}">
      <div class="fest-who"><a href="#/p/${r.person.id}/ideas">${esc(r.person.name)}</a>${
        s.kind === 'anniversaire'
          ? `<small>${esc(dayMonth(r.on.slice(5)))}, ${esc(when(r.in))}</small>
             <form class="fest-budget fest-budget-inline" data-budget="${esc(r.event)}" data-initial="${esc(r.budget ?? '')}"><label class="sr" for="b-${esc(r.event)}">Budget pour ${esc(r.person.name)}</label><input id="b-${esc(r.event)}" name="amount" inputmode="decimal" maxlength="12" placeholder="Budget" value="${r.budget ?? ''}"><button type="submit" class="fest-budget-ok" aria-label="Enregistrer le budget pour ${esc(r.person.name)}" title="Enregistrer" hidden>${icon('check')}</button></form>`
          : ''
      }</div>
      ${
        r.gifts.length
          ? `<ul class="fest-gifts">${r.gifts.map((g) => gift(r.person, g)).join('')}</ul>`
          : `<p class="fest-find"><span>À trouver</span><a href="#/p/${r.person.id}/ideas">${r.kept ? `Choisir parmi ${plural(r.kept, 'idée gardée', 'idées gardées')}` : 'Chercher une idée'}</a></p>`
      }</li>`;

  const sums = (s) => {
    const bits = [];
    if (s.spent) bits.push(`<b>${esc(amount(s.spent, data.currency))}</b> dépensés`);
    if (s.planned) bits.push(`encore ${esc(amount(s.planned, data.currency))} environ`);
    const total = s.spent + s.planned;
    const left = s.budget ? s.budget - total : null;
    return `${bits.length ? `<p>${bits.join(', ')}.${s.foreign ? ` ${plural(s.foreign, 'prix dans une autre devise n’est pas compté', 'prix dans une autre devise ne sont pas comptés')}.` : ''}</p>` : ''}
      ${
        s.budget
          ? `<div class="budget ${left < 0 ? 'budget-over' : ''}" aria-hidden="true"><span style="width:${Math.min(100, (s.spent / s.budget) * 100)}%"></span><i style="width:${Math.max(0, Math.min(100 - Math.min(100, (s.spent / s.budget) * 100), (s.planned / s.budget) * 100))}%"></i></div>
        <p>${left < 0 ? `Budget dépassé de ${esc(amount(-left, data.currency))}.` : `Il reste ${esc(amount(left, data.currency))} sur ton budget.`}</p>`
          : ''
      }`;
  };
  const section = (s) => {
    const done = s.rows.filter((r) => r.gifts.length).length;
    const isCustom = s.kind === 'custom';
    const title = s.kind === 'noel' ? `${eventLabel(s.key)}, ${when(s.in)}` : isCustom ? `${s.title}, ${when(s.in)}` : s.kind === 'anniversaire' ? 'Anniversaires' : 'Autres occasions';
    const intro = s.kind === 'noel' && s.in >= 0 ? (done === s.rows.length ? 'Chacun a son cadeau.' : `${done} sur ${s.rows.length} ont leur cadeau.`) : '';
    const customId = isCustom ? s.key.slice(7) : '';
    return `<section class="fest" data-key="${esc(s.key)}">
      <div class="fest-head"><h2 class="h2">${esc(title)}</h2>${isCustom ? `<button type="button" class="link link-danger" data-del-event="${esc(customId)}">Supprimer cette fête</button>` : ''}</div>
      <div class="fest-sums">${intro ? `<p>${intro}</p>` : ''}${sums(s)}
        ${s.kind === 'noel' || isCustom ? `<form class="fest-budget" data-budget="${esc(s.key)}"><label for="b-${esc(s.key)}">Budget en ${esc(data.currency)}</label><input id="b-${esc(s.key)}" name="amount" inputmode="decimal" maxlength="12" autocomplete="off" placeholder="Sans limite" value="${s.budget ?? ''}"><button class="btn btn-sm">Fixer</button></form>` : ''}</div>
      ${s.rows.length ? `<ul class="fest-rows">${s.rows.map((r) => line(r, s)).join('')}</ul>` : isCustom ? '<p class="hint-text">Aucun cadeau encore réservé pour cette fête.</p>' : ''}</section>`;
  };
  const paint = () => {
    root.innerHTML = `<div class="fests">
      <div class="fests-top">
        <h1 class="h1">Les fêtes</h1>
        <div class="row row-tight">
          <a class="btn btn-sm" href="#/overview">Vue d’ensemble</a>
          <button type="button" class="btn btn-sm btn-main" data-add-event>${icon('plus')}Ajouter une fête</button>
          <button type="button" class="btn btn-sm" data-shopping>Liste de courses</button>
          <a class="btn btn-sm" href="api/calendar.ics" download="giftfinder-fetes.ics">Calendrier (.ics)</a>
        </div>
      </div>
      ${data.sections.length ? data.sections.map(section).join('') : '<p class="lede">Ajoute d’abord quelqu’un à qui offrir. Ses fêtes apparaîtront ici.</p><a class="btn btn-main" href="#/">Ajouter quelqu’un</a>'}
      <p class="after">Les montants ne comptent que tes cadeaux et tes parts, et ne sont visibles que de toi. Sans prix payé, l’estimation de l’idée est utilisée.</p></div>`;
  };
  paint();

  async function change(el, body, then) {
    const li = el.closest('[data-id]');
    const { person, id } = li.dataset;
    try {
      await api.patch(`/people/${person}/ideas/${id}`, body);
    } catch (err) {
      toast(err.message, { kind: 'error', ms: 7000 });
    }
    data = await api.get('/board');
    paint();
    $(`[data-id="${id}"] ${then}`, root)?.focus({ preventScroll: true });
  }
  root.addEventListener('change', (e) => {
    const el = e.target;
    if (el.matches('[data-stage]')) {
      const given = el.value === 'given';
      const paid = $('[data-paid]', el.closest('[data-id]'));
      change(el, given ? { status: 'given' } : { status: 'reserved', progress: el.value }, el.value === 'bought' && !paid.value && !paid.hidden ? '[data-paid]' : '[data-stage]');
      if (given) toast('Offert. On te demandera dans quelques jours si ça a plu.');
    } else if (el.matches('[data-paid]')) change(el, { paid: el.value }, '[data-paid]');
  });
  root.addEventListener('click', async (e) => {
    if (e.target.closest('[data-add-event]')) {
      const { people } = await api.get('/home').catch(() => ({ people: [] }));
      const d = dialog(
        `<h2 class="h2">Ajouter une fête</h2>
        <form>
          <label class="field"><span>Nom de la fête</span><input name="title" maxlength="80" required placeholder="Fête des Mères, Mariage de Marc…"></label>
          <label class="field"><span>Date</span><input name="date" type="date" required></label>
          <label class="field"><span>Liée à un proche (facultatif)</span><select name="personId"><option value="">Tout le monde / général</option>${people.map((p) => `<option value="${esc(p.id)}">${esc(p.name)}</option>`).join('')}</select></label>
          <label class="tick"><input type="checkbox" name="recurring" checked><span>Revient chaque année<small>Décoche pour un événement ponctuel (mariage, naissance…).</small></span></label>
          <button class="btn btn-main">Ajouter</button>
        </form>`,
        'Ajouter une fête'
      );
      $('input', d).focus();
      $('form', d).addEventListener('submit', (ev) => {
        ev.preventDefault();
        const f = ev.currentTarget;
        busy($('button', f), async () => {
          const r = await api.post('/events', { title: f.title.value, date: f.date.value, personId: f.personId.value || null, recurring: f.recurring.checked });
          data = r.board;
          d.close();
          paint();
          toast('Fête ajoutée.');
        });
      });
    } else if (e.target.closest('[data-del-event]')) {
      const eid = e.target.closest('[data-del-event]').dataset.delEvent;
      if (!(await confirmBox('Supprimer cette fête personnalisée ?', 'Supprimer'))) return;
      const r = await api.del(`/events/${eid}`);
      data = r.board;
      paint();
      toast('Fête supprimée.');
    } else if (e.target.closest('[data-shopping]')) {
      const { items, currency } = await api.get('/shopping');
      const d = dialog(
        `<div class="shopping-dlg">
          <div class="shopping-head"><h2 class="h2">Liste de courses</h2><button type="button" class="btn btn-sm" data-print>Imprimer</button></div>
          ${
            items.length
              ? `<ul class="shopping-list">${items
                  .map(
                    (i) => `<li class="shopping-item ${i.progress !== 'chosen' ? 'is-bought' : ''}" data-person="${esc(i.person.id)}" data-id="${esc(i.id)}">
                      <label class="shopping-check"><input type="checkbox" ${i.progress !== 'chosen' ? 'checked' : ''}><span><b>${esc(i.title)}</b> <small>pour ${esc(i.person.name)}</small></span></label>
                      ${i.criteria.length ? `<p class="hint-text">Critères : ${esc(i.criteria.join(' · '))}</p>` : ''}
                      <p class="idea-facts">${i.priceMax ? `<span>${esc(amount(i.paid ?? i.priceMax, i.paid != null ? currency : i.currency))}</span>` : ''}${i.url ? `<a class="link" href="${esc(i.url)}" target="_blank" rel="noopener noreferrer">${esc(i.site || 'Voir le lien')}${icon('external')}</a>` : ''}</p>
                    </li>`
                  )
                  .join('')}</ul>`
              : '<p class="hint-text">Aucun cadeau réservé pour le moment.</p>'
          }
        </div>`,
        'Liste de courses'
      );
      $('[data-print]', d)?.addEventListener('click', () => window.print());
      d.addEventListener('change', async (ev) => {
        if (!ev.target.matches('input[type="checkbox"]')) return;
        const li = ev.target.closest('[data-id]');
        const bought = ev.target.checked;
        await api.patch(`/people/${li.dataset.person}/ideas/${li.dataset.id}`, { status: 'reserved', progress: bought ? 'bought' : 'chosen' });
        li.classList.toggle('is-bought', bought);
        data = await api.get('/board');
        paint();
      });
    }
  });
  root.addEventListener('input', (e) => {
    const input = e.target;
    if (!input.matches('.fest-budget-inline input[name="amount"]')) return;
    const f = input.closest('[data-budget]');
    const ok = $('.fest-budget-ok', f);
    if (ok) ok.hidden = input.value.trim() === (f.dataset.initial ?? '').trim();
  });
  root.addEventListener('submit', (e) => {
    const f = e.target.closest('[data-budget]');
    if (!f) return;
    e.preventDefault();
    busy($('button', f), async () => {
      data = await api.put('/board/budget', { event: f.dataset.budget, amount: f.elements.amount.value });
      paint();
      toast('Budget enregistré.');
    });
  });
}
