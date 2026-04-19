import { describe, it, expect } from 'vitest';
import {
  generateMnemonic,
  validateMnemonic,
  splitMnemonic,
  joinMnemonic,
  getRandomVerificationWords,
  bufferToHex,
  hexToBuffer,
} from '@/lib/crypto/mnemonic';

describe('Mnemonic Utilities', () => {
  describe('generateMnemonic', () => {
    it('should generate a 12-word mnemonic by default', () => {
      const mnemonic = generateMnemonic();
      const words = mnemonic.split(' ');
      expect(words.length).toBe(12);
    });

    it('should generate a 24-word mnemonic when specified', () => {
      const mnemonic = generateMnemonic(24);
      const words = mnemonic.split(' ');
      expect(words.length).toBe(24);
    });

    it('should generate different mnemonics', () => {
      const mnemonic1 = generateMnemonic();
      const mnemonic2 = generateMnemonic();
      expect(mnemonic1).not.toBe(mnemonic2);
    });
  });

  describe('validateMnemonic', () => {
    it('should validate a correct mnemonic', () => {
      const mnemonic = generateMnemonic();
      expect(validateMnemonic(mnemonic)).toBe(true);
    });

    it('should reject an invalid mnemonic', () => {
      expect(validateMnemonic('invalid mnemonic phrase')).toBe(false);
    });

    it('should reject an empty string', () => {
      expect(validateMnemonic('')).toBe(false);
    });
  });

  describe('splitMnemonic and joinMnemonic', () => {
    it('should split and join correctly', () => {
      const mnemonic = 'abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon about';
      const words = splitMnemonic(mnemonic);
      expect(words.length).toBe(12);
      expect(joinMnemonic(words)).toBe(mnemonic);
    });
  });

  describe('getRandomVerificationWords', () => {
    it('should return the requested number of words', () => {
      const mnemonic = generateMnemonic();
      const verificationWords = getRandomVerificationWords(mnemonic, 3);
      expect(verificationWords.length).toBe(3);
    });

    it('should return valid word indices', () => {
      const mnemonic = generateMnemonic();
      const verificationWords = getRandomVerificationWords(mnemonic, 3);
      const words = splitMnemonic(mnemonic);

      verificationWords.forEach(({ wordIndex, word }) => {
        expect(wordIndex).toBeGreaterThanOrEqual(0);
        expect(wordIndex).toBeLessThan(words.length);
        expect(word).toBe(words[wordIndex]);
      });
    });
  });

  describe('bufferToHex and hexToBuffer', () => {
    it('should convert buffer to hex and back', () => {
      const buffer = new Uint8Array([0, 15, 16, 255]);
      const hex = bufferToHex(buffer);
      expect(hex).toBe('000f10ff');

      const converted = hexToBuffer(hex);
      expect(converted).toEqual(buffer);
    });
  });
});
