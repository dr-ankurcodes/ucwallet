import type { EncryptedVault, VaultData, WalletMetadata } from '@/types';
import { STORAGE_KEYS, WALLET_FILE_EXTENSION } from '@/constants';
import { encrypt, decrypt, isEncryptedVault } from '@/lib/encryption/vault';
import { generateId } from '@/lib/utils';

/**
 * Get all wallet metadata (list of saved wallets)
 */
export function getWalletMetadataList(): WalletMetadata[] {
  try {
    const data = localStorage.getItem(STORAGE_KEYS.WALLET_METADATA);
    if (!data) return [];
    return JSON.parse(data) as WalletMetadata[];
  } catch {
    return [];
  }
}

/**
 * Save wallet metadata list
 */
export function saveWalletMetadataList(metadata: WalletMetadata[]): void {
  localStorage.setItem(STORAGE_KEYS.WALLET_METADATA, JSON.stringify(metadata));
}

/**
 * Add a new wallet metadata
 */
export function addWalletMetadata(metadata: WalletMetadata): void {
  const list = getWalletMetadataList();
  const existing = list.find(w => w.id === metadata.id);
  if (!existing) {
    list.push(metadata);
    saveWalletMetadataList(list);
  }
}

/**
 * Update wallet metadata
 */
export function updateWalletMetadata(id: string, updates: Partial<WalletMetadata>): void {
  const list = getWalletMetadataList();
  const index = list.findIndex(w => w.id === id);
  if (index >= 0) {
    list[index] = { ...list[index], ...updates };
    saveWalletMetadataList(list);
  }
}

/**
 * Remove wallet metadata
 */
export function removeWalletMetadata(id: string): void {
  const list = getWalletMetadataList().filter(w => w.id !== id);
  saveWalletMetadataList(list);
}

/**
 * Get active wallet ID
 */
export function getActiveWalletId(): string | null {
  return localStorage.getItem(STORAGE_KEYS.ACTIVE_WALLET_ID);
}

/**
 * Set active wallet ID
 */
export function setActiveWalletId(id: string): void {
  localStorage.setItem(STORAGE_KEYS.ACTIVE_WALLET_ID, id);
}

/**
 * Clear active wallet ID
 */
export function clearActiveWalletId(): void {
  localStorage.removeItem(STORAGE_KEYS.ACTIVE_WALLET_ID);
}

/**
 * Get all vaults (encrypted wallets)
 */
export function getAllVaults(): Record<string, EncryptedVault> {
  try {
    const data = localStorage.getItem(STORAGE_KEYS.VAULTS);
    if (!data) return {};
    return JSON.parse(data) as Record<string, EncryptedVault>;
  } catch {
    return {};
  }
}

/**
 * Save all vaults
 */
export function saveAllVaults(vaults: Record<string, EncryptedVault>): void {
  localStorage.setItem(STORAGE_KEYS.VAULTS, JSON.stringify(vaults));
}

/**
 * Get a specific vault by wallet ID
 */
export function getVault(walletId: string): EncryptedVault | null {
  const vaults = getAllVaults();
  return vaults[walletId] || null;
}

/**
 * Save a vault for a specific wallet ID
 */
export function saveVault(walletId: string, encryptedVault: EncryptedVault): void {
  const vaults = getAllVaults();
  vaults[walletId] = encryptedVault;
  saveAllVaults(vaults);
}

/**
 * Delete a vault
 */
export function deleteVault(walletId: string): void {
  const vaults = getAllVaults();
  delete vaults[walletId];
  saveAllVaults(vaults);
  removeWalletMetadata(walletId);

  // Clear active wallet ID if it was this wallet
  if (getActiveWalletId() === walletId) {
    clearActiveWalletId();
  }
}

/**
 * Check if any vault exists
 */
export function vaultExists(): boolean {
  const metadata = getWalletMetadataList();
  return metadata.length > 0;
}

/**
 * Check if legacy vault exists (for migration)
 */
export function legacyVaultExists(): boolean {
  return localStorage.getItem(STORAGE_KEYS.VAULT) !== null;
}

/**
 * Get legacy vault (for migration)
 */
