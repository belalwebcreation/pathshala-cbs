import assert from 'node:assert/strict';
import test from 'node:test';
import express from 'express';
import { setTestEnv } from './helpers.js';

setTestEnv();

const { validate } = await import('../src/middlewares/validate.middleware.js');
const { analyticsQuerySchema, memberListQuerySchema } = await import(
  '../src/validators/admin.validator.js'
);

// Regression: Express 5 makes req.query getter-only. The validate
// middleware used to assign req.query = parsed.data, which threw and
// turned every query-validated admin route (analytics, members, ...)
// into a 500 "Internal server error".
async function withServer(app, run) {
  const server = await new Promise((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });
  try {
    await run(`http://127.0.0.1:${server.address().port}`);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
}

test('validate(query) works on Express 5 getter-only req.query (analytics shape)', async () => {
  const app = express();
  app.get('/admin/analytics', validate(analyticsQuerySchema, 'query'), (req, res) => {
    res.json({ days: req.query.days, type: typeof req.query.days });
  });
  // eslint-disable-next-line no-unused-vars
  app.use((err, _req, res, _next) => res.status(500).json({ error: err.message }));

  await withServer(app, async (base) => {
    const res = await fetch(`${base}/admin/analytics?days=30`);
    assert.equal(res.status, 200);
    assert.deepEqual(await res.json(), { days: 30, type: 'number' });

    const def = await fetch(`${base}/admin/analytics`);
    assert.equal(def.status, 200);
    assert.equal((await def.json()).days, 30);
  });
});

test('validate(query) coerces member list pagination like production', async () => {
  const app = express();
  app.get('/admin/members', validate(memberListQuerySchema, 'query'), (req, res) => {
    res.json(req.query);
  });
  app.use((err, _req, res, _next) => res.status(err.statusCode || 500).json({ error: err.message }));

  await withServer(app, async (base) => {
    const res = await fetch(`${base}/admin/members?page=2&limit=20&search=belal`);
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.equal(body.page, 2);
    assert.equal(body.limit, 20);
    assert.equal(body.search, 'belal');
  });
});
