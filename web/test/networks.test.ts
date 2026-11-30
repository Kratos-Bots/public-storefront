import { describe, expect, it } from 'vitest';
import { carrierLabel, pickNetwork } from '@/features/checkout/networks.ts';

describe('pickNetwork', () => {
  it('keeps the current network while it is offered', () => {
    expect(pickNetwork(['mondial_relay', 'colissimo_direct'], 'colissimo_direct')).toBe('colissimo_direct');
  });
  it('falls back to the first network when the current one is not offered', () => {
    expect(pickNetwork(['mondial_relay'], 'colissimo_direct')).toBe('mondial_relay');
    expect(pickNetwork(['mondial_relay', 'inpost_gb'], null)).toBe('mondial_relay');
  });
  it('is null when nothing is offered', () => {
    expect(pickNetwork([], 'x')).toBeNull();
    expect(pickNetwork([], null)).toBeNull();
  });
});

describe('carrierLabel', () => {
  it('names the networks the way a shopper knows them', () => {
    expect(carrierLabel('colissimo_direct')).toBe('Colissimo');
    expect(carrierLabel('colissimo')).toBe('Colissimo (SendCloud)');
    expect(carrierLabel('mondial_relay')).toBe('Mondial Relay');
    expect(carrierLabel('inpost_gb')).toBe('InPost');
    expect(carrierLabel('inpost')).toBe('InPost');
    expect(carrierLabel('dhl_parcel')).toBe('Dhl Parcel');
    expect(carrierLabel('dpd')).toBe('DPD');
    expect(carrierLabel('evri')).toBe('Evri');
  });
  it('leaves an already-cased name alone', () => {
    expect(carrierLabel('Evri')).toBe('Evri');
  });
});
