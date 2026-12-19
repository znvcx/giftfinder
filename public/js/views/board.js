// « Les fêtes » : pour chaque fête, qui a son cadeau, où ça en est, et ce que ça coûte.
import { api } from '../api.js';
import { esc, $, busy, amount, dayMonth, inDays, plural, toast } from '../ui.js';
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
      <div class="fest-who"><a href="#/p/${r.person.id}/ideas">${esc(r.person.name)}</a>${s.kind === 'anniversaire' ? `<small>${esc(dayMonth(r.on.slice(5)))}, ${esc(when(r.in))}</small>` : ''}</div>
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
    const title = s.kind === 'noel' ? `${eventLabel(s.key)}, ${when(s.in)}` : s.kind === 'anniversaire' ? 'Anniversaires' : 'Autres occasions';
    const intro = s.kind === 'noel' && s.in >= 0 ? (done === s.rows.length ? 'Chacun a son cadeau.' : `${done} sur ${s.rows.length} ont leur cadeau.`) : '';
    return `<section class="fest" data-key="${s.key}"><h2 class="h2">${esc(title)}</h2>
      <div class="fest-sums">${intro ? `<p>${intro}</p>` : ''}${sums(s)}
        ${s.kind === 'noel' ? `<form class="fest-budget" data-budget="${s.key}"><label for="b-${s.key}">Budget en ${esc(data.currency)}</label><input id="b-${s.key}" name="amount" inputmode="decimal" maxlength="12" autocomplete="off" placeholder="Sans limite" value="${s.budget ?? ''}"><button class="btn btn-sm">Fixer</button></form>` : ''}</div>
      <ul class="fest-rows">${s.rows.map((r) => line(r, s)).join('')}</ul></section>`;
  };
  const paint = () => {
    root.innerHTML = `<div class="fests"><h1 class="h1">Les fêtes</h1>${
      data.sections.length ? data.sections.map(section).join('') : '<p class="lede">Ajoute d’abord quelqu’un à qui offrir. Ses fêtes apparaîtront ici.</p><a class="btn btn-main" href="#/">Ajouter quelqu’un</a>'
    }<p class="after">Les montants ne comptent que tes cadeaux et tes parts, et ne sont visibles que de toi. Sans prix payé, l’estimation de l’idée est utilisée.</p></div>`;
  };
  paint();

  /** Enregistre, redessine, et remet le focus où il était (ou sur le champ voisin). */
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
