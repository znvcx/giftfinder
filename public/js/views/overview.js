// « Fêtes », vue « Budget » : le total d'abord, puis par fête et par proche. Le tableau complet s'ouvre à la demande.
import { api } from '../api.js';
import { esc, $, amount, fold, keepFolds, plural } from '../ui.js';
import { STAGES, askBudget, budgetBar, partyTabs } from '../gifts.js';

export async function render(root) {
  let data = await api.get('/overview');
  let onlyChildren = false;
  const open = new Set();

  const paint = () => {
    const cur = data.currency;
    const t = data.totals;
    const money = (n) => esc(amount(n, cur));
    const mixed = t.childrenCount > 0 && t.childrenCount < t.peopleCount;
    const people = onlyChildren ? data.people.filter((p) => p.isChild) : data.people;

    /** Une ligne : un nom, ce qui est engagé, ce qui reste, et le budget à régler. */
    const line = (name, x, attr) => {
      const total = x.spent + x.planned;
      const left = x.budget != null ? x.budget - total : null;
      return `<li class="money">
        <div class="money-who">${name}</div>
        <p>${total ? `<b>${money(total)}</b>${x.planned ? ` <small>${x.spent ? `dont ${money(x.planned)} à dépenser` : 'à dépenser'}</small>` : ''}` : '<small>Rien pour l’instant</small>'}</p>
        <div class="money-left">${budgetBar(x.spent, x.planned, x.budget)}${left == null ? '' : `<small class="${left < 0 ? 'is-over' : ''}">${left < 0 ? `Dépassé de ${money(-left)}` : `Reste ${money(left)}`} sur ${money(x.budget)}</small>`}</div>
        ${attr ? `<button type="button" class="link" ${attr}>${x.budget != null ? 'Modifier' : 'Fixer un budget'}</button>` : '<span></span>'}</li>`;
    };
    const left = t.budgetEvents != null ? t.budgetEvents - t.total : null;

    const cost = (g) => (g.mine || g.shared ? (g.spent != null ? amount(g.spent, cur) : g.planned != null ? `environ ${amount(g.planned, cur)}` : '') : '');
    const table = () => `<div class="ov-table-wrap"><table class="ov-table">
        <thead><tr><th>Proche</th>${data.events.map((ev) => `<th>${esc(ev.title)}</th>`).join('')}<th>Total</th></tr></thead>
        <tbody>${people
          .map((p) => {
            const at = (g) => (g.event === 'autre' ? 'autres' : g.event.startsWith('anniversaire:') ? 'anniversaires' : g.event);
            return `<tr><th><a href="#/p/${esc(p.id)}/ideas">${esc(p.name)}</a></th>${data.events
              .map((ev) => {
                const gifts = p.gifts.filter((g) => at(g) === ev.key);
                return `<td>${gifts.map((g) => `<div class="ov-cell-gift"><span>${esc(g.title)}</span><small>${esc([g.mine ? (g.status === 'given' ? 'Offert' : STAGES[g.progress]) : g.holder || 'Un proche', cost(g)].filter(Boolean).join(', '))}</small></div>`).join('')}</td>`;
              })
              .join('')}<td><b>${money(p.total)}</b></td></tr>`;
          })
          .join('')}</tbody>
        <tfoot><tr><th>Total</th>${data.events.map((ev) => `<th>${money(ev.total)}</th>`).join('')}<th>${money(t.total)}</th></tr></tfoot>
      </table></div><button type="button" class="btn btn-sm" data-print>Imprimer</button>`;

    root.innerHTML = `<div class="fests">
      <div class="page-top"><h1 class="h1">Budget</h1>${partyTabs('overview')}</div>
      ${
        data.people.length
          ? `<section class="money-sum">
              <p class="lede">${t.total ? `Tu as dépensé <b>${money(t.spent)}</b>${t.planned ? ` et prévu encore <b>${money(t.planned)}</b>` : ''}.${left == null ? '' : left < 0 ? ` Ton budget est dépassé de <b>${money(-left)}</b>.` : ` Il reste <b>${money(left)}</b> sur ${money(t.budgetEvents)}.`}` : 'Aucune dépense pour l’instant. Elles apparaîtront dès que tu t’occupes d’un cadeau.'}</p>
              ${budgetBar(t.spent, t.planned, t.budgetEvents)}
              ${t.foreign ? `<p class="hint-text">${plural(t.foreign, 'prix dans une autre devise n’est pas compté', 'prix dans une autre devise ne sont pas comptés')}.</p>` : ''}
            </section>
            <section class="block"><h2 class="h2">Par fête</h2><ul>${data.events.map((ev) => line(`<b>${esc(ev.title)}</b>`, ev, ev.kind === 'noel' || ev.kind === 'custom' ? `data-event-budget="${esc(ev.key)}"` : '')).join('')}</ul></section>
            <section class="block"><div class="block-top"><h2 class="h2">Par proche</h2>${mixed ? `<label class="tick"><input type="checkbox" data-children ${onlyChildren ? 'checked' : ''}><span>Enfants seulement</span></label>` : ''}</div><ul>${people.map((p) => line(`<a href="#/p/${esc(p.id)}/ideas">${esc(p.name)}</a>`, p, `data-person-budget="${esc(p.id)}"`)).join('')}</ul></section>
            <section class="folds">${data.events.length ? fold('table', 'Tableau de tous les cadeaux', plural(t.giftsCount, 'cadeau', 'cadeaux'), table(), open) : ''}</section>
            <p class="after">Seuls tes cadeaux et tes parts sont comptés, et personne d’autre ne voit ces montants. Sans prix payé, c’est l’estimation qui compte. Le budget d’un anniversaire se fixe dans « Cadeaux ».</p>`
          : '<p class="lede">Ajoute d’abord quelqu’un à qui offrir.</p><p><a class="btn btn-main" href="#/">Ajouter quelqu’un</a></p>'
      }</div>`;
  };
  paint();
  keepFolds(root, open);

  root.addEventListener('change', (e) => {
    if (!e.target.matches('[data-children]')) return;
    onlyChildren = e.target.checked;
    paint();
    $('[data-children]', root).focus({ preventScroll: true });
  });
  root.addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    if ('print' in b.dataset) window.print();
    else if (b.dataset.personBudget) {
      const p = data.people.find((x) => x.id === b.dataset.personBudget);
      askBudget(`Pour ${p.name}`, p.budget, data.currency, async (value) => {
        data = await api.put('/overview/budget', { personId: p.id, amount: value });
        paint();
      });
    } else if (b.dataset.eventBudget) {
      const ev = data.events.find((x) => x.key === b.dataset.eventBudget);
      askBudget(ev.title, ev.budget, data.currency, async (value) => {
        await api.put('/board/budget', { event: ev.key, amount: value });
        data = await api.get('/overview');
        paint();
      });
    }
  });
}
