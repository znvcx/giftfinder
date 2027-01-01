CREATE TABLE IF NOT EXISTS users (
  id            INTEGER PRIMARY KEY,
  uuid          TEXT NOT NULL UNIQUE,
  email         TEXT NOT NULL UNIQUE COLLATE NOCASE,
  name          TEXT NOT NULL,
  password_hash TEXT NOT NULL,
  role          TEXT NOT NULL DEFAULT 'user' CHECK (role IN ('user', 'admin')),
  disabled      INTEGER NOT NULL DEFAULT 0,
  -- 0 : pas d'accès aux moteurs IA de l'instance, seulement à sa propre clé (sans effet pour un administrateur).
  instance_keys INTEGER NOT NULL DEFAULT 1,
  currency      TEXT NOT NULL DEFAULT 'EUR',
  created_at    TEXT NOT NULL DEFAULT (datetime('now')),
  last_seen_at  TEXT,
  -- Semaine où la question du carnet a reçu une réponse, ou a été passée.
  asked_week    TEXT
);

CREATE TABLE IF NOT EXISTS sessions (
  token_hash   TEXT PRIMARY KEY,
  user_id      INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  expires_at   TEXT NOT NULL,
  created_at   TEXT NOT NULL DEFAULT (datetime('now')),
  device       TEXT NOT NULL DEFAULT '',
  last_used_at TEXT
);
CREATE INDEX IF NOT EXISTS sessions_user ON sessions (user_id);

CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT);

