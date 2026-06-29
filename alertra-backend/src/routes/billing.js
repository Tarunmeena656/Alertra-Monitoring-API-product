// src/routes/billing.js — Stripe subscriptions (scaffold).
// Billing is DISABLED until STRIPE_SECRET_KEY (+ price IDs + webhook secret) are set in .env.
const router = require('express').Router();
const { query } = require('../config/db');
const { auth } = require('../middleware/auth');
const { asyncHandler } = require('../middleware/errorHandler');
const {
  STRIPE_SECRET_KEY, STRIPE_WEBHOOK_SECRET,
  STRIPE_PRICE_GROWTH, STRIPE_PRICE_PRO, APP_URL,
} = require('../config/env');

const enabled = !!STRIPE_SECRET_KEY;
const stripe = enabled ? require('stripe')(STRIPE_SECRET_KEY) : null;
const PRICE = { growth: STRIPE_PRICE_GROWTH, pro: STRIPE_PRICE_PRO };

// GET /billing/config — tells the UI whether billing is live
router.get('/config', auth, (req, res) => {
  res.json({ enabled, plans: ['growth', 'pro'], current: req.user.plan });
});

// POST /billing/checkout { plan } — start a Stripe Checkout session
router.post('/checkout', auth, asyncHandler(async (req, res) => {
  if (!enabled) {
    return res.status(503).json({ error: 'Billing is not configured. Set STRIPE_SECRET_KEY in the backend .env.' });
  }
  const { plan } = req.body;
  if (!PRICE[plan]) return res.status(400).json({ error: 'Invalid or unconfigured plan' });

  const session = await stripe.checkout.sessions.create({
    mode: 'subscription',
    line_items: [{ price: PRICE[plan], quantity: 1 }],
    client_reference_id: req.user.id,
    customer_email: req.user.email,
    metadata: { user_id: req.user.id, plan },
    success_url: `${APP_URL}/?billing=success`,
    cancel_url: `${APP_URL}/?billing=cancelled`,
  });
  res.json({ url: session.url });
}));

// POST /billing/webhook — Stripe events (raw body verified via req.rawBody)
router.post('/webhook', asyncHandler(async (req, res) => {
  if (!enabled) return res.status(503).end();

  let event;
  try {
    event = stripe.webhooks.constructEvent(req.rawBody, req.headers['stripe-signature'], STRIPE_WEBHOOK_SECRET);
  } catch (err) {
    return res.status(400).send(`Webhook signature error: ${err.message}`);
  }

  if (event.type === 'checkout.session.completed') {
    const s = event.data.object;
    const userId = s.client_reference_id || s.metadata?.user_id;
    const plan = s.metadata?.plan;
    if (userId && plan) {
      await query('UPDATE users SET plan = $1 WHERE id = $2', [plan, userId]);
      console.log(`💳 Upgraded user ${userId} to ${plan}`);
    }
  } else if (event.type === 'customer.subscription.deleted') {
    // NOTE: requires storing stripe_customer_id on users to map back; scaffolded.
    console.log('💳 Subscription cancelled (downgrade handling TODO — needs customer id mapping)');
  }

  res.json({ received: true });
}));

module.exports = router;
