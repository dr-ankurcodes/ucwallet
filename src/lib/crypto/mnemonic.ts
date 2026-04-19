import * as bip39 from '@scure/bip39';
import { wordlist } from '@scure/bip39/wordlists/english';

/**
 * Generate a new BIP-39 mnemonic
 */
export function generateMnemonic(wordCount: 12 | 24 = 12): string {
  const strength = wordCount === 24 ? 256 : 128;
  return bip39.generateMnemonic(wordlist, strength);
}

/**
 * Validate a BIP-39 mnemonic
 */
export function validateMnemonic(mnemonic: string): boolean {
  return bip39.validateMnemonic(mnemonic, wordlist);
}

/**
 * Convert mnemonic to seed (Uint8Array)
 */
export function mnemonicToSeed(mnemonic: string): Uint8Array {
  return bip39.mnemonicToSeedSync(mnemonic);
}

/**
 * Split mnemonic into array of words
 */
export function splitMnemonic(mnemonic: string): string[] {
  return mnemonic.trim().split(/\s+/);
}

/**
 * Join words into mnemonic string
 */
export function joinMnemonic(words: string[]): string {
  return words.join(' ');
}

/**
 * Get random words from mnemonic for verification
 * Uses crypto.getRandomValues for secure randomness
 */
export function getRandomVerificationWords(
  mnemonic: string,
  count: number = 3
): { wordIndex: number; word: string }[] {
  const words = splitMnemonic(mnemonic);
  const indices = new Set<number>();

  while (indices.size < count && indices.size < words.length) {
    const randomBytes = new Uint32Array(1);
    crypto.getRandomValues(randomBytes);
    indices.add(randomBytes[0] % words.length);
  }

  return Array.from(indices).sort((a, b) => a - b).map(index => ({
    wordIndex: index,
    word: words[index],
  }));
}

/**
 * Convert buffer to hex string
 */
export function bufferToHex(buffer: Uint8Array): string {
  return Array.from(buffer)
    .map(b => b.toString(16).padStart(2, '0'))
    .join('');
}

/**
 * Convert hex string to buffer
 */
export function hexToBuffer(hex: string): Uint8Array {
  const cleanHex = hex.startsWith('0x') ? hex.slice(2) : hex;
  const bytes = new Uint8Array(cleanHex.length / 2);
  for (let i = 0; i < bytes.length; i++) {
    bytes[i] = parseInt(cleanHex.slice(i * 2, i * 2 + 2), 16);
  }
  return bytes;
}
