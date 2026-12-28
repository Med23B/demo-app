const express = require('express');
const client = require('prom-client');
const { Pool } = require('pg');

const app = express();
app.use(express.json());

const VERSION = process.env.APP_VERSION || 'dev';
const ERROR_RATE = parseFloat(process.env.ERROR_RATE || '0');
const LEAK_BYTES_PER_REQUEST = parseInt(process.env.LEAK_BYTES_PER_REQUEST || '0', 10);
const DATABASE_URL = process.env.DATABASE_URL;
const leakedChunks = [];

client.collectDefaultMetrics();
const requests = new client.Counter({
  name: 'http_requests_total',
  help: 'Total HTTP requests',
  labelNames: ['status'],
});

const pool = DATABASE_URL ? new Pool({ connectionString: DATABASE_URL }) : null;
if (pool) {
  pool.on('error', (err) => console.error('pg pool error:', err.message));
}
const memoryItems = [];
let nextMemoryId = 1;

async function initDb() {
  if (!pool) return;
  try {
    await pool.query(`
      CREATE TABLE IF NOT EXISTS items (
       id serial PRIMARY KEY,
       display_name text
    );
    `);
  } catch (err) {
    console.error('initDb failed:', err.message);
  }
}

app.get('/healthz', (req, res) => res.send('ok'));

app.get('/', (req, res) => {
  if (LEAK_BYTES_PER_REQUEST > 0) {
    leakedChunks.push(Buffer.alloc(LEAK_BYTES_PER_REQUEST, 1));
  }
  if (Math.random() < ERROR_RATE) {
    requests.inc({ status: '500' });
    return res.status(500).json({ version: VERSION, error: 'injected' });
  }
  requests.inc({ status: '200' });
  res.json({ version: VERSION, message: 'hello from the promotion test' });
});

app.get('/items', async (req, res) => {
  try {
    if (pool) {
      const r = await pool.query('SELECT id, display_name AS name FROM items ORDER BY id');
      requests.inc({ status: '200' });
      return res.json(r.rows);
    }
    requests.inc({ status: '200' });
    return res.json(memoryItems);
  } catch (err) {
    requests.inc({ status: '500' });
    return res.status(500).json({ error: err.message });
  }
});

app.post('/items', async (req, res) => {
  const name = req.body && req.body.name;
  if (!name) {
    requests.inc({ status: '400' });
    return res.status(400).json({ error: 'name is required' });
  }
  try {
        if (pool) {
      const r = await pool.query(
        'INSERT INTO items (display_name) VALUES ($1) RETURNING id, display_name AS name',
        [name]
      );
      requests.inc({ status: '200' });
      return res.status(201).json(r.rows[0]);
    }
    const item = { id: nextMemoryId++, name };
    memoryItems.push(item);
    requests.inc({ status: '200' });
    return res.status(201).json(item);
  } catch (err) {
    requests.inc({ status: '500' });
    return res.status(500).json({ error: err.message });
  }
});

app.get('/metrics', async (req, res) => {
  res.set('Content-Type', client.register.contentType);
  res.end(await client.register.metrics());
});

if (require.main === module) {
  initDb().then(() => {
    app.listen(8080, () => console.log(`demo-app ${VERSION} on :8080`));
  });
}

module.exports = app;