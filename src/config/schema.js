// Schéma centralisé et typé de la configuration de l'instance.
// Source de vérité unique pour la validation serveur, la sérialisation de l'interface admin
// et les valeurs de repli (fallback) lorsque la base est absente ou corrompue.
import { config } from '../config.js';

export const CONFIG_SCHEMA_VERSION = 1;
export const REDACTED_MARKER = '***REDACTED***';

export const CONFIG_DOMAINS = [
  {
    id: 'appearance',
    label: 'Apparence',
    description: 'Couleurs d’accent, thème par défaut et confort visuel de l’interface.',
  },
  {
    id: 'content',
    label: 'Textes',
    description: 'Nom affiché, textes d’accueil, bandeau d’annonce et mentions du pied de page.',
  },
  {
    id: 'features',
    label: 'Fonctionnalités',
    description: 'Active ou désactive en direct les grands modules de l’application.',
  },
  {
    id: 'behavior',
    label: 'Quotas et règles',
    description: 'Limites d’appels à l’IA, budget, devises et durée des sessions.',
  },
  {
    id: 'integrations',
    label: 'Intégrations',
    description: 'Sources externes, réseau, webhook et jetons chiffrés (jamais exposés en clair).',
  },
  {
    id: 'performance',
    label: 'Performances',
    description: 'Délais de mise en cache, réactivité de la recherche et synchronisation locale.',
  },
  {
    id: 'mail',
    label: 'E-mail (Mailgun)',
    description: 'Envoi d’e-mails par Mailgun. Désactivé tant que rien n’est configuré : l’application fonctionne très bien sans.',
    guide: {
      title: 'Configurer Mailgun, pas à pas',
      steps: [
        'Ouvre ton compte sur **mailgun.com** (ou crée-le). Note la région choisie à l’inscription, **États-Unis** ou **Europe** : tu en auras besoin plus bas.',
        'Ajoute un **domaine d’envoi** : menu **Sending**, puis **Domains**, puis **Add new domain**. Le plus simple est un sous-domaine du tien, par exemple `mg.exemple.fr`. Mailgun affiche alors des enregistrements DNS (SPF, DKIM) à recopier chez ton hébergeur de nom de domaine ; reviens cliquer sur **Verify DNS settings** jusqu’à ce que le domaine passe à **Active**. Pour un simple essai, le domaine bac à sable `sandboxXXXX.mailgun.org` fonctionne sans DNS, mais n’envoie qu’aux adresses ajoutées dans **Authorized Recipients** (5 au plus, à confirmer par e-mail).',
        'Crée une **clé d’envoi** : dans les réglages de ce domaine, ouvre **Sending API keys**, puis **Add sending key**. Elle ne marche que pour ce domaine, c’est la plus sûre. Copie-la tout de suite, Mailgun ne la réaffiche pas. Si ton menu est différent, cherche « API keys » : une clé privée de compte (**Account**, puis **API security**) convient aussi.',
        'Remplis les champs ci-dessous : région, domaine d’envoi **exactement comme dans Mailgun**, clé, adresse d’expédition (elle doit finir par ce domaine) et **adresse publique** de l’application (celle que tu tapes dans ton navigateur : elle sert aux liens des e-mails). Active l’envoi, puis **enregistre** avec la barre du bas.',
        'Clique sur **Envoyer un e-mail de test** : le message arrive à l’adresse de ton compte administrateur. S’il échoue, le message d’erreur dit ce qui cloche (clé refusée, mauvaise région, domaine inconnu, destinataire non autorisé…).',
      ],
      links: [
        { label: 'Mailgun', url: 'https://www.mailgun.com/' },
        { label: 'Documentation Mailgun', url: 'https://documentation.mailgun.com/' },
      ],
      note: 'La clé est chiffrée en base et n’apparaît jamais en clair, ni dans l’historique, ni dans les exports.',
      action: { label: 'Envoyer un e-mail de test', endpoint: '/admin/mail/test', needsSaved: 'mail.' },
    },
  },
];

const HEX_RE = /^#[0-9a-fA-F]{6}$/;

/**
 * Définition de chaque paramètre.
 * types supportés : boolean | string | text | url | color | number | select | list | secret
 * public : true si la valeur peut être envoyée au navigateur dans /api/about (jamais un secret).
 */
