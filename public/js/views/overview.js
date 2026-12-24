// « Fêtes », vue « Budget » : le total d'abord, puis par fête et par proche. Le tableau complet s'ouvre à la demande.
import { api } from '../api.js';
import { esc, $, amount, fold, keepFolds, line, plural } from '../ui.js';
import { STAGES, askBudget, budgetBar, partyTabs } from '../gifts.js';

export async function render(root) {
  let data = await api.get('/overview');
  let onlyChildren = false;
  const open = new Set(['events']);

  const paint = () => {
    const cur = data.currency;
    const t = data.totals;
    const money = (n) => esc(amount(n, cur));
    const mixed = t.childrenCount > 0 && t.childrenCount < t.peopleCount;
    const people = onlyChildren ? data.people.filter((p) => p.isChild) : data.people;

    /** Une ligne : un nom, ce qui est engagé. La toucher règle son budget. */
    const row = (name, x, attr) => {
      const total = x.spent + x.planned;
      const over = x.budget != null && total > x.budget;
      const parts = { title: esc(name), note: x.budget != null ? `${over ? 'Dépassé : ' : ''}${money(total)} sur ${money(x.budget)}` : '', state: x.budget != null ? '' : total ? money(total) : attr ? 'Fixer un budget' : 'Rien' };
      return `<li>${attr ? line({ ...parts, attr }) : `<div class="line"><span class="line-text"><b>${parts.title}</b></span><span class="line-state">${parts.state}</span></div>`}${budgetBar(x.spent, x.planned, x.budget)}</li>`;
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
              ${
                t.total
                  ? `<p class="money-big">${left == null ? money(t.total) : money(Math.abs(left))}</p><p class="block-say">${left == null ? `${money(t.spent)} dépensés${t.planned ? `, ${money(t.planned)} à venir` : ''}` : `${left < 0 ? 'de dépassement' : 'restants'} sur ${money(t.budgetEvents)}`}</p>`
                  : '<p class="lede">Aucune dépense pour l’instant.</p>'
              }
              ${budgetBar(t.spent, t.planned, t.budgetEvents)}
              ${left != null && t.total ? `<p class="legend"><span>${money(t.spent)} dépensés</span>${t.planned ? `<span>${money(t.planned)} à venir</span>` : ''}</p>` : ''}
              ${t.foreign ? `<p class="hint-text">${plural(t.foreign, 'prix dans une autre devise n’est pas compté', 'prix dans une autre devise ne sont pas comptés')}.</p>` : ''}
            </section>
            <div class="folds">
              ${fold('events', 'Par fête', '', `<ul class="lines">${data.events.map((ev) => row(ev.title, ev, ev.kind === 'noel' || ev.kind === 'custom' ? `data-event-budget="${esc(ev.key)}"` : '')).join('')}</ul>`, open)}
              ${fold('people', 'Par proche', '', `${mixed ? `<label class="tick"><input type="checkbox" data-children ${onlyChildren ? 'checked' : ''}><span>Enfants seulement</span></label>` : ''}<ul class="lines">${people.map((p) => row(p.name, p, `data-person-budget="${esc(p.id)}"`)).join('')}</ul>`, open)}
              ${data.events.length ? fold('table', 'Tableau complet', '', table(), open) : ''}
            </div>
            <p class="after">Personne d’autre ne voit ces montants.</p>`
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
