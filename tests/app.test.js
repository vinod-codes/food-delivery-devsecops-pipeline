// FoodFleet API tests. Run with: npm test
// Uses only Node's built-in test runner and fetch (Node 22+), no test framework.

const test = require('node:test');
const assert = require('node:assert/strict');
const { createApp, orders, MAX_STORED_ORDERS } = require('../src/app');

let server;
let baseUrl;

test.before(async () => {
  const app = createApp();
  await new Promise((resolve) => {
    server = app.listen(0, () => {
      baseUrl = `http://127.0.0.1:${server.address().port}`;
      resolve();
    });
  });
});

test.after(() => {
  server.close();
});

async function get(path) {
  const res = await fetch(`${baseUrl}${path}`);
  return { status: res.status, body: await res.json() };
}

async function post(path, payload) {
  const res = await fetch(`${baseUrl}${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  return { status: res.status, body: await res.json() };
}

test('GET /health returns ok', async () => {
  const { status, body } = await get('/health');
  assert.equal(status, 200);
  assert.equal(body.status, 'ok');
  assert.equal(body.service, 'foodfleet');
});

test('GET /api/restaurants lists all restaurants', async () => {
  const { status, body } = await get('/api/restaurants');
  assert.equal(status, 200);
  assert.equal(body.length, 4);
  assert.ok(body.every((r) => r.id && r.name && r.cuisine));
});

test('GET /api/restaurants filters by cuisine', async () => {
  const { status, body } = await get('/api/restaurants?cuisine=Biryani');
  assert.equal(status, 200);
  assert.equal(body.length, 1);
  assert.equal(body[0].name, 'Bengaluru Biryani House');
});

test('GET /api/restaurants filters by area', async () => {
  const { status, body } = await get('/api/restaurants?area=Indiranagar');
  assert.equal(status, 200);
  assert.equal(body.length, 1);
  assert.equal(body[0].name, 'Bengaluru Biryani House');

  const missing = await get('/api/restaurants?area=Nowhere');
  assert.equal(missing.status, 200);
  assert.equal(missing.body.length, 0);
});

test('GET /api/restaurants/:id returns one restaurant, 404 for unknown', async () => {
  const found = await get('/api/restaurants/r3');
  assert.equal(found.status, 200);
  assert.equal(found.body.name, 'Green Bowl Co.');

  const missing = await get('/api/restaurants/nope');
  assert.equal(missing.status, 404);
});

test('GET /api/restaurants/:id/menu returns dishes, veg filter works', async () => {
  const { status, body } = await get('/api/restaurants/r1/menu');
  assert.equal(status, 200);
  assert.equal(body.length, 4);

  const veg = await get('/api/restaurants/r1/menu?veg=true');
  assert.equal(veg.body.length, 3);
  assert.ok(veg.body.every((item) => item.veg));
});

test('POST /api/orders creates an order with the correct total', async () => {
  const { status, body } = await post('/api/orders', {
    restaurantId: 'r2',
    customerName: 'Test User',
    items: [
      { menuItemId: 'm5', quantity: 2 },
      { menuItemId: 'm7', quantity: 1 },
    ],
  });
  assert.equal(status, 201);
  assert.equal(body.total, 229 * 2 + 59);
  assert.equal(body.status, 'confirmed');
  assert.equal(body.restaurantName, 'Bengaluru Biryani House');
  // Order IDs are unguessable (FF- + 12 random base-36 characters),
  // never sequential like the old FF-1000, FF-1001, ... scheme.
  assert.match(body.id, /^FF-[0-9A-Z]{12}$/);

  const fetched = await get(`/api/orders/${body.id}`);
  assert.equal(fetched.status, 200);
  assert.equal(fetched.body.total, body.total);
  // The public lookup must not expose who placed the order.
  assert.equal('customerName' in fetched.body, false);

  // A second order gets a different, non-sequential ID.
  const second = await post('/api/orders', {
    restaurantId: 'r2',
    items: [{ menuItemId: 'm5', quantity: 1 }],
  });
  assert.equal(second.status, 201);
  assert.match(second.body.id, /^FF-[0-9A-Z]{12}$/);
  assert.notEqual(second.body.id, body.id);
});

test('POST /api/orders rejects bad input', async () => {
  const empty = await post('/api/orders', { restaurantId: 'r1', items: [] });
  assert.equal(empty.status, 400);

  const badRestaurant = await post('/api/orders', {
    restaurantId: 'nope',
    items: [{ menuItemId: 'm1', quantity: 1 }],
  });
  assert.equal(badRestaurant.status, 400);

  const badItem = await post('/api/orders', {
    restaurantId: 'r1',
    items: [{ menuItemId: 'm99', quantity: 1 }],
  });
  assert.equal(badItem.status, 400);

  const badQuantity = await post('/api/orders', {
    restaurantId: 'r1',
    items: [{ menuItemId: 'm1', quantity: 0 }],
  });
  assert.equal(badQuantity.status, 400);

  // Fractional quantities make no sense for food items: the total would
  // be a fraction of a dish price, so they are rejected like zero.
  const fractionalQuantity = await post('/api/orders', {
    restaurantId: 'r1',
    items: [{ menuItemId: 'm1', quantity: 1.5 }],
  });
  assert.equal(fractionalQuantity.status, 400);
});

test('GET /api/orders/:id returns 404 for unknown order', async () => {
  const { status } = await get('/api/orders/FF-99999');
  assert.equal(status, 404);
});

test('GET /api/orders/:id accepts a lower-case order ID', async () => {
  const created = await post('/api/orders', {
    restaurantId: 'r1',
    items: [{ menuItemId: 'm1', quantity: 1 }],
    customerName: 'Case Tester',
  });
  assert.equal(created.status, 201);
  const lower = await get(`/api/orders/${created.body.id.toLowerCase()}`);
  assert.equal(lower.status, 200);
  assert.equal(lower.body.id, created.body.id);
  // The public lookup still never exposes the customer's name.
  assert.equal(lower.body.customerName, undefined);
});

test('responses carry hardening headers and no X-Powered-By', async () => {
  const res = await fetch(`${baseUrl}/health`);
  assert.equal(res.status, 200);
  assert.equal(res.headers.get('x-content-type-options'), 'nosniff');
  assert.equal(res.headers.get('x-frame-options'), 'DENY');
  assert.equal(res.headers.get('content-security-policy'), "default-src 'none'; frame-ancestors 'none'");
  assert.equal(res.headers.get('x-powered-by'), null);

  const apiRes = await fetch(`${baseUrl}/api/restaurants`);
  assert.equal(apiRes.headers.get('cache-control'), 'no-store');
});

test('POST /api/orders rejects malformed JSON with a JSON 400', async () => {
  const res = await fetch(`${baseUrl}/api/orders`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: '{"restaurantId":',
  });
  assert.equal(res.status, 400);
  const body = await res.json();
  assert.equal(body.error, 'Request body is not valid JSON');
});

test('POST /api/orders enforces order-size caps', async () => {
  const tooManyOfOneItem = await post('/api/orders', {
    restaurantId: 'r1',
    items: [{ menuItemId: 'm1', quantity: 21 }],
  });
  assert.equal(tooManyOfOneItem.status, 400);

  const tooManyItems = await post('/api/orders', {
    restaurantId: 'r1',
    items: Array.from({ length: 21 }, () => ({ menuItemId: 'm1', quantity: 1 })),
  });
  assert.equal(tooManyItems.status, 400);

  const badName = await post('/api/orders', {
    restaurantId: 'r1',
    customerName: 123,
    items: [{ menuItemId: 'm1', quantity: 1 }],
  });
  assert.equal(badName.status, 400);
});

test('unknown routes return a JSON 404', async () => {
  const api = await get('/api/nope');
  assert.equal(api.status, 404);
  assert.equal(api.body.error, 'Not found');

  const page = await get('/nope');
  assert.equal(page.status, 404);
  assert.equal(page.body.error, 'Not found');
});

test('POST /api/orders rejects an oversized JSON body', async () => {
  // A real order payload is a few hundred bytes; anything over the 100kb
  // body limit is rejected with 413 instead of being parsed.
  const huge = {
    restaurantId: 'r1',
    items: [{ menuItemId: 'm1', quantity: 1 }],
    padding: 'x'.repeat(200 * 1024),
  };
  const res = await fetch(`${baseUrl}/api/orders`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(huge),
  });
  assert.equal(res.status, 413);
  const body = await res.json();
  assert.equal(body.error, 'Request body too large (limit 100kb)');
});

test('POST /api/orders merges a dish listed twice into one line', async () => {
  const { status, body } = await post('/api/orders', {
    restaurantId: 'r2',
    items: [
      { menuItemId: 'm5', quantity: 2 },
      { menuItemId: 'm5', quantity: 3 },
    ],
  });
  assert.equal(status, 201);
  assert.equal(body.items.length, 1);
  assert.equal(body.items[0].quantity, 5);
  assert.equal(body.total, 229 * 5);

  // Splitting a dish across lines must not dodge the per-item cap:
  // 15 + 15 of the same dish is 30, over the cap of 20.
  const overCap = await post('/api/orders', {
    restaurantId: 'r2',
    items: [
      { menuItemId: 'm5', quantity: 15 },
      { menuItemId: 'm5', quantity: 15 },
    ],
  });
  assert.equal(overCap.status, 400);
});

test('the in-memory order store evicts the oldest order past its cap', async () => {
  // Pre-fill the shared store to the cap with placeholder orders, then
  // place one real order: the store must stay at the cap and the
  // oldest placeholder must be the one evicted.
  const placeholders = [];
  while (orders.size < MAX_STORED_ORDERS) {
    const id = `FF-TEST-${orders.size}`;
    orders.set(id, { id });
    placeholders.push(id);
  }
  const oldest = orders.keys().next().value;

  const { status, body } = await post('/api/orders', {
    restaurantId: 'r1',
    items: [{ menuItemId: 'm1', quantity: 1 }],
  });
  assert.equal(status, 201);
  assert.equal(orders.size, MAX_STORED_ORDERS);
  assert.equal(orders.has(oldest), false);
  assert.equal(orders.has(body.id), true);

  // Leave the shared store as the other tests found it.
  for (const id of placeholders) {
    orders.delete(id);
  }
  orders.delete(body.id);
});

test('known paths reject wrong methods with 405 and an Allow header', async () => {
  const postRestaurants = await fetch(`${baseUrl}/api/restaurants`, { method: 'POST' });
  assert.equal(postRestaurants.status, 405);
  assert.equal(postRestaurants.headers.get('allow'), 'GET');
  assert.deepEqual(await postRestaurants.json(), { error: 'Method not allowed' });

  // The order collection accepts POST only: there is no list endpoint,
  // so GET must not fall through to a misleading 404 either.
  const getOrders = await fetch(`${baseUrl}/api/orders`);
  assert.equal(getOrders.status, 405);
  assert.equal(getOrders.headers.get('allow'), 'POST');

  const deleteOrder = await fetch(`${baseUrl}/api/orders/FF-EXAMPLE`, { method: 'DELETE' });
  assert.equal(deleteOrder.status, 405);
  assert.equal(deleteOrder.headers.get('allow'), 'GET');
});

test('order placement is rate limited per IP with 429 and Retry-After', async () => {
  // A separate app instance with a tiny limit, so the shared suite
  // server (30/minute) is not affected by the attempts below.
  const limitedApp = createApp({ orderRateLimit: { max: 3, windowMs: 60_000 } });
  const limitedServer = await new Promise((resolve) => {
    const s = limitedApp.listen(0, () => resolve(s));
  });
  try {
    const url = `http://127.0.0.1:${limitedServer.address().port}/api/orders`;
    const payload = JSON.stringify({
      restaurantId: 'r1',
      items: [{ menuItemId: 'm1', quantity: 1 }],
    });
    const send = () => fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: payload,
    });
    for (let i = 0; i < 3; i += 1) {
      const res = await send();
      assert.equal(res.status, 201);
      await res.json();
    }
    const blocked = await send();
    assert.equal(blocked.status, 429);
    assert.ok(Number(blocked.headers.get('retry-after')) >= 1);
    assert.match((await blocked.json()).error, /Too many orders/);
  } finally {
    limitedServer.close();
  }
});
test('restaurant and menu filters ignore stray spaces and case', async () => {
  const byCuisine = await get('/api/restaurants?cuisine=%20biryani%20');
  assert.equal(byCuisine.status, 200);
  assert.ok(byCuisine.body.length > 0);
  assert.ok(byCuisine.body.every((r) => r.cuisine === 'Biryani'));
  const veg = await get('/api/restaurants/r1/menu?veg=%20TRUE%20');
  assert.equal(veg.status, 200);
  assert.ok(veg.body.length > 0);
  assert.ok(veg.body.every((item) => item.veg));
});

