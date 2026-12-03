import { randomBytes } from 'node:crypto';
import { setTimeout as sleep } from 'node:timers/promises';
import { env } from '../config/env.js';

/**
 * Mock payment gateway. Swap this module for Razorpay/Stripe in production;
 * the booking flow only depends on charge() and refund().
 */
const id = (prefix) => `${prefix}_${randomBytes(10).toString('hex')}`;

/** @param {{amount:number, reference:string, simulate?:'success'|'fail'}} input */
export async function charge({ amount, reference, simulate = 'success' }) {
  await sleep(env.PAYMENT_DELAY_MS);
  if (simulate === 'fail') {
    return { success: false, message: 'Payment declined by bank (simulated)' };
  }
  return { success: true, id: id('pay'), amount, reference };
}

export async function refund(paymentId) {
  await sleep(Math.round(env.PAYMENT_DELAY_MS / 2));
  return { id: id('rfnd'), paymentId };
}
