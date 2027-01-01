import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
const mocks = vi.hoisted(() => ({ open: vi.fn(), native: true, assign: vi.fn() }));
vi.mock('@capacitor/browser', () => ({ Browser: { open: mocks.open } }));
vi.mock('./platform', () => ({ isNativeApp: () => mocks.native }));
import { openCheckoutUrl, openBillingUrl, consumePaymentReturn, isCheckoutReturn, paymentReturnPath } from './checkout';
describe('checkout browser handoff', () => {
  beforeEach(() => { vi.clearAllMocks(); mocks.native = true; mocks.open.mockResolvedValue(undefined); consumePaymentReturn(); vi.stubGlobal('window', { location: { assign: mocks.assign } }); });
  afterEach(() => vi.unstubAllGlobals());
  it('keeps the native app alive and waits for a return without asserting payment', async () => {
    expect(await openCheckoutUrl('https://checkout.stripe.com/c/pay/test')).toEqual({});
    expect(mocks.open).toHaveBeenCalledWith({ url: 'https://checkout.stripe.com/c/pay/test' });
    expect(mocks.assign).not.toHaveBeenCalled();
    expect(consumePaymentReturn()).toBe('/checkout/status'); expect(consumePaymentReturn()).toBeNull();
  });
  it('preserves the active return until dismissal, then allows billing', async () => {
    await openCheckoutUrl('https://checkout.stripe.com/test');
    expect((await openBillingUrl('https://billing.stripe.com/test')).error).toBeDefined();
    expect(mocks.open).toHaveBeenCalledOnce();
    expect(consumePaymentReturn()).toBe('/checkout/status');
    expect(await openBillingUrl('https://billing.stripe.com/test')).toEqual({});
    expect(consumePaymentReturn()).toBe('/account');
  });
  it('ignores a mismatched billing signal while checkout is pending', async () => {
    await openCheckoutUrl('https://checkout.stripe.com/test');
    expect(consumePaymentReturn('/account')).toBeNull();
    expect(consumePaymentReturn()).toBe('/checkout/status');
  });
  it('does not let a late failure clear the next checkout', async () => {
    let fail!: () => void;
    mocks.open.mockReturnValueOnce(new Promise((_, reject) => { fail = () => reject(new Error('late')); }));
    const first = openCheckoutUrl('https://checkout.stripe.com/first');
    expect(consumePaymentReturn()).toBe('/checkout/status');
    await openCheckoutUrl('https://checkout.stripe.com/second');
    fail();
    expect((await first).error).toBeDefined();
    expect(consumePaymentReturn()).toBe('/checkout/status');
  });
  it('recovers when the browser cannot open', async () => {
    mocks.open.mockRejectedValue(new Error('unavailable'));
    expect((await openCheckoutUrl('https://checkout.stripe.com/test')).error).toMatch(/try again/);
    expect(consumePaymentReturn()).toBeNull();
  });
  it.each(['javascript:alert(1)', 'http://checkout.stripe.com/test', 'https://checkout.stripe.com.evil.test', 'https://user@checkout.stripe.com/test', 'https://checkout.stripe.com:8443/test'])('rejects an unsafe destination %s', async (url) => {
    expect((await openCheckoutUrl(url)).error).toBeDefined(); expect(mocks.open).not.toHaveBeenCalled(); expect(mocks.assign).not.toHaveBeenCalled();
  });
  it('opens billing in the browser and returns to account rather than claiming a purchase', async () => {
    expect(await openBillingUrl('https://billing.stripe.com/session/test')).toEqual({});
    expect(mocks.open).toHaveBeenCalledWith({ url: 'https://billing.stripe.com/session/test' });
    expect(consumePaymentReturn()).toBe('/account');
    expect(paymentReturnPath('tandava-member://billing-return', 'member')).toBe('/account');
    expect(paymentReturnPath('tandava-member://billing-return?cancelled=true', 'member')).toBeNull();
  });
  it('retains web checkout navigation', async () => {
    mocks.native = false; await openCheckoutUrl('https://checkout.stripe.com/test');
    expect(mocks.assign).toHaveBeenCalledWith('https://checkout.stripe.com/test'); expect(mocks.open).not.toHaveBeenCalled();
  });
  it('accepts only the current apps exact non-sensitive return signal', () => {
    expect(isCheckoutReturn('tandava-member://checkout-return', 'member')).toBe(true);
    for (const url of ['tandava-studio://checkout-return', 'tandava-member://checkout-return?paid=true', 'tandava-member://checkout-return/../manage', 'https://evil.test']) expect(isCheckoutReturn(url, 'member')).toBe(false);
  });
});
