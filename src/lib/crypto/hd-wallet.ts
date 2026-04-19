import * as bip32 from '@scure/bip32';
// mnemonicToSeed is available from './mnemonic' when needed

/**
 * Create HD wallet from seed
 */
export function createHDWallet(seed: Uint8Array): bip32.HDKey {
  return bip32.HDKey.fromMasterSeed(seed);
}

/**
 * Derive a node from the HD wallet at the given path
 */
export function derivePath(hdKey: bip32.HDKey, path: string): bip32.HDKey {
  return hdKey.derive(path);
}

/**
 * Get public key from derived node
 */
export function getPublicKey(derivedKey: bip32.HDKey): Uint8Array {
  if (!derivedKey.publicKey) {
    throw new Error('No public key available');
  }
  return derivedKey.publicKey;
}

/**
 * Get private key from derived node
 */
export function getPrivateKey(derivedKey: bip32.HDKey): Uint8Array {
  if (!derivedKey.privateKey) {
    throw new Error('No private key available');
  }
  return derivedKey.privateKey;
}

/**
 * Get private key as hex string
 */
export function getPrivateKeyHex(derivedKey: bip32.HDKey): string {
  const privateKey = getPrivateKey(derivedKey);
  return Array.from(privateKey)
    .map(b => b.toString(16).padStart(2, '0'))
    .join('');
}

/**
 * Check if a derivation path is valid
 */
export function isValidPath(path: string): boolean {
  // BIP-32 path regex: m/purpose'/coin_type'/account'/change/address_index
  // Each component can be hardened (with ') or not
  const pathRegex = /^m(\/\d+'?)*$/;
  return pathRegex.test(path);
}

/**
 * Parse a derivation path into components
 */
export function parsePath(path: string): { isHardened: boolean; index: number }[] {
  if (!path.startsWith('m/')) {
    throw new Error('Invalid path: must start with m/');
  }

  const components = path.slice(2).split('/');
  return components.map(component => {
    const isHardened = component.endsWith("'");
    const index = parseInt(isHardened ? component.slice(0, -1) : component, 10);
    if (isNaN(index)) {
      throw new Error(`Invalid path component: ${component}`);
    }
    return { isHardened, index };
  });
}
