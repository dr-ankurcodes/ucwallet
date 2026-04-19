import { describe, it, expect } from 'vitest';
import { calculatePasswordStrength, getPasswordStrengthLabel } from '@/lib/encryption/vault';

describe('Encryption Utilities', () => {
  describe('calculatePasswordStrength', () => {
    it('should return 0 for very weak passwords', () => {
      expect(calculatePasswordStrength('')).toBe(0);
      expect(calculatePasswordStrength('a')).toBe(0);
    });

    it('should return 1 for weak passwords', () => {
      expect(calculatePasswordStrength('password')).toBe(1);
    });

    it('should return higher scores for stronger passwords', () => {
      expect(calculatePasswordStrength('Password1')).toBeGreaterThanOrEqual(3);
      expect(calculatePasswordStrength('Password1!')).toBeGreaterThanOrEqual(4);
    });

    it('should reward length', () => {
      const shortPassword = 'Pass1!';
      const longPassword = 'VeryLongPassword1!';
      expect(calculatePasswordStrength(longPassword)).toBeGreaterThan(calculatePasswordStrength(shortPassword));
    });

    it('should reward mixed case', () => {
      const noCase = 'password1';
      const mixedCase = 'PassWord1';
      expect(calculatePasswordStrength(mixedCase)).toBeGreaterThan(calculatePasswordStrength(noCase));
    });

    it('should reward numbers', () => {
      const noNumbers = 'Password';
      const withNumbers = 'Password1';
      expect(calculatePasswordStrength(withNumbers)).toBeGreaterThan(calculatePasswordStrength(noNumbers));
    });

    it('should reward special characters', () => {
      const noSpecial = 'Password1';
      const withSpecial = 'Password1!';
      expect(calculatePasswordStrength(withSpecial)).toBeGreaterThan(calculatePasswordStrength(noSpecial));
    });
  });

  describe('getPasswordStrengthLabel', () => {
    it('should return correct labels', () => {
      expect(getPasswordStrengthLabel(0)).toBe('Very Weak');
      expect(getPasswordStrengthLabel(1)).toBe('Weak');
      expect(getPasswordStrengthLabel(2)).toBe('Fair');
      expect(getPasswordStrengthLabel(3)).toBe('Strong');
      expect(getPasswordStrengthLabel(4)).toBe('Very Strong');
    });

    it('should handle invalid scores', () => {
      expect(getPasswordStrengthLabel(-1)).toBe('Very Weak');
      expect(getPasswordStrengthLabel(10)).toBe('Very Strong');
    });
  });
});
