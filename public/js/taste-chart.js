// Rose des goûts : représentation en deux dimensions du profil de goûts par grande famille.
import { esc, plural } from './ui.js';
import { motifShape } from './paper.js';

const SIZE = 260;
const CX = SIZE / 2;
const CY = SIZE / 2;
const R0 = 15;
const R = 80;
const RM = 106;
let seq = 0;

/** Courbe fermée lissée (Catmull-Rom vers Bézier cubique) passant par chaque sommet. */
function smoothClosedPath(pts) {
  const n = pts.length;
  if (n < 3) return '';
  const f = (v) => v.toFixed(1);
  let d = `M${f(pts[0].x)} ${f(pts[0].y)}`;
  for (let i = 0; i < n; i++) {
    const p0 = pts[(i - 1 + n) % n];
    const p1 = pts[i];
    const p2 = pts[(i + 1) % n];
    const p3 = pts[(i + 2) % n];
    const c1x = p1.x + (p2.x - p0.x) * 0.15;
    const c1y = p1.y + (p2.y - p0.y) * 0.15;
    const c2x = p2.x - (p3.x - p1.x) * 0.15;
    const c2y = p2.y - (p3.y - p1.y) * 0.15;
    d += ` C${f(c1x)} ${f(c1y)} ${f(c2x)} ${f(c2y)} ${f(p2.x)} ${f(p2.y)}`;
  }
  return d + ' Z';
}

function summarize(item, self) {
  const parts = [];
  if (item.hearts) parts.push(plural(item.hearts, 'coup de cœur', 'coups de cœur'));
  if (item.likes) parts.push(`${item.likes} ${self ? 'j’aime' : 'aime'}`);
  if (!parts.length && item.dislikes) parts.push(plural(item.dislikes, 'refus', 'refus'));
  return parts.length ? parts.join(', ') : 'aucun goût noté';
}

/**
 * Dessine la rose des goûts dans `box`.
 * `onSelect(rootId)` est appelé quand on clique ou valide un axe.
 */
