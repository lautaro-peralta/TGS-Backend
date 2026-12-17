import './setup.mjs';
import assert from 'node:assert/strict';
import { after, test } from 'node:test';

const { escapeLikeValue } = await import('../dist/shared/utils/search.util.js');
const { ResponseUtil } = await import('../dist/shared/utils/response.util.js');
const { moneySchema } = await import('../dist/shared/schemas/common.schema.js');
const { createSaleSchema } = await import('../dist/modules/sale/sale.schema.js');
const { Authority } = await import('../dist/modules/authority/authority.entity.js');
const { env } = await import('../dist/config/env.js');

// Some modules reach the ORM through their imports; close it so the process ends.
after(async () => (await import('../dist/shared/db/orm.js')).orm.close(true));

const fakeResponse = () => ({
  req: { requestId: 'test' },
  status(code) { this.statusCode = code; return this; },
  json(body) { this.body = body; return this; },
  set() { return this; },
});

test('escapeLikeValue escapes every LIKE wildcard', () => {
  assert.equal(escapeLikeValue('50%'), '50\\%');
  assert.equal(escapeLikeValue('a_b'), 'a\\_b');
  assert.equal(escapeLikeValue('a\\b'), 'a\\\\b');
  assert.equal(escapeLikeValue('whiskey'), 'whiskey');
});

test('ResponseUtil.error sends the status it is given', () => {
  for (const [status, code] of [
    [400, 'BAD_REQUEST'], [401, 'UNAUTHORIZED'], [403, 'FORBIDDEN'],
    [404, 'NOT_FOUND'], [409, 'CONFLICT'], [429, 'RATE_LIMIT_EXCEEDED'],
  ]) {
    const res = ResponseUtil.error(fakeResponse(), 'nope', status);
    assert.equal(res.statusCode, status);
    assert.equal(res.body.code, code);
    assert.equal(res.body.success, false);
  }
});

test('moneySchema accepts cents and rejects fractions of a cent', () => {
  assert.ok(moneySchema.safeParse(45.5).success);
  assert.ok(moneySchema.safeParse(0).success);
  assert.ok(!moneySchema.safeParse(1.999).success);
  assert.ok(!moneySchema.safeParse(-1).success);
});

test('createSaleSchema requires a detail and at least one product', () => {
  const sale = { distributorDni: '45678901', detail: 'Pub order', details: [{ productId: 1, quantity: 2 }] };
  assert.ok(createSaleSchema.safeParse(sale).success);
  assert.ok(!createSaleSchema.safeParse({ ...sale, detail: '   ' }).success);
  assert.ok(!createSaleSchema.safeParse({ ...sale, details: [] }).success);
  assert.ok(!createSaleSchema.safeParse({ ...sale, details: [{ productId: 1, quantity: 0 }] }).success);
});

test('commission grows with the authority rank', () => {
  assert.deepEqual([0, 1, 2, 3].map((r) => Authority.rankToCommission(r)), [0.05, 0.1, 0.15, 0.25]);
});

test('TRUST_PROXY=false is read as false', () => {
  assert.equal(env.TRUST_PROXY, false);
});