-- Historique / journal d'audit des modifications de configuration.
CREATE TABLE IF NOT EXISTS config_history (
  id          INTEGER PRIMARY KEY,
  uuid        TEXT NOT NULL UNIQUE,
  action      TEXT NOT NULL CHECK (action IN ('update', 'reset_section', 'reset_all', 'import', 'rollback')),
  actor_id    INTEGER REFERENCES users(id) ON DELETE SET NULL,
  actor_name  TEXT NOT NULL DEFAULT '',
  changes     TEXT NOT NULL DEFAULT '{}',
  snapshot    TEXT NOT NULL DEFAULT '{}',
  created_at  TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS config_history_created ON config_history (created_at DESC);

CREATE TABLE IF NOT EXISTS reset_tokens (
  token_hash TEXT PRIMARY KEY,
  user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  expires_at TEXT NOT NULL
);

-- Moteurs IA : user_id NULL = moteur de l'instance (administration), sinon moteur personnel.
CREATE TABLE IF NOT EXISTS ai_engines (
  id            INTEGER PRIMARY KEY,
  uuid          TEXT NOT NULL UNIQUE,
  user_id       INTEGER REFERENCES users(id) ON DELETE CASCADE,
  provider      TEXT NOT NULL,
  model         TEXT NOT NULL,
  label         TEXT,
  api_key_enc   TEXT,
  key_hint      TEXT,
  base_url      TEXT,
  is_default    INTEGER NOT NULL DEFAULT 0,
  status        TEXT NOT NULL DEFAULT 'ok',
  last_error    TEXT,
  last_error_at TEXT,
  price_in      REAL,
  price_out     REAL,
  created_at    TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS ai_engines_user ON ai_engines (user_id);

CREATE TABLE IF NOT EXISTS usage (
  id          INTEGER PRIMARY KEY,
  user_id     INTEGER REFERENCES users(id) ON DELETE SET NULL,
  engine_id   INTEGER REFERENCES ai_engines(id) ON DELETE SET NULL,
  instance_ai INTEGER NOT NULL DEFAULT 1,
  kind        TEXT NOT NULL,
  input       INTEGER NOT NULL DEFAULT 0,
  output      INTEGER NOT NULL DEFAULT 0,
  cost        REAL,
  created_at  TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS usage_created ON usage (created_at);

-- Changements de l'administration dans l'arbre des goûts. La liste d'origine est dans src/data/taxonomy.js.
-- added : goût ajouté. moved : rangé sous parent (NULL = grande famille). label NULL : nom d'origine.
CREATE TABLE IF NOT EXISTS topic_edits (
  id     TEXT PRIMARY KEY,
  label  TEXT,
  parent TEXT,
  moved  INTEGER NOT NULL DEFAULT 0,
  hidden INTEGER NOT NULL DEFAULT 0,
  added  INTEGER NOT NULL DEFAULT 0
);

-- Une personne à qui offrir. self_user_id : son propre compte, si elle en a un et l'a relié.
-- birthday : jour et mois seulement (MM-DD). birth_year est facultatif (utile surtout pour un enfant).
-- specs_self / specs_others : repères fixes (tailles, pointure, allergies...), isolés selon qui les écrit.
CREATE TABLE IF NOT EXISTS people (
  id           INTEGER PRIMARY KEY,
  uuid         TEXT NOT NULL UNIQUE,
  name         TEXT NOT NULL,
  palette      INTEGER NOT NULL DEFAULT 0,
  birthday     TEXT,
  birth_year   INTEGER,
  age_shift    INTEGER NOT NULL DEFAULT 0,
  specs_self   TEXT,
  specs_others TEXT,
  self_user_id INTEGER UNIQUE REFERENCES users(id) ON DELETE SET NULL,
  created_at   TEXT NOT NULL DEFAULT (datetime('now'))
);

-- Qui complète le profil de qui. La personne elle-même n'y figure jamais : elle verrait les surprises.
CREATE TABLE IF NOT EXISTS members (
  person_id  INTEGER NOT NULL REFERENCES people(id) ON DELETE CASCADE,
  user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  relation   TEXT NOT NULL DEFAULT 'autre',
  role       TEXT NOT NULL DEFAULT 'contributor' CHECK (role IN ('owner', 'contributor')),
  pinned     INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY (person_id, user_id)
);
CREATE INDEX IF NOT EXISTS members_user ON members (user_id);

-- source : 'self' = la personne l'a dit elle-même, 'others' = un proche l'a noté. La première l'emporte.
-- level : 2 = coup de cœur, 1 = aime, -1 = n'aime pas.
CREATE TABLE IF NOT EXISTS interests (
  person_id  INTEGER NOT NULL REFERENCES people(id) ON DELETE CASCADE,
  topic      TEXT NOT NULL,
  source     TEXT NOT NULL CHECK (source IN ('self', 'others')),
  level      INTEGER NOT NULL CHECK (level IN (-1, 1, 2)),
  author_id  INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY (person_id, topic, source)
);

-- Précisions ajoutées à la main (ou par l'IA) sous un goût de l'arbre.
-- read (ici, dans belongings et dans ideas) : l'IA en a déjà tiré des goûts.
CREATE TABLE IF NOT EXISTS custom_topics (
  uuid       TEXT PRIMARY KEY,
  person_id  INTEGER NOT NULL REFERENCES people(id) ON DELETE CASCADE,
  parent     TEXT NOT NULL,
  label      TEXT NOT NULL,
  source     TEXT NOT NULL CHECK (source IN ('self', 'others')),
  author_id  INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  read       INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS custom_person ON custom_topics (person_id);

-- Réponses aux cartes de « Découvrir ». key : 't:goût' ou 'i:objet'. value : want, no, have, skip.
-- nuance, avec want : 'love' (avec plaisir) ou 'depends' (n'en aime qu'une partie). Pour un goût, « oui » et « non »
-- vont dans interests ; seuls skip, have et depends restent ici.
-- learned : goûts déduits de la réponse, retirés avec elle.
CREATE TABLE IF NOT EXISTS answers (
  person_id  INTEGER NOT NULL REFERENCES people(id) ON DELETE CASCADE,
  key        TEXT NOT NULL,
  source     TEXT NOT NULL CHECK (source IN ('self', 'others')),
  value      TEXT NOT NULL CHECK (value IN ('want', 'no', 'have', 'skip')),
  nuance     TEXT CHECK (nuance IN ('love', 'depends')),
  learned    TEXT NOT NULL DEFAULT '[]',
  author_id  INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY (person_id, key, source)
);

-- Ce que la personne possède déjà (pour ne pas l'offrir deux fois).
CREATE TABLE IF NOT EXISTS belongings (
  uuid       TEXT PRIMARY KEY,
  person_id  INTEGER NOT NULL REFERENCES people(id) ON DELETE CASCADE,
  label      TEXT NOT NULL,
  source     TEXT NOT NULL CHECK (source IN ('self', 'others')),
  origin     TEXT,
  read       INTEGER NOT NULL DEFAULT 0,
  author_id  INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS belongings_person ON belongings (person_id);

CREATE TABLE IF NOT EXISTS notes (
  uuid        TEXT PRIMARY KEY,
  person_id   INTEGER NOT NULL REFERENCES people(id) ON DELETE CASCADE,
  kind        TEXT NOT NULL,
  text        TEXT NOT NULL,
  happened_on TEXT NOT NULL,
  learned     TEXT NOT NULL DEFAULT '[]',
  pinned      INTEGER NOT NULL DEFAULT 0,
  source      TEXT NOT NULL CHECK (source IN ('self', 'others')),
  author_id   INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at  TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS notes_person ON notes (person_id, happened_on DESC);

-- Idées de cadeaux. Jamais visibles par la personne concernée, sauf l'intitulé de ses propres demandes.
-- wished : cadeau précisément demandé, par elle ('self') ou entendu par un proche ('others').
-- url, site, details, prix et image (wish_images) d'une demande : donnés par detail_by. La personne ne relit
-- que les siens : ceux d'un proche montreraient qu'il a déjà noté ce cadeau.
-- criteria_self, criteria_others : critères d'un cadeau réussi, un par ligne, selon qui les a écrits. La personne
-- ne relit que les siens.
-- withdrawn : elle l'a retiré de sa liste alors qu'un proche s'en occupait.
-- event : la fête à laquelle ce cadeau est destiné, 'noel:AAAA-MM-JJ', 'anniversaire:AAAA-MM-JJ' ou 'autre'.
-- progress, paid : où en est la personne qui s'en occupe, et ce qu'elle a payé (dans sa devise).
-- reason : pourquoi l'idée a été écartée. feedback : accueil du cadeau une fois offert.
-- feedback_learned : goûts que cet accueil a changés, avec leur niveau d'avant, pour pouvoir revenir dessus.
-- shared : cadeau commun, dont les parts sont dans gift_shares. card : brouillon du mot qui l'accompagne.
-- quick : comment avoir ce cadeau à temps, sans livraison.
-- restricted : idée gardée secrète, visible seulement de son auteur, de qui s'en occupe ou y participe, et d'idea_viewers.
CREATE TABLE IF NOT EXISTS ideas (
  uuid       TEXT PRIMARY KEY,
  person_id  INTEGER NOT NULL REFERENCES people(id) ON DELETE CASCADE,
  title      TEXT NOT NULL,
  why        TEXT NOT NULL DEFAULT '',
  based_on   TEXT NOT NULL DEFAULT '[]',
  price_min  INTEGER,
  price_max  INTEGER,
  currency   TEXT NOT NULL DEFAULT 'EUR',
  kind       TEXT NOT NULL DEFAULT 'objet',
  search     TEXT NOT NULL DEFAULT '',
  occasion   TEXT NOT NULL DEFAULT '',
  engine     TEXT NOT NULL DEFAULT 'catalogue',
  status     TEXT NOT NULL DEFAULT 'new' CHECK (status IN ('new', 'kept', 'reserved', 'given', 'dismissed', 'owned')),
  author_id  INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  holder_id  INTEGER REFERENCES users(id) ON DELETE SET NULL,
  wished     TEXT CHECK (wished IN ('self', 'others')),
  withdrawn  INTEGER NOT NULL DEFAULT 0,
  url        TEXT,
  site       TEXT,
  details    TEXT,
  detail_by  TEXT CHECK (detail_by IN ('self', 'others')),
  criteria_self   TEXT,
  criteria_others TEXT,
  read       INTEGER NOT NULL DEFAULT 0,
  event      TEXT,
  progress   TEXT NOT NULL DEFAULT 'chosen' CHECK (progress IN ('chosen', 'bought', 'wrapped')),
  paid       REAL,
  reason     TEXT CHECK (reason IN ('price', 'style', 'plain', 'seen')),
  feedback   TEXT CHECK (feedback IN ('love', 'good', 'meh', 'swapped', 'unknown')),
  feedback_learned TEXT NOT NULL DEFAULT '[]',
  shared     INTEGER NOT NULL DEFAULT 0,
  card       TEXT,
  quick      TEXT,
  priority   INTEGER NOT NULL DEFAULT 0,
  restricted INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS ideas_person ON ideas (person_id, status);

-- Proches à qui une idée secrète est confiée. Une liste d'autorisés : qui rejoint le profil plus tard ne la voit pas.
CREATE TABLE IF NOT EXISTS idea_viewers (
  idea    TEXT NOT NULL REFERENCES ideas(uuid) ON DELETE CASCADE,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  PRIMARY KEY (idea, user_id)
);

-- Image d'un cadeau demandé, copiée ici : le navigateur ne contacte jamais le site marchand.
CREATE TABLE IF NOT EXISTS wish_images (
  idea    TEXT PRIMARY KEY REFERENCES ideas(uuid) ON DELETE CASCADE,
  version TEXT NOT NULL,
  type    TEXT NOT NULL,
  data    BLOB NOT NULL
);

-- Cadeau commun : la part de chacun, dans la devise du cadeau.
CREATE TABLE IF NOT EXISTS gift_shares (
  idea    TEXT NOT NULL REFERENCES ideas(uuid) ON DELETE CASCADE,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  amount  REAL NOT NULL,
  paid    INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (idea, user_id)
);

-- Photos jointes aux notes, idées ou objets possédés (isolées par source pour préserver les surprises).
CREATE TABLE IF NOT EXISTS photos (
  uuid       TEXT PRIMARY KEY,
  person_id  INTEGER NOT NULL REFERENCES people(id) ON DELETE CASCADE,
  owner_kind TEXT NOT NULL CHECK (owner_kind IN ('note', 'idea', 'belonging')),
  owner_id   TEXT NOT NULL,
  source     TEXT NOT NULL CHECK (source IN ('self', 'others')),
  type       TEXT NOT NULL,
  data       BLOB NOT NULL,
  author_id  INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS photos_owner ON photos (owner_kind, owner_id);
-- Porte toutes les colonnes de photosByOwner : la liste d'un profil se lit sans parcourir les images elles-mêmes.
CREATE INDEX IF NOT EXISTS photos_person ON photos (person_id, owner_kind, owner_id, created_at, source, type, uuid);

-- Fil de discussion entre proches sur une idée (jamais visible par la personne concernée).
CREATE TABLE IF NOT EXISTS idea_comments (
  uuid       TEXT PRIMARY KEY,
  idea       TEXT NOT NULL REFERENCES ideas(uuid) ON DELETE CASCADE,
  person_id  INTEGER NOT NULL REFERENCES people(id) ON DELETE CASCADE,
  author_id  INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  text       TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS comments_idea ON idea_comments (idea, created_at);
CREATE INDEX IF NOT EXISTS comments_person_idea ON idea_comments (person_id, idea);

-- Fêtes personnalisées (Fête des Mères, mariage, départ en retraite...).
CREATE TABLE IF NOT EXISTS custom_events (
  uuid       TEXT PRIMARY KEY,
  user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  person_id  INTEGER REFERENCES people(id) ON DELETE CASCADE,
  title      TEXT NOT NULL,
  event_date TEXT NOT NULL,
  recurring  INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS custom_events_user ON custom_events (user_id);

-- Lien de partage public d'une liste de demandes (lecture seule + réservation anonyme pour des proches sans compte).
CREATE TABLE IF NOT EXISTS public_wish_links (
  token_hash TEXT PRIMARY KEY,
  person_id  INTEGER NOT NULL REFERENCES people(id) ON DELETE CASCADE,
  author_id  INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  expires_at TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE (person_id, author_id)
);

-- Réservation anonyme depuis un lien de liste publique (jamais montrée à la personne concernée).
CREATE TABLE IF NOT EXISTS public_wish_claims (
  idea         TEXT PRIMARY KEY REFERENCES ideas(uuid) ON DELETE CASCADE,
  claimer_name TEXT,
  claimed_at   TEXT NOT NULL DEFAULT (datetime('now'))
);

-- Budget qu'un compte se donne pour une fête (event : 'noel:AAAA-MM-JJ').
CREATE TABLE IF NOT EXISTS event_budgets (
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  event   TEXT NOT NULL,
  amount  REAL NOT NULL,
  PRIMARY KEY (user_id, event)
);

-- Budget qu'un compte se donne pour une personne (enfant, proche...).
CREATE TABLE IF NOT EXISTS person_budgets (
  user_id   INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  person_id INTEGER NOT NULL REFERENCES people(id) ON DELETE CASCADE,
  amount    REAL NOT NULL,
  PRIMARY KEY (user_id, person_id)
);

-- Lien pour répondre sans compte : la personne concernée trie des cartes et dit ce qu'elle aimerait recevoir.
CREATE TABLE IF NOT EXISTS guest_links (
  token_hash TEXT PRIMARY KEY,
  person_id  INTEGER NOT NULL REFERENCES people(id) ON DELETE CASCADE,
  author_id  INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  expires_at TEXT NOT NULL,
  used_at    TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE (person_id, author_id)
);

-- claim : « c'est ton profil » (usage unique). contribute : « aide-moi à le compléter ».
-- share_self : sur un lien claim, donne aussi accès en retour au propre profil de la personne qui invite.
CREATE TABLE IF NOT EXISTS invites (
  uuid       TEXT PRIMARY KEY,
  token_hash TEXT NOT NULL UNIQUE,
  person_id  INTEGER NOT NULL REFERENCES people(id) ON DELETE CASCADE,
  kind       TEXT NOT NULL CHECK (kind IN ('claim', 'contribute')),
  author_id  INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  share_self INTEGER NOT NULL DEFAULT 0,
  expires_at TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

-- Groupe partagé (ex. « Famille ») : seul l'administrateur (owner_id) ajoute ou retire des fiches.
CREATE TABLE IF NOT EXISTS groups (
  id         INTEGER PRIMARY KEY,
  uuid       TEXT NOT NULL UNIQUE,
  name       TEXT NOT NULL,
  owner_id   INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS groups_owner ON groups (owner_id);

-- Fiches réunies dans un groupe (avec ou sans compte relié).
CREATE TABLE IF NOT EXISTS group_people (
  group_id   INTEGER NOT NULL REFERENCES groups(id) ON DELETE CASCADE,
  person_id  INTEGER NOT NULL REFERENCES people(id) ON DELETE CASCADE,
  added_at   TEXT NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY (group_id, person_id)
);
CREATE INDEX IF NOT EXISTS group_people_person ON group_people (person_id);

-- Comptes invités ou actifs dans un groupe : 'pending' affiche la bannière sur l'accueil, 'joined' partage les fiches.
CREATE TABLE IF NOT EXISTS group_members (
  group_id   INTEGER NOT NULL REFERENCES groups(id) ON DELETE CASCADE,
  user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  status     TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'joined', 'declined')),
  joined_at  TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY (group_id, user_id)
);
CREATE INDEX IF NOT EXISTS group_members_user ON group_members (user_id);

-- Notifications par e-mail : le choix de chaque personne (désactivé par défaut), puis la file des messages à envoyer.
-- confirmed_email : l'adresse dont la personne a confirmé la propriété par un lien reçu ; si elle change, plus rien ne part.
CREATE TABLE IF NOT EXISTS mail_prefs (
  user_id         INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  mode            TEXT NOT NULL DEFAULT 'off' CHECK (mode IN ('off', 'instant', 'daily')),
  confirmed_email TEXT NOT NULL DEFAULT '',
  last_sent_at    TEXT,
  checked_at      TEXT,
  updated_at      TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS mail_outbox (
  id          INTEGER PRIMARY KEY,
  user_id     INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  key         TEXT NOT NULL,
  title       TEXT NOT NULL,
  body        TEXT NOT NULL DEFAULT '',
  link        TEXT NOT NULL DEFAULT '',
  tries       INTEGER NOT NULL DEFAULT 0,
  last_error  TEXT,
  sent_at     TEXT,
  created_at  TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE (user_id, key)
);
CREATE INDEX IF NOT EXISTS mail_outbox_pending ON mail_outbox (user_id) WHERE sent_at IS NULL;
