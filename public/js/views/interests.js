// Saisie libre de centres d'intérêt : écrire, valider, recommencer. L'arbre des goûts propose au fil des lettres.
import { state, loadTree } from '../state.js';
import { esc, icon, $ } from '../ui.js';

const flat = (s) => s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/œ/g, 'oe');

/** Monte le champ dans `box` ; renvoie une fonction qui lit les centres d'intérêt saisis. */
export function mountInterests(box) {
  let items = [];
  box.innerHTML = `<div class="field interests">
    <label for="like"><b>Ce que cette personne aime</b> (facultatif)</label>
    <div class="interests-line"><input id="like" maxlength="200" autocomplete="off" enterkeyhint="done" placeholder="Parfum, jardinage…"><button type="button" class="btn" data-add-like>Ajouter</button></div>
    <div class="hints" data-hints></div>
    <div class="chips" data-chips aria-live="polite"></div>
    <small>Écris ce que tu sais déjà. Le cœur marque un coup de cœur.</small></div>`;
  const input = $('#like', box);
  const hints = $('[data-hints]', box);
  const chips = $('[data-chips]', box);
  loadTree().catch(() => {});

  const paint = () => {
    chips.innerHTML = items.map((x, i) => `<span class="chip"><button type="button" class="heart" data-heart="${i}" aria-pressed="${x.level === 2}" aria-label="Coup de cœur : ${esc(x.label)}">${icon('heart')}</button>${esc(x.label)}<button type="button" data-drop="${i}" aria-label="Retirer ${esc(x.label)}">${icon('x')}</button></span>`).join('');
  };
  const suggest = () => {
    const q = flat(input.value.split(',').at(-1).trim());
    const known = new Set(items.map((x) => flat(x.label)));
    const hits = q.length < 2 ? [] : [...state.nodes.values()].filter((n) => flat(n.label).split(/[\s’-]+/).some((w) => w.startsWith(q)) || flat(n.label).startsWith(q)).filter((n) => !known.has(flat(n.label)));
    hints.innerHTML = hits.slice(0, 5).map((n) => `<button type="button" class="hint" data-hint="${esc(n.label)}">${icon('plus')}${esc(n.label)}</button>`).join('');
  };
  const add = (labels) => {
    for (const label of labels.map((x) => x.trim().slice(0, 60)).filter((x) => x.length > 1)) {
      if (items.length < 40 && !items.some((x) => flat(x.label) === flat(label))) items.push({ label, level: 1 });
    }
    input.value = '';
    suggest();
    paint();
  };
  const typed = () => input.value.split(/[,;]/);

  input.addEventListener('input', suggest);
  input.addEventListener('keydown', (e) => {
    if (e.key !== 'Enter' || !input.value.trim()) return;
    e.preventDefault();
    add(typed());
  });
  box.addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    if (b.dataset.hint) {
      // La proposition remplace le dernier mot commencé ; ce qui précède la virgule est gardé.
      add([...typed().slice(0, -1), b.dataset.hint]);
      input.focus();
    } else if (b.hasAttribute('data-add-like')) {
      add(typed());
      input.focus();
    } else if (b.dataset.heart) {
      const x = items[b.dataset.heart];
      x.level = x.level === 2 ? 1 : 2;
      paint();
      $(`[data-heart="${b.dataset.heart}"]`, box).focus();
    } else if (b.dataset.drop) {
      items = items.filter((_, i) => i !== Number(b.dataset.drop));
      paint();
      input.focus();
    }
  });
  return () => {
    // Un mot écrit sans être validé compte aussi.
    if (input.value.trim()) add(typed());
    return items;
  };
}
