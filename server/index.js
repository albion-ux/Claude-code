'use strict';

const { createApp } = require('./app');

const PORT = Number(process.env.PORT) || 3000;
const HOST = process.env.HOST || '127.0.0.1';

const app = createApp({ dataDir: process.env.DATA_DIR });
app.listen(PORT, HOST, () => {
  console.log(`Praxis-Website läuft auf http://${HOST}:${PORT}`);
  console.log(`Praxisbereich:          http://${HOST}:${PORT}/admin/`);
});
