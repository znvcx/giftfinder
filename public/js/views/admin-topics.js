// Administration : l'arbre des goûts. Ajouter, renommer, déplacer, supprimer, rétablir.
import { api } from '../api.js';
import { forgetTree } from '../state.js';
import { esc, icon, $, busy, toast, dialog, confirmBox, plural, treeOptions } from '../ui.js';

export async function mountTopics(root) {
  let data = await api.get('/admin/topics');
  let nodes;
  const open = new Set();
  const count = (n) => n.children.reduce((s, c) => s + 1 + count(c), 0);

  const row = (n) => `<li data-id="${n.id}"><div class="tree-row">
      ${n.children.length ? `<button type="button" class="topic-name" data-open aria-expanded="${open.has(n.id)}">${icon('right')}<span>${esc(n.label)}</span><small>${count(n)}</small></button>` : `<span class="topic-name topic-own">${esc(n.label)}</span>`}
      <button type="button" class="icon-btn" data-add aria-label="Ajouter dans ${esc(n.label)}">${icon('plus')}</button><button type="button" class="icon-btn" data-edit aria-label="Modifier ${esc(n.label)}">${icon('pencil')}</button></div>
      ${open.has(n.id) && n.children.length ? `<ul>${n.children.map(row).join('')}</ul>` : ''}</li>`;

  function paint(focus) {
    nodes = new Map();
    (function walk(list, parent) {
      for (const n of list) {
        nodes.set(n.id, { ...n, parent });
        walk(n.children, n.id);
      }
    })(data.tree, null);
    root.innerHTML = `<ul class="tree">${data.tree.map(row).join('')}</ul>
      <div class="row"><button type="button" class="btn btn-main" data-ai>${icon('plus')}Ajouter un thème (classé par l’IA)</button>
      <button type="button" class="btn" data-add>${icon('plus')}Ajouter une grande famille</button></div>
      ${data.removed.length ? `<details class="wish-more"><summary>${plural(data.removed.length, 'goût d’origine supprimé', 'goûts d’origine supprimés')}</summary><ul class="things">${data.removed.map((n) => `<li><span>${esc(n.label)}</span><button type="button" class="btn btn-sm" data-restore="${n.id}">Rétablir</button></li>`).join('')}</ul></details>` : ''}`;
    if (focus) $(focus, root)?.focus({ preventScroll: true });
  }
  const take = (d, focus) => {
    data = d;
    forgetTree();
    paint(focus);
  };
  const at = (id, what) => `[data-id="${CSS.escape(id)}"] > .tree-row [data-${what}]`;

  /** Fenêtre commune à l'ajout (n absent) et à la modification. */
  function form(n, parent) {
    const title = n ? 'Modifier' : parent ? `Ajouter dans « ${nodes.get(parent).label} »` : 'Ajouter une grande famille';
    const fixed = n?.id === 'autres';
    const d = dialog(
      `<h2 class="h2">${esc(title)}</h2><form>
        <label class="field"><span>Nom</span><input name="label" maxlength="60" required autocomplete="off" value="${esc(n?.label)}"></label>
        ${n && !fixed ? `<label class="field"><span>Rangé dans</span><select name="parent"><option value="">Rien : c’est une grande famille</option>${treeOptions(data.tree, n.parent, n.id)}</select></label>` : ''}
        <div class="row"><button class="btn btn-main">${n ? 'Enregistrer' : 'Ajouter'}</button>${n && !fixed ? `<button type="button" class="btn" data-remove>${icon('trash')}Supprimer</button>` : ''}</div></form>`,
      title
    );
    const f = $('form', d);
    f.label.focus();
    f.addEventListener('submit', (e) => {
      e.preventDefault();
      busy($('.btn-main', f), async () => {
        const body = { label: f.label.value, parent: n ? f.parent?.value || null : parent };
        const r = n ? await api.patch(`/admin/topics/${n.id}`, body) : await api.post('/admin/topics', body);
        d.close();
        if (body.parent) open.add(body.parent);
        take(r, at(n?.id || r.id, 'edit'));
        toast(n ? 'Enregistré.' : 'Ajouté.');
      });
    });
    $('[data-remove]', d)?.addEventListener('click', async () => {
      d.close();
      const under = count(n);
      const home = n.parent ? nodes.get(n.parent).label : nodes.get('autres').label;
      if (!(await confirmBox(`Supprimer « ${n.label} »${under ? ` et ${under > 1 ? `les ${under} goûts` : 'le goût'} en dessous` : ''} ? Ce qui est déjà noté dans les profils est gardé, sous « ${home} ».`, 'Supprimer'))) return;
      busy(null, async () => {
        take(await api.del(`/admin/topics/${n.id}`));
        toast(`« ${n.label} » est supprimé.`);
      });
    });
  }

  /** Un thème écrit librement : l'IA choisit sa catégorie, et la crée si aucune ne convient. */
  function smart() {
    const d = dialog(
      `<h2 class="h2">Ajouter un thème</h2><form>
        <label class="field"><span>Thème ou centre d’intérêt</span><input name="label" maxlength="60" required autocomplete="off" placeholder="Ex. : Apiculture"></label>
        <p class="muted">L’IA le range dans la bonne catégorie, et en crée une si aucune ne convient.</p>
        <div class="row"><button class="btn btn-main">Classer et ajouter</button></div></form>`,
      'Ajouter un thème'
    );
    const f = $('form', d);
    f.label.focus();
    f.addEventListener('submit', (e) => {
      e.preventDefault();
      busy($('.btn-main', f), async () => {
        const r = await api.post('/admin/topics/ai', { label: f.label.value });
        d.close();
        const up = new Map();
        (function walk(list, parent) {
          for (const n of list) {
            up.set(n.id, { parent, label: n.label });
            walk(n.children, n.id);
          }
        })(r.tree, null);
        const home = up.get(r.parent)?.label;
        for (let id = r.parent; id; id = up.get(id)?.parent) open.add(id);
        take(r, at(r.id, 'edit'));
        toast(r.category ? `Ajouté dans « ${home} » (catégorie créée).` : `Ajouté dans « ${home} ».`);
      });
    });
  }

  paint();
  root.addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    const id = b.closest('[data-id]')?.dataset.id || null;
    if (b.hasAttribute('data-ai')) smart();
    else if (b.hasAttribute('data-open')) {
      if (!open.delete(id)) open.add(id);
      paint(at(id, 'open'));
    } else if (b.hasAttribute('data-add')) form(null, id);
    else if (b.hasAttribute('data-edit')) form(nodes.get(id));
    else if (b.dataset.restore)
      busy(b, async () => {
        take(await api.post(`/admin/topics/${b.dataset.restore}/restore`));
        toast('Rétabli.');
      });
  });
}
