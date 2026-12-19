// Le papier cadeau de chaque personne. Il s'imprime à partir de ses goûts : une famille de goûts = un motif,
// et plus on en sait, plus le papier est rempli. Le même profil donne toujours le même papier.

// Papiers : fond, encre principale, encre claire, ruban, encre du ruban.
export const PALETTES = [
  { name: 'Prune', bg: '#4D3160', a: '#E6B8A6', b: '#F4E9DA', r: '#DDAA62' },
  { name: 'Sable', bg: '#D6C6AB', a: '#573A45', b: '#FBF7EE', r: '#7B3047' },
  { name: 'Bleu encre', bg: '#2B4066', a: '#A9C3E4', b: '#F2EBDC', r: '#D9927F' },
  { name: 'Bordeaux', bg: '#6C2739', a: '#EBB3AE', b: '#F6E9D8', r: '#DDB06A' },
  { name: 'Lavande', bg: '#B7ACD3', a: '#3C2C64', b: '#F8F3FD', r: '#3C2C64' },
  { name: 'Sapin', bg: '#264A43', a: '#B9CFB4', b: '#F2EBDC', r: '#C9A25E' },
  { name: 'Rose ancien', bg: '#CFA2A6', a: '#58253A', b: '#FBF0ED', r: '#58253A' },
  { name: 'Ardoise', bg: '#4C5668', a: '#CBD5E3', b: '#EDC07C', r: '#EBE3D8' },
];
export const palette = (i) => PALETTES[(((i | 0) % PALETTES.length) + PALETTES.length) % PALETTES.length];

// Un dessin par famille, dans un carré de 40, en deux encres (a, b).
const DRAW = {
  'video-games': (a, b) => `<path d="M14 4h12v10h10v12H26v10H14V26H4V14h10z" fill="${a}"/><circle cx="20" cy="20" r="4.5" fill="${b}"/>`,
  'games-toys': (a, b) => `<path d="M4 15h32v19H4z" fill="${a}"/><path d="M8 8h9v7H8zM23 8h9v7h-9z" fill="${b}"/>`,
  reading: (a, b) => `<path d="M20 11 4 6v23l16 6z" fill="${a}"/><path d="m20 11 16-5v23l-16 6z" fill="${b}"/>`,
  music: (a, b) => `<circle cx="20" cy="20" r="16" fill="${a}"/><circle cx="20" cy="20" r="6.5" fill="${b}"/><circle cx="20" cy="20" r="2" fill="${a}"/>`,
  screen: (a, b) => `<path d="M4 20a16 16 0 0 1 32 0z" fill="${b}"/><path d="M4 22h32a16 16 0 0 1-32 0z" fill="${a}"/><path d="m16 12 11 8-11 8z" fill="${a}"/>`,
  sports: (a, b) => `<circle cx="20" cy="20" r="16" fill="${a}"/><path d="M9 8.500c7 6 7 17 0 23M31 8.500c-7 6-7 17 0 23" fill="none" stroke="${b}" stroke-width="3"/>`,
  nature: (a, b) => `<path d="M5 35C3 16 14 5 35 5c0 21-11 32-30 30z" fill="${a}"/><path d="M6 34 26 14" stroke="${b}" stroke-width="3" stroke-linecap="round"/>`,
  crafts: (a, b) => `<path d="M5 27c5-18 9-18 10-6s6 12 9 0 7-12 11-6" fill="none" stroke="${a}" stroke-width="6" stroke-linecap="round"/><circle cx="31" cy="31" r="4.500" fill="${b}"/>`,
  cooking: (a, b) => `<path d="M3 13h34a17 17 0 0 1-34 0z" fill="${a}"/><path d="M8.500 16.500h23a12 12 0 0 1-23 0z" fill="${b}"/><path d="M20 16v12M14 16l3 10M26 16l-3 10" stroke="${a}" stroke-width="2"/>`,
  fashion: (a, b) => `<path d="m20 20-16-11v22zM20 20l16-11v22z" fill="${a}"/><circle cx="20" cy="20" r="5" fill="${b}"/>`,
  home: (a, b) => `<path d="M5 36V20a15 15 0 0 1 30 0v16z" fill="${a}"/><path d="M14 36V22a6 6 0 0 1 12 0v14z" fill="${b}"/>`,
  science: (a, b) => `<g fill="none" stroke="${a}" stroke-width="3"><ellipse cx="20" cy="20" rx="17" ry="7" transform="rotate(45 20 20)"/><ellipse cx="20" cy="20" rx="17" ry="7" transform="rotate(-45 20 20)"/></g><circle cx="20" cy="20" r="4" fill="${b}"/>`,
  outings: (a, b) => `<path d="M2 34 15 12l8 13 4-6 11 15z" fill="${a}"/><circle cx="29" cy="10" r="5.500" fill="${b}"/>`,
  fandoms: (a, b) => `<path d="m20 2 4.500 13.500L38 20l-13.500 4.500L20 38l-4.500-13.500L2 20l13.500-4.500z" fill="${a}"/><circle cx="20" cy="20" r="3.500" fill="${b}"/>`,
  other: (a, b) => `<path d="M20 35C6 26 3 18 5 12c3-7 12-7 15 0 3-7 12-7 15 0 2 6-1 14-15 23z" fill="${a}"/><circle cx="20" cy="18" r="4" fill="${b}"/>`,
};
export const MOTIFS = Object.keys(DRAW);