export const CONFIG_FIELDS = [
  // ---------------------------------------------------------------- Apparence & Thème
  {
    key: 'defaultTheme',
    domain: 'appearance',
    type: 'select',
    label: 'Thème par défaut',
    help: 'Thème appliqué aux visiteurs qui n’ont pas encore choisi leur préférence sur leur appareil.',
    default: 'sombre',
    options: [
      { value: 'sombre', label: 'Sombre' },
      { value: 'clair', label: 'Clair' },
    ],
    public: true,
  },
  {
    key: 'accentColorDark',
    domain: 'appearance',
    type: 'color',
    label: 'Couleur d’accent (thème sombre)',
    help: 'Couleur principale des boutons d’action et soulignements en mode sombre.',
    default: '#efbf77',
    public: true,
    cssVar: { theme: 'sombre', name: '--action' },
  },
  {
    key: 'accentColorLight',
    domain: 'appearance',
    type: 'color',
    label: 'Couleur d’accent (thème clair)',
    help: 'Couleur principale des boutons d’action et soulignements en mode clair.',
    default: '#57397f',
    public: true,
    cssVar: { theme: 'clair', name: '--action' },
  },
  {
    key: 'radiusScale',
    domain: 'appearance',
    type: 'number',
    control: 'slider',
    label: 'Arrondi des éléments',
    help: 'Multiplie le rayon des cartes, champs et boutons (0 = angles nets, 1 = normal, 2 = très doux).',
    default: 1,
    min: 0,
    max: 2,
    step: 0.1,
    unit: '×',
    public: true,
  },
  {
    key: 'compactMode',
    domain: 'appearance',
    type: 'boolean',
    label: 'Mode compact',
    help: 'Réduit légèrement les marges et espacements pour afficher davantage d’éléments à l’écran.',
    default: false,
    public: true,
  },
  {
    key: 'showDecorativeParcels',
    domain: 'appearance',
    type: 'boolean',
    label: 'Paquets décoratifs à la connexion',
    help: 'Affiche l’illustration des papiers cadeaux sur la page de connexion et d’inscription.',
    default: true,
    public: true,
  },

  // ---------------------------------------------------------------- Contenus & Textes
  {
    key: 'instanceName',
    domain: 'content',
    type: 'string',
    label: 'Nom de l’instance',
    help: 'Nom affiché dans l’en-tête, le pied de page, les titres de page et la page d’accueil.',
    default: 'GiftFinder',
    maxLength: 30,
    minLength: 1,
    public: true,
  },
  {
    key: 'heroTitle',
    domain: 'content',
    type: 'string',
    label: 'Titre d’accueil (déconnecté)',
    help: 'Grande phrase d’accroche affichée sur la page de connexion.',
    default: 'Le bon cadeau se prépare toute l’année',
    maxLength: 90,
    public: true,
  },
  {
    key: 'heroSubtitle',
    domain: 'content',
    type: 'text',
    label: 'Sous-titre d’accueil',
    help: 'Court texte explicatif affiché sous le titre de la page de connexion. Utilise {name} pour insérer le nom de l’instance.',
    default: 'Note ce que tes proches aiment, achètent, évoquent en passant. Le moment venu, {name} te propose des idées qui leur ressemblent et qu’ils n’ont pas déjà.',
    maxLength: 280,
    public: true,
  },
  {
    key: 'footerDescription',
    domain: 'content',
    type: 'text',
    label: 'Description du pied de page',
    help: 'Texte court sous le logo dans le pied de page.',
    default: 'Retenir ce que tes proches aiment et ce qu’ils ont déjà, pour trouver des cadeaux qui tombent juste — à plusieurs et sans doublon.',
    maxLength: 220,
    public: true,
  },
  {
    key: 'footerNotice',
    domain: 'content',
    type: 'string',
    label: 'Mention légale / pied de page',
    help: 'Ligne d’information affichée tout en bas de l’application.',
    default: 'Logiciel libre (MIT) · Sans publicité ni traceur',
    maxLength: 120,
    public: true,
  },
  {
    key: 'sourceRepoUrl',
    domain: 'content',
    type: 'url',
    label: 'Lien vers le code source',
    help: 'URL affichée dans le pied de page. Laisse vide pour masquer ce lien.',
    default: 'https://github.com/znvcx/giftfinder',
    maxLength: 240,
    allowEmpty: true,
    public: true,
  },
  {
    key: 'announcementEnabled',
    domain: 'content',
    type: 'boolean',
    label: 'Afficher un bandeau d’annonce',
    help: 'Affiche un message discret en haut de l’écran pour tous les utilisateurs (ex. maintenance prévue).',
    default: false,
    public: true,
  },
  {
    key: 'announcementText',
    domain: 'content',
    type: 'string',
    label: 'Texte du bandeau d’annonce',
    help: 'Message affiché lorsque le bandeau d’annonce est activé.',
    default: '',
    maxLength: 180,
    allowEmpty: true,
    public: true,
  },

  // ---------------------------------------------------------------- Fonctionnalités
  {
    key: 'registrationMode',
    domain: 'features',
    type: 'select',
    label: 'Inscriptions',
    help: 'S’applique aux nouveaux comptes. Avec « clé IA personnelle », on peut s’inscrire mais pas utiliser les moteurs IA de l’instance. Ce droit se change ensuite pour chaque personne dans « Comptes ». Fermées, une invitation reste suffisante pour créer un compte.',
    default: config.allowRegistration ? 'open' : 'closed',
    options: [
      { value: 'open', label: 'Ouvertes' },
      { value: 'own_keys', label: 'Ouvertes, clé IA personnelle' },
      { value: 'closed', label: 'Fermées' },
    ],
    public: true,
  },
  {
    key: 'userKeys',
    domain: 'features',
    type: 'boolean',
    label: 'Clés IA personnelles autorisées',
    help: 'Permet à chaque personne de brancher sa propre clé IA, prioritaire et sans quota quotidien. Les comptes sans accès aux clés de l’instance peuvent toujours le faire.',
    default: true,
    public: true,
  },
  {
    key: 'enableGroups',
    domain: 'features',
    type: 'boolean',
    label: 'Module Groupes partagés',
    help: 'Affiche l’accès aux groupes (famille, amis) dans la navigation et le pied de page.',
    default: true,
    public: true,
  },
  {
    key: 'enableOverview',
    domain: 'features',
    type: 'boolean',
    label: 'Module Vue d’ensemble',
    help: 'Affiche l’accès au tableau de synthèse global des cadeaux et budgets.',
    default: true,
    public: true,
  },
  {
    key: 'enableGlobalSearch',
    domain: 'features',
    type: 'boolean',
    label: 'Recherche globale (Ctrl+K)',
    help: 'Active le bouton et le raccourci clavier de recherche instantanée dans l’en-tête.',
    default: true,
    public: true,
  },
  {
    key: 'enablePublicWishlists',
    domain: 'features',
    type: 'boolean',
    label: 'Listes d’envies publiques',
    help: 'Autorise le partage d’une liste d’envies en lecture seule avec réservation sans compte.',
    default: true,
    public: true,
  },
  {
    key: 'enableGuestLinks',
    domain: 'features',
    type: 'boolean',
    label: 'Réponses invité sans compte',
    help: 'Autorise l’envoi de liens permettant de trier des cartes sans créer de compte.',
    default: true,
    public: true,
  },
  {
    key: 'enableChangelog',
    domain: 'features',
    type: 'boolean',
    label: 'Journal des nouveautés',
    help: 'Rend le numéro de version cliquable vers la page des nouveautés.',
    default: true,
    public: true,
  },

  // ---------------------------------------------------------------- Comportement & IA
  {
    key: 'dailyQuota',
    domain: 'behavior',
    type: 'number',
    control: 'slider',
    label: 'Appels IA par personne et par jour',
    help: '0 pour ne pas limiter. Les administrateurs ne sont jamais limités.',
    default: 40,
    min: 0,
    max: 500,
    step: 5,
    integer: true,
    unit: 'appels',
    public: false,
  },
  {
    key: 'monthlyBudget',
    domain: 'behavior',
    type: 'number',
    control: 'slider',
    label: 'Budget IA mensuel de l’instance',
    help: 'Plafond mensuel en dollars sur les moteurs partagés (0 = illimité).',
    default: 0,
    min: 0,
    max: 500,
    step: 0.5,
    unit: '$',
    public: false,
  },
  {
    key: 'defaultCurrency',
    domain: 'behavior',
    type: 'select',
    label: 'Devise par défaut',
    help: 'Devise proposée lors de la création d’un nouveau compte.',
    default: 'EUR',
    options: [
      { value: 'EUR', label: 'EUR (€)' },
      { value: 'CHF', label: 'CHF (Fr.)' },
      { value: 'CAD', label: 'CAD ($)' },
      { value: 'USD', label: 'USD ($)' },
      { value: 'GBP', label: 'GBP (£)' },
    ],
    public: true,
  },
  {
    key: 'allowedCurrencies',
    domain: 'behavior',
    type: 'list',
    label: 'Devises proposées',
    help: 'Liste des codes ISO (3 lettres) disponibles dans les formulaires de budget et de compte.',
    default: ['EUR', 'CHF', 'CAD', 'USD', 'GBP'],
    maxItems: 15,
    itemMaxLength: 5,
    uppercase: true,
    public: true,
  },
  {
    key: 'sessionDays',
    domain: 'behavior',
    type: 'number',
    control: 'slider',
    label: 'Durée des sessions utilisateur',
    help: 'Nombre de jours avant de devoir se reconnecter. Vaut pour les prochaines connexions.',
    default: 30,
    min: 1,
    max: 180,
    step: 1,
    integer: true,
    unit: 'jours',
    public: false,
  },
  {
    key: 'defaultRelation',
    domain: 'behavior',
    type: 'select',
    label: 'Lien de parenté par défaut',
    help: 'Relation présélectionnée lors de l’acceptation d’une invitation.',
    default: 'autre',
    options: [
      { value: 'autre', label: 'Autre' },
      { value: 'conjoint', label: 'Ma moitié' },
      { value: 'enfant', label: 'Mon enfant' },
      { value: 'parent', label: 'Mon parent' },
      { value: 'fratrie', label: 'Frère ou sœur' },
      { value: 'petit-enfant', label: 'Petit-enfant' },
      { value: 'grand-parent', label: 'Grand-parent' },
      { value: 'famille', label: 'Famille' },
      { value: 'ami', label: 'Ami ou amie' },
      { value: 'collegue', label: 'Collègue' },
    ],
    public: true,
  },

  // ---------------------------------------------------------------- Intégrations & Sécurité
  {
    key: 'pricesUrl',
    domain: 'integrations',
    type: 'url',
    label: 'Catalogue public des tarifs IA',
    help: 'URL JSON utilisée pour pré-remplir les tarifs des modèles IA. Laisse vide pour saisir les prix manuellement.',
    default: config.pricesUrl || '',
    maxLength: 300,
    allowEmpty: true,
    public: false,
  },
  {
    key: 'allowPrivateUrls',
    domain: 'integrations',
    type: 'boolean',
    label: 'Autoriser les URL du réseau local',
    help: 'Utile uniquement pour un serveur auto-hébergé pointant vers Ollama ou un réseau privé. Laisse désactivé en exposition publique.',
    default: config.allowPrivateUrls,
    public: false,
  },
  {
    key: 'webhookUrl',
    domain: 'integrations',
    type: 'url',
    label: 'URL de webhook de notification',
    help: 'Adresse HTTPS facultative pour notifier un outil externe lors de changements de configuration. Enregistrée, mais aucun envoi n’est encore fait.',
    default: '',
    maxLength: 300,
    allowEmpty: true,
    public: false,
  },
  {
    key: 'webhookToken',
    domain: 'integrations',
    type: 'secret',
    label: 'Jeton secret du webhook',
    help: 'Chiffré en base avec AES-256-GCM. Ne s’affiche jamais en clair et n’est jamais inclus dans les exports JSON.',
    default: '',
    maxLength: 256,
    secret: true,
    public: false,
  },

  // ---------------------------------------------------------------- E-mail (Mailgun)
  {
    key: 'mail.enabled',
    domain: 'mail',
    type: 'boolean',
    label: 'Envoyer des e-mails',
    help: 'Interrupteur général. Sans lui, aucun e-mail ne part, même si Mailgun est configuré.',
    default: false,
    public: false,
  },
  {
    key: 'mail.mailgunRegion',
    domain: 'mail',
    type: 'select',
    label: 'Région Mailgun',
    help: 'La région de ton compte Mailgun.',
    where: 'Choisie à l’inscription. Si tu hésites : adresse de ton tableau de bord app.mailgun.com (États-Unis) ou app.eu.mailgun.com (Europe). Une mauvaise région donne « domaine introuvable ».',
    default: 'us',
    options: [
      { value: 'us', label: 'États-Unis (api.mailgun.net)' },
      { value: 'eu', label: 'Europe (api.eu.mailgun.net)' },
    ],
    public: false,
  },
  {
    key: 'mail.mailgunDomain',
    domain: 'mail',
    type: 'string',
    label: 'Domaine d’envoi',
    help: 'Le domaine déclaré dans Mailgun, sans « https:// » ni « @ ».',
    where: 'Dans Mailgun : Sending, puis Domains. Recopie le nom tel qu’il est écrit, par exemple mg.exemple.fr.',
    placeholder: 'mg.exemple.fr',
    default: '',
    maxLength: 253,
    lowercase: true,
    pattern: '^(?=.{4,253}$)([a-z0-9]([a-z0-9-]*[a-z0-9])?\\.)+[a-z]{2,}$',
    patternError: 'Nom de domaine attendu, par exemple mg.exemple.fr (sans https:// ni @).',
    public: false,
  },
  {
    key: 'mail.mailgunApiKey',
    domain: 'mail',
    type: 'secret',
    label: 'Clé API Mailgun',
    help: 'Clé d’envoi du domaine (ou clé privée du compte). Chiffrée en base, jamais renvoyée en clair.',
    where: 'Dans Mailgun : réglages du domaine, puis Sending API keys, puis Add sending key. Colle la clé dès sa création, elle ne sera plus affichée.',
    default: '',
    maxLength: 200,
    public: false,
    secret: true,
  },
  {
    key: 'mail.fromAddress',
    domain: 'mail',
    type: 'string',
    label: 'Adresse d’expédition',
    help: 'L’adresse qui apparaît comme expéditeur. Vide : no-reply@ suivi de ton domaine d’envoi.',
    where: 'Elle doit se terminer par le domaine d’envoi, sinon Mailgun refuse le message.',
    placeholder: 'no-reply@mg.exemple.fr',
    default: '',
    maxLength: 254,
    lowercase: true,
    pattern: '^[^\\s@<>",;]+@[^\\s@<>",;]+\\.[^\\s@<>",;]+$',
    patternError: 'Adresse e-mail attendue, par exemple no-reply@mg.exemple.fr.',
    public: false,
  },
  {
    key: 'mail.fromName',
    domain: 'mail',
    type: 'string',
    label: 'Nom de l’expéditeur',
    help: 'Le nom affiché dans la boîte de réception. Vide : le nom de l’instance.',
    default: '',
    maxLength: 80,
    public: false,
  },

  {
    key: 'mail.publicUrl',
    domain: 'mail',
    type: 'url',
    allowEmpty: true,
    label: 'Adresse publique de l’application',
    help: 'L’adresse que les membres tapent dans leur navigateur. Elle sert aux liens des e-mails de notification. Vide : aucune notification par e-mail ne part.',
    where: 'Par exemple https://jeux.exemple.fr, avec le sous-dossier éventuel et sans « #/ ». Les membres choisissent ensuite eux-mêmes de recevoir des e-mails dans leurs réglages.',
    default: '',
    maxLength: 300,
    public: false,
  },
  {
    key: 'mail.digestHour',
    domain: 'mail',
    type: 'number',
    integer: true,
    label: 'Heure du résumé quotidien',
    help: 'Les membres qui préfèrent un seul e-mail par jour le reçoivent après cette heure (heure du serveur).',
    default: 8,
    min: 0,
    max: 23,
    step: 1,
    unit: 'h',
    public: false,
  },
  {
    key: 'mail.refreshHours',
    domain: 'mail',
    type: 'number',
    integer: true,
    label: 'Recherche des nouveautés',
    help: 'Toutes les combien d’heures l’application cherche des nouveautés pour les membres qui reçoivent des e-mails, même quand ils ne sont pas connectés.',
    default: 6,
    min: 1,
    max: 48,
    step: 1,
    unit: 'h',
    public: false,
  },
  {
    key: 'mail.leadDays',
    domain: 'mail',
    type: 'number',
    integer: true,
    label: 'Rappel avant une occasion',
    help: 'Combien de jours avant un anniversaire ou une fête le premier rappel part. Un second rappel part toujours 3 jours avant.',
    default: 14,
    min: 4,
    max: 60,
    step: 1,
    unit: 'jours',
    public: false,
  },

  // ---------------------------------------------------------------- Performances & Cache
  {
    key: 'settingsCacheTtlSec',
    domain: 'performance',
    type: 'number',
    control: 'slider',
    label: 'Durée du cache de configuration',
    help: 'Durée maximale en mémoire avant relecture SQLite (tout enregistrement invalide ce cache instantanément).',
    default: 60,
    min: 0,
    max: 600,
    step: 5,
    integer: true,
    unit: 's',
    public: false,
  },
  {
    key: 'searchDebounceMs',
    domain: 'performance',
    type: 'number',
    control: 'slider',
    label: 'Délai avant recherche globale',
    help: 'Temps d’attente après la dernière frappe avant d’interroger le serveur.',
    default: 180,
    min: 50,
    max: 800,
    step: 10,
    integer: true,
    unit: 'ms',
    public: true,
  },
  {
    key: 'toastDurationMs',
    domain: 'performance',
    type: 'number',
    control: 'slider',
    label: 'Durée des notifications',
    help: 'Temps d’affichage des bannières de confirmation en bas de l’écran.',
    default: 4500,
    min: 1500,
    max: 12000,
    step: 500,
    integer: true,
    unit: 'ms',
    public: true,
  },
  {
    key: 'outboxSyncIntervalSec',
    domain: 'performance',
    type: 'number',
    control: 'slider',
    label: 'Synchronisation hors ligne',
    help: 'Intervalle de renvoi automatique des notes enregistrées sans réseau.',
    default: 30,
    min: 10,
    max: 300,
    step: 5,
    integer: true,
    unit: 's',
    public: true,
  },
];

