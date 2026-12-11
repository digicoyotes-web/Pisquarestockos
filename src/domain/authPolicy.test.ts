import assert from 'node:assert/strict';
import test from 'node:test';
import {
  USER_PASSWORD_MAX_AGE_MS,
  computePasswordExpiresAt,
  evaluatePasswordStatus,
  generateSecurePassword,
  suggestUsernameFromName,
  validatePasswordRotation,
  validatePasswordStrength,
  validateUsername,
} from './authPolicy.ts';

test('owner credentials are permanent and never expire even after a year', () => {
  const createdAt = '2025-01-01T00:00:00.000Z';
  const nowMs = Date.parse('2026-12-10T12:00:00.000Z');

  assert.equal(computePasswordExpiresAt('OWNER', createdAt), null);

  const status = evaluatePasswordStatus(
    {
      accountType: 'OWNER',
      passwordUpdatedAt: createdAt,
      forcePasswordChange: false,
    },
    nowMs,
  );

  assert.equal(status.permanent, true);
  assert.equal(status.expired, false);
  assert.equal(status.mustChange, false);
  assert.equal(status.expiresAt, null);
});

test('user password remains valid within 24 hours and expires strictly after 1 day', () => {
  const updatedAt = '2026-12-10T08:00:00.000Z';
  const updatedMs = Date.parse(updatedAt);

  // 23 hours later -> still valid
  const beforeExpiry = evaluatePasswordStatus(
    {
      accountType: 'USER',
      passwordUpdatedAt: updatedAt,
      forcePasswordChange: false,
    },
    updatedMs + 23 * 60 * 60 * 1000,
  );
  assert.equal(beforeExpiry.permanent, false);
  assert.equal(beforeExpiry.expired, false);
  assert.equal(beforeExpiry.mustChange, false);
  assert.equal(beforeExpiry.remainingMs, 60 * 60 * 1000);
  assert.match(beforeExpiry.label, /Expires in 1h/);

  // Exactly 24 hours later -> expired and must change
  const atExpiry = evaluatePasswordStatus(
    {
      accountType: 'USER',
      passwordUpdatedAt: updatedAt,
      forcePasswordChange: false,
    },
    updatedMs + USER_PASSWORD_MAX_AGE_MS,
  );
  assert.equal(atExpiry.expired, true);
  assert.equal(atExpiry.mustChange, true);
  assert.equal(atExpiry.remainingMs, 0);
});

test('user with forcePasswordChange must rotate password even within 24 hours', () => {
  const updatedAt = '2026-12-10T08:00:00.000Z';
  const status = evaluatePasswordStatus(
    {
      accountType: 'USER',
      passwordUpdatedAt: updatedAt,
      forcePasswordChange: true,
    },
    Date.parse(updatedAt) + 5 * 60 * 1000,
  );
  assert.equal(status.expired, false);
  assert.equal(status.mustChange, true);
});

test('username and password rotation validators enforce format, strength, and non-reuse', () => {
  assert.equal(validateUsername('owner.admin'), null);
  assert.ok(validateUsername('ab'));
  assert.ok(validateUsername('bad user!'));

  assert.equal(validatePasswordStrength('Stock2026'), null);
  assert.ok(validatePasswordStrength('short1'));
  assert.ok(validatePasswordStrength('onlyletters'));

  assert.ok(validatePasswordRotation('OldPass123', 'OldPass123', 'OldPass123'));
  assert.ok(validatePasswordRotation('OldPass123', 'NewPass123', 'Mismatch123'));
  assert.equal(validatePasswordRotation('OldPass123', 'NewPass456', 'NewPass456'), null);
});

test('generateSecurePassword creates strong, unambiguous, unique 24-hour passwords', () => {
  const seen = new Set<string>();
  for (let i = 0; i < 20; i += 1) {
    const pw = generateSecurePassword();
    assert.match(pw, /^[A-HJ-NP-Za-hj-km-np-z2-9]{4}-[A-HJ-NP-Za-hj-km-np-z2-9]{4}-[A-HJ-NP-Za-hj-km-np-z2-9]{4}$/);
    assert.equal(validatePasswordStrength(pw), null);
    assert.equal(/[0O1Il]/.test(pw), false);
    assert.equal(seen.has(pw), false);
    seen.add(pw);
  }
});

test('suggestUsernameFromName derives clean valid usernames from full names', () => {
  const suggested = suggestUsernameFromName('Meera Deshmukh-Patil');
  assert.equal(suggested, 'meera.deshmukhpatil');
  assert.equal(validateUsername(suggested), null);
  assert.equal(suggestUsernameFromName('  Rajesh   Kulkarni  '), 'rajesh.kulkarni');
});
