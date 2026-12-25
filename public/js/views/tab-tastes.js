// Les goûts en détail, sous « Ce que je sais » : l'arbre, d'une grande famille jusqu'au détail le plus fin.
import { api } from '../api.js';
import { state, loadTree } from '../state.js';
import { esc, icon, $, $$, busy, dialog, toast, toastError, plural, treeOptions } from '../ui.js';
import { motif } from '../paper.js';
import { enrich } from '../notes.js';
import { renderTasteChart } from '../taste-chart.js';

const flat = (s) => s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/œ/g, 'oe');
const LEVELS = [[-1, 'Non'], [1, 'Aime'], [2, 'Coup de cœur']];
const LEVELS_SELF = [[-1, 'Non'], [1, 'J’aime'], [2, 'Coup de cœur']];

// La vue à plat de tout ce qui est déjà noté, coups de cœur d'abord.
const KNOWN = 'tout';

// Famille ouverte, gardée le temps de la visite.
const opened = new Map();

export async function mount(root, ctx) {
  const { id, self } = ctx;
  const [tree, data] = await Promise.all([loadTree(), api.get(`/people/${id}/tastes`)]);
  let tastes = new Map(data.tastes.map((t) => [t.id, t]));
  let wants = data.wants;
  const open = new Set();
  const suggestions = new Map();
  // La seule branche dont le champ « Préciser » est ouvert : sinon la page se couvre de champs vides.
  let writing = null;
  const last = opened.get(id);
  let cat = last === KNOWN || state.nodes.has(last) ? last : tastes.size ? KNOWN : tree[0].id;
  let query = '';

  root.innerHTML = `
    <div class="block-head"><a class="back" href="#/p/${id}/profile">${icon('back')}${self ? 'Mes goûts en bref' : 'Ce que je sais'}</a>
      <h2 class="h2">${self ? 'Tous mes goûts' : 'Tous ses goûts'}</h2><p class="block-say">Touche un goût pour le changer, ou une famille pour en ajouter.</p></div>
    <div class="tastes">
      <div class="cats-col">
        <label class="sr" for="find">Chercher ou ajouter un goût</label>
        <div class="find">${icon('search')}<input id="find" type="search" placeholder="Chercher ou ajouter" enterkeyhint="done" maxlength="60" autocomplete="off"></div>
        <nav class="cats" aria-label="Grandes familles"></nav>
        <figure class="taste-profile" aria-label="Profil des goûts en deux dimensions"></figure>
      </div>
      <div class="branch"></div>
    </div>`;
  const cats = $('.cats', root);
  const branch = $('.branch', root);
  const profile = $('.taste-profile', root);

  const level = (t) => tastes.get(t)?.level ?? null;
  const customs = (parent) => [...tastes.values()].filter((t) => t.custom && t.parent === parent);
  const hasBelow = (n) => customs(n.id).length > 0 || n.children.some((c) => level(c.id) != null || hasBelow(c));
  const ageLabel = (days) => {
    if (!days || days < 30) return 'moins d’un mois';
    if (days >= 365) {
      const y = Math.floor(days / 365);
      return plural(y, 'an', 'ans');
    }
    return `${Math.max(1, Math.round(days / 30))} mois`;
  };
  const staleItems = () =>
    [...tastes.values()]
      .filter((t) => t.stale && t.level > 0 && (self || t.source !== 'self'))
      .sort((a, b) => (b.ageDays ?? 0) - (a.ageDays ?? 0));
  const freshBadge = (t) => (t?.stale && t.level > 0 && (self || t.source !== 'self') ? `<span class="fresh-badge is-stale">noté il y a ${ageLabel(t.ageDays)}</span>` : '');

  function paintCats() {
    const staleCount = staleItems().length;
    const all = `<button type="button" class="cat" data-cat="${KNOWN}" ${cat === KNOWN && !query ? 'aria-current="true"' : ''}><span>Déjà notés</span>${tastes.size ? `<b${staleCount ? ` title="${plural(staleCount, 'goût à vérifier', 'goûts à vérifier')}"` : ''}>${tastes.size}</b>` : ''}</button>`;
    cats.innerHTML = all + tree
      .map((r) => {
        const n = [...tastes.values()].filter((t) => t.root === r.id && t.level > 0).length;
        return `<button type="button" class="cat" data-cat="${r.id}" ${r.id === cat && !query ? 'aria-current="true"' : ''}>${motif(r.id, 'var(--encre)', 'var(--choix)')}<span>${esc(r.label)}</span>${n ? `<b aria-label="${plural(n, 'goût connu', 'goûts connus')}">${n}</b>` : ''}</button>`;
      })
      .join('');
  }

  /** Boutons Non / Aime / Coup de cœur. La parole de la personne elle-même ne se modifie pas à sa place. */
  function meter(t, label) {
    const x = tastes.get(t);
    if (!self && x?.source === 'self') return `<span class="said">${esc({ '-1': 'N’aime pas', 1: 'Aime', 2: 'Coup de cœur' }[x.level])}, dit par ${esc(ctx.p.name)}</span>`;
    const edit = x ? `<button type="button" class="icon-btn" data-edit aria-label="Modifier ou supprimer ${esc(label)}">${icon('pencil')}</button>` : '';
    return `<span class="taste-do"><span class="meter" role="group" aria-label="${esc(label)}">${(self ? LEVELS_SELF : LEVELS).map(([v, l]) => `<button type="button" data-level="${v}" aria-pressed="${x?.level === v}">${v === 2 ? `${icon('heart')}<span class="long">${l}</span>` : l}</button>`).join('')}</span>${edit}</span>`;
  }

  function row(n) {
    const kids = n.children.length > 0;
    const lv = level(n.id);
    // Une branche s'ouvre quand on aime ce qu'elle contient, ou à la demande.
    const isOpen = open.has(n.id) || (!open.has(`-${n.id}`) && (lv > 0 || hasBelow(n)));
    const mine = customs(n.id);
    return `<li class="topic lv-${lv ?? 0}" data-topic="${n.id}">
      <div class="topic-row">
        <button type="button" class="topic-name" data-open aria-expanded="${isOpen}">${icon('right')}<span>${esc(n.label)}</span>${freshBadge(tastes.get(n.id))}</button>
        ${meter(n.id, n.label)}
      </div>
      ${isOpen ? `<div class="topic-in">${kids ? `<ul>${n.children.map(row).join('')}</ul>` : ''}${mine.length ? `<ul>${mine.map(customRow).join('')}</ul>` : ''}${preciser(n)}</div>` : ''}
    </li>`;
  }
  const customRow = (t) => `<li class="topic lv-${t.level}" data-topic="${t.id}"><div class="topic-row"><span class="topic-name topic-own"><span>${esc(t.label)}</span>${freshBadge(t)}</span>${meter(t.id, t.label)}</div></li>`;
  function preciser(n) {
    const s = suggestions.get(n.id);
    if (writing !== n.id) return `<p class="more-open"><button type="button" class="link" data-write="${n.id}">${icon('plus')}Préciser ${esc(n.label)}</button></p>`;
    return `<form class="more" data-more="${n.id}"><label class="sr" for="more-${n.id}">Préciser ${esc(n.label)}</label><input id="more-${n.id}" name="label" maxlength="60" placeholder="Un nom, une marque, un style…" autocomplete="off"><button class="btn btn-sm">Ajouter</button>
      ${state.me.ai.available ? `<button type="button" class="link" data-refine="${n.id}">${s ? 'D’autres pistes' : 'Proposer des pistes'}</button>` : ''}
      ${s?.length ? `<div class="hints">${s.map((l) => `<button type="button" class="hint" data-hint="${esc(l)}">${icon('plus')}${esc(l)}</button>`).join('')}</div>` : ''}</form>`;
  }

  function revalSection() {
    const items = staleItems();
    if (!items.length) return '';
    return `<section class="reval-box" aria-label="Goûts à vérifier">
      <div class="reval-head">
        <h2 class="h2">Toujours d’actualité ?</h2>
        <p>${self ? 'Ces goûts datent un peu.' : 'Ces goûts datent un peu.'}</p>
      </div>
      <ul class="reval-list">
        ${items
          .map(
            (t) => `<li data-reval="${esc(t.id)}">
              <div class="reval-meta"><strong>${esc(t.label)}</strong><small>noté il y a ${ageLabel(t.ageDays)}</small></div>
              <div class="reval-actions">
                <button type="button" class="btn btn-sm" data-revalidate-keep="${esc(t.id)}">${icon('check')}Oui, toujours</button>
                <button type="button" class="btn btn-sm" data-revalidate-drop="${esc(t.id)}">${icon('x')}Plus vraiment</button>
              </div>
            </li>`
          )
          .join('')}
      </ul>
    </section>`;
  }

  function paintBranch() {
    if (query) {
      const q = flat(query);
      const hits = [...state.nodes.values()].filter((n) => flat(n.label).includes(q)).slice(0, 30);
      const own = [...tastes.values()].filter((t) => t.custom && flat(t.label).includes(q));
      branch.innerHTML = `<button type="button" class="btn btn-main add-typed" data-quick>${icon('plus')}<span>Ajouter « ${esc(query)} »</span></button>${hits.length + own.length ? `<h2 class="h2">Dans la liste</h2><ul class="topics">${hits.map(row).join('')}${own.map(customRow).join('')}</ul>` : ''}`;
      return;
    }
    const roots = wants.length ? `<section class="wants"><h2 class="h2">${self ? 'Mes « oui » aux cartes' : 'Les « oui » aux cartes'}</h2><p class="hint-text">${self ? `Tendances repérées au tri. Pour un cadeau précis, utilise <a class="link" href="#/p/${id}/wishes">Mes envies</a>.` : `Tendances repérées au tri. Les cadeaux demandés sont dans <a class="link" href="#/p/${id}/ideas">Cadeaux</a>.`}</p><ul>${wants.map((w) => `<li>${esc(w.label)}${w.source === 'self' && !self ? `<small>dit par ${esc(ctx.p.name)}</small>` : ''}${self || w.source !== 'self' ? `<button type="button" class="icon-btn" data-unwant="${esc(w.key)}" aria-label="Retirer ${esc(w.label)}">${icon('x')}</button>` : ''}</li>`).join('')}</ul></section>` : '';
    if (cat === KNOWN) {
      // Une étiquette par goût ; la toucher ouvre de quoi le changer.
      const known = (self ? LEVELS_SELF : LEVELS)
        .toReversed()
        .map(([v, label]) => {
          const list = [...tastes.values()].filter((t) => t.level === v).sort((a, b) => a.label.localeCompare(b.label, 'fr'));
          const chip = (t) => {
            const said = !self && t.source === 'self';
            const kind = { 2: 'love', 1: 'yes', '-1': 'no' }[v];
            return `<li data-topic="${esc(t.id)}">${said ? `<span class="chip chip-${kind}">${esc(t.label)}<small>dit par ${esc(ctx.p.name)}</small></span>` : `<button type="button" class="chip chip-${kind}" data-edit aria-label="Modifier ${esc(t.label)}">${esc(t.label)}</button>`}</li>`;
          };
          return list.length ? `<h3 class="known-h">${v === 2 ? 'Coups de cœur' : v === 1 ? label : self ? 'Je n’aime pas' : 'N’aime pas'}</h3><ul class="chips">${list.map(chip).join('')}</ul>` : '';
        })
        .join('');
      branch.innerHTML = `${revalSection()}<h2 class="h2 known-title">Déjà notés</h2>${known ? known : '<p>Rien pour l’instant. Écris un goût dans le champ de recherche, ou ouvre une famille.</p>'}${roots}`;
      return;
    }
    const r = state.nodes.get(cat);
    const own = customs(r.id);
    branch.innerHTML = `<div class="branch-head lv-${level(r.id) ?? 0}" data-topic="${r.id}"><h2 class="h2">${esc(r.label)}</h2>${meter(r.id, r.label)}</div>
      <ul class="topics">${r.children.map(row).join('')}${own.map(customRow).join('')}</ul>${preciser(r)}${roots}`;
  }
  const paintProfile = () =>
    renderTasteChart(profile, {
      tree,
      tastes,
      activeCat: query ? null : cat,
      self,
      onSelect: (idCat) => {
        cat = idCat;
        opened.set(id, cat);
        query = $('#find', root).value = '';
        paint();
        $(`[data-cat="${CSS.escape(cat)}"]`, cats)?.scrollIntoView({ block: 'nearest', inline: 'center' });
      },
    });
  const paint = () => {
    paintProfile();
    paintCats();
    paintBranch();
  };
  const take = (d) => {
    tastes = new Map(d.tastes.map((t) => [t.id, t]));
    wants = d.wants;
    ctx.update(d.person);
  };
  /** Redessine sans perdre la position du clavier. */
  const keepFocus = (selector) => {
    paint();
    selector && $(selector, root)?.focus({ preventScroll: true });
  };
  paint();

  /** Petite fenêtre : renommer un goût, le ranger ailleurs ou le supprimer. */
  function edit(topic) {
    const t = tastes.get(topic);
    // Une grande famille n'est rangée nulle part : elle est sa propre catégorie.
    const parent = t.parent || topic;
    const revalBtn = t.stale && t.level > 0 ? `<button type="button" class="btn" data-revalidate-dlg>${icon('check')}Toujours vrai</button>` : '';
    const d = dialog(
      `<h2 class="h2">Modifier ce goût</h2><form>
 <div class="field"><span>${self ? 'Ton avis' : 'Son avis'}</span><div class="seg" role="radiogroup" aria-label="Avis">${(self ? LEVELS_SELF : LEVELS).map(([v, l]) => `<label><input type="radio" name="level" value="${v}" ${v === t.level ? 'checked' : ''}><span>${l}</span></label>`).join('')}</div></div>
        <label class="field"><span>Nom</span><input name="label" maxlength="60" required autocomplete="off" value="${esc(t.label)}"></label>
        <label class="field"><span>Catégorie</span><select name="parent">${treeOptions(tree, parent)}</select></label>
        <div class="row"><button class="btn btn-main">Enregistrer</button>${revalBtn}<button type="button" class="btn" data-remove>${icon('trash')}Supprimer</button></div></form>`,
      'Modifier ce goût'
    );
    const form = $('form', d);
    $('[data-revalidate-dlg]', d)?.addEventListener('click', (e) =>
      busy(e.currentTarget, async () => {
        const r = await api.post(`/people/${id}/tastes/revalidate`, { topic, keep: true });
        d.close();
        take(r);
        paint();
        toast(`« ${t.label} » est confirmé.`);
      })
    );
    form.addEventListener('submit', (e) => {
      e.preventDefault();
      busy($('.btn-main', form), async () => {
        const moved = form.parent.value !== parent || form.label.value.trim() !== t.label;
        let r = moved ? await api.patch(`/people/${id}/tastes`, { topic, parent: form.parent.value, label: form.label.value }) : { id: topic };
        const next = Number(form.elements.level.value);
        if (next !== t.level) r = { ...(await api.put(`/people/${id}/tastes`, { topic: r.id, level: next })), id: r.id };
        d.close();
        if (r.tastes) take(r);
        keepFocus(`[data-topic="${CSS.escape(r.id)}"] [data-edit]`);
        if (form.parent.value !== parent) toast(`Rangé dans « ${state.nodes.get(form.parent.value).label} ».`);
      });
    });
    $('[data-remove]', d).addEventListener('click', (e) =>
      busy(e.currentTarget, async () => {
        const r = await api.put(`/people/${id}/tastes`, { topic, level: null });
        d.close();
        take(r);
        paint();
        toast(`« ${t.label} » est supprimé.`, {
          action: 'Annuler',
          onAction: () =>
            busy(null, async () => {
              take(t.custom ? await api.post(`/people/${id}/tastes/custom`, { parent: t.parent, label: t.label, level: t.level }) : await api.put(`/people/${id}/tastes`, { topic, level: t.level }));
              if (root.isConnected) paint();
            }),
        });
      })
    );
  }

  const add = (parent, label, btn) =>
    busy(btn, async () => {
      take(await api.post(`/people/${id}/tastes/custom`, { parent, label }));
      open.add(parent);
      if (suggestions.has(parent)) suggestions.set(parent, suggestions.get(parent).filter((l) => l !== label));
      keepFocus(`#more-${CSS.escape(parent)}`);
    });

  /** Ajoute ce qui est écrit dans le champ, puis montre où c'est rangé. */
  const quick = (btn) =>
    busy(btn, async () => {
      const d = await api.post(`/people/${id}/tastes/quick`, { label: query });
      take(d);
      cat = KNOWN;
      opened.set(id, cat);
      toast(`Ajouté : ${d.added.map((x) => tastes.get(x)?.label).filter(Boolean).join(', ')}.`);
      query = $('#find', root).value = '';
      keepFocus('#find');
      // Inconnu de l'arbre : l'IA lui cherche sa place et ce qu'il révèle, pendant que la saisie continue.
      if (d.added.some((x) => x.startsWith('c:')))
        enrich(id).then(async (r) => {
          if (!r || !root.isConnected) return;
          take(await api.get(`/people/${id}/tastes`));
          if (!query && !writing) paint();
          if (r.learned.length) toast(`L’IA en a déduit : ${r.learned.map((l) => l.label).join(', ')}.`);
        }).catch(() => {});
    });

  root.addEventListener('click', async (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    if (b.hasAttribute('data-quick')) quick(b);
    else if (b.hasAttribute('data-edit')) edit(b.closest('[data-topic]').dataset.topic);
    else if (b.dataset.cat) {
      cat = b.dataset.cat;
      opened.set(id, cat);
      query = $('#find', root).value = '';
      keepFocus(`[data-cat="${cat}"]`);
    } else if (b.dataset.level) {
      const topic = b.closest('[data-topic]').dataset.topic;
      const v = Number(b.dataset.level);
      const next = level(topic) === v ? null : v;
      const before = tastes.get(topic);
      // Affiché tout de suite ; remis en place si le serveur refuse.
      const n = state.nodes.get(topic);
      if (next == null) tastes.delete(topic);
      else tastes.set(topic, { ...(before || { id: topic, label: n?.label, root: n?.root, parent: n?.parent, source: self ? 'self' : 'others' }), level: next });
      if (next > 0) open.delete(`-${topic}`);
      keepFocus(`[data-topic="${CSS.escape(topic)}"] [data-level="${v}"]`);
      try {
        take(await api.put(`/people/${id}/tastes`, { topic, level: next }));
      } catch (err) {
        if (before) tastes.set(topic, before);
        else tastes.delete(topic);
        toastError(err);
        paint();
      }
    } else if (b.hasAttribute('data-open')) {
      const t = b.closest('[data-topic]').dataset.topic;
      const was = b.getAttribute('aria-expanded') === 'true';
      open.delete(t);
      open.delete(`-${t}`);
      open.add(was ? `-${t}` : t);
      paintBranch();
      $(`[data-topic="${CSS.escape(t)}"] [data-open]`, root)?.focus({ preventScroll: true });
    } else if (b.dataset.write) {
      writing = b.dataset.write;
      paintBranch();
      $(`#more-${CSS.escape(writing)}`, root).focus();
    } else if (b.dataset.refine) {
      const t = b.dataset.refine;
      await busy(b, async () => {
        const { labels } = await api.post(`/people/${id}/tastes/refine`, { topic: t });
        suggestions.set(t, labels);
        paintBranch();
      });
    } else if (b.dataset.revalidateKeep) {
      const topic = b.dataset.revalidateKeep;
      const t = tastes.get(topic);
      busy(b, async () => {
        take(await api.post(`/people/${id}/tastes/revalidate`, { topic, keep: true }));
        paint();
        toast(`« ${t?.label || 'Ce goût'} » est confirmé.`);
      });
    } else if (b.dataset.revalidateDrop) {
      const topic = b.dataset.revalidateDrop;
      const t = tastes.get(topic);
      busy(b, async () => {
        take(await api.post(`/people/${id}/tastes/revalidate`, { topic, keep: false }));
        paint();
        if (t) {
          toast(`« ${t.label} » est retiré.`, {
            action: 'Annuler',
            onAction: () =>
              busy(null, async () => {
                take(t.custom ? await api.post(`/people/${id}/tastes/custom`, { parent: t.parent, label: t.label, level: t.level }) : await api.put(`/people/${id}/tastes`, { topic, level: t.level }));
                if (root.isConnected) paint();
              }),
          });
        }
      });
    } else if (b.dataset.hint) add(b.closest('[data-more]').dataset.more, b.dataset.hint, b);
    else if (b.dataset.unwant)
      busy(b, async () => {
        await api.del(`/people/${id}/cards`, { key: b.dataset.unwant });
        take(await api.get(`/people/${id}/tastes`));
        paint();
      });
  });
  root.addEventListener('submit', (e) => {
    const f = e.target.closest('[data-more]');
    if (!f) return;
    e.preventDefault();
    if (f.label.value.trim()) add(f.dataset.more, f.label.value.trim(), $('.btn', f));
  });
  $('#find', root).addEventListener('keydown', (e) => {
    if (e.key !== 'Enter' || !query) return;
    e.preventDefault();
    quick(e.target);
  });
  $('#find', root).addEventListener('input', (e) => {
    query = e.target.value.trim();
    $$('.cat', cats).forEach((c) => c.toggleAttribute('aria-current', !query && c.dataset.cat === cat));
    paintProfile();
    paintBranch();
  });
}
