import { describe, expect, it } from 'vitest';
import { bpsWords, cleanPayee, cleanVpa, commissionFor, formatPaise, isPayCode, isVpa, payCode, upiAmount, upiUri, utrTail } from '@/lib/domain/upi';

describe('isVpa and cleanVpa', () => {
  it('takes name@handle and refuses the rest', () => {
    expect(isVpa('owner@okaxis')).toBe(true);
    expect(isVpa('bus.radio-1@ybl')).toBe(true);
    expect(isVpa('owner@')).toBe(false);
    expect(isVpa('@ybl')).toBe(false);
    expect(isVpa('a b@upi')).toBe(false);
    expect(isVpa('owner@ok axis')).toBe(false);
  });

  it('stores it trimmed and lower-cased', () => {
    expect(cleanVpa('  Owner@OkAxis ')).toEqual({ ok: true, vpa: 'owner@okaxis' });
    expect(cleanVpa('nope').ok).toBe(false);
    expect(cleanVpa('').ok).toBe(false);
  });

  it('checks the payee name', () => {
    expect(cleanPayee('  Bus   Radio Travels ')).toEqual({ ok: true, payee: 'Bus Radio Travels' });
    expect(cleanPayee('B').ok).toBe(false);
    expect(cleanPayee('Bus <Radio>').ok).toBe(false);
  });
});

describe('upiUri', () => {
  it('fills payee, name, amount in rupees with two decimals, INR and the booking code', () => {
    const uri = upiUri({ vpa: 'owner@okaxis', payee: 'Bus Radio Travels', amountPaise: 125_000, note: 'BR-7K4Q2M' });
    expect(uri).toBe('upi://pay?pa=owner%40okaxis&pn=Bus%20Radio%20Travels&am=1250.00&cu=INR&tn=BR-7K4Q2M');
  });

  it('keeps paise', () => {
    expect(upiAmount(6250)).toBe('62.50');
    expect(upiAmount(5)).toBe('0.05');
    expect(upiAmount(100)).toBe('1.00');
  });
});

describe('payCode', () => {
  it('is 8 characters from the booking-code alphabet', () => {
    for (let i = 0; i < 50; i++) {
      const c = payCode();
      expect(c).toMatch(/^[23456789ABCDEFGHJKLMNPQRSTUVWXYZ]{8}$/);
      expect(isPayCode(c)).toBe(true);
    }
    expect(payCode(() => 0)).toBe('22222222');
    expect(isPayCode('ABCD1234')).toBe(false);
    expect(isPayCode('abcdefgh')).toBe(false);
  });
});

describe('commission sums', () => {
  it('5 % of ₹1,250 is ₹62.50', () => {
    expect(commissionFor(125_000, 500)).toBe(6250);
  });

  it('rounds down to the paisa', () => {
    expect(commissionFor(99_999, 333)).toBe(3329);
    expect(commissionFor(125_000, 0)).toBe(0);
    expect(commissionFor(0, 500)).toBe(0);
  });

  it('says rates and amounts as people read them', () => {
    expect(bpsWords(500)).toBe('5%');
    expect(bpsWords(333)).toBe('3.33%');
    expect(bpsWords(250)).toBe('2.5%');
    expect(formatPaise(6250)).toBe('₹62.50');
    expect(formatPaise(125_000)).toBe('₹1,250');
    expect(formatPaise(-6250)).toBe('−₹62.50');
  });

  it('keeps only the last 4 digits of a UTR for logs', () => {
    expect(utrTail('412345678901')).toBe('8901');
    expect(utrTail(null)).toBeNull();
  });
});
