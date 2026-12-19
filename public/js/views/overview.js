// Vue d'ensemble : résumé des cadeaux prévus par fête et par enfant/proche, budgets et totaux.
import { api } from '../api.js';
import { esc, icon, $, amount, inDays, plural, toast, busy } from '../ui.js';
import { STAGES } from '../gifts.js';

const when = (n) => (n == null ? '' : n < 0 ? (n === -1 ? 'hier' : `il y a ${-n} jours`) : inDays(n));
const stageLabel = (g) => (g.status === 'given' ? 'Offert' : STAGES[g.progress] || 'Choisi');

function budgetBar(spent, planned, budget, currency) {
  if (!budget) return '';
  const total = spent + planned;
  const left = budget - total;
  const pSpent = Math.min(100, (spent / budget) * 100);
  const pPlan = Math.max(0, Math.min(100 - pSpent, (planned / budget) * 100));
  return `<div class="budget ${left < 0 ? 'budget-over' : ''}" aria-hidden="true"><span style="width:${pSpent}%"></span><i style="width:${pPlan}%"></i></div>
    <p class="ov-budget-note ${left < 0 ? 'is-over' : ''}">${left < 0 ? `Budget dépassé de ${esc(amount(-left, currency))}.` : `Il reste ${esc(amount(left, currency))} sur ${esc(amount(budget, currency))}.`}</p>`;
}

function sumLine(spent, planned, foreign, currency) {
  const bits = [];
  if (spent) bits.push(`<b>${esc(amount(spent, currency))}</b> dépensés`);
  if (planned) bits.push(`<b>${esc(amount(planned, currency))}</b> prévus`);
  if (!bits.length) return '<p class="hint-text">Aucune dépense enregistrée.</p>';
  const total = spent + planned;
  return `<p class="ov-sums">${bits.join(' · ')} <span class="ov-total-inline">(Total : <b>${esc(amount(total, currency))}</b>)</span>${
    foreign ? ` <small>${plural(foreign, 'prix dans une autre devise non compté', 'prix dans une autre devise non comptés')}</small>` : ''
  }</p>`;
}

