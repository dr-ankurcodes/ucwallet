import {
  PBKDF2_ITERATIONS,
  SALT_LENGTH,
  IV_LENGTH,
} from '@/constants';
import { bufferToHex, hexToBuffer } from '@/lib/crypto/mnemonic';
import type { EncryptedVault } from '@/types';

// Fixed salt for session key derivation (not used for vault encryption)
// This allows us to derive the same session key from the same password
const SESSION_KEY_SALT = new Uint8Array([
  0x55, 0x43, 0x57, 0x61, 0x6c, 0x6c, 0x65, 0x74,
  0x53, 0x65, 0x73, 0x73, 0x69, 0x6f, 0x6e, 0x4b
]); // "UCWalletSessionK"

/**
 * Derive AES key from password using PBKDF2
 */
async function deriveKey(
  password: string,
  salt: Uint8Array
): Promise<CryptoKey> {
  // Import password as key material
  const passwordKey = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(password),
    'PBKDF2',
    false,
    ['deriveBits', 'deriveKey']
  );

  // Derive key using PBKDF2
  return crypto.subtle.deriveKey(
    {
      name: 'PBKDF2',
      salt: salt as unknown as BufferSource,
      iterations: PBKDF2_ITERATIONS,
      hash: 'SHA-256',
    },
    passwordKey,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt']
  );
}

/**
 * Encrypt data with password
 */
export async function encrypt(
  data: string,
  password: string
): Promise<EncryptedVault> {
  // Generate random salt and IV
  const salt = crypto.getRandomValues(new Uint8Array(SALT_LENGTH));
  const iv = crypto.getRandomValues(new Uint8Array(IV_LENGTH));

  // Derive key from password
  const key = await deriveKey(password, salt);

  // Encrypt data
  const encodedData = new TextEncoder().encode(data);
  const ciphertext = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv: iv as unknown as BufferSource },
    key,
    encodedData as unknown as BufferSource
  );

  // Extract auth tag (last 16 bytes in AES-GCM)
  const ciphertextBuffer = new Uint8Array(ciphertext);
  const actualCiphertext = ciphertextBuffer.slice(0, -16);
  const authTag = ciphertextBuffer.slice(-16);

  return {
    version: 1,
    salt: bufferToHex(salt),
    iv: bufferToHex(iv),
    ciphertext: bufferToHex(actualCiphertext),
    authTag: bufferToHex(authTag),
  };
}

/**
 * Decrypt data with password
 */
export async function decrypt(
  encryptedVault: EncryptedVault,
  password: string
): Promise<string> {
  const salt = hexToBuffer(encryptedVault.salt);
  const iv = hexToBuffer(encryptedVault.iv);
  const ciphertext = hexToBuffer(encryptedVault.ciphertext);
  const authTag = hexToBuffer(encryptedVault.authTag);

  // Derive key from password
  const key = await deriveKey(password, salt);

  // Combine ciphertext and auth tag for decryption
  const combinedCiphertext = new Uint8Array(ciphertext.length + authTag.length);
  combinedCiphertext.set(ciphertext);
  combinedCiphertext.set(authTag, ciphertext.length);

  // Decrypt data
  const decrypted = await crypto.subtle.decrypt(
    { name: 'AES-GCM', iv: iv as unknown as BufferSource },
    key,
    combinedCiphertext as unknown as BufferSource
  );

  return new TextDecoder().decode(decrypted);
}

/**
 * Check if a string is a valid encrypted vault
 */
export function isEncryptedVault(data: unknown): data is EncryptedVault {
  if (typeof data !== 'object' || data === null) return false;

  const vault = data as Record<string, unknown>;
  return (
    vault.version === 1 &&
    typeof vault.salt === 'string' &&
    typeof vault.iv === 'string' &&
    typeof vault.ciphertext === 'string' &&
    typeof vault.authTag === 'string'
  );
}

/**
 * Calculate password strength score (0-4)
 */
