// Exécute des requêtes d'écriture sur le catalogue de développement (maintenance).
// Usage : node scripts/db-exec.cjs "SQL" ["SQL" ...]
const D = require('better-sqlite3');
const db = new D(process.env.LANTERNE_CATALOG || 'E:/claude/Lanterne/.data-dev/catalogue.db');
for (const q of process.argv.slice(2)) console.log(q, '→', JSON.stringify(db.prepare(q).run()));
