// « Fêtes » : dans l'ordre du calendrier, qui a son cadeau. La plus proche est ouverte ; toucher une ligne ouvre le cadeau.
import { api } from '../api.js';
import { esc, icon, $, busy, amount, dayMonth, de, fold, inDays, keepFolds, line, plural, sheet, toast, dialog, confirmBox } from '../ui.js';
import { STAGES, FEEDBACK, askBudget, budgetBar, eventLabel, nextStep, openFollow, partyTabs, track } from '../gifts.js';

const when = (n) => (n < 0 ? (n === -1 ? 'hier' : `il y a ${-n} jours`) : inDays(n));

/** Une fête par ligne : chaque anniversaire a la sienne. Les prochaines d'abord, puis le reste. */
function parties(sections) {
  const list = sections.flatMap((s) => {
    if (s.kind === 'anniversaire')
      return s.rows.map((r) => {
        const sum = (k) => r.gifts.reduce((n, g) => n + (g[k] || 0), 0);
        return { key: r.budgetKey || `${r.event}:${r.person.id}`, kind: s.kind, title: `Anniversaire ${de(r.person.name)}`, on: r.on, in: r.in, rows: [r], budget: r.budget, spent: sum('spent'), planned: sum('planned'), foreign: r.gifts.filter((g) => g.foreign).length };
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

  const stateOf = (g) => (g.status === 'given' ? 'Offert' : g.mine ? STAGES[g.progress] : `${g.holder} s’en occupe`);
  /** Une ligne pour un seul cadeau ; regroupées par proche s'il y en a plusieurs ; sans cadeau, un lien vers la recherche. */
  const giftLine = (p, g, grouped) =>
    `<li data-id="${g.id}">${line({ ...(g.mine ? { attr: 'data-open' } : { href: `#/p/${p.id}/ideas` }), title: esc(grouped ? g.title : p.name), ...(grouped ? {} : { note: esc(g.title) }), state: esc(stateOf(g)), on: g.mine })}</li>`;
  const rowOf = ({ person: p, gifts, kept }) => {
    if (!gifts.length) return `<li>${line({ href: `#/p/${p.id}/${kept ? 'ideas' : 'find'}`, title: esc(p.name), state: kept ? plural(kept, 'idée') : 'À trouver' })}</li>`;
    if (gifts.length === 1) return giftLine(p, gifts[0], false);
    return `<li class="line-group"><div class="line-group-head"><b>${esc(p.name)}</b><span class="line-state">${plural(gifts.length, 'cadeau', 'cadeaux')}</span></div><ul class="lines line-sub">${gifts.map((g) => giftLine(p, g, true)).join('')}</ul></li>`;
  };

  /** Le cadeau, en détail : son étape, son prix, et la suite. */
  const detail = (p, g) => `<div class="detail">
      <h2 class="h2">${esc(g.title)}</h2>
      <p class="is-soft">Pour ${esc(p.name)}${g.shared ? ', cadeau commun' : ''}</p>
      ${g.status === 'given' ? `<p>Offert${g.feedback && FEEDBACK[g.feedback] ? `. Accueil : ${FEEDBACK[g.feedback].toLowerCase()}` : ''}</p>` : `${track(g)}<button type="button" class="btn btn-main" data-step>${nextStep(g).label}</button>`}
      ${g.spent != null ? `<p>${g.shared ? 'Ta part' : 'Payé'} : <b>${money(g.spent)}</b></p>` : g.planned != null ? `<p>Environ <b>${money(g.planned)}</b></p>` : ''}
      <div class="acts"><button type="button" data-follow>${icon('pencil')}Fête, étape et prix</button><a href="#/p/${p.id}/ideas">${icon('user')}Voir la fiche ${esc(de(p.name))}</a></div></div>`;

  const sums = (s) => {
    const total = s.spent + s.planned;
    const left = s.budget ? s.budget - total : null;
    const say = left == null ? (total ? `<b>${money(total)}</b> pour cette fête` : '') : left < 0 ? `Budget dépassé de <b>${money(-left)}</b>` : `Il reste <b>${money(left)}</b> sur ${money(s.budget)}`;
    const editable = s.kind !== 'autre' && !(s.in < 0);
    return `<div class="fest-sums">${budgetBar(s.spent, s.planned, s.budget)}<p>${say ? `<span>${say}</span>` : ''}${editable ? `<button type="button" class="link" data-budget="${esc(s.key)}">${s.budget ? 'Modifier' : 'Fixer un budget'}</button>` : ''}</p>
      ${s.foreign ? `<p class="hint-text">${plural(s.foreign, 'prix dans une autre devise n’est pas compté', 'prix dans une autre devise ne sont pas comptés')}.</p>` : ''}</div>`;
  };
  const status = (s) => {
    const done = s.rows.filter((r) => r.gifts.length).length;
    if (!s.rows.length) return 'Aucun cadeau';
    if (s.kind === 'autre') return plural(s.rows.reduce((n, r) => n + r.gifts.length, 0), 'cadeau', 'cadeaux');
    if (done === s.rows.length) return `${icon('check')}Prévu`;
    return done ? `${done} sur ${s.rows.length}<span class="sr"> ont leur cadeau</span>` : 'À trouver';
  };
  const party = (s) => {
    // Ce qui reste à faire passe devant.
    const rows = [...s.rows].sort((a, b) => !!a.gifts.length - !!b.gifts.length);
    const title = `${esc(s.title)}${s.in != null ? ` <small>${esc(Math.abs(s.in) <= 30 ? when(s.in) : dayMonth(s.on.slice(5)))}</small>` : ''}`;
    return fold(
      s.key,
      title,
      status(s),
      `${rows.length ? `<ul class="lines">${rows.map(rowOf).join('')}</ul>` : '<p class="block-say">Pour y ajouter un cadeau prévu, ouvre-le et choisis « Fête, étape et prix ».</p>'}${sums(s)}${s.kind === 'custom' ? `<p><button type="button" class="link link-danger" data-del-event="${esc(s.key.split(':')[1])}">Supprimer cette fête</button></p>` : ''}`,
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
            <div class="acts acts-row"><button type="button" data-shopping>${icon('check')}Liste de courses</button><button type="button" data-add-event>${icon('plus')}Ajouter une fête</button><a href="api/calendar.ics" download="giftfinder-fetes.ics">${icon('calendar')}Mettre dans mon agenda</a></div>`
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
    if ('open' in b.dataset) openGift(b.closest('[data-id]').dataset.id);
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

  function openGift(id) {
    const find = () => {
      const row = data.sections.flatMap((s) => s.rows).find((r) => r.gifts.some((g) => g.id === id));
      return row && { p: row.person, g: row.gifts.find((x) => x.id === id) };
    };
    const s = sheet(find().g.title, () => $(`[data-id="${id}"] [data-open]`, root)?.focus({ preventScroll: true }));
    const draw = () => {
      const now = find();
      if (now) s.draw(detail(now.p, now.g));
      else s.close();
    };
    draw();
    const refresh = async () => {
      await reload();
      draw();
    };
    s.box.addEventListener('click', (e) => {
      const b = e.target.closest('button');
      if (!b) return;
      const { p, g } = find();
      if ('follow' in b.dataset) busy(b, () => openFollow(p.id, g, 'stage', refresh));
      else if ('step' in b.dataset)
        busy(b, async () => {
          const { to, body } = nextStep(g);
          await api.patch(`/people/${p.id}/ideas/${g.id}`, body);
          await refresh();
          const price = to === 'bought' && !g.shared && g.paid == null;
          if (to === 'given') toast('Offert. On te demandera dans quelques jours si ça a plu.');
          else toast(to === 'bought' ? 'Noté comme acheté.' : 'Noté comme emballé.', price ? { action: 'Noter le prix', onAction: () => openFollow(p.id, { ...g, progress: to }, 'paid', refresh) } : {});
        });
    });
  }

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
          open.add(r.event.key);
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
                    <p class="idea-facts">${(i.paid ?? i.priceMax) != null ? `<span>${esc(amount(i.paid ?? i.priceMax, i.paid != null ? currency : i.currency))}</span>` : ''}${i.url ? `<a class="link" href="${esc(i.url)}" target="_blank" rel="noopener noreferrer">${esc(i.site || 'Voir le lien')}${icon('external')}</a>` : ''}</p>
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