export const FIELD_MAP = new Map(CONFIG_FIELDS.map((f) => [f.key, f]));
export const DOMAIN_MAP = new Map(CONFIG_DOMAINS.map((d) => [d.id, d]));

export const DEFAULT_VALUES = Object.fromEntries(CONFIG_FIELDS.map((f) => [f.key, Array.isArray(f.default) ? [...f.default] : f.default]));

function isValidHttpUrl(val) {
  try {
    const u = new URL(val);
    return u.protocol === 'http:' || u.protocol === 'https:';
  } catch {
    return false;
  }
}

/**
 * Valide et normalise une valeur pour un champ du schéma.
 * Renvoie { ok: true, value } ou { ok: false, error }.
 */
export function validateField(field, raw) {
  if (!field) return { ok: false, error: 'Paramètre inconnu.' };

  if (field.type === 'boolean') {
    if (typeof raw === 'boolean') return { ok: true, value: raw };
    if (raw === 1 || raw === '1' || raw === 'true' || raw === 'on') return { ok: true, value: true };
    if (raw === 0 || raw === '0' || raw === 'false' || raw === 'off' || raw === '') return { ok: true, value: false };
    return { ok: false, error: `${field.label} : valeur booléenne attendue.` };
  }

  if (field.type === 'number') {
    const n = typeof raw === 'number' ? raw : Number(String(raw ?? '').replace(',', '.'));
    if (!Number.isFinite(n)) return { ok: false, error: `${field.label} : nombre valide attendu.` };
    const value = field.integer ? Math.round(n) : Math.round(n * 100) / 100;
    if (field.min !== undefined && value < field.min) return { ok: false, error: `${field.label} : minimum ${field.min}.` };
    if (field.max !== undefined && value > field.max) return { ok: false, error: `${field.label} : maximum ${field.max}.` };
    return { ok: true, value };
  }

  if (field.type === 'color') {
    const s = String(raw ?? '').trim();
    if (!HEX_RE.test(s)) return { ok: false, error: `${field.label} : couleur hexadécimale attendue (ex. #efbf77).` };
    return { ok: true, value: s.toLowerCase() };
  }

  if (field.type === 'select') {
    const s = String(raw ?? '');
    if (!field.options.some((o) => o.value === s)) return { ok: false, error: `${field.label} : option non reconnue.` };
    return { ok: true, value: s };
  }

  if (field.type === 'url') {
    const s = String(raw ?? '').trim();
    if (!s) return field.allowEmpty ? { ok: true, value: '' } : { ok: false, error: `${field.label} : URL requise.` };
    if (field.maxLength && s.length > field.maxLength) return { ok: false, error: `${field.label} : trop longue (max ${field.maxLength} caractères).` };
    if (!isValidHttpUrl(s)) return { ok: false, error: `${field.label} : doit commencer par http:// ou https://.` };
    return { ok: true, value: s };
  }

  if (field.type === 'list') {
    const arr = Array.isArray(raw)
      ? raw
      : typeof raw === 'string'
        ? raw.split(/[\n,;]+/)
        : null;
    if (!arr) return { ok: false, error: `${field.label} : liste attendue.` };
    const maxLen = field.itemMaxLength || 40;
    const cleaned = [];
    const seen = new Set();
    for (const item of arr) {
      let s = String(item ?? '').trim().slice(0, maxLen);
      if (field.uppercase) s = s.toUpperCase();
      if (!s || seen.has(s)) continue;
      seen.add(s);
      cleaned.push(s);
      if (field.maxItems && cleaned.length >= field.maxItems) break;
    }
    if (!cleaned.length && field.default.length > 0) return { ok: false, error: `${field.label} : au moins un élément requis.` };
    return { ok: true, value: cleaned };
  }

  if (field.type === 'secret') {
    const s = String(raw ?? '');
    if (field.maxLength && s.length > field.maxLength) return { ok: false, error: `${field.label} : trop long (max ${field.maxLength} caractères).` };
    return { ok: true, value: s };
  }

  // string | text
  const s = String(raw ?? '')
    .replace(field.type === 'text' ? /[\x00-\x08\x0b\x0c\x0e-\x1f]/g : /[\x00-\x1f]/g, '')
    .trim();
  if (field.minLength && s.length < field.minLength) return { ok: false, error: `${field.label} : ne peut pas être vide.` };
  if (field.maxLength && s.length > field.maxLength) return { ok: false, error: `${field.label} : maximum ${field.maxLength} caractères.` };
  const value = field.lowercase ? s.toLowerCase() : s;
  if (value && field.pattern && !new RegExp(field.pattern).test(value)) return { ok: false, error: `${field.label} : ${field.patternError || 'format invalide.'}` };
  return { ok: true, value };
}

