// Comprendre une phrase tapée d'un trait : « Papa a parlé d'un couteau japonais » → qui, quoi, et le reste.
// Sans IA ni réseau. L'écran montre toujours ce qui a été compris, et tout se corrige.

/** Sans accents ni majuscules, caractère pour caractère : les positions restent celles du texte d'origine. */
const fold = (s) => Array.from({ length: s.length }, (_, i) => s[i].normalize('NFD').charAt(0).toLowerCase().charAt(0) || ' ').join('');

// « Papa m'a parlé de », « Papa, il voudrait » : ce qui peut précéder le verbe.
const LEAD = "^(?:[,:] ?)?(?:il |elle |iel )?(?:m'|nous |lui )?";
const THING = "(?=(?:un|une|des|le|la|les|du|de|deux|trois|quatre|son|sa|ses|deja) |l')";
const rule = (kind, verbs, { prep = false, lead = LEAD } = {}) => ({ kind, prep, re: new RegExp(`${lead}(?:${verbs})(?![a-z])`) });

// prep : le complément commence par « de », « à »… qu'il faut enlever. L'ordre compte : les refus d'abord.
const THEIRS = [
  rule('dislikes', "n'aime (?:vraiment )?(?:pas|plus)(?: du tout)?|deteste|ne supporte (?:pas|plus)"),
  rule('dislikes', 'ne veut (?:pas|plus)|a horreur|en a (?:marre|assez)', { prep: true }),
  rule('talked', 'a (?:re)?(?:parle|reve)|parle', { prep: true }),
  rule('talked', 'a (?:evoque|mentionne|repere|montre|vu|regarde|hesite devant|flashe sur|craque pour)'),
  rule('wish', "(?:voudrait|aimerait|veut|souhaite|souhaiterait)(?: (?:bien|vraiment|trop))?(?: (?:recevoir|avoir|qu'on lui offre))?|a demande|demande"),
  rule('wish', '(?:reve|a (?:tres |trop )?envie|a besoin|aurait besoin)', { prep: true }),
  rule('bought', "(?:vient (?:d'acheter|de recevoir|de commander)|s'est (?:achete|offert|pris|commande)|a (?:deja (?:achete|recu|eu)?|achete|recu|eu|commande)|possede(?: deja)?)"),
  rule('likes', "s'interesse|joue|fait|est (?:fan|fana|passionnee?|mordue?|accro|dingue)|s'est mise?|est a fond", { prep: true }),
  rule('likes', 'aime(?: (?:bien|beaucoup|vraiment))?|a[d]ore|collectionne|pratique|craque pour'),
  { kind: 'bought', prep: false, re: new RegExp(`${LEAD}a ${THING}`) },
];
const ME = '^(?:moi,? ?)?(?:je |j\')';
const MINE = [
  rule('dislikes', "n'aime (?:vraiment )?(?:pas|plus)(?: du tout)?|deteste|ne supporte (?:pas|plus)", { lead: ME }),
  rule('dislikes', 'ne veux (?:pas|plus)|ai horreur', { lead: ME, prep: true }),
  rule('wish', "(?:voudrais|aimerais|veux|souhaite|souhaiterais)(?: (?:bien|vraiment|trop))?(?: (?:recevoir|avoir|qu'on m'offre))?", { lead: ME }),
  rule('wish', 'reve|ai (?:tres |trop )?envie|ai besoin|aurais besoin', { lead: ME, prep: true }),
  rule('bought', "ai (?:deja (?:achete|recu|eu)?|achete|recu|eu|commande)|me suis (?:achete|offert|pris)|possede(?: deja)?|viens (?:d'acheter|de recevoir)", { lead: ME }),
  rule('likes', "m'interesse|joue|fais|suis (?:fan|fana|passionnee?|mordue?|accro)|me suis mise?", { lead: ME, prep: true }),
  rule('likes', 'aime(?: (?:bien|beaucoup|vraiment))?|a[d]ore|collectionne|pratique', { lead: ME }),
  { kind: 'bought', prep: false, re: new RegExp(`${ME}ai ${THING}`) },
];

