const test = require('node:test');
const assert = require('node:assert');
const app = require('./server');

test('GET / returns 200 and a version', async () => {
  const server = app.listen(0);
  const { port } = server.address();
  const res = await fetch(`http://localhost:${port}/`);
  const body = await res.json();
  assert.strictEqual(res.status, 200);
  assert.ok(body.version);
  server.close();
});

test('POST /items then GET /items works (in-memory when no DATABASE_URL)', async () => {
  const server = app.listen(0);
  const { port } = server.address();
  const post = await fetch(`http://localhost:${port}/items`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ name: 'alpha' }),
  });
  assert.strictEqual(post.status, 201);
  const created = await post.json();
  assert.strictEqual(created.name, 'alpha');
  const list = await (await fetch(`http://localhost:${port}/items`)).json();
  assert.ok(list.some((i) => i.name === 'alpha'));
  server.close();
});