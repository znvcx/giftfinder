// « Fêtes » : dans l'ordre du calendrier, qui a son cadeau et où il en est. La plus proche est ouverte.
import { api } from '../api.js';
import { esc, icon, $, busy, amount, dayMonth, de, fold, inDays, keepFolds, plural, toast, dialog, confirmBox } from '../ui.js';
import { STAGES, FEEDBACK, askBudget, budgetBar, eventLabel, nextStep, openFollow, partyTabs } from '../gifts.js';

const when = (n) => (n < 0 ? (n === -1 ? 'hier' : `il y a ${-n} jours`) : inDays(n));

/** Une fête par ligne : chaque anniversaire a la sienne. Les prochaines d'abord, puis le reste. */
function parties(sections) {
  const list = sections.flatMap((s) => {
    if (s.kind === 'anniversaire')
      return s.rows.map((r) => {
        const sum = (k) => r.gifts.reduce((n, g) => n + (g[k] || 0), 0);
        return { key: r.event, kind: s.kind, title: `Anniversaire ${de(r.person.name)}`, on: r.on, in: r.in, rows: [r], budget: r.budget, spent: sum('spent'), planned: sum('planned'), foreign: r.gifts.filter((g) => g.foreign).length };
      });
    return [{ ...s, title: s.kind === 'noel' ? eventLabel(s.key) : s.kind === 'custom' ? s.title : 'Autres occasions' }];
  });
  const rank = (p) => (p.in == null ? 2000 : p.in < 0 ? 1000 - p.in : p.in);
  return list.sort((a, b) => rank(a) - rank(b));
}

