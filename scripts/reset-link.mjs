// Crée un lien de réinitialisation du mot de passe pour un compte, depuis le serveur.
//   npm run reset-link -- personne@exemple.org
// Le lien affiché est à compléter par l'adresse publique de l'instance et reste valable 48 heures.
const [email] = process.argv.slice(2);
if (!email) {
  console.error('Usage : npm run reset-link -- adresse@e-mail');
  process.exit(1);
}
const { initDb, closeDb, q } = await import('../src/db/index.js');
initDb();
try {
  const { createResetToken } = await import('../src/routes/auth.js');
  const user = q.one('SELECT id, email FROM users WHERE email = ?', email.toLowerCase());
  if (!user) {
    console.error(`Aucun compte avec l'adresse ${email}.`);
    process.exitCode = 1;
  } else {
    const link = createResetToken(user.id);
    console.log(`Lien pour ${user.email}, valable jusqu'au ${link.expiresAt} (UTC) :\n  https://<adresse de l'instance>/${link.path}`);
  }
} finally {
  closeDb();
}