test('POST /api/orders rejects a missing or non-string menuItemId clearly', async () => {
  // Malformed items must not be reported as an unknown dish
  // ("Unknown menuItemId: undefined"): the caller needs to know the
  // field itself is missing or the wrong type.
  for (const items of [
    [{ quantity: 1 }],
    [{ menuItemId: '   ', quantity: 1 }],
    [{ menuItemId: 42, quantity: 1 }],
    [{ menuItemId: null, quantity: 1 }],
  ]) {
    const res = await post('/api/orders', { restaurantId: 'r1', items });
    assert.equal(res.status, 400);
    assert.equal(res.body.error, 'Each item needs a menuItemId (a non-empty string)');
  }
});

test('restaurant and menu item IDs ignore stray spaces', async () => {
  const one = await get('/api/restaurants/%20r1%20');
  assert.equal(one.status, 200);
  assert.equal(one.body.id, 'r1');
  const menu = await get('/api/restaurants/%20r1%20/menu');
  assert.equal(menu.status, 200);
  assert.ok(menu.body.length > 0);
  const placed = await post('/api/orders', {
    restaurantId: ' r1 ',
    items: [{ menuItemId: ' m1 ', quantity: 1 }],
  });
  assert.equal(placed.status, 201);
  assert.equal(placed.body.restaurantId, 'r1');
});