/** Un motif seul, en pictogramme. */
export const motifShape = (root, a = 'currentColor', b = 'var(--sol)') => (DRAW[root] || DRAW.fandoms)(a, b);
export const motif = (root, a = 'currentColor', b = 'var(--sol)') => `<svg class="motif" viewBox="0 0 40 40" aria-hidden="true">${motifShape(root, a, b)}</svg>`;

/** Petit tirage reproductible (FNV-1a) : mêmes goûts, même papier. */
function hash(s) {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  h ^= h >>> 15;
  return (Math.imul(h, 2246822519) ^ (h >>> 13)) >>> 0;
}

const COLS = 5;
const ROWS = 4;
const CELL = 54;
let serial = 0;

/** Remplit la grille : chaque exemplaire d'un motif a sa place préférée, pour que le papier évolue sans se réorganiser. */
function layout(seed, motifs) {
  const cells = new Array(COLS * ROWS).fill(null);
  // Une famille ajoutée par l'administration n'a pas de dessin à elle : elle prend l'étoile.
  const own = Object.entries(motifs).filter(([r]) => !MOTIFS.includes(r));
  if (own.length) motifs = { ...motifs, fandoms: own.reduce((n, [, v]) => n + v, motifs.fandoms || 0) };
  const copies = MOTIFS.filter((r) => motifs[r] > 0).flatMap((r) => Array.from({ length: Math.min(6, Math.ceil(Math.sqrt(motifs[r]) * 1.4)) }, (_, j) => ({ r, j })));
  copies.sort((x, y) => x.j - y.j);
  for (const { r, j } of copies) {
    let k = hash(`${seed}/${r}/${j}`) % cells.length;
    let tries = 0;
    while (cells[k] && tries++ < cells.length) k = (k + 7) % cells.length;
    if (!cells[k]) cells[k] = r;
  }
  return cells;
}

/**
 * Papier en SVG, à poser dans un conteneur positionné.
 * person : { id, palette, motifs } ; scale : taille des motifs.
 */
export function paper(person, { scale = 1, cls = '' } = {}) {
  const c = palette(person.palette);
  const id = `pp${++serial}`;
  const cells = layout(person.id, person.motifs || {});
  const w = COLS * CELL;
  const h = ROWS * CELL;
  const one = (r, i) => {
    const row = Math.floor(i / COLS);
    const x = (i % COLS) * CELL + (row % 2 ? CELL / 2 : 0);
    const y = row * CELL;
    const turn = [0, 90, 180, -20, 25, 0][hash(`${person.id}:${i}`) % 6];
    const flip = hash(`${i}:${person.id}`) % 3 === 0;
    const shape = r ? DRAW[r](flip ? c.b : c.a, flip ? c.a : c.b) : `<circle cx="20" cy="20" r="2.2" fill="${c.a}" opacity=".5"/>`;
    const at = (px) => `<g transform="translate(${px + 7} ${y + 7}) rotate(${turn} 20 20)">${shape}</g>`;
    // Un motif à cheval sur le bord droit est répété à gauche, pour que le raccord soit invisible.
    return at(x) + (x + CELL > w ? at(x - w) : '');
  };
  return `<svg class="paper ${cls}" aria-hidden="true" preserveAspectRatio="none"><defs><pattern id="${id}" width="${w}" height="${h}" patternUnits="userSpaceOnUse" patternTransform="scale(${scale}) rotate(-14)">${cells.map(one).join('')}</pattern></defs><rect width="100%" height="100%" fill="${c.bg}"/><rect width="100%" height="100%" fill="url(#${id})"/></svg>`;
}

/** Le nœud posé au croisement des rubans. */
export const bow = (person) => {
  const { r } = palette(person.palette);
  return `<svg class="bow" viewBox="0 0 120 84" aria-hidden="true"><g fill="${r}"><path d="M58 40C40 6 6 2 5 22s28 28 53 20z"/><path d="M62 40C80 6 114 2 115 22s-28 28-53 20z"/><path d="M56 42 34 82l-6-13-14 2 38-33zM64 42l22 40 6-13 14 2-38-33z"/></g><g fill="none" stroke="#15121E" stroke-opacity=".28" stroke-width="2.500" stroke-linecap="round"><path d="M50 36C40 24 26 17 17 20M70 36c10-12 24-19 33-16"/></g><rect x="50" y="30" width="20" height="20" rx="5" fill="${r}"/><rect x="50" y="30" width="20" height="20" rx="5" fill="#15121E" fill-opacity=".16"/></svg>`;
};

/** Largeur des lettres d'un nom : un nom court s'étale, un nom long se resserre (police à largeur variable). */
export const stretch = (name) => {
  const n = [...String(name)].length;
  return n <= 4 ? 150 : n <= 6 ? 128 : n <= 9 ? 100 : n <= 13 ? 78 : 62;
};
