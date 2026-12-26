import { config } from './config.js';
import { db } from './db/index.js';
import { createApp } from './app.js';
import { adminExists } from './routes/auth.js';
import { startMailScheduler } from './services/mail-notify.js';
import { refreshReminders } from './services/reminders.js';

const app = createApp();

const server = app.listen(config.port, config.host, () => {
  console.log(`\n  GiftFinder tourne sur http://${config.host === '0.0.0.0' ? 'localhost' : config.host}:${config.port}\n`);
  if (!adminExists()) console.log(config.setupCode ? "  Crée le premier compte avec le code d'installation pour devenir administrateur." : '  Le premier compte créé deviendra administrateur.');
});

// Envois d'e-mails et calcul des rappels en arrière-plan (seulement pour qui a demandé les e-mails).
startMailScheduler({ refresh: refreshReminders });

let stopping = false;
for (const signal of ['SIGTERM', 'SIGINT'])
  process.on(signal, () => {
    if (stopping) return;
    stopping = true;
    const timer = setTimeout(() => {
      console.error('[shutdown] Arrêt forcé après 5 s.');
      try {
        db.close();
      } catch {}
      process.exit(1);
    }, 5000);
    server.close(() => {
      clearTimeout(timer);
      db.close();
      process.exit(0);
    });
  });
