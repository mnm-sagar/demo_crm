/**
 * Environment configuration + validation (CLAUDE.md §16).
 *
 * Fails fast (process.exit(1)) with a clear, non-stack-trace message if a
 * variable required to *boot the process at all* is missing: MONGO_URI and
 * JWT_SECRET. Everything else listed in CLAUDE.md §16 either has a safe
 * default (PORT, JWT_EXPIRES_IN, CLIENT_URL, NODE_ENV) or is validated but
 * only warned-about when absent (RAZORPAY_KEY_ID / RAZORPAY_KEY_SECRET) —
 * backend-core does not wire any Razorpay-dependent route yet, so refusing
 * to boot without those two would block every other agent's early work.
 * `billing-razorpay` should re-check them strictly before enabling its
 * routes. This split is a deliberate scope decision, not an oversight.
 */
const path = require('path');
const dotenv = require('dotenv');
const { z } = require('zod');

dotenv.config({ path: path.resolve(__dirname, '../../.env') });

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().positive().default(5050),
  MONGO_URI: z
    .string({ required_error: 'MONGO_URI is required' })
    .min(1, 'MONGO_URI is required (see server/.env.example)'),
  JWT_SECRET: z
    .string({ required_error: 'JWT_SECRET is required' })
    .min(10, 'JWT_SECRET must be at least 10 characters (see server/.env.example)'),
  JWT_EXPIRES_IN: z.string().default('15m'),
  RAZORPAY_KEY_ID: z.string().optional(),
  RAZORPAY_KEY_SECRET: z.string().optional(),
  CLIENT_URL: z.string().default('http://localhost:5173'),
});

const parsed = envSchema.safeParse(process.env);

if (!parsed.success) {
  console.error('[config] Invalid or missing environment variables:');
  for (const issue of parsed.error.issues) {
    console.error(`  - ${issue.path.join('.')}: ${issue.message}`);
  }
  console.error('[config] Copy server/.env.example to server/.env and fill in the required values.');
  process.exit(1);
}

const env = parsed.data;

if (!env.RAZORPAY_KEY_ID || !env.RAZORPAY_KEY_SECRET) {
  console.warn(
    '[config] RAZORPAY_KEY_ID/RAZORPAY_KEY_SECRET not set — fine for backend-core, ' +
      'but billing routes will fail once implemented. Set them before running billing-razorpay work.'
  );
}

module.exports = env;
