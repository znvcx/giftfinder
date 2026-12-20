// Chargé avant l'affichage, pour éviter un éclair de l'autre thème.
(() => {
  const apply = (t) => {
    document.documentElement.dataset.theme = t;
    document.querySelector('meta[name=theme-color]').content = t === 'clair' ? '#f3f2f7' : '#15121e';
  };
  let saved = null;
  try {
    saved = localStorage.getItem('gf-theme');
  } catch {
    // Stockage refusé par le navigateur : thème sombre, sans mémoire.
  }
  apply(saved === 'clair' ? 'clair' : 'sombre');
  window.gfTheme = () => {
    const t = document.documentElement.dataset.theme === 'clair' ? 'sombre' : 'clair';
    apply(t);
    try {
      localStorage.setItem('gf-theme', t);
    } catch {
      // Le choix vaudra pour cette visite.
    }
    window.dispatchEvent(new CustomEvent('gf:theme-changed', { detail: t }));
    return t;
  };
})();