export async function render(root) {
  let data = await api.get('/overview');
  let onlyChildren = false;

  const paint = () => {
    const cur = data.currency;
    const t = data.totals;
    const hasMixed = t.childrenCount > 0 && t.childrenCount < t.peopleCount;
    const people = onlyChildren ? data.people.filter((p) => p.isChild) : data.people;
    const visibleIds = new Set(people.map((p) => p.id));

    const kpis = `
      <section class="ov-kpis" aria-label="Totaux globaux">
        <article class="ov-kpi">
          <span class="ov-kpi-label">Budget total prévu</span>
          <strong class="ov-kpi-val">${esc(amount(t.total, cur))}</strong>
          <span class="ov-kpi-sub">${esc(amount(t.spent, cur))} dépensés · ${esc(amount(t.planned, cur))} estimés</span>
          ${t.budgetEvents != null ? budgetBar(t.spent, t.planned, t.budgetEvents, cur) : ''}
          ${t.budgetPeople != null ? `<p class="hint-text">Somme des budgets par proche : ${esc(amount(t.budgetPeople, cur))}</p>` : ''}
          ${t.foreign ? `<p class="hint-text">${plural(t.foreign, 'prix dans une autre devise non compté', 'prix dans une autre devise non comptés')}.</p>` : ''}
        </article>
        <article class="ov-kpi">
          <span class="ov-kpi-label">Cadeaux suivis</span>
          <strong class="ov-kpi-val">${t.giftsCount}</strong>
          <span class="ov-kpi-sub">${t.byStage.chosen} choisis · ${t.byStage.bought} achetés · ${t.byStage.wrapped} emballés · ${t.byStage.given} offerts</span>
        </article>
        <article class="ov-kpi">
          <span class="ov-kpi-label">Fêtes & proches</span>
          <strong class="ov-kpi-val">${plural(data.events.length, 'fête')}</strong>
          <span class="ov-kpi-sub">${plural(t.peopleCount, 'proche')}${t.childrenCount ? ` dont ${plural(t.childrenCount, 'enfant')}` : ''}</span>
        </article>
      </section>`;

    const eventCard = (ev) => {
      const canBudget = ev.kind === 'noel' || ev.kind === 'custom';
      const sub = ev.in != null ? when(ev.in) : '';
      const rows = onlyChildren ? ev.rows.filter((r) => visibleIds.has(r.person.id)) : ev.rows;
      return `<article class="ov-card" data-event="${esc(ev.key)}">
        <div class="ov-card-head">
          <div>
            <h3 class="h3">${esc(ev.title)}${sub ? ` <small>${esc(sub)}</small>` : ''}</h3>
            ${ev.totalPeople ? `<p class="hint-text">${ev.donePeople} sur ${ev.totalPeople} ${ev.totalPeople > 1 ? 'ont un cadeau' : 'a un cadeau'} · ${plural(ev.giftsCount, 'cadeau')}</p>` : ''}
          </div>
          ${
            canBudget
              ? `<form class="fest-budget fest-budget-inline" data-event-budget="${esc(ev.key)}">
                  <label class="sr" for="eb-${esc(ev.key)}">Budget pour ${esc(ev.title)}</label>
                  <input id="eb-${esc(ev.key)}" name="amount" inputmode="decimal" maxlength="12" autocomplete="off" placeholder="Budget (${esc(cur)})" value="${ev.budget ?? ''}">
                  <button class="btn btn-sm">OK</button>
                </form>`
              : ''
          }
        </div>
        ${sumLine(ev.spent, ev.planned, ev.foreign, cur)}
        ${budgetBar(ev.spent, ev.planned, ev.budget, cur)}
        ${
          rows.length
            ? `<ul class="ov-list">${rows
                .map(
                  (r) => `<li>
                    <a href="#/p/${esc(r.person.id)}/ideas"><b>${esc(r.person.name)}</b></a>
                    ${
                      r.gifts.length
                        ? `<span class="ov-gifts">${r.gifts
                            .map((g) => {
                              const cost = g.mine || g.shared ? (g.spent != null ? amount(g.spent, cur) : g.planned != null ? `~${amount(g.planned, cur)}` : '') : '';
                              return `<span class="ov-pill">${esc(g.title)} <small>${esc(g.mine ? stageLabel(g) : g.holder || 'Un proche')}${cost ? ` · ${esc(cost)}` : ''}</small></span>`;
                            })
                            .join('')}</span>`
                        : `<span class="hint-text">À trouver${r.kept ? ` (${plural(r.kept, 'idée gardée', 'idées gardées')})` : ''}</span>`
                    }
                  </li>`
                )
                .join('')}</ul>`
            : '<p class="hint-text">Aucun cadeau prévu pour cette fête.</p>'
        }
      </article>`;
    };

    const personCard = (p) => `
      <article class="ov-card" data-person="${esc(p.id)}">
        <div class="ov-card-head">
          <div>
            <h3 class="h3"><a href="#/p/${esc(p.id)}/ideas">${esc(p.name)}</a> <span class="ov-badge">${esc(p.relationLabel)}</span></h3>
            <p class="hint-text">${plural(p.gifts.length, 'cadeau prévu', 'cadeaux prévus')}${p.keptCount ? ` · ${plural(p.keptCount, 'idée gardée', 'idées gardées')}` : ''}${p.wishesCount ? ` · ${plural(p.wishesCount, 'demande')}` : ''}</p>
          </div>
          <form class="fest-budget fest-budget-inline" data-person-budget="${esc(p.id)}">
            <label class="sr" for="pb-${esc(p.id)}">Budget pour ${esc(p.name)}</label>
            <input id="pb-${esc(p.id)}" name="amount" inputmode="decimal" maxlength="12" autocomplete="off" placeholder="Budget (${esc(cur)})" value="${p.budget ?? ''}">
            <button class="btn btn-sm">OK</button>
          </form>
        </div>
        ${sumLine(p.spent, p.planned, p.foreign, cur)}
        ${budgetBar(p.spent, p.planned, p.budget, cur)}
        ${
          p.gifts.length
            ? `<ul class="ov-list">${p.gifts
                .map((g) => {
                  const cost = g.mine || g.shared ? (g.spent != null ? amount(g.spent, cur) : g.planned != null ? `~${amount(g.planned, cur)}` : 'Prix inconnu') : g.holder ? `${g.holder} s’en occupe` : 'Un proche s’en occupe';
                  return `<li>
                    <span><b>${esc(g.title)}</b> <small class="ov-ev-tag">${esc(g.eventTitle)}</small></span>
                    <span class="ov-gift-meta">${esc(g.mine ? stageLabel(g) : 'Réservé')} · <b>${esc(cost)}</b></span>
                  </li>`;
                })
                .join('')}</ul>`
            : `<p class="hint-text">Aucun cadeau prévu. <a class="link" href="#/p/${esc(p.id)}/ideas">Voir les idées</a></p>`
        }
      </article>`;

    const matrix =
      people.length && data.events.length
        ? `<section class="ov-section">
            <h2 class="h2">Tableau récapitulatif</h2>
            <div class="ov-table-wrap">
              <table class="ov-table">
                <thead>
                  <tr>
                    <th>Proche</th>
                    ${data.events.map((ev) => `<th>${esc(ev.title)}</th>`).join('')}
                    <th>Total</th>
                    <th>Budget</th>
                  </tr>
                </thead>
                <tbody>
                  ${people
                    .map((p) => {
                      const byEv = new Map();
                      for (const g of p.gifts) {
                        const key = g.event === 'autre' ? 'autres' : g.event.startsWith('anniversaire:') ? 'anniversaires' : g.event;
                        byEv.set(key, [...(byEv.get(key) || []), g]);
                      }
                      return `<tr>
                        <th><a href="#/p/${esc(p.id)}/ideas">${esc(p.name)}</a><small>${esc(p.relationLabel)}</small></th>
                        ${data.events
                          .map((ev) => {
                            const list = byEv.get(ev.key) || [];
                            if (!list.length) return '<td class="ov-cell-empty">—</td>';
                            return `<td>${list
                              .map((g) => {
                                const cost = g.mine || g.shared ? (g.spent != null ? amount(g.spent, cur) : g.planned != null ? `~${amount(g.planned, cur)}` : '') : '';
                                return `<div class="ov-cell-gift"><span>${esc(g.title)}</span><small>${esc(g.mine ? stageLabel(g) : g.holder || 'Un proche')}${cost ? ` · ${esc(cost)}` : ''}</small></div>`;
                              })
                              .join('')}</td>`;
                          })
                          .join('')}
                        <td><b>${esc(amount(p.total, cur))}</b></td>
                        <td>${p.budget != null ? esc(amount(p.budget, cur)) : '—'}</td>
                      </tr>`;
                    })
                    .join('')}
                </tbody>
                <tfoot>
                  <tr>
                    <th>Total</th>
                    ${data.events.map((ev) => `<th>${esc(amount(ev.total, cur))}${ev.budget != null ? `<small>/ ${esc(amount(ev.budget, cur))}</small>` : ''}</th>`).join('')}
                    <th>${esc(amount(t.total, cur))}</th>
                    <th>${t.budgetPeople != null ? esc(amount(t.budgetPeople, cur)) : t.budgetEvents != null ? esc(amount(t.budgetEvents, cur)) : '—'}</th>
                  </tr>
                </tfoot>
              </table>
            </div>
          </section>`
        : '';

    root.innerHTML = `<div class="overview">
      <div class="fests-top">
        <div>
          <h1 class="h1">Vue d’ensemble</h1>
          <p class="lede">Tous les cadeaux prévus, les budgets par fête et par proche, et le total général.</p>
        </div>
        <div class="row row-tight">
          ${hasMixed ? `<button type="button" class="btn btn-sm ${onlyChildren ? 'btn-main' : ''}" data-filter-children>${onlyChildren ? 'Afficher tous les proches' : 'Enfants uniquement'}</button>` : ''}
          <a class="btn btn-sm" href="#/occasions">Gérer les fêtes</a>
          <button type="button" class="btn btn-sm" data-print>Imprimer</button>
        </div>
      </div>
      ${
        data.people.length
          ? `${kpis}
            <section class="ov-section">
              <h2 class="h2">${onlyChildren ? 'Par enfant' : 'Par enfant et par proche'}</h2>
              <div class="ov-grid">${people.map(personCard).join('')}</div>
            </section>
            <section class="ov-section">
              <h2 class="h2">Par fête</h2>
              <div class="ov-grid">${data.events.map(eventCard).join('')}</div>
            </section>
            ${matrix}
            <p class="after">Les montants ne comptent que tes cadeaux et tes parts, et ne sont visibles que de toi. Sans prix payé, l’estimation de l’idée est utilisée.</p>`
          : '<p class="lede">Ajoute d’abord quelqu’un à qui offrir pour voir la vue d’ensemble.</p><a class="btn btn-main" href="#/">Ajouter quelqu’un</a>'
      }
    </div>`;
  };

  paint();

  root.addEventListener('click', (e) => {
    if (e.target.closest('[data-print]')) window.print();
    else if (e.target.closest('[data-filter-children]')) {
      onlyChildren = !onlyChildren;
      paint();
    }
  });

  root.addEventListener('submit', (e) => {
    const pf = e.target.closest('[data-person-budget]');
    const ef = e.target.closest('[data-event-budget]');
    if (!pf && !ef) return;
    e.preventDefault();
    const form = pf || ef;
    busy($('button', form), async () => {
      if (pf) {
        data = await api.put('/overview/budget', { personId: pf.dataset.personBudget, amount: pf.amount.value });
      } else {
        await api.put('/board/budget', { event: ef.dataset.eventBudget, amount: ef.amount.value });
        data = await api.get('/overview');
      }
      paint();
      toast('Budget enregistré.');
    });
  });
}