export function getLegacyVault(): EncryptedVault | null {
  try {
    const data = localStorage.getItem(STORAGE_KEYS.VAULT);
    if (!data) return null;
    const parsed = JSON.parse(data);
    return isEncryptedVault(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

/**
 * Migrate legacy vault to new format
 */
export function migrateLegacyVault(): string | null {
  const legacyVault = getLegacyVault();
  if (!legacyVault) return null;

  // Create wallet ID and metadata
  const walletId = generateId();
  const metadata: WalletMetadata = {
    id: walletId,
    name: legacyVault.walletName || 'Wallet 1',
    createdAt: Date.now(),
    lastAccessed: Date.now(),
  };

  // Save to new format
  saveVault(walletId, legacyVault);
  addWalletMetadata(metadata);
  setActiveWalletId(walletId);

  // Remove legacy vault
  localStorage.removeItem(STORAGE_KEYS.VAULT);

  return walletId;
}

/**
 * Encrypt and save vault for a wallet
 */
export async function encryptAndSaveVault(
  walletId: string,
  vaultData: VaultData,
  password: string,
  walletName?: string
): Promise<void> {
  const encrypted = await encrypt(JSON.stringify(vaultData), password);

  // Generate mnemonic hash for duplicate detection
  const mnemonicHash = await generateMnemonicHash(vaultData.mnemonic);

  // Add wallet name and mnemonic hash to encrypted vault for display/duplicate purposes
  const vaultsWithMeta = { ...encrypted, walletName, mnemonicHash };

  saveVault(walletId, vaultsWithMeta);

  // Update metadata
  const metadata = getWalletMetadataList();
  const existingIndex = metadata.findIndex(m => m.id === walletId);

  if (existingIndex >= 0) {
    metadata[existingIndex] = {
      ...metadata[existingIndex],
      name: walletName || metadata[existingIndex].name,
      lastAccessed: Date.now(),
    };
  } else {
    metadata.push({
      id: walletId,
      name: walletName || 'Wallet',
      createdAt: Date.now(),
      lastAccessed: Date.now(),
    });
  }

  saveWalletMetadataList(metadata);
  setActiveWalletId(walletId);
}

/**
 * Load and decrypt vault for a wallet
 */
export async function loadAndDecryptVault(
  walletId: string,
  password: string
): Promise<VaultData | null> {
  const encrypted = getVault(walletId);
  if (!encrypted) return null;

  try {
    const decrypted = await decrypt(encrypted, password);
    return JSON.parse(decrypted) as VaultData;
  } catch {
    return null;
  }
}

/**
 * Update last accessed time for a wallet
 */
export function updateWalletAccessed(walletId: string): void {
  updateWalletMetadata(walletId, { lastAccessed: Date.now() });
  setActiveWalletId(walletId);
}

/**
 * Rename a wallet
 */
export function renameWallet(walletId: string, newName: string): void {
  updateWalletMetadata(walletId, { name: newName });

  // Also update in vault storage
  const vault = getVault(walletId);
  if (vault) {
    vault.walletName = newName;
    saveVault(walletId, vault);
  }
}

/**
 * Export vault to file
 */
export function exportVault(encryptedVault: EncryptedVault, filename?: string): void {
  const data = JSON.stringify(encryptedVault, null, 2);
  const blob = new Blob([data], { type: 'application/json' });
  const url = URL.createObjectURL(blob);

  const a = document.createElement('a');
  a.href = url;
  a.download = filename || `ucwallet-backup${WALLET_FILE_EXTENSION}`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  // Delay revoking to ensure the browser has started the download
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/**
 * Import vault from file
 */
export function importVaultFromFile(file: File): Promise<EncryptedVault> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();

    reader.onload = (e) => {
      try {
        const content = e.target?.result as string;
        const parsed = JSON.parse(content);

        if (!isEncryptedVault(parsed)) {
          reject(new Error('Invalid wallet file format'));
          return;
        }

        resolve(parsed);
      } catch {
        reject(new Error('Failed to parse wallet file'));
      }
    };

    reader.onerror = () => reject(new Error('Failed to read file'));
    reader.readAsText(file);
  });
}

/**
 * Save theme preference
 */
export function saveTheme(theme: 'light' | 'dark' | 'system'): void {
  localStorage.setItem(STORAGE_KEYS.THEME, theme);
}

/**
 * Load theme preference
 */
export function loadTheme(): 'light' | 'dark' | 'system' {
  const theme = localStorage.getItem(STORAGE_KEYS.THEME);
  if (theme === 'light' || theme === 'dark' || theme === 'system') {
    return theme;
  }
  return 'system';
}

/**
 * Update last active timestamp
 */
export function updateLastActive(): void {
  localStorage.setItem(STORAGE_KEYS.LAST_ACTIVE, Date.now().toString());
}

/**
 * Get last active timestamp
 */
export function getLastActive(): number {
  const timestamp = localStorage.getItem(STORAGE_KEYS.LAST_ACTIVE);
  return timestamp ? parseInt(timestamp, 10) : Date.now();
}

/**
 * Clear all wallet data (for testing/reset)
 */
export function clearAllWalletData(): void {
  localStorage.removeItem(STORAGE_KEYS.VAULTS);
  localStorage.removeItem(STORAGE_KEYS.WALLET_METADATA);
  localStorage.removeItem(STORAGE_KEYS.ACTIVE_WALLET_ID);
  localStorage.removeItem(STORAGE_KEYS.VAULT); // Legacy
}

/**
 * Check if a wallet name already exists
 */
export function isWalletNameTaken(name: string, excludeWalletId?: string): boolean {
  const wallets = getWalletMetadataList();
  return wallets.some(w =>
    w.id !== excludeWalletId && w.name.toLowerCase() === name.toLowerCase()
  );
}

/**
 * Get a fingerprint for an encrypted vault (for duplicate detection)
 * Uses the salt + ciphertext hash as a unique identifier
 */
export function getVaultFingerprint(encryptedVault: EncryptedVault): string {
  return `${encryptedVault.salt}:${encryptedVault.ciphertext.slice(0, 32)}`;
}

/**
 * Check if a vault already exists (by fingerprint)
 */
export function isVaultDuplicate(encryptedVault: EncryptedVault): boolean {
  const vaults = getAllVaults();
  const newFingerprint = getVaultFingerprint(encryptedVault);

  return Object.values(vaults).some(vault => {
    return getVaultFingerprint(vault) === newFingerprint;
  });
}

/**
 * Check if a mnemonic already exists in any vault
 * Requires decrypting all vaults (expensive operation)
 */
export async function isMnemonicDuplicate(
  mnemonic: string,
  password?: string
): Promise<boolean> {
  if (!password) {
    // Can't check without password - use fingerprint check instead
    return false;
  }

  const vaults = getAllVaults();
  const { decrypt: decryptVault } = await import('@/lib/encryption/vault');

  for (const [, encryptedVault] of Object.entries(vaults)) {
    try {
      const decrypted = await decryptVault(encryptedVault, password);
      const vaultData = JSON.parse(decrypted) as VaultData;
      if (vaultData.mnemonic.toLowerCase().trim() === mnemonic.toLowerCase().trim()) {
        return true;
      }
    } catch {
      // Can't decrypt with this password, skip
    }
  }

  return false;
}

/**
 * Check if a mnemonic matches any existing vault by trying common derivations
 * This stores a hash of the first derived address to identify duplicate wallets
 */
export function isMnemonicHashDuplicate(mnemonicHash: string): boolean {
  const vaults = getAllVaults();
  for (const vault of Object.values(vaults)) {
    if (vault.mnemonicHash === mnemonicHash) {
      return true;
    }
  }
  return false;
}

/**
 * Generate a hash from mnemonic for duplicate detection
 * Uses SHA-256 to avoid leaking any address information
 */
export async function generateMnemonicHash(mnemonic: string): Promise<string> {
  const encoder = new TextEncoder();
  const data = encoder.encode(mnemonic.trim().toLowerCase());
  const hashBuffer = await crypto.subtle.digest('SHA-256', data);
  const hashArray = new Uint8Array(hashBuffer);
  return Array.from(hashArray)
    .map(b => b.toString(16).padStart(2, '0'))
    .join('');
}