const PREPS = [[/^(?:de|a|par|dans|sur|pour) /, ''], [/^d'/, ''], [/^du /, 'le '], [/^des /, 'les '], [/^aux /, 'les '], [/^au /, 'le ']];
/** « d'un couteau » → « un couteau », « du marathon » → « le marathon ». */
function dropPrep(s) {
  const flat = fold(s);
  for (const [re, by] of PREPS) {
    const m = re.exec(flat);
    if (m) return by + s.slice(m[0].length);
  }
  return s;
}

/** Nom d'un cadeau : sans article, avec une majuscule. */
export function asTitle(s) {
  const t = s.replace(/^(?:une?|des|les?|la|du|de la)\s+|^(?:de l|l|d)'/i, '');
  return t.charAt(0).toUpperCase() + t.slice(1);
}
const INFINITIVE = /^(?:se |s'|y )?[a-z]{2,}(?:er|ir|re|oir) /;

function applyRules(rules, rest, me) {
  const flat = fold(rest);
  for (const r of rules) {
    const m = r.re.exec(flat);
    if (!m) continue;
    let text = rest.slice(m[0].length).trim();
    if (r.prep) text = dropPrep(text);
    if (r.kind === 'bought') text = text.replace(/^déjà /i, '');
    // « Elle aimerait apprendre la guitare » est un projet, pas encore un cadeau précis.
    const plan = r.kind === 'wish' && !me && INFINITIVE.test(`${fold(text)} `);
    return { kind: plan ? 'talked' : r.kind, text };
  }
  return null;
}

/** Position du nom d'un proche dans la phrase, mot entier. Le premier cité l'emporte ; à égalité, le nom le plus long. */
function findWho(flat, people) {
  let best = null;
  for (const p of people) {
    const name = fold(p.name.normalize('NFC').replace(/’/g, "'").trim());
    if (!name) continue;
    for (let at = flat.indexOf(name); at >= 0; at = flat.indexOf(name, at + 1)) {
      const end = at + name.length;
      if (/[a-z0-9]/.test(flat[at - 1] || ' ') || /[a-z0-9]/.test(flat[end] || ' ')) continue;
      if (!best || at < best.at || (at === best.at && end > best.end)) best = { id: p.id, at, end };
      break;
    }
  }
  return best;
}

/**
 * people : [{ id, name }]. Renvoie { who, kind, text }.
 * who : identifiant d'un proche, 'me', ou null si personne n'est nommé.
 * kind : un genre de note (bought, talked, likes, dislikes, other), 'wish' (cadeau demandé) ou 'idea' (idée à soi).
 */
export function parsePhrase(input, people) {
  const raw = String(input ?? '').normalize('NFC').replace(/’/g, "'").replace(/\s+/g, ' ').trim();
  const flat = fold(raw);
  const out = (who, kind, text) => {
    const t = text.replace(/^[\s,:]+/, '').replace(/[\s.]+$/, '');
    return { who, kind, text: (kind === 'wish' || kind === 'idea' ? asTitle(t) : t).replace(/'/g, '’') };
  };
  const p = findWho(flat, people);
  if (p) {
    const before = raw.slice(0, p.at);
    const after = raw.slice(p.end);
    if (!before.trim()) {
      const hit = applyRules(THEIRS, after.trim(), false);
      return hit ? out(p.id, hit.kind, hit.text) : out(p.id, 'other', after);
    }
    // « Un vélo pour Léa », « Idée pour Léa : un vélo », « offrir un vélo à Léa ».
    const lead = fold(before);
    const offer = /(?:^| )offrir (?=.)/.exec(lead);
    if (/(?:^| )pour $/.test(lead) || (offer && / a $/.test(lead))) {
      const tail = after.replace(/^[\s,:]+/, '');
      const head = before.slice(offer ? offer.index + offer[0].length : 0).replace(/ (?:pour|à|a) $/i, '');
      return out(p.id, 'idea', tail || head);
    }
    return out(p.id, 'other', raw);
  }
  const mine = applyRules(MINE, raw, true);
  if (mine) return out('me', mine.kind, mine.text);
  const hit = applyRules(THEIRS, raw, false);
  return hit ? out(null, hit.kind, hit.text) : out(null, null, raw);
}
