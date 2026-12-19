// Champs communs à la création et à la modification d'une personne.
import { state } from '../state.js';
import { esc } from '../ui.js';

const MONTHS = ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre'];

export function personForm(p = null, { relation = true, adminGroups = [] } = {}) {
  const [m, d] = (p?.birthday || '-').split('-');
  return `
    <label class="field"><span>Prénom ou surnom</span><input name="name" maxlength="40" required autocomplete="off" value="${esc(p?.name || '')}"></label>
    ${relation ? `<label class="field"><span>Pour toi, c’est</span><select name="relation">${Object.entries(state.about.relations).map(([k, v]) => `<option value="${k}" ${k === (p?.relation || 'ami') ? 'selected' : ''}>${esc(v)}</option>`).join('')}</select></label>` : ''}
    <fieldset class="field"><legend>Anniversaire, si tu veux un rappel</legend>
      <div class="row row-tight">
        <select name="day" aria-label="Jour"><option value="">Jour</option>${Array.from({ length: 31 }, (_, i) => String(i + 1).padStart(2, '0')).map((x) => `<option value="${x}" ${x === d ? 'selected' : ''}>${Number(x)}</option>`).join('')}</select>
        <select name="month" aria-label="Mois"><option value="">Mois</option>${MONTHS.map((x, i) => [String(i + 1).padStart(2, '0'), x]).map(([k, x]) => `<option value="${k}" ${k === m ? 'selected' : ''}>${x}</option>`).join('')}</select>
        <input name="birthYear" type="number" min="1900" max="${new Date().getFullYear()}" placeholder="Année (opt.)" aria-label="Année de naissance (facultatif)" value="${esc(p?.birthYear ?? '')}" style="max-width:7.5rem">
      </div>
      <small>L’année reste facultative (utile surtout pour un enfant afin d’éviter les idées trop jeunes ou trop ardues).</small>
    </fieldset>
    ${
      adminGroups.length
        ? `<fieldset class="field"><legend>Partager dans un groupe</legend>${adminGroups
            .map(
              (g) =>
                `<label class="tick"><input type="checkbox" name="groupId" value="${esc(g.id)}"><span>Ajouter au groupe « ${esc(g.name)} »<small>Visible par tous les membres de ce groupe.</small></span></label>`
            )
            .join('')}</fieldset>`
        : ''
    }`;
}

export function readPersonForm(f) {
  const [d, m] = [f.day.value, f.month.value];
  if (!!d !== !!m) throw new Error('Choisis le jour et le mois de l’anniversaire, ou aucun des deux.');
  const rawYear = f.birthYear?.value?.trim();
  const groupBoxes = f.querySelectorAll ? [...f.querySelectorAll('input[name="groupId"]:checked')].map((x) => x.value) : [];
  return {
    name: f.name.value,
    ...(f.relation ? { relation: f.relation.value } : {}),
    birthday: d ? `${m}-${d}` : null,
    birthYear: rawYear ? Number(rawYear) : null,
    ...(groupBoxes.length ? { groupIds: groupBoxes } : {}),
  };
}