export function renderTasteChart(box, { tree, tastes, activeCat, self, onSelect }) {
  if (!tree.length) {
    box.innerHTML = '';
    return;
  }
  const counts = new Map(tree.map((r) => [r.id, { likes: 0, hearts: 0, dislikes: 0, score: 0 }]));
  for (const t of tastes.values()) {
    const c = counts.get(t.root);
    if (!c) continue;
    const f = t.freshness ?? 1;
    if (t.level === 2) {
      c.hearts += 1;
      c.score += 1.8 * f;
    } else if (t.level === 1) {
      c.likes += 1;
      c.score += f;
    } else if (t.level === -1) c.dislikes += 1;
  }

  const items = tree.map((r, i) => {
    const c = counts.get(r.id);
    const angle = -Math.PI / 2 + (i * 2 * Math.PI) / tree.length;
    return { ...r, ...c, angle };
  });

  const maxScore = Math.max(2, ...items.map((x) => x.score));
  const hasAny = items.some((x) => x.score > 0);
  const pts = items.map((x) => {
    const rad = x.score > 0 ? R0 + (x.score / maxScore) * (R - R0) : R0;
    return { x: CX + Math.cos(x.angle) * rad, y: CY + Math.sin(x.angle) * rad };
  });

  const gid = `tp-g-${++seq}`;
  const rings = [0.33, 0.66, 1].map((t, idx) => {
    const r = (R0 + t * (R - R0)).toFixed(1);
    return `<circle cx="${CX}" cy="${CY}" r="${r}" fill="none" stroke="var(--trait)" stroke-width="1"${idx === 1 ? ' stroke-dasharray="2 3"' : ''}/>`;
  }).join('');

  const spokes = items.map((x) => {
    const x1 = (CX + Math.cos(x.angle) * R0).toFixed(1);
    const y1 = (CY + Math.sin(x.angle) * R0).toFixed(1);
    const x2 = (CX + Math.cos(x.angle) * R).toFixed(1);
    const y2 = (CY + Math.sin(x.angle) * R).toFixed(1);
    const active = x.id === activeCat;
    return `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="${active ? 'var(--action)' : 'var(--trait)'}" stroke-width="${active ? '1.6' : '1'}"${active ? ' stroke-opacity="0.7"' : ''}/>`;
  }).join('');

  const blob = hasAny
    ? `<path class="tp-blob" d="${smoothClosedPath(pts)}" fill="url(#${gid})" stroke="var(--choix)" stroke-width="2" stroke-linejoin="round"/>`
    : `<circle cx="${CX}" cy="${CY}" r="${R0}" fill="none" stroke="var(--trait)" stroke-width="1.2" stroke-dasharray="3 3"/>`;

  const nodes = items.map((x, i) => {
    const p = pts[i];
    if (x.hearts > 0) {
      return `<circle cx="${p.x.toFixed(1)}" cy="${p.y.toFixed(1)}" r="6" fill="var(--coeur)" opacity="0.28"/><circle cx="${p.x.toFixed(1)}" cy="${p.y.toFixed(1)}" r="3.2" fill="var(--coeur)" stroke="var(--feuille)" stroke-width="1.2"/>`;
    }
    if (x.score > 0) {
      return `<circle cx="${p.x.toFixed(1)}" cy="${p.y.toFixed(1)}" r="3" fill="var(--choix)" stroke="var(--feuille)" stroke-width="1.2"/>`;
    }
    if (x.dislikes > 0) {
      const dx = (CX + Math.cos(x.angle) * (R0 + 5)).toFixed(1);
      const dy = (CY + Math.sin(x.angle) * (R0 + 5)).toFixed(1);
      return `<circle cx="${dx}" cy="${dy}" r="2.2" fill="none" stroke="var(--encre-2)" stroke-width="1.2" opacity="0.7"/>`;
    }
    return '';
  }).join('');

  const axes = items.map((x) => {
    const mx = CX + Math.cos(x.angle) * RM;
    const my = CY + Math.sin(x.angle) * RM;
    const active = x.id === activeCat;
    const a = x.hearts > 0 ? 'var(--coeur)' : x.score > 0 ? 'var(--encre)' : active ? 'var(--action)' : 'var(--encre-2)';
    const b = x.hearts > 0 ? 'var(--feuille)' : x.score > 0 ? 'var(--choix)' : active ? 'var(--feuille)' : 'var(--sol-2)';
    const dim = x.score > 0 || active ? '' : ' opacity="0.45"';
    const info = `${x.label}|${summarize(x, self)}`;
    return `<g class="tp-axis" data-axis="${esc(x.id)}" data-info="${esc(info)}" tabindex="0" role="button" aria-label="${esc(info.replace("|", " : "))}">
      <circle cx="${mx.toFixed(1)}" cy="${my.toFixed(1)}" r="13" fill="transparent"/>
      ${active ? `<circle class="tp-ring" cx="${mx.toFixed(1)}" cy="${my.toFixed(1)}" r="12" fill="var(--sol-2)" stroke="var(--action)" stroke-width="1.5"/>` : ''}
      <g transform="translate(${(mx - 8.5).toFixed(1)} ${(my - 8.5).toFixed(1)}) scale(0.425)"${dim}>${motifShape(x.id, a, b)}</g>
    </g>`;
  }).join('');

  const top = [...items].filter((x) => x.score > 0).sort((a, b) => b.score - a.score).slice(0, 3);
  const defaultNote = hasAny
    ? `<b>Dominantes</b> : ${top.map((x) => esc(x.label)).join(', ')}`
    : `Note quelques goûts pour voir se dessiner ${self ? 'ton profil' : 'son profil'}.`;

  box.innerHTML = `
    <div class="tp-head">
      <span class="tp-title">Profil des goûts</span>
      ${hasAny ? `<span class="tp-count">${plural(items.filter((x) => x.score > 0).length, 'famille', 'familles')}</span>` : ''}
    </div>
    <svg class="tp-svg" viewBox="0 0 ${SIZE} ${SIZE}" role="group" aria-label="Profil des goûts">
      <defs>
        <radialGradient id="${gid}" cx="50%" cy="50%" r="50%">
          <stop offset="0%" stop-color="var(--coeur)" stop-opacity="0.48"/>
          <stop offset="60%" stop-color="var(--choix)" stop-opacity="0.34"/>
          <stop offset="100%" stop-color="var(--action)" stop-opacity="0.26"/>
        </radialGradient>
      </defs>
      <g aria-hidden="true">
        ${rings}${spokes}${blob}
        <circle cx="${CX}" cy="${CY}" r="2.2" fill="var(--encre-2)" opacity="0.4"/>
        ${nodes}
      </g>
      ${axes}
    </svg>
    <figcaption class="tp-note">${defaultNote}</figcaption>`;

  const note = box.querySelector('.tp-note');
  const showInfo = (el) => {
    const axis = el?.closest('[data-axis]');
    if (!axis) return;
    const [name, ...rest] = axis.dataset.info.split('|');
    note.innerHTML = `<b>${esc(name)}</b> : ${esc(rest.join(' '))}`;
  };
  const resetInfo = () => {
    note.innerHTML = defaultNote;
  };
  box.onpointerover = (e) => showInfo(e.target);
  box.onpointerout = (e) => {
    if (!e.relatedTarget || !box.contains(e.relatedTarget) || !e.relatedTarget.closest?.('[data-axis]')) resetInfo();
  };
  box.onfocusin = (e) => showInfo(e.target);
  box.onfocusout = (e) => {
    if (!box.contains(e.relatedTarget)) resetInfo();
  };
  box.onclick = (e) => {
    const axis = e.target.closest('[data-axis]');
    if (axis && onSelect) onSelect(axis.dataset.axis);
  };
  box.onkeydown = (e) => {
    if (e.key !== 'Enter' && e.key !== ' ') return;
    const axis = e.target.closest('[data-axis]');
    if (!axis) return;
    e.preventDefault();
    if (onSelect) onSelect(axis.dataset.axis);
  };
}
