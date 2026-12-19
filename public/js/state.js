// État partagé de l'interface.
import { api } from './api.js';

export const state = {
  about: null, // informations publiques de l'instance
  me: null, // compte connecté (null sinon)
  tree: null, // arbre des goûts, chargé une fois
  nodes: new Map(), // goût → { id, label, children, parent, root, depth }
};

/** Pages lisibles sans compte. */
export const isPublicPage = (hash) => /^#\/(about$|changelog$|invite\/|invitation\/|reply\/|repondre\/|wishlist\/|reset-password\/|nouveau-mot-de-passe\/|a-propos$)/.test(hash);

/** Recharge le compte et la coque (connexion, déconnexion, changement de nom). */
export const reboot = () => window.dispatchEvent(new CustomEvent('gf:boot'));

/** L'arbre a changé : il sera relu à la prochaine page qui s'en sert. */
export function forgetTree() {
  state.tree = null;
  state.nodes.clear();
}

export async function loadTree() {
  if (state.tree) return state.tree;
  const { tree } = await api.get('/taxonomy');
  const walk = (nodes, parent, root, depth) => {
    for (const n of nodes) {
      const x = Object.assign(n, { parent, root: root || n.id, depth });
      state.nodes.set(n.id, x);
      walk(n.children, n.id, x.root, depth + 1);
    }
  };
  walk(tree, null, null, 0);
  state.tree = tree;
  return tree;
}
