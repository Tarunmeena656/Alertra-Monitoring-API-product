// src/config/env.js
require('dotenv').config();

const required = ['JWT_SECRET', 'DATABASE_URL'];
required.forEach(key => {
  if (!process.env[key]) {
    console.warn(`⚠️  Missing env var: ${key} — using default for development`);
  }
});

module.exports = {
  PORT:         process.env.PORT || 4000,
  NODE_ENV:     process.env.NODE_ENV || 'development',
  JWT_SECRET:   process.env.JWT_SECRET || 'alertra-dev-secret-change-in-production',
  JWT_EXPIRES:  process.env.JWT_EXPIRES || '7d',
  DATABASE_URL: process.env.DATABASE_URL || 'postgresql://postgres:password@localhost:5432/alertra',

  // Email (nodemailer)
  SMTP_HOST:    process.env.SMTP_HOST || 'smtp.gmail.com',
  SMTP_PORT:    parseInt(process.env.SMTP_PORT) || 587,
  SMTP_USER:    process.env.SMTP_USER || '',
  SMTP_PASS:    process.env.SMTP_PASS || '',
  FROM_EMAIL:   process.env.FROM_EMAIL || 'alerts@alertra.io',

  // Rate limiting
  RATE_LIMIT_WINDOW_MS: 15 * 60 * 1000, // 15 minutes
  RATE_LIMIT_MAX:       100,

  // Stripe billing (optional — billing disabled if STRIPE_SECRET_KEY is unset)
  STRIPE_SECRET_KEY:     process.env.STRIPE_SECRET_KEY || '',
  STRIPE_WEBHOOK_SECRET: process.env.STRIPE_WEBHOOK_SECRET || '',
  STRIPE_PRICE_GROWTH:   process.env.STRIPE_PRICE_GROWTH || '',
  STRIPE_PRICE_PRO:      process.env.STRIPE_PRICE_PRO || '',
  APP_URL:               process.env.APP_URL || 'http://localhost:4000',

  isDev:  () => process.env.NODE_ENV !== 'production',
  isProd: () => process.env.NODE_ENV === 'production',
};