test('POST /api/orders normalises the customer name and trims unknown IDs in errors', async () => {
  // Control/format characters in a name must not survive into the
  // stored order (log forging / visual reordering), repeated
  // whitespace collapses, and an unknown menuItemId is echoed
  // trimmed, exactly as it was looked up.
  const placed = await post('/api/orders', {
    restaurantId: 'r1',
    customerName: '  Vinod\n\t  G\u202E ',
    items: [{ menuItemId: 'm1', quantity: 1 }],
  });
  assert.equal(placed.status, 201);
  assert.equal(placed.body.customerName, 'Vinod G');
  const unknown = await post('/api/orders', {
    restaurantId: 'r1',
    items: [{ menuItemId: '  nope  ', quantity: 1 }],
  });
  assert.equal(unknown.status, 400);
  assert.equal(unknown.body.error, 'Unknown menuItemId: nope');
});

test('menu veg filter rejects values other than true or false', async () => {
  // A typo such as ?veg=treu must not silently return the full menu:
  // the caller would think every dish shown is vegetarian.
  const typo = await get('/api/restaurants/r1/menu?veg=treu');
  assert.equal(typo.status, 400);
  assert.equal(typo.body.error, 'veg must be true or false');
  const all = await get('/api/restaurants/r1/menu?veg=false');
  assert.equal(all.status, 200);
  assert.equal(all.body.length, 4);
});