export async function render(root) {
  let data = await api.get('/board');
  const open = new Set();
  const first = parties(data.sections)[0];
  if (first) open.add(first.key);
  const money = (n) => esc(amount(n, data.currency));

  const gift = (p, g) => {
    const cost = g.spent != null ? money(g.spent) : g.planned != null ? `environ ${money(g.planned)}` : '';
    const state = g.status === 'given' ? (g.mine ? 'Offert' : `Offert par ${esc(g.holder || 'un proche')}`) : g.mine ? STAGES[g.progress] : `${esc(g.holder)} s’en occupe`;
    const facts = [state, g.shared && 'cadeau commun', cost, g.feedback && FEEDBACK[g.feedback] && `accueil : ${FEEDBACK[g.feedback].toLowerCase()}`].filter(Boolean).join(', ');
    return `<li class="fest-gift" data-person="${p.id}" data-id="${g.id}"><div><b>${esc(g.title)}</b><small>${facts}</small></div>${
      g.mine
        ? `<div class="fest-do">${g.status === 'given' ? '' : `<button type="button" class="btn btn-sm" data-step>${nextStep(g).label}</button>`}<button type="button" class="icon-btn" data-follow aria-label="Modifier le suivi : ${esc(g.title)}" title="Fête, étape et prix">${icon('pencil')}</button></div>`
        : ''
    }</li>`;
  };
  const line = (r) => `<li class="fest-row"><a class="fest-who" href="#/p/${r.person.id}/ideas">${esc(r.person.name)}</a>${
    r.gifts.length
      ? `<ul class="fest-gifts">${r.gifts.map((g) => gift(r.person, g)).join('')}</ul>`
      : `<p class="fest-find"><span>Pas encore de cadeau</span><a class="btn btn-sm" href="#/p/${r.person.id}/ideas">${r.kept > 1 ? `Choisir parmi ${r.kept} idées` : r.kept ? 'Voir l’idée en réserve' : 'Trouver une idée'}</a></p>`
  }</li>`;

  const sums = (s) => {
    const bits = [];
    if (s.spent) bits.push(`<b>${money(s.spent)}</b> dépensés`);
    if (s.planned) bits.push(`${bits.length ? 'encore ' : ''}<b>${money(s.planned)}</b> à dépenser`);
    const left = s.budget ? s.budget - s.spent - s.planned : null;
    if (left != null) bits.push(left < 0 ? `budget dépassé de <b>${money(-left)}</b>` : `il reste <b>${money(left)}</b> sur ${money(s.budget)}`);
    return `<div class="fest-sums">${budgetBar(s.spent, s.planned, s.budget)}<p>${bits.length ? `${bits.join(', ')}. ` : ''}${s.kind === 'autre' || s.in < 0 ? '' : `<button type="button" class="link" data-budget="${esc(s.key)}">${s.budget ? 'Modifier le budget' : 'Fixer un budget'}</button>`}</p>
      ${s.foreign ? `<p class="hint-text">${plural(s.foreign, 'prix dans une autre devise n’est pas compté', 'prix dans une autre devise ne sont pas comptés')}.</p>` : ''}</div>`;
  };
  const status = (s) => {
    const done = s.rows.filter((r) => r.gifts.length).length;
    if (!s.rows.length) return 'Aucun cadeau';
    if (s.kind === 'autre') return plural(s.rows.reduce((n, r) => n + r.gifts.length, 0), 'cadeau', 'cadeaux');
    if (done === s.rows.length) return `${icon('check')}${done > 1 ? 'Tous les cadeaux sont prévus' : 'Cadeau prévu'}`;
    return s.rows.length > 1 ? `${done} sur ${s.rows.length} ont leur cadeau` : 'Cadeau à trouver';
  };
  const party = (s) => {
    // Ce qui reste à faire passe devant.
    const rows = [...s.rows].sort((a, b) => !!a.gifts.length - !!b.gifts.length);
    const title = `${esc(s.title)}${s.in != null ? ` <small>${esc(dayMonth(s.on.slice(5)))}, ${esc(when(s.in))}</small>` : ''}`;
    return fold(
      s.key,
      title,
      status(s),
      `${rows.length ? `<ul class="fest-rows">${rows.map(line).join('')}</ul>` : '<p class="block-say">Pour y rattacher un cadeau, ouvre « Fête, étape et prix » dans le menu d’un cadeau prévu.</p>'}${sums(s)}${s.kind === 'custom' ? `<p><button type="button" class="link link-danger" data-del-event="${esc(s.key.slice(7))}">Supprimer cette fête</button></p>` : ''}`,
      open
    );
  };
  const paint = () => {
    const list = parties(data.sections);
    root.innerHTML = `<div class="fests">
      <div class="page-top"><h1 class="h1">Fêtes</h1>${partyTabs('occasions')}</div>
      ${
        list.length
          ? `<div class="folds">${list.map(party).join('')}</div>
            <div class="row row-tight"><button type="button" class="btn" data-shopping>${icon('check')}Liste de courses</button><button type="button" class="btn" data-add-event>${icon('plus')}Ajouter une fête</button><a class="btn" href="api/calendar.ics" download="giftfinder-fetes.ics">${icon('calendar')}Mettre dans mon agenda</a></div>
            <p class="after">Les montants ne comptent que tes cadeaux et tes parts. Personne d’autre ne les voit.</p>`
          : '<p class="lede">Ajoute d’abord quelqu’un à qui offrir. Ses fêtes apparaîtront ici.</p><p><a class="btn btn-main" href="#/">Ajouter quelqu’un</a></p>'
      }</div>`;
  };
  const reload = async () => {
    data = await api.get('/board');
    paint();
  };
  paint();
  keepFolds(root, open);

  root.addEventListener('click', async (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    const li = b.closest('[data-id]');
    const row = li && data.sections.flatMap((s) => s.rows).find((r) => r.gifts.some((g) => g.id === li.dataset.id));
    const g = row?.gifts.find((x) => x.id === li.dataset.id);
    if (g && 'follow' in b.dataset) busy(b, () => openFollow(row.person.id, g, 'stage', reload));
    else if (g && 'step' in b.dataset)
      busy(b, async () => {
        const { to, body } = nextStep(g);
        await api.patch(`/people/${row.person.id}/ideas/${g.id}`, body);
        await reload();
        const price = to === 'bought' && !g.shared && g.paid == null;
        if (to === 'given') toast('Offert. On te demandera dans quelques jours si ça a plu.');
        else toast(to === 'bought' ? 'Noté comme acheté.' : 'Noté comme emballé.', price ? { action: 'Noter le prix', onAction: () => openFollow(row.person.id, { ...g, progress: to }, 'paid', reload) } : {});
        $(`[data-id="${g.id}"] button`, root)?.focus({ preventScroll: true });
      });
    else if (b.dataset.budget) {
      const s = parties(data.sections).find((x) => x.key === b.dataset.budget);
      askBudget(s.title, s.budget, data.currency, async (value) => {
        data = await api.put('/board/budget', { event: s.key, amount: value });
        paint();
      });
    } else if ('addEvent' in b.dataset) addEvent(b);
    else if (b.dataset.delEvent) {
      if (!(await confirmBox('Supprimer cette fête ? Les cadeaux prévus restent sur les fiches.', 'Supprimer'))) return;
      busy(b, async () => {
        data = (await api.del(`/events/${b.dataset.delEvent}`)).board;
        paint();
        toast('Fête supprimée.');
      });
    } else if ('shopping' in b.dataset) busy(b, shopping);
  });

  const addEvent = (b) =>
    busy(b, async () => {
      const { people } = await api.get('/home');
      const d = dialog(
        `<h2 class="h2">Ajouter une fête</h2>
        <form>
          <label class="field"><span>Nom de la fête</span><input name="title" maxlength="80" required placeholder="Fête des Mères, mariage de Marc…"></label>
          <label class="field"><span>Date</span><input name="date" type="date" required></label>
          <label class="field"><span>Pour qui ?</span><select name="personId"><option value="">Tout le monde</option>${people.map((p) => `<option value="${esc(p.id)}">${esc(p.name)}</option>`).join('')}</select></label>
          <label class="tick"><input type="checkbox" name="recurring" checked><span>Revient chaque année</span></label>
          <button class="btn btn-main">Ajouter la fête</button>
        </form>`,
        'Ajouter une fête'
      );
      $('input', d).focus();
      $('form', d).addEventListener('submit', (ev) => {
        ev.preventDefault();
        const f = ev.currentTarget;
        busy($('.btn-main', f), async () => {
          const r = await api.post('/events', { title: f.title.value, date: f.date.value, personId: f.personId.value || null, recurring: f.recurring.checked });
          data = r.board;
          open.add(`custom:${r.event.id}`);
          d.close();
          paint();
          toast('Fête ajoutée.');
        });
      });
    });

  async function shopping() {
    const { items, currency } = await api.get('/shopping');
    const d = dialog(
      `<div class="shopping-dlg">
        <h2 class="h2">Liste de courses</h2>
        ${
          items.length
            ? `<p class="block-say">Les cadeaux dont tu t’occupes. Coche ce qui est acheté.</p><ul class="shopping-list">${items
                .map(
                  (i) => `<li class="shopping-item ${i.progress !== 'chosen' ? 'is-bought' : ''}" data-person="${esc(i.person.id)}" data-id="${esc(i.id)}">
                    <label class="shopping-check"><input type="checkbox" ${i.progress !== 'chosen' ? 'checked' : ''}><span><b>${esc(i.title)}</b> <small>pour ${esc(i.person.name)}</small></span></label>
                    ${i.criteria.length ? `<p class="hint-text">${esc(i.criteria.join(', '))}</p>` : ''}
                    <p class="idea-facts">${i.priceMax ? `<span>${esc(amount(i.paid ?? i.priceMax, i.paid != null ? currency : i.currency))}</span>` : ''}${i.url ? `<a class="link" href="${esc(i.url)}" target="_blank" rel="noopener noreferrer">${esc(i.site || 'Voir le lien')}${icon('external')}</a>` : ''}</p>
                  </li>`
                )
                .join('')}</ul><button type="button" class="btn" data-print>Imprimer</button>`
            : '<p class="hint-text">Aucun cadeau prévu pour le moment. Sur la fiche d’un proche, « Je m’en occupe » l’ajoute ici.</p>'
        }
      </div>`,
      'Liste de courses'
    );
    $('[data-print]', d)?.addEventListener('click', () => window.print());
    d.addEventListener('change', (ev) => {
      const box = ev.target;
      const li = box.closest('[data-id]');
      if (!li) return;
      const bought = box.checked;
      busy(box, async () => {
        try {
          await api.patch(`/people/${li.dataset.person}/ideas/${li.dataset.id}`, { status: 'reserved', progress: bought ? 'bought' : 'chosen' });
        } catch (err) {
          box.checked = !bought;
          throw err;
        }
        li.classList.toggle('is-bought', bought);
        await reload();
      });
    });
  }
}