export function calculatePasswordStrength(password: string): number {
  let score = 0;

  if (password.length >= 8) score++;
  if (password.length >= 12) score++;
  if (/[A-Z]/.test(password) && /[a-z]/.test(password)) score++;
  if (/\d/.test(password)) score++;
  if (/[^A-Za-z0-9]/.test(password)) score++;

  return Math.min(score, 4);
}

/**
 * Get password strength label
 */
export function getPasswordStrengthLabel(strength: number): string {
  const labels = ['Very Weak', 'Weak', 'Fair', 'Strong', 'Very Strong'];
  const index = Math.max(0, Math.min(strength, labels.length - 1));
  return labels[index];
}

/**
 * Derive a session key from password using PBKDF2
 * This key is used for session persistence instead of storing plaintext password
 * The session key cannot be used to decrypt the vault - it's only for session validation
 */
export async function deriveSessionKey(password: string): Promise<string> {
  const passwordKey = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(password),
    'PBKDF2',
    false,
    ['deriveBits']
  );

  const keyBits = await crypto.subtle.deriveBits(
    {
      name: 'PBKDF2',
      salt: SESSION_KEY_SALT,
      iterations: PBKDF2_ITERATIONS,
      hash: 'SHA-256',
    },
    passwordKey,
    256
  );

  return bufferToHex(new Uint8Array(keyBits));
}

/**
 * Verify a password against a stored session key
 */
export async function verifySessionKey(password: string, storedKey: string): Promise<boolean> {
  try {
    const derivedKey = await deriveSessionKey(password);
    // Constant-time comparison to prevent timing attacks
    if (derivedKey.length !== storedKey.length) {
      return false;
    }
    let result = 0;
    for (let i = 0; i < derivedKey.length; i++) {
      result |= derivedKey.charCodeAt(i) ^ storedKey.charCodeAt(i);
    }
    return result === 0;
  } catch {
    return false;
  }
}

/**
 * Encrypt password using session key with AES-GCM
 * Uses the session key (hex-encoded) as raw key material for AES-GCM encryption.
 * Returns IV + ciphertext as a single hex string (first 24 hex chars = 12-byte IV).
 */
export async function encryptPasswordWithSessionKey(password: string, sessionKey: string): Promise<string> {
  const keyBytes = hexToBuffer(sessionKey);
  const iv = crypto.getRandomValues(new Uint8Array(12));

  const cryptoKey = await crypto.subtle.importKey(
    'raw',
    keyBytes as unknown as BufferSource,
    { name: 'AES-GCM' },
    false,
    ['encrypt']
  );

  const ciphertext = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv: iv as unknown as BufferSource },
    cryptoKey,
    new TextEncoder().encode(password) as unknown as BufferSource
  );

  // Concatenate IV + ciphertext as hex
  const combined = new Uint8Array(iv.length + ciphertext.byteLength);
  combined.set(iv);
  combined.set(new Uint8Array(ciphertext), iv.length);
  return bufferToHex(combined);
}

/**
 * Decrypt password using session key with AES-GCM
 * Expects the format produced by encryptPasswordWithSessionKey (IV + ciphertext in hex).
 */
export async function decryptPasswordWithSessionKey(encryptedPassword: string, sessionKey: string): Promise<string> {
  const keyBytes = hexToBuffer(sessionKey);
  const combined = hexToBuffer(encryptedPassword);

  const iv = combined.slice(0, 12);
  const ciphertext = combined.slice(12);

  const cryptoKey = await crypto.subtle.importKey(
    'raw',
    keyBytes as unknown as BufferSource,
    { name: 'AES-GCM' },
    false,
    ['decrypt']
  );

  const decrypted = await crypto.subtle.decrypt(
    { name: 'AES-GCM', iv: iv as unknown as BufferSource },
    cryptoKey,
    ciphertext as unknown as BufferSource
  );

  return new TextDecoder().decode(decrypted);
}
