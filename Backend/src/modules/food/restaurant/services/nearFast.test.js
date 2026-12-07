import test from 'node:test';
import assert from 'node:assert/strict';
import { etaMinutes, prepMinutes, riderIsNear } from './nearFast.helper.js';

const kitchen = { latitude: 23.18, longitude: 79.93, estimatedDeliveryTime: '25-30 mins' };

test('prep time reads numbers and text, with a default', () => {
    assert.equal(prepMinutes(kitchen), 25);
    assert.equal(prepMinutes({ estimatedDeliveryTimeMinutes: 15 }), 15);
    assert.equal(prepMinutes({}), 20);
});

test('a rider only counts when close and with a fresh position', () => {
    const near = { lastLat: 23.181, lastLng: 79.931, lastLocationAt: new Date() };
    assert.equal(riderIsNear(kitchen, [near]), true);
    assert.equal(riderIsNear(kitchen, [{ ...near, lastLocationAt: new Date(0) }]), false);
    assert.equal(riderIsNear(kitchen, [{ ...near, lastLat: 24 }]), false);
});

test('eta grows with distance and with no rider around', () => {
    assert.equal(etaMinutes(kitchen, 2, true), 38);
    assert.equal(etaMinutes(kitchen, 2, false), 53);
});
