'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { MAX_PASSWORD_LENGTH, passwordValidationError } = require('../password-policy');

const root = path.join(__dirname, '..');
const serverSource = fs.readFileSync(path.join(root, 'server.js'), 'utf8');
const appSource = fs.readFileSync(path.join(root, 'public', 'app.js'), 'utf8');

 test('rejects empty and whitespace-only passwords', () => {
  assert.match(passwordValidationError(''), /cannot be empty/i);
  assert.match(passwordValidationError('   '), /cannot be empty/i);
  assert.match(passwordValidationError(null), /cannot be empty/i);
  assert.match(passwordValidationError(undefined), /cannot be empty/i);
});

test('rejects numeric-only ascending and descending sequences', () => {
  for (const password of ['12', '123', '12345', '1234567890', '01', '0123', '98', '54321', '9876543210', '987']) {
    assert.match(passwordValidationError(password), /consecutive numbers/i, `Expected ${password} to be rejected`);
  }
});

test('accepts short non-empty passwords and non-sequential numbers', () => {
  for (const password of ['a', 'ab', '7', '11', '1212', '1010', '1234a', 'a12345', 'Road123!', 'P@55']) {
    assert.equal(passwordValidationError(password), null, `Expected ${password} to be accepted`);
  }
});

test('keeps only the technical maximum length guard', () => {
  assert.equal(passwordValidationError('x'.repeat(MAX_PASSWORD_LENGTH)), null);
  assert.match(passwordValidationError('x'.repeat(MAX_PASSWORD_LENGTH + 1)), /cannot exceed 256/i);
});

test('server setup and password-change routes use the shared policy', () => {
  assert.match(serverSource, /require\('\.\/password-policy'\)/);
  assert.match(serverSource, /const passwordError = passwordValidationError\(password\)/);
  assert.match(serverSource, /const passwordError = passwordValidationError\(newPassword\)/);
  assert.doesNotMatch(serverSource, /PASSWORD_MIN_LENGTH|at least 12 characters/);
});

test('browser setup and change-password forms have no 12-character minimum', () => {
  assert.doesNotMatch(appSource, /minlength="12"/);
  assert.doesNotMatch(appSource, /minimum 12 characters|At least 12 characters/);
  assert.match(appSource, /function passwordValidationMessage\(password\)/);
  assert.match(appSource, /Password cannot be empty/);
  assert.match(appSource, /consecutive numbers/);
  assert.match(appSource, /const passwordError = passwordValidationMessage\(fd\.get\('password'\)\)/);
  assert.match(appSource, /const passwordError = passwordValidationMessage\(np\)/);
});
