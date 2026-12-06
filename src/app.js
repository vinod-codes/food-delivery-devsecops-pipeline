// FoodFleet demo application: a small food delivery API.
// No database: orders live in memory, which is fine for a demo and for
// pipeline testing. Nothing here talks to any real payment or delivery system.

const express = require('express');
const { restaurants, menus } = require('./data');

const orders = new Map();
let nextOrderNumber = 1000;

function createApp() {
  const app = express();
  // Cap JSON bodies at 100kb: a real order payload is a few hundred
  // bytes, so anything bigger is not a real order — reject it instead of
  // letting a huge body eat memory. Defense in depth next to the
  // body-parser fix (CVE-2026-111181): oversized or compressed payloads
  // should fail fast, before they reach the order logic.
  app.use(express.json({ limit: '100kb' }));

  // Answer an oversized body with a JSON 413, not Express's default HTML
  // error page (and without dumping a stack trace to the server log).
  app.use((err, req, res, next) => {
    if (err && err.type === 'entity.too.large') {
      return res.status(413).json({ error: 'Request body too large (limit 100kb)' });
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

  // List restaurants, optionally filtered by cuisine or area.
  app.get('/api/restaurants', (req, res) => {
    let result = restaurants;
    if (req.query.cuisine) {
      result = result.filter((r) => r.cuisine.toLowerCase() === String(req.query.cuisine).toLowerCase());
    }
    if (req.query.area) {
      result = result.filter((r) => r.area.toLowerCase() === String(req.query.area).toLowerCase());
    }
    res.json(result);
  });

  app.get('/api/restaurants/:id', (req, res) => {
    const restaurant = restaurants.find((r) => r.id === req.params.id);
    if (!restaurant) {
      return res.status(404).json({ error: 'Restaurant not found' });
    }
    res.json(restaurant);
  });

  // Menu for one restaurant, optionally veg-only.
  app.get('/api/restaurants/:id/menu', (req, res) => {
    const menu = menus[req.params.id];
    if (!menu) {
      return res.status(404).json({ error: 'Restaurant not found' });
    }
    const vegOnly = req.query.veg === 'true';
    res.json(vegOnly ? menu.filter((item) => item.veg) : menu);
  });

  // Place an order: { restaurantId, items: [{ menuItemId, quantity }] }
  app.post('/api/orders', (req, res) => {
    const { restaurantId, items, customerName } = req.body || {};

    if (!restaurantId || !Array.isArray(items) || items.length === 0) {
      return res.status(400).json({ error: 'restaurantId and a non-empty items list are required' });
    }
    const restaurant = restaurants.find((r) => r.id === restaurantId);
    if (!restaurant) {
      return res.status(400).json({ error: 'Unknown restaurantId' });
    }
    const menu = menus[restaurantId];
    const lines = [];
    for (const item of items) {
      if (!item || !Number.isInteger(item.quantity) || item.quantity < 1) {
        return res.status(400).json({ error: 'Each item needs a menuItemId and a whole-number quantity of at least 1' });
      }
      const dish = menu.find((m) => m.id === item.menuItemId);
      if (!dish) {
        return res.status(400).json({ error: `Unknown menuItemId: ${item.menuItemId}` });
      }
      lines.push({ menuItemId: dish.id, name: dish.name, price: dish.price, quantity: item.quantity, lineTotal: dish.price * item.quantity });
    }

    const total = lines.reduce((sum, line) => sum + line.lineTotal, 0);
    const orderId = `FF-${nextOrderNumber++}`;
    const order = {
      id: orderId,
      restaurantId,
      restaurantName: restaurant.name,
      customerName: customerName || 'Guest',
      items: lines,
      total,
      currency: 'INR',
      status: 'confirmed',
      estimatedDeliveryMinutes: restaurant.deliveryMinutes,
      createdAt: new Date().toISOString(),
    };
    orders.set(orderId, order);
    res.status(201).json(order);
  });

  app.get('/api/orders/:id', (req, res) => {
    const order = orders.get(req.params.id);
    if (!order) {
      return res.status(404).json({ error: 'Order not found' });
    }
    res.json(order);
  });

  // JSON 404 for anything else under /api.
  app.use('/api', (req, res) => res.status(404).json({ error: 'Not found' }));

  return app;
}

module.exports = { createApp, orders };
