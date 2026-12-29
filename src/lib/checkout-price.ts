/** Checkout promotion. Menu rows keep their stored prices. */
export const CHECKOUT_MEAL_CENTS = 1500;
export const CHECKOUT_VOLUME_CENTS = 1200;
export const CHECKOUT_VOLUME_COUNT = 5;
export const REDEEM_STEP = 100;
export const REDEEM_CENTS = 1000;
const MIN_CHARGE_CENTS = 50;

export function checkoutUnitCents(mealCount: number) {
  return mealCount >= CHECKOUT_VOLUME_COUNT ? CHECKOUT_VOLUME_CENTS : CHECKOUT_MEAL_CENTS;
}

export function maxRedeemPoints(balance: number, totalCents: number) {
  const fromBalance = Math.floor(Math.max(0, balance) / REDEEM_STEP) * REDEEM_STEP;
  const fromTotal = Math.floor(Math.max(0, totalCents - MIN_CHARGE_CENTS) / REDEEM_CENTS) * REDEEM_STEP;
  return Math.min(fromBalance, fromTotal);
}

export function redeemDiscountCents(redeemPoints: number) {
  if (!Number.isInteger(redeemPoints) || redeemPoints < 0 || redeemPoints % REDEEM_STEP !== 0) return 0;
  return (redeemPoints / REDEEM_STEP) * REDEEM_CENTS;
}
