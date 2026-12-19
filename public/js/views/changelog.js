// Change Logs : les nouveautés, version par version, tirées de changelog.json.
// Lisible sans compte, comme « À propos ».
import { esc } from '../ui.js';

const day = (d) => new Date(`${d}T12:00:00`).toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', year: 'numeric' });

export async function render(root) {
  const res = await fetch('changelog.json').catch(() => null);
  const releases = res?.ok ? await res.json().catch(() => null) : null;
  const list = releases
    ? releases
        .map(
          (r) => `<section class="log">
        <header>
          <h2>${r.version ? `Version ${esc(r.version)}` : 'Dernières nouveautés'}</h2>
          <time datetime="${esc(r.date)}">${esc(day(r.date))}</time>
        </header>
        <ul>${r.changes.map((c) => `<li>${esc(c)}</li>`).join('')}</ul>
      </section>`
        )
        .join('')
    : '<p class="notice">Impossible de charger les nouveautés pour le moment.</p>';

  root.innerHTML = `<article class="changelog">
    <h1 class="h1">Change Logs</h1>
    <p class="lede">Les évolutions de l’application, version par version.</p>
    ${list}
  </article>`;
}
