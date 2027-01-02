// FoodFleet demo application: a small food delivery API.
// No database: orders live in memory, which is fine for a demo and for
// pipeline testing. Nothing here talks to any real payment or delivery system.

const express = require('express');
const { randomBytes } = require('node:crypto');
const { restaurants, menus } = require('./data');

const orders = new Map();

// Order IDs are unguessable, not sequential: with sequential IDs
// (FF-1000, FF-1001, ...) anyone could enumerate every order through
// the unauthenticated lookup below. Each ID carries 12 base-36
// characters drawn from crypto random bytes (~62 bits), so guessing a
// valid ID is not practical. The lookup response also omits
// customerName, so even a shared order link never exposes who ordered.
const ORDER_ID_ALPHABET = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ';

function newOrderId() {
  let id;
  do {
    const bytes = randomBytes(12);
    let suffix = '';
    for (const byte of bytes) {
      suffix += ORDER_ID_ALPHABET[byte % ORDER_ID_ALPHABET.length];
    }
    id = `FF-${suffix}`;
  } while (orders.has(id));
  return id;
}

// The shape returned by the public order lookup: everything the
// customer needs to track the order, without the customer's name.
function publicOrder(order) {
  const { customerName, ...rest } = order;
  return rest;
}

// Orders live in memory, so the store must be bounded: without a cap a
// long-running container would grow the Map until it runs out of
// memory. Beyond the cap the oldest order is evicted (Map keeps
// insertion order), which is the right trade-off for a demo store —
// recent orders stay retrievable, ancient ones fall off.
const MAX_STORED_ORDERS = 1000;

// Order placement is the one write endpoint and it is unauthenticated,
// so it gets a per-IP rate limit: without one, a single caller could
// fill the bounded order store in seconds and evict every real order.
// 30 orders a minute from one address is far above anything a human
// placing demo orders needs. The window map is pruned as entries
// expire, so it cannot grow without bound either. req.ip is the
// socket address here (trust proxy stays off), so a caller cannot
// dodge the limit by forging X-Forwarded-For.
const ORDER_RATE_LIMIT = { max: 30, windowMs: 60_000 };

