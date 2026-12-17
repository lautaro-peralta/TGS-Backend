import { startApi } from './setup.mjs';
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

const { call, login, db } = await startApi();
const admin = await login('thomas.shelby');
const client = await login('alfie.solomons');

const stockOf = async (id) => (await db.query('SELECT stock FROM products WHERE id = $1', [id])).rows[0].stock;
const buy = (details, distributorDni = '45678901') =>
  call('/api/sales', { method: 'POST', as: client, body: { distributorDni, detail: 'Test order', details } });

test('health check answers', async () => {
  const res = await call('/health');
  assert.equal(res.status, 200);
  assert.equal(res.body.status, 'healthy');
});

describe('authentication and roles', () => {
  test('a wrong password gets 401', async () => {
    const res = await call('/api/auth/login', { method: 'POST', body: { email: 'thomas.shelby', password: 'wrong' } });
    assert.equal(res.status, 401);
    assert.equal(res.body.code, 'UNAUTHORIZED');
  });

  test('login answers with the personal data of the user', async () => {
    const res = await call('/api/auth/login', { method: 'POST', body: { email: 'alfie.solomons', password: 'password123' } });
    assert.equal(res.body.data.hasPersonalInfo, true);
    assert.equal(res.body.data.person.dni, '78901234');
  });

  test('sales need a session, and a role that can see them', async () => {
    assert.equal((await call('/api/sales')).status, 401);
    assert.equal((await call('/api/sales', { as: client })).status, 403);
    assert.equal((await call('/api/sales', { as: admin })).status, 200);
  });

  test('a distributor only sees their own sales', async () => {
    const distributor = await login('michael.gray');
    const res = await call('/api/sales?limit=100', { as: distributor });
    const { rows } = await db.query(`SELECT count(*)::int AS n FROM sales s JOIN distributors d ON d.id = s.distributor_id WHERE d.dni = '56789012'`);
    assert.ok(rows[0].n > 0);
    assert.equal(res.body.meta.total, rows[0].n);
    assert.ok(res.body.data.every((s) => s.distributor.dni === '56789012'));
  });
});

describe('products', () => {
  test('search ignores case', async () => {
    const lower = await call('/api/products/search?q=whiskey');
    const upper = await call('/api/products/search?q=WHISKEY');
    assert.equal(lower.body.meta.total, 1);
    assert.deepEqual(lower.body.data, upper.body.data);
  });

  test('an underscore is not a wildcard', async () => {
    // Unescaped, "_rish" would match "Irish Whiskey".
    const res = await call('/api/products/search?q=_rish');
    assert.equal(res.status, 200);
    assert.equal(res.body.meta.total, 0);
  });

  test('prices keep their cents', async () => {
    const product = { description: 'Peaky Cap', detail: 'Flat cap, tweed', price: 45.5, stock: 10, isIllegal: false };
    const created = await call('/api/products', { method: 'POST', as: admin, body: product });
    assert.equal(created.status, 201);
    assert.equal(created.body.data.price, 45.5);
    const read = await call(`/api/products/${created.body.data.id}`, { as: admin });
    assert.equal(read.body.data.price, 45.5);

    const again = await call('/api/products', { method: 'POST', as: admin, body: product });
    assert.equal(again.status, 409);
  });
});

describe('sales', () => {
  test('the summary adds up every sale', async () => {
    const res = await call('/api/sales/summary', { as: admin });
    const { rows } = await db.query('SELECT sum(sale_amount)::float AS total FROM sales');
    assert.equal(res.status, 200);
    assert.equal(res.body.data.labels.length, res.body.data.data.length);
    assert.equal(res.body.data.data.reduce((a, b) => a + b, 0), rows[0].total);
  });

  test('a sale charges the products and takes them out of stock', async () => {
    const before = await stockOf(1);
    const res = await buy([{ productId: 1, quantity: 2 }, { productId: 3, quantity: 1 }]);
    assert.equal(res.status, 201);
    assert.equal(res.body.data.amount, 2 * 45 + 35);
    assert.equal(await stockOf(1), before - 2);
  });

  test('illegal products create a bribe for the authority of the zone', async () => {
    // John Shelby sells in Small Heath, where Chief Inspector Campbell (rank 3) takes 25%.
    const res = await buy([{ productId: 14, quantity: 1 }, { productId: 1, quantity: 1 }]);
    assert.equal(res.status, 201);
    const { rows } = await db.query('SELECT total_amount::float AS total, paid_amount::float AS paid FROM bribes WHERE sale_id = $1', [res.body.data.id]);
    assert.deepEqual(rows, [{ total: 250 * 0.25, paid: 0 }]);
  });

  test('if one line has no stock, nothing is sold', async () => {
    const before = await stockOf(2);
    const res = await buy([{ productId: 2, quantity: 1 }, { productId: 17, quantity: 999 }]);
    assert.equal(res.status, 400);
    assert.equal(await stockOf(2), before);
  });

  test('two buyers cannot get the last unit', async () => {
    await db.query('UPDATE products SET stock = 1 WHERE id = 5');
    const results = await Promise.all(Array.from({ length: 5 }, () => buy([{ productId: 5, quantity: 1 }])));
    assert.deepEqual(results.map((r) => r.status).sort(), [201, 400, 400, 400, 400]);
    assert.equal(await stockOf(5), 0);
  });
});