/** Ancien réglage « allowRegistration » (oui ou non) : encore présent dans les exports et l'historique d'avant les trois modes. */
export function modernizePatch(patch) {
  if (typeof patch?.allowRegistration !== 'boolean') return patch;
  const { allowRegistration, ...rest } = patch;
  return { registrationMode: allowRegistration ? 'open' : 'closed', ...rest };
}

/**
 * Valide un dictionnaire partiel de paramètres.
 * Renvoie { ok, values, errors, unknown }.
 */
export function validatePatch(input, { allowUnknown = false, skipRedactedSecrets = true } = {}) {
  const values = {};
  const errors = [];
  const unknown = [];
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    return { ok: false, values, errors: ['Format de configuration invalide (objet JSON attendu).'], unknown };
  }
  for (const [key, raw] of Object.entries(modernizePatch(input))) {
    const field = FIELD_MAP.get(key);
    if (!field) {
      unknown.push(key);
      if (!allowUnknown) errors.push(`Paramètre inconnu : ${key}`);
      continue;
    }
    if (field.secret && skipRedactedSecrets && (raw === REDACTED_MARKER || (raw && typeof raw === 'object' && raw.redacted))) {
      continue;
    }
    const check = validateField(field, raw);
    if (!check.ok) errors.push(check.error);
    else values[key] = check.value;
  }
  return { ok: errors.length === 0, values, errors, unknown };
}

/** Schéma sérialisable pour l'interface d'administration. */
export function publicSchema() {
  return {
    version: CONFIG_SCHEMA_VERSION,
    domains: CONFIG_DOMAINS,
    fields: CONFIG_FIELDS.map((f) => ({
      ...f,
      default: f.secret ? '' : Array.isArray(f.default) ? [...f.default] : f.default,
    })),
  };
}
