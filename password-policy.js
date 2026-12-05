'use strict';

const MAX_PASSWORD_LENGTH = 256;

/**
 * Returns a validation message for a password, or null when it is allowed.
 * Numeric-only ascending/descending sequences are rejected (e.g. 12345, 54321).
 * Digits inside an otherwise normal password are allowed (e.g. Road123!).
 */
function passwordValidationError(password) {
  if (typeof password !== 'string' || password.trim().length === 0) {
    return 'Password cannot be empty.';
  }

  if (password.length > MAX_PASSWORD_LENGTH) {
    return `Password cannot exceed ${MAX_PASSWORD_LENGTH} characters.`;
  }

  if (/^\d{2,}$/.test(password)) {
    const digits = [...password].map(Number);
    const step = (digits[1] - digits[0] + 10) % 10;
    const isConsecutive = (step === 1 || step === 9)
      && digits.every((digit, index) => index === 0 || (digit - digits[index - 1] + 10) % 10 === step);

    if (isConsecutive) {
      return 'Password cannot consist only of consecutive numbers (for example, 12345 or 54321).';
    }
  }

  return null;
}

module.exports = { MAX_PASSWORD_LENGTH, passwordValidationError };
