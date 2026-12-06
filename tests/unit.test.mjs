import test from 'node:test';
import assert from 'node:assert/strict';
import { normalizePhone, validSocialUrl, guessPlatform, haversine } from '../public/js/core/validate.js';

test('normalizePhone accepts Moroccan formats', () => {
  for (const p of ['0612345678', '+212612345678', '00212 6 12 34 56 78', '212612345678', '06-12-34-56-78']) assert.equal(normalizePhone(p), '+212612345678', p);
  assert.equal(normalizePhone('0712345678'), '+212712345678');
});
test('normalizePhone rejects junk', () => {
  for (const p of ['', null, '12345', '0412345678', '+33612345678', 'abcdefghij']) assert.equal(normalizePhone(p), null, String(p));
});
test('social URLs: https only and host must match platform', () => {
  assert.ok(validSocialUrl('facebook', 'https://www.facebook.com/page'));
  assert.ok(validSocialUrl('instagram', 'https://instagram.com/x'));
  assert.ok(validSocialUrl('youtube', 'https://youtu.be/abc'));
  assert.ok(validSocialUrl('website', 'https://example.ma/a?b=1'));
  assert.ok(!validSocialUrl('facebook', 'http://facebook.com/x'));
  assert.ok(!validSocialUrl('facebook', 'https://facebook.com.evil.io/x'));
  assert.ok(!validSocialUrl('instagram', 'https://facebook.com/x'));
  assert.ok(!validSocialUrl('website', 'javascript:alert(1)'));
  assert.ok(!validSocialUrl('website', 'https://exa mple.com'));
  assert.ok(!validSocialUrl('website', 'https://x.com/"onmouseover="x'));
});
test('guessPlatform', () => {
  assert.equal(guessPlatform('https://m.facebook.com/a'), 'facebook');
  assert.equal(guessPlatform('https://www.tiktok.com/@a'), 'tiktok');
  assert.equal(guessPlatform('https://shop.ma'), 'website');
});
test('haversine: Meknes medina ↔ Hamria ≈ 2 km, symmetric, zero', () => {
  const d = haversine(33.8950, -5.5560, 33.8780, -5.5330);
  assert.ok(d > 2500 && d < 3000, String(d));
  assert.equal(Math.round(haversine(1, 2, 3, 4)), Math.round(haversine(3, 4, 1, 2)));
  assert.equal(haversine(33, -5, 33, -5), 0);
});
