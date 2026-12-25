// Réglages de l'instance (administration) : une section par domaine, recherche, contrôles adaptés,
// brouillon avec aperçu et comparaison, réinitialisation, historique, import/export JSON.
// Le menu et les emplacements ([data-fields], [data-history], [data-savebar]) viennent de admin.js.
import { api } from '../api.js';
import { state } from '../state.js';
import { esc, icon, $, $$, busy, toast, toastError, dialog, confirmBox, agoDate, plural } from '../ui.js';
import { applyRuntimeConfig, setPreviewConfig, clearPreviewConfig } from '../runtime-config.js';

const ACTION_LABELS = {
  update: 'Mise à jour',
  reset_section: 'Réinitialisation de section',
  reset_all: 'Réinitialisation globale',
  import: 'Import JSON',
  rollback: 'Retour arrière',
};

const deepClone = (v) => (Array.isArray(v) ? [...v] : v);
const plain = (s) => String(s ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
const short = (s, max = 60) => (s.length > max ? `${s.slice(0, max).trimEnd()}…` : s);
// Ces contrôles ont besoin de toute la largeur ; les autres tiennent à droite du libellé.
const WIDE = new Set(['string', 'text', 'url', 'list', 'secret']);
const equalVal = (a, b) => JSON.stringify(a) === JSON.stringify(b);

function formatVal(v, field) {
  if (field?.secret) return v ? '•••••••• (modifié)' : '—';
  if (v === '***REDACTED***') return '•••••••• (masqué)';
  if (typeof v === 'boolean') return v ? 'Activé' : 'Désactivé';
  if (Array.isArray(v)) return v.length ? v.join(', ') : '(vide)';
  if (v === '' || v === null || v === undefined) return '(vide)';
  if (field?.type === 'select') {
    const opt = field.options?.find((o) => o.value === v);
    if (opt) return opt.label;
  }
  return field?.unit ? `${v} ${field.unit}` : String(v);
}

function validateClientField(field, raw) {
  if (field.type === 'number') {
    const n = Number(String(raw ?? '').replace(',', '.'));
    if (!Number.isFinite(n)) return `${field.label} : nombre attendu.`;
    if (field.min !== undefined && n < field.min) return `${field.label} : minimum ${field.min}.`;
    if (field.max !== undefined && n > field.max) return `${field.label} : maximum ${field.max}.`;
  }
  if (field.type === 'color') {
    if (!/^#[0-9a-fA-F]{6}$/.test(String(raw ?? '').trim())) return `${field.label} : couleur hexadécimale invalide (#RRGGBB).`;
  }
  if (field.type === 'url') {
    const s = String(raw ?? '').trim();
    if (s) {
      try {
        const u = new URL(s);
        if (u.protocol !== 'http:' && u.protocol !== 'https:') throw new Error('proto');
      } catch {
        return `${field.label} : URL http:// ou https:// invalide.`;
      }
    } else if (!field.allowEmpty) {
      return `${field.label} : URL requise.`;
    }
  }
  if (field.pattern && field.type === 'string') {
    const v = String(raw ?? '').trim();
    if (v && !new RegExp(field.pattern).test(field.lowercase ? v.toLowerCase() : v)) return `${field.label} : ${field.patternError || 'format invalide.'}`;
  }
  if (field.minLength && String(raw ?? '').trim().length < field.minLength) {
    return `${field.label} : ne peut pas être vide.`;
  }
  return null;
}

/** Texte court avec **gras** et `code`, sans autre balise : tout le reste est échappé. */
const inline = (t) => esc(t).replace(/\*\*(.+?)\*\*/g, '<b>$1</b>').replace(/`(.+?)`/g, '<code>$1</code>');

/** Mode d'emploi d'une section (étapes, liens, bouton d'essai), décrit dans le schéma. */
function renderGuide(dom) {
  const g = dom.guide;
  if (!g) return '';
  return `<div class="cfg-guide" data-guide="${esc(dom.id)}">
    <h3>${esc(g.title)}</h3>
    <ol>${g.steps.map((t) => `<li>${inline(t)}</li>`).join('')}</ol>
    ${g.links?.length ? `<p class="cfg-guide-links">${g.links.map((l) => `<a class="link" href="${esc(l.url)}" target="_blank" rel="noopener noreferrer">${esc(l.label)}</a>`).join(' · ')}</p>` : ''}
    ${g.note ? `<p class="cfg-help">${esc(g.note)}</p>` : ''}
    ${g.action ? `<div class="cfg-guide-action"><button type="button" class="btn btn-sm" data-guide-action="${esc(dom.id)}">${esc(g.action.label)}</button><p data-guide-result="${esc(dom.id)}" role="status" aria-live="polite"></p></div>` : ''}
  </div>`;
}

export function mountConfig(root, payload, { onSearch }) {
  const schema = payload.schema;
  let saved = { ...payload.settings };
  let draft = {};
  let secrets = payload.secrets;
  let history = payload.history || [];
  let activeDomain = null;
  let query = '';
  let previewOn = false;
  let fieldErrors = {};

  const fieldMap = new Map(schema.fields.map((f) => [f.key, f]));

  const currentVal = (key) => (Object.hasOwn(draft, key) ? deepClone(draft[key]) : deepClone(saved[key]));
  const isDirty = (key) => Object.hasOwn(draft, key) && !equalVal(draft[key], saved[key]);
  const dirtyKeys = () => Object.keys(draft).filter((k) => !equalVal(draft[k], saved[k]));
  const dirtyCountInDomain = (domainId) =>
    schema.fields.filter((f) => f.domain === domainId && isDirty(f.key)).length;

  function setDraftValue(key, val) {
    const field = fieldMap.get(key);
    if (!field) return;
    if (field.secret) {
      if (val === '') delete draft[key];
      else draft[key] = val;
    } else if (equalVal(val, saved[key])) {
      delete draft[key];
    } else {
      draft[key] = val;
    }
    const err = field.secret && !val ? null : validateClientField(field, val);
    if (err) fieldErrors[key] = err;
    else delete fieldErrors[key];
    syncPreview();
    syncDirtyUI();
  }

  function syncPreview() {
    if (!previewOn) return;
    const overrides = {};
    for (const k of dirtyKeys()) {
      const f = fieldMap.get(k);
      if (f?.public && !f.secret) overrides[k] = draft[k];
    }
    setPreviewConfig(overrides);
  }

  function syncDirtyUI() {
    const count = dirtyKeys().length;
    // Plus rien à montrer : l'aperçu s'arrête avec la dernière modification.
    if (!count && previewOn) {
      previewOn = false;
      clearPreviewConfig();
    }
    const bar = $('[data-savebar]', root);
    bar.hidden = count === 0;
    $('[data-dirty-label]', bar).textContent = plural(count, 'modification non enregistrée', 'modifications non enregistrées');
    $('[data-save]', bar).disabled = Object.keys(fieldErrors).length > 0;
    const eye = $('[data-preview-toggle]', bar);
    eye.setAttribute('aria-pressed', String(previewOn));
    eye.textContent = previewOn ? 'Arrêter l’aperçu' : 'Aperçu';
    for (const d of schema.domains) {
      const badge = $(`[data-dirty-count="${d.id}"]`, root);
      const n = dirtyCountInDomain(d.id);
      badge.textContent = n || '';
      badge.hidden = n === 0;
    }
    // État visuel de chaque ligne de paramètre
    for (const row of $$('[data-field]', root)) {
      const key = row.dataset.field;
      const changed = isDirty(key);
      row.classList.toggle('is-dirty', changed);
      const pill = $('[data-dirty-pill]', row);
      if (pill) pill.hidden = !changed;
      const errEl = $('[data-err]', row);
      if (errEl) {
        errEl.textContent = fieldErrors[key] || '';
        errEl.hidden = !fieldErrors[key];
      }
      const defLine = $('[data-default-line]', row);
      if (defLine) defLine.hidden = equalVal(currentVal(key), fieldMap.get(key).default);
    }
  }

  function renderControl(f) {
    const val = currentVal(f.key);
    const id = `cfg-${f.key}`;

    if (f.type === 'boolean') {
      return `<label class="cfg-switch" for="${id}">
        <input id="${id}" type="checkbox" data-input="${f.key}" ${val ? 'checked' : ''}>
        <span class="cfg-slider" aria-hidden="true"></span>
        <span class="cfg-switch-state">${val ? 'Activé' : 'Désactivé'}</span>
      </label>`;
    }

    if (f.type === 'color') {
      return `<div class="cfg-color">
        <input id="${id}" type="color" data-input="${f.key}" value="${esc(val)}" aria-label="${esc(f.label)}">
        <input type="text" data-color-hex="${f.key}" value="${esc(val)}" maxlength="7" pattern="^#[0-9a-fA-F]{6}$" aria-label="Code hexadécimal pour ${esc(f.label)}">
      </div>`;
    }

    if (f.type === 'number' && f.control === 'slider') {
      return `<div class="cfg-range">
        <input id="${id}" type="range" data-input="${f.key}" min="${f.min}" max="${f.max}" step="${f.step || 1}" value="${esc(val)}">
        <div class="cfg-range-num">
          <input type="number" data-range-num="${f.key}" min="${f.min}" max="${f.max}" step="${f.step || 1}" value="${esc(val)}" aria-label="${esc(f.label)}">
          ${f.unit ? `<span class="cfg-unit">${esc(f.unit)}</span>` : ''}
        </div>
      </div>`;
    }

    if (f.type === 'select') {
      return `<select id="${id}" data-input="${f.key}">
        ${f.options.map((o) => `<option value="${esc(o.value)}" ${o.value === val ? 'selected' : ''}>${esc(o.label)}</option>`).join('')}
      </select>`;
    }

    if (f.type === 'text') {
      return `<textarea id="${id}" rows="2" data-input="${f.key}" ${f.maxLength ? `maxlength="${f.maxLength}"` : ''}>${esc(val)}</textarea>`;
    }

    if (f.type === 'list') {
      const items = Array.isArray(val) ? val : [];
      return `<div class="cfg-list" data-list="${f.key}">
        <div class="cfg-chips">${items.map((item) => `<span class="cfg-chip">${esc(item)}<button type="button" data-list-del="${f.key}" data-item="${esc(item)}" aria-label="Retirer ${esc(item)}">×</button></span>`).join('')}</div>
        <div class="cfg-list-add">
          <input id="${id}" type="text" data-list-input="${f.key}" placeholder="Ajouter…" ${f.itemMaxLength ? `maxlength="${f.itemMaxLength}"` : ''}>
          <button type="button" class="btn btn-sm" data-list-add="${f.key}">Ajouter</button>
        </div>
      </div>`;
    }

    if (f.type === 'secret') {
      const meta = secrets?.fields?.[f.key] || { isSet: false, hint: '' };
      return `<div class="cfg-secret">
        <input id="${id}" type="password" autocomplete="new-password" data-input="${f.key}" value="${esc(draft[f.key] || '')}" placeholder="${meta.isSet ? `Défini (${meta.hint}) : laisse vide pour le garder` : 'Non configuré'}">
        ${meta.isSet ? `<button type="button" class="btn btn-sm" data-clear-secret="${f.key}">Effacer</button>` : ''}
      </div>`;
    }

    return `<input id="${id}" type="${f.type === 'url' ? 'url' : 'text'}" data-input="${f.key}" value="${esc(val)}" ${f.maxLength ? `maxlength="${f.maxLength}"` : ''} ${f.type === 'url' ? 'placeholder="https://…"' : f.placeholder ? `placeholder="${esc(f.placeholder)}" spellcheck="false"` : ''}>`;
  }

  function renderFieldRow(f) {
    const changed = isDirty(f.key);
    const err = fieldErrors[f.key] || '';
    return `<div class="cfg-row ${WIDE.has(f.type) ? 'cfg-row-wide' : ''} ${changed ? 'is-dirty' : ''}" data-field="${f.key}">
      <div class="cfg-meta">
        <div class="cfg-label-line">
          <label class="cfg-label" for="cfg-${f.key}">${esc(f.label)}</label>
          <span class="cfg-pill" data-dirty-pill ${changed ? '' : 'hidden'}>Modifié</span>
        </div>
        <p class="cfg-help">${esc(f.help)}</p>
        ${f.where ? `<p class="cfg-help cfg-where"><b>Où le trouver :</b> ${esc(f.where)}</p>` : ''}
      </div>
      <div class="cfg-ctrl">${renderControl(f)}</div>
      <p class="cfg-err" data-err role="alert" ${err ? '' : 'hidden'}>${esc(err)}</p>
      ${f.secret ? '' : `<p class="cfg-default" data-default-line ${equalVal(currentVal(f.key), f.default) ? 'hidden' : ''}><span>Par défaut : ${esc(formatVal(f.default, f))}</span> <button type="button" class="link" data-reset-field="${f.key}" aria-label="Rétablir « ${esc(f.label)} »">Rétablir</button></p>`}
    </div>`;
  }

  function renderEnvStatus() {
    const env = secrets?.env || {};
    return `<div class="cfg-env">
      <h3 class="cfg-env-h">Réglé sur le serveur (lecture seule)</h3>
      <ul class="cfg-env-list">
        <li><span>Clé de chiffrement (<code>APP_SECRET</code>)</span><span class="cfg-badge ${env.appSecretConfigured ? 'is-ok' : 'is-warn'}">${env.appSecretConfigured ? 'Configurée' : 'Absente'}</span></li>
        <li><span>Code d’installation (<code>SETUP_CODE</code>)</span><span class="cfg-badge ${env.setupCodeConfigured ? 'is-ok' : ''}">${env.setupCodeConfigured ? 'Configuré' : 'Non défini'}</span></li>
        <li><span>Cookies sécurisés (<code>SECURE_COOKIES</code>)</span><span class="cfg-badge ${env.secureCookies ? 'is-ok' : ''}">${env.secureCookies ? 'Actif' : 'Inactif'}</span></li>
      </ul>
    </div>`;
  }

  function renderHistory() {
    if (!history.length) return '<p class="hint-text">Aucun réglage modifié pour le moment.</p>';
    return `<ul class="cfg-history">
      ${history
        .map((h, i) => {
          const keys = Object.keys(h.changes || {});
          const line = (k) => {
            const f = fieldMap.get(k);
            const ch = h.changes[k];
            return `<li><b>${esc(f?.label || k)}</b> : ${esc(short(formatVal(ch.before, f)))} → ${esc(short(formatVal(ch.after, f)))}</li>`;
          };
          return `<li>
            <div class="cfg-h-main">
              <p><b>${esc(ACTION_LABELS[h.action] || h.action)}</b> <span class="hint-text">par ${esc(h.actorName)}, le ${agoDate(h.createdAt)}</span></p>
              <ul class="cfg-h-diffs">${keys.slice(0, 4).map(line).join('')}</ul>
              ${keys.length > 4 ? `<details class="cfg-h-more"><summary>${plural(keys.length - 4, 'autre réglage', 'autres réglages')}</summary><ul class="cfg-h-diffs">${keys.slice(4).map(line).join('')}</ul></details>` : ''}
            </div>
            ${i ? `<button type="button" class="btn btn-sm" data-rollback="${esc(h.id)}">${icon('undo')}Revenir à cet état</button>` : '<span class="cfg-badge is-ok">État actuel</span>'}
          </li>`;
        })
        .join('')}
    </ul>`;
  }

  function paintHistory() {
    $('[data-history]', root).innerHTML = `
      <div class="cfg-rows">
        <div class="cfg-row"><div class="cfg-meta"><p class="cfg-label">Copie des réglages</p><p class="cfg-help">Un fichier JSON avec tous les réglages, sans les secrets.</p></div>
          <div class="cfg-ctrl"><button type="button" class="btn btn-sm" data-export>Exporter</button><button type="button" class="btn btn-sm" data-import>Importer</button></div></div>
        <div class="cfg-row"><div class="cfg-meta"><p class="cfg-label">Réglages d’origine</p><p class="cfg-help">Remet toutes les sections à leurs valeurs par défaut. Les secrets sont gardés.</p></div>
          <div class="cfg-ctrl"><button type="button" class="btn btn-sm" data-reset-all>Tout rétablir</button></div></div>
      </div>
      <h3 class="cfg-sec-title">Dernières modifications</h3>${renderHistory()}`;
  }

  function paintFields() {
    const box = $('[data-fields]', root);
    const rows = (fields) => `<div class="cfg-rows">${fields.map(renderFieldRow).join('')}</div>`;
    const words = plain(query).split(/\s+/).filter(Boolean);
    if (words.length) {
      const found = schema.domains
        .map((d) => [d, schema.fields.filter((f) => f.domain === d.id && words.every((w) => plain(`${f.label} ${f.key} ${f.help} ${d.label}`).includes(w)))])
        .filter(([, fields]) => fields.length);
      const total = found.reduce((n, [, fields]) => n + fields.length, 0);
      box.innerHTML = `<header class="adm-head"><div><h2 class="h2">Recherche</h2><p role="status">${total ? `${plural(total, 'réglage trouvé', 'réglages trouvés')} pour « ${esc(query.trim())} ».` : `Aucun réglage ne correspond à « ${esc(query.trim())} ».`}</p></div></header>
        ${found.map(([d, fields]) => `<h3 class="cfg-sec-title">${esc(d.label)}</h3>${rows(fields)}`).join('')}`;
      return;
    }
    const dom = schema.domains.find((d) => d.id === activeDomain);
    if (!dom) {
      box.innerHTML = '';
      return;
    }
    const fields = schema.fields.filter((f) => f.domain === dom.id);
    const custom = fields.some((f) => !f.secret && !equalVal(saved[f.key], f.default));
    box.innerHTML = `<header class="adm-head"><div><h2 class="h2">${esc(dom.label)}</h2><p>${esc(dom.description)}</p></div>
        ${custom ? `<button type="button" class="btn btn-sm" data-reset-section="${dom.id}">${icon('undo')}Rétablir la section</button>` : ''}</header>
      ${renderGuide(dom)}${rows(fields)}${dom.id === 'integrations' ? renderEnvStatus() : ''}`;
  }

  function paint() {
    paintFields();
    paintHistory();
    syncDirtyUI();
  }

  /** Reprend l'état du serveur. forget : les modifications en attente à abandonner (toutes, par défaut). */
  function applyServerResult(res, forget = () => true) {
    saved = { ...res.settings };
    if (res.secrets) secrets = res.secrets;
    if (res.history) history = res.history;
    for (const k of Object.keys(draft).filter(forget)) {
      delete draft[k];
      delete fieldErrors[k];
    }
    refreshPublicAbout();
    paint();
    syncPreview();
  }

  async function refreshPublicAbout() {
    try {
      state.about = await api.get('/about');
      applyRuntimeConfig();
    } catch {
      // Non bloquant
    }
  }

  function openDiffModal() {
    const keys = dirtyKeys();
    if (!keys.length) return;
    const rows = keys
      .map((k) => {
        const f = fieldMap.get(k);
        return `<tr>
          <td><b>${esc(f?.label || k)}</b><br><small><code>${esc(k)}</code></small></td>
          <td class="cfg-diff-old">${esc(formatVal(saved[k], f))}</td>
          <td class="cfg-diff-new">${esc(formatVal(draft[k], f))}</td>
        </tr>`;
      })
      .join('');
    dialog(
      `<h2 class="h2">Comparer</h2>
      <p class="hint-text">Vérifie les modifications avant de les publier en direct.</p>
      <div class="cfg-diff-wrap"><table class="cfg-diff-table"><thead><tr><th>Paramètre</th><th>Actuel</th><th>Nouveau</th></tr></thead><tbody>${rows}</tbody></table></div>`,
      'Comparaison avant et après'
    );
  }

  function openImportModal() {
    const d = dialog(
      `<h2 class="h2">Importer une configuration JSON</h2>
      <p class="hint-text">Choisis un fichier exporté ou colle son contenu. Les secrets masqués sont ignorés afin de ne pas écraser ceux en place.</p>
      <div class="cfg-import-body">
        <input type="file" accept=".json,application/json" data-file aria-label="Fichier JSON à importer">
        <textarea rows="8" data-json aria-label="Contenu JSON de la configuration" placeholder='{"settings": { ... }}'></textarea>
        <div data-import-report></div>
        <div class="row">
          <button type="button" class="btn" data-validate>Valider</button>
          <button type="button" class="btn btn-main" data-apply disabled>Appliquer l’import</button>
        </div>
      </div>`,
      'Importer JSON'
    );
    const ta = $('[data-json]', d);
    const report = $('[data-import-report]', d);
    const applyBtn = $('[data-apply]', d);
    let parsedJson = null;

    $('[data-file]', d).addEventListener('change', async (e) => {
      const file = e.target.files?.[0];
      if (!file) return;
      ta.value = await file.text();
      parsedJson = null;
      applyBtn.disabled = true;
      report.innerHTML = '';
    });

    ta.addEventListener('input', () => {
      parsedJson = null;
      applyBtn.disabled = true;
    });

    $('[data-validate]', d).addEventListener('click', (e) =>
      busy(e.currentTarget, async () => {
        let obj;
        try {
          obj = JSON.parse(ta.value);
        } catch (err) {
          report.innerHTML = `<p class="cfg-err">JSON invalide : ${esc(err.message)}</p>`;
          applyBtn.disabled = true;
          return;
        }
        const res = await api.post('/admin/config/import/validate', obj);
        if (!res.ok) {
          report.innerHTML = `<div class="cfg-import-err">${res.errors.map((m) => `<p>• ${esc(m)}</p>`).join('')}</div>`;
          applyBtn.disabled = true;
          return;
        }
        parsedJson = obj;
        const warns = res.warnings.map((w) => `<p class="hint-text">⚠ ${esc(w)}</p>`).join('');
        const diffs = res.changes.length
          ? `<ul class="cfg-import-list">${res.changes.map((c) => `<li><b>${esc(c.label)}</b> : ${esc(formatVal(c.before, fieldMap.get(c.key)))} → ${esc(formatVal(c.after, fieldMap.get(c.key)))}</li>`).join('')}</ul>`
          : '<p class="hint-text">Aucun changement détecté par rapport à la configuration actuelle.</p>';
        report.innerHTML = `<div class="cfg-import-ok"><b>Validation réussie</b>${warns}${diffs}</div>`;
        applyBtn.disabled = res.changes.length === 0;
      })
    );

    applyBtn.addEventListener('click', () =>
      busy(applyBtn, async () => {
        if (!parsedJson) return;
        const res = await api.post('/admin/config/import', parsedJson);
        d.close();
        applyServerResult(res);
        toast(`${plural(res.changed.length, 'paramètre importé', 'paramètres importés')}.`);
      })
    );
  }

  $('[data-savebar]', root).innerHTML = `<span data-dirty-label role="status"></span>
    <div class="cfg-savebar-do">
      <button type="button" class="btn btn-sm" data-preview-toggle></button>
      <button type="button" class="btn btn-sm" data-diff>Comparer</button>
      <button type="button" class="btn btn-sm" data-discard>Annuler</button>
      <button type="button" class="btn btn-main btn-sm" data-save>Enregistrer</button>
    </div>`;
  paint();

  // Événements délégués
  root.addEventListener('input', (e) => {
    const t = e.target;
    if (t.hasAttribute('data-search')) {
      query = t.value;
      paintFields();
      onSearch(!!query.trim());
      return;
    }
    if (t.dataset.input) {
      const f = fieldMap.get(t.dataset.input);
      if (!f) return;
      if (f.type === 'boolean') return; // géré sur change
      const val = f.type === 'number' ? Number(t.value) : t.value;
      setDraftValue(f.key, val);
      if (f.type === 'color') {
        const hex = $(`[data-color-hex="${f.key}"]`, root);
        if (hex) hex.value = t.value;
      }
      if (f.type === 'number' && f.control === 'slider') {
        const num = $(`[data-range-num="${f.key}"]`, root);
        if (num) num.value = t.value;
      }
      return;
    }
    if (t.dataset.colorHex) {
      const key = t.dataset.colorHex;
      const v = t.value.trim();
      setDraftValue(key, v);
      if (/^#[0-9a-fA-F]{6}$/.test(v)) {
        const picker = $(`[data-input="${key}"]`, root);
        if (picker) picker.value = v;
      }
      return;
    }
    if (t.dataset.rangeNum) {
      const key = t.dataset.rangeNum;
      const v = Number(t.value);
      setDraftValue(key, v);
      const slider = $(`[data-input="${key}"]`, root);
      if (slider && Number.isFinite(v)) slider.value = String(v);
    }
  });

  root.addEventListener('change', (e) => {
    const t = e.target;
    if (!t.dataset.input) return;
    const f = fieldMap.get(t.dataset.input);
    if (!f) return;
    if (f.type === 'boolean') {
      setDraftValue(f.key, t.checked);
      const st = $('.cfg-switch-state', t.closest('.cfg-switch'));
      if (st) st.textContent = t.checked ? 'Activé' : 'Désactivé';
    } else if (f.type === 'select') {
      setDraftValue(f.key, t.value);
    }
  });

  root.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && e.target.dataset.listInput) {
      e.preventDefault();
      $(`[data-list-add="${e.target.dataset.listInput}"]`, root)?.click();
    }
  });

  root.addEventListener('click', async (e) => {
    const addBtn = e.target.closest('[data-list-add]');
    if (addBtn) {
      const key = addBtn.dataset.listAdd;
      const f = fieldMap.get(key);
      const inp = $(`[data-list-input="${key}"]`, root);
      let item = (inp?.value || '').trim();
      if (f.uppercase) item = item.toUpperCase();
      if (!item) return;
      const arr = [...(currentVal(key) || [])];
      if (!arr.includes(item)) {
        arr.push(item.slice(0, f.itemMaxLength || 40));
        setDraftValue(key, arr);
        paintFields();
      }
      return;
    }

    const delBtn = e.target.closest('[data-list-del]');
    if (delBtn) {
      const key = delBtn.dataset.listDel;
      const item = delBtn.dataset.item;
      const arr = (currentVal(key) || []).filter((x) => x !== item);
      if (!arr.length && fieldMap.get(key)?.default?.length) {
        toast('Au moins un élément doit rester dans cette liste.');
        return;
      }
      setDraftValue(key, arr);
      paintFields();
      return;
    }

    const guideBtn = e.target.closest('[data-guide-action]');
    if (guideBtn) {
      const dom = schema.domains.find((d) => d.id === guideBtn.dataset.guideAction);
      const action = dom?.guide?.action;
      const out = $(`[data-guide-result="${dom.id}"]`, root);
      const pending = action.needsSaved && schema.fields.some((f) => f.key.startsWith(action.needsSaved) && isDirty(f.key));
      if (pending) {
        out.className = 'cfg-guide-result is-err';
        out.textContent = 'Enregistre d’abord tes modifications : l’essai utilise la configuration enregistrée.';
        return;
      }
      out.className = 'cfg-guide-result';
      out.textContent = 'Envoi en cours…';
      busy(guideBtn, async () => {
        try {
          const res = await api.post(action.endpoint, {});
          out.textContent = `Message envoyé à ${res.to}. Vérifie ta boîte de réception (et les indésirables).${res.enabled === false ? ' Attention : « Envoyer des e-mails » est encore désactivé.' : ''}${res.publicUrl === false ? ' Pour les notifications, renseigne aussi l’adresse publique de l’application.' : ''}`;
        } catch (err) {
          out.className = 'cfg-guide-result is-err';
          out.textContent = err.message;
        }
      });
      return;
    }

    const resetOne = e.target.closest('[data-reset-field]');
    if (resetOne) {
      const key = resetOne.dataset.resetField;
      const f = fieldMap.get(key);
      if (f) {
        setDraftValue(key, deepClone(f.default));
        paintFields();
      }
      return;
    }

    const clearSec = e.target.closest('[data-clear-secret]');
    if (clearSec) {
      const key = clearSec.dataset.clearSecret;
      if (!(await confirmBox('Supprimer définitivement ce secret enregistré ?', 'Supprimer'))) return;
      busy(clearSec, async () => {
        const res = await api.del(`/admin/config/secret/${encodeURIComponent(key)}`);
        applyServerResult(res, (k) => k === key);
        toast('Secret supprimé.');
      });
      return;
    }

    if (e.target.closest('[data-preview-toggle]')) {
      previewOn = !previewOn;
      if (previewOn) syncPreview();
      else clearPreviewConfig();
      syncDirtyUI();
      return;
    }

    if (e.target.closest('[data-diff]')) return openDiffModal();

    if (e.target.closest('[data-discard]')) {
      draft = {};
      fieldErrors = {};
      paint();
      return;
    }

    if (e.target.closest('[data-save]')) {
      const keys = dirtyKeys();
      if (!keys.length) return;
      const patch = Object.fromEntries(keys.map((k) => [k, draft[k]]));
      busy($('[data-save]', root), async () => {
        const res = await api.patch('/admin/config', { settings: patch });
        applyServerResult(res);
        toast('Configuration enregistrée et appliquée.');
      });
      return;
    }

    const resetSec = e.target.closest('[data-reset-section]');
    if (resetSec) {
      const domId = resetSec.dataset.resetSection;
      const domLabel = schema.domains.find((d) => d.id === domId)?.label || domId;
      if (!(await confirmBox(`Rétablir les valeurs par défaut pour « ${domLabel} » ?`, 'Rétablir'))) return;
      busy(resetSec, async () => {
        const res = await api.post('/admin/config/reset', { section: domId });
        applyServerResult(res, (k) => fieldMap.get(k)?.domain === domId);
        toast(`Section « ${domLabel} » rétablie.`);
      });
      return;
    }

    if (e.target.closest('[data-reset-all]')) {
      if (!(await confirmBox('Rétablir tous les paramètres par défaut (hors secrets) ?', 'Tout rétablir'))) return;
      busy(e.target.closest('[data-reset-all]'), async () => {
        const res = await api.post('/admin/config/reset', {});
        applyServerResult(res);
        toast('Configuration rétablie par défaut.');
      });
      return;
    }

    if (e.target.closest('[data-export]')) {
      busy(e.target.closest('[data-export]'), async () => {
        const data = await api.get('/admin/config/export');
        const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `giftfinder-config-${new Date().toISOString().slice(0, 10)}.json`;
        a.click();
        setTimeout(() => URL.revokeObjectURL(url), 1000);
        toast('Configuration exportée (secrets masqués).');
      });
      return;
    }

    if (e.target.closest('[data-import]')) return openImportModal();

    const rb = e.target.closest('[data-rollback]');
    if (rb) {
      if (!(await confirmBox('Revenir à cet état antérieur de la configuration ?', 'Revenir'))) return;
      busy(rb, async () => {
        const res = await api.post(`/admin/config/history/${encodeURIComponent(rb.dataset.rollback)}/rollback`);
        applyServerResult(res);
        toast('État antérieur restauré.');
      });
    }
  });

  return {
    /** Affiche un domaine de réglages (null : aucun) et quitte la recherche. */
    show(domainId) {
      activeDomain = domainId;
      query = '';
      $('[data-search]', root).value = '';
      paintFields();
    },
    // L'aperçu d'un brouillon ne survit pas à la page d'administration.
    cleanup: clearPreviewConfig,
  };
}