test('repeated filter parameters are rejected, not silently mangled', async () => {
  // ?cuisine=Biryani&cuisine=Pizza used to comma-join into a filter
  // that matches nothing, which looks like a valid empty answer.
  // The API now says plainly that each filter may be given once.
  const repeated = await get('/api/restaurants?cuisine=Biryani&cuisine=Pizza');
  assert.equal(repeated.status, 400);
  assert.equal(repeated.body.error, 'cuisine and area filters must each be given at most once');
  const repeatedVeg = await get('/api/restaurants/r1/menu?veg=true&veg=false');
  assert.equal(repeatedVeg.status, 400);
  assert.equal(repeatedVeg.body.error, 'veg must be given at most once');
  const single = await get('/api/restaurants?area=Koramangala');
  assert.equal(single.status, 200);
  assert.ok(single.body.length >= 1);
});

test('customer name keeps joiner characters but strips bidi overrides', async () => {
  // U+200C (zero-width non-joiner) is part of correctly spelled
  // Persian/Arabic names and U+200D (zero-width joiner) holds
  // multi-person emoji together, so both survive normalisation;
  // U+202E (right-to-left override) must still be stripped.
  const placed = await post('/api/orders', {
    restaurantId: 'r1',
    customerName: 'A\u200CB \u{1F468}\u200D\u{1F469}\u202E',
    items: [{ menuItemId: 'm1', quantity: 1 }],
  });
  assert.equal(placed.status, 201);
  assert.equal(placed.body.customerName, 'A\u200CB \u{1F468}\u200D\u{1F469}');
});

test('customer name strips unpaired surrogates but keeps whole emoji', async () => {
  // JSON can carry half of a surrogate pair (a truncated emoji),
  // which has no valid UTF-8 encoding; it must not be stored or
  // returned. A whole pair (a real emoji) stays.
  const placed = await post('/api/orders', {
    restaurantId: 'r1',
    customerName: 'Vinod\uD83D \u{1F468}',
    items: [{ menuItemId: 'm1', quantity: 1 }],
  });
  assert.equal(placed.status, 201);
  assert.equal(placed.body.customerName, 'Vinod \u{1F468}');
});