function createApp({ orderRateLimit = ORDER_RATE_LIMIT } = {}) {
  const app = express();
  // Do not advertise the framework version in response headers.
  app.disable('x-powered-by');

  // Basic hardening headers on every response. The API returns JSON and
  // one static landing page, so framing is never needed and API data
  // must not be cached by shared proxies.
  app.use((req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'DENY');
    res.setHeader('Referrer-Policy', 'no-referrer');
    // The only HTML this service serves is the static landing page,
    // which loads no scripts, styles or images. A default-src 'none'
    // policy therefore breaks nothing and stops the page (or any
    // injected markup) from pulling in outside resources.
    res.setHeader('Content-Security-Policy', "default-src 'none'; frame-ancestors 'none'");
    if (req.path.startsWith('/api')) {
      res.setHeader('Cache-Control', 'no-store');
    }
    next();
  });

  // Cap JSON bodies at 100kb: a real order payload is a few hundred
  // bytes, so anything bigger is not a real order — reject it instead of
  // letting a huge body eat memory. Defense in depth next to the
  // body-parser fix (CVE-2026-111181): oversized or compressed payloads
  // should fail fast, before they reach the order logic.
  app.use(express.json({ limit: '100kb' }));

  // Answer body-parser failures with JSON, not Express's default HTML
  // error page (and without dumping a stack trace to the server log):
  // 413 for an oversized body, 400 for malformed JSON.
  app.use((err, req, res, next) => {
    if (err && err.type === 'entity.too.large') {
      return res.status(413).json({ error: 'Request body too large (limit 100kb)' });
    }
    if (err && err.type === 'entity.parse.failed') {
      return res.status(400).json({ error: 'Request body is not valid JSON' });
    }
    return next(err);
  });

  // Landing page: a tiny human-readable overview of the API.
  app.get('/', (req, res) => {
    res.send(`
      <h1>FoodFleet</h1>
      <p>Food delivery demo API. Try these endpoints:</p>
      <ul>
        <li>GET /health</li>
        <li>GET /api/restaurants</li>
        <li>GET /api/restaurants/:id/menu</li>
        <li>POST /api/orders</li>
        <li>GET /api/orders/:id</li>
      </ul>
    `);
  });

  // Liveness probe used by Docker HEALTHCHECK and the deploy stage.
  app.get('/health', (req, res) => {
    res.json({ status: 'ok', service: 'foodfleet', uptimeSeconds: Math.floor(process.uptime()) });
  });

  // A filter given twice (?cuisine=Biryani&cuisine=Pizza) arrives as
  // an array, not a string. String()-ing it used to comma-join the
  // values into a filter that matches nothing — an empty result that
  // looks like "no such cuisine". Reject non-string filter values
  // plainly instead of silently mangling them.
  function singleFilterValue(value) {
    if (value === undefined) return '';
    if (typeof value !== 'string') return null;
    return value.trim().toLowerCase();
  }

  // List restaurants, optionally filtered by cuisine or area.
  app.get('/api/restaurants', (req, res) => {
    let result = restaurants;
    // Trim filter values: a copied URL often carries stray spaces
    // (?cuisine=%20Biryani%20), which should still match.
    const cuisine = singleFilterValue(req.query.cuisine);
    const area = singleFilterValue(req.query.area);
    if (cuisine === null || area === null) {
      return res.status(400).json({ error: 'cuisine and area filters must each be given at most once' });
    }
    if (cuisine) {
      result = result.filter((r) => r.cuisine.toLowerCase() === cuisine);
    }
    if (area) {
      result = result.filter((r) => r.area.toLowerCase() === area);
    }
    res.json(result);
  });

  app.get('/api/restaurants/:id', (req, res) => {
    // Trim stray spaces from a copied ID, like the filter values above.
    const restaurant = restaurants.find((r) => r.id === String(req.params.id).trim());
    if (!restaurant) {
      return res.status(404).json({ error: 'Restaurant not found' });
    }
    res.json(restaurant);
  });

  // Menu for one restaurant, optionally veg-only.
  app.get('/api/restaurants/:id/menu', (req, res) => {
    const menu = menus[String(req.params.id).trim()];
    if (!menu) {
      return res.status(404).json({ error: 'Restaurant not found' });
    }
    // Only true/false (or no parameter) are meaningful here. A typo
    // such as ?veg=treu used to fall through to the full menu, so the
    // caller believed they were seeing veg-only dishes when they were
    // not. Reject anything else instead of silently ignoring it.
    const vegParam = singleFilterValue(req.query.veg);
    if (vegParam === null) {
      return res.status(400).json({ error: 'veg must be given at most once' });
    }
    if (vegParam !== '' && vegParam !== 'true' && vegParam !== 'false') {
      return res.status(400).json({ error: 'veg must be true or false' });
    }
    const vegOnly = vegParam === 'true';
    res.json(vegOnly ? menu.filter((item) => item.veg) : menu);
  });

  // Place an order: { restaurantId, items: [{ menuItemId, quantity }] }
  // Order-size caps: a real order is a handful of dishes. The caps stop
  // a single request from creating absurd totals or bloating the
  // in-memory order store.
  const MAX_ITEMS_PER_ORDER = 20;
  const MAX_QUANTITY_PER_ITEM = 20;
  const MAX_CUSTOMER_NAME_LENGTH = 100;

  // Fixed-window per-IP limiter for order placement (see
  // ORDER_RATE_LIMIT above). Counts attempts, not just successes:
  // hammering the endpoint with invalid orders is still abuse.
  const orderAttempts = new Map();
  function orderRateLimiter(req, res, next) {
    const now = Date.now();
    const key = req.ip || 'unknown';
    let entry = orderAttempts.get(key);
    if (!entry || now - entry.windowStart >= orderRateLimit.windowMs) {
      entry = { windowStart: now, count: 0 };
      orderAttempts.set(key, entry);
    }
    entry.count += 1;
    if (entry.count > orderRateLimit.max) {
      const retryAfterSeconds = Math.max(
        1,
        Math.ceil((entry.windowStart + orderRateLimit.windowMs - now) / 1000),
      );
      res.setHeader('Retry-After', String(retryAfterSeconds));
      return res.status(429).json({ error: 'Too many orders from this address, please retry later' });
    }
    // Opportunistic prune so one-off addresses do not accumulate.
    if (orderAttempts.size > 1000) {
      for (const [k, v] of orderAttempts) {
        if (now - v.windowStart >= orderRateLimit.windowMs) {
          orderAttempts.delete(k);
        }
      }
    }
    return next();
  }

  app.post('/api/orders', orderRateLimiter, (req, res) => {
    const { items, customerName } = req.body || {};
    // IDs copied from a listing often carry stray spaces; trim them
    // before lookup (and store the trimmed ID on the order).
    const restaurantId = typeof req.body?.restaurantId === 'string'
      ? req.body.restaurantId.trim()
      : req.body?.restaurantId;

    if (!restaurantId || !Array.isArray(items) || items.length === 0) {
      return res.status(400).json({ error: 'restaurantId and a non-empty items list are required' });
    }
    if (items.length > MAX_ITEMS_PER_ORDER) {
      return res.status(400).json({ error: `An order can contain at most ${MAX_ITEMS_PER_ORDER} items` });
    }
    if (customerName !== undefined
        && (typeof customerName !== 'string' || customerName.trim().length > MAX_CUSTOMER_NAME_LENGTH)) {
      return res.status(400).json({ error: `customerName must be a string of at most ${MAX_CUSTOMER_NAME_LENGTH} characters` });
    }
    const restaurant = restaurants.find((r) => r.id === restaurantId);
    if (!restaurant) {
      return res.status(400).json({ error: 'Unknown restaurantId' });
    }
    const menu = menus[restaurantId];
    if (!menu) {
      return res.status(400).json({ error: 'Unknown restaurantId' });
    }
    const lines = [];
    for (const item of items) {
      if (!item || !Number.isInteger(item.quantity) || item.quantity < 1 || item.quantity > MAX_QUANTITY_PER_ITEM) {
        return res.status(400).json({ error: `Each item needs a menuItemId and a whole-number quantity between 1 and ${MAX_QUANTITY_PER_ITEM}` });
      }
      // A missing, blank or non-string menuItemId is a malformed item,
      // not an unknown dish: say so plainly instead of answering
      // "Unknown menuItemId: undefined" (or echoing an object back).
      if (typeof item.menuItemId !== 'string' || item.menuItemId.trim() === '') {
        return res.status(400).json({ error: 'Each item needs a menuItemId (a non-empty string)' });
      }
      const menuItemId = item.menuItemId.trim();
      const dish = menu.find((m) => m.id === menuItemId);
      if (!dish) {
        return res.status(400).json({ error: `Unknown menuItemId: ${menuItemId}` });
      }
      // Merge a dish listed twice into one line instead of billing it
      // as two separate lines. The per-item cap applies to the merged
      // quantity too, so splitting a dish across lines cannot be used
      // to order more than the cap allows.
      const existing = lines.find((line) => line.menuItemId === dish.id);
      if (existing) {
        existing.quantity += item.quantity;
        if (existing.quantity > MAX_QUANTITY_PER_ITEM) {
          return res.status(400).json({ error: `Each item needs a menuItemId and a whole-number quantity between 1 and ${MAX_QUANTITY_PER_ITEM}` });
        }
        existing.lineTotal = existing.price * existing.quantity;
      } else {
        lines.push({ menuItemId: dish.id, name: dish.name, price: dish.price, quantity: item.quantity, lineTotal: dish.price * item.quantity });
      }
    }

    // Normalise the stored customer name the same way the other
    // services in this portfolio do: control characters (newlines,
    // escape codes) and Unicode format characters (bidi overrides,
    // zero-width marks) must not survive into stored records or log
    // lines, and repeated whitespace collapses to single spaces. A
    // name made only of such characters falls back to Guest. The two
    // joiners are kept: U+200C (zero-width non-joiner) is part of
    // correctly spelled Persian/Arabic names, and U+200D (zero-width
    // joiner) holds multi-person emoji together — stripping either
    // mangles a real name instead of protecting the record.
    const cleanCustomerName = typeof customerName === 'string'
      ? customerName
        .replace(/[\u0000-\u001F\u007F-\u009F]+/g, ' ')
        .replace(/[\u200B\u200E\u200F\u202A-\u202E\u2060-\u2064\uFEFF]/g, '')
        // Strip unpaired surrogates: JSON can carry half of a
        // surrogate pair (a truncated emoji), which has no valid
        // UTF-8 encoding and would be stored and returned as a
        // replacement character. Whole pairs (real emoji) stay.
        .replace(/(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]|[\uD800-\uDBFF](?![\uDC00-\uDFFF])/g, '')
        .replace(/\s+/g, ' ')
        .trim()
      : '';
    const total = lines.reduce((sum, line) => sum + line.lineTotal, 0);
    const orderId = newOrderId();
    const order = {
      id: orderId,
      restaurantId,
      restaurantName: restaurant.name,
      customerName: cleanCustomerName || 'Guest',
      items: lines,
      total,
      currency: 'INR',
      status: 'confirmed',
      estimatedDeliveryMinutes: restaurant.deliveryMinutes,
      createdAt: new Date().toISOString(),
    };
    orders.set(orderId, order);
    while (orders.size > MAX_STORED_ORDERS) {
      orders.delete(orders.keys().next().value);
    }
    res.status(201).json(order);
  });

  // Order lookup by unguessable ID. The response omits customerName:
  // the ID is the only credential this demo has, so a shared order
  // link must not reveal who placed the order.
  app.get('/api/orders/:id', (req, res) => {
    // Order IDs are issued in upper case, but a customer retyping one
    // from a receipt may well use lower case — accept either instead
    // of answering 404 for an order that exists. The ID alphabet has
    // no case-distinct characters, so this cannot match a wrong order.
    const order = orders.get(String(req.params.id).trim().toUpperCase());
    if (!order) {
      return res.status(404).json({ error: 'Order not found' });
    }
    res.json(publicOrder(order));
  });

  // Known paths hit with the wrong method get a 405 with an Allow
  // header instead of a misleading 404: the resource exists, the
  // method is the problem. GET /api/orders is deliberately not a
  // list endpoint (it would expose every order), so POST is the
  // only method the collection accepts.
  const methodNotAllowed = (allowed) => (req, res) => {
    res.setHeader('Allow', allowed);
    return res.status(405).json({ error: 'Method not allowed' });
  };
  app.all('/', methodNotAllowed('GET'));
  app.all('/health', methodNotAllowed('GET'));
  app.all('/api/restaurants', methodNotAllowed('GET'));
  app.all('/api/restaurants/:id', methodNotAllowed('GET'));
  app.all('/api/restaurants/:id/menu', methodNotAllowed('GET'));
  app.all('/api/orders', methodNotAllowed('POST'));
  app.all('/api/orders/:id', methodNotAllowed('GET'));

  // JSON 404 for anything else under /api.
  app.use('/api', (req, res) => res.status(404).json({ error: 'Not found' }));

  // JSON 404 for unknown non-API routes too, instead of Express's
  // default HTML page.
  app.use((req, res) => res.status(404).json({ error: 'Not found' }));

  // Final error handler: JSON 500 without a stack trace. The error is
  // logged server-side so a real failure is still visible in the logs.
  app.use((err, req, res, next) => {
    console.error(err);
    if (res.headersSent) {
      return next(err);
    }
    return res.status(500).json({ error: 'Internal server error' });
  });

  return app;
}

module.exports = { createApp, orders, MAX_STORED_ORDERS };
