import { create } from 'zustand';
import type { VaultData, WalletProfile, Account, CoinType, WalletSettings, WalletMetadata } from '@/types';
import { DEFAULT_SETTINGS, STORAGE_KEYS } from '@/constants';
import {
  getWalletMetadataList,
  setActiveWalletId,
  loadAndDecryptVault,
  encryptAndSaveVault,
  vaultExists,
  deleteVault,
  updateLastActive,
  updateWalletAccessed,
  addWalletMetadata,
  migrateLegacyVault,
  importVaultFromFile,
  saveVault,
  getLastActive,
} from '@/lib/storage/store';
import { getBalance } from '@/lib/api/balance';
import { fetchPrices } from '@/lib/api/price';
import { getCoin } from '@/lib/crypto/coin-registry';
import { mnemonicToSeed } from '@/lib/crypto/mnemonic';
import { generateId } from '@/lib/utils';
import { deriveSessionKey, encryptPasswordWithSessionKey, decryptPasswordWithSessionKey } from '@/lib/encryption/vault';

// Session metadata stored in localStorage (persists across tabs/sessions)
interface SessionMetadata {
  walletId: string;
  loginTime: number;
  autoLockSetting: number;
}

// Session key is stored in sessionStorage instead of plaintext password
// Session key is derived from password using PBKDF2 and cannot decrypt the vault
// We use per-wallet keys to support multiple open wallets
const SESSION_KEY_PREFIX = 'ucwallet_key_';
const SESSION_WALLET_ID_KEY = 'ucwallet_wid';
const SESSION_VAULT_PREFIX = 'ucwallet_vault_';
const SESSION_PASSWORD_PREFIX = 'ucwallet_pass_';

// Get session key storage key for a specific wallet
function getSessionKeyStorageKey(walletId: string): string {
  return `${SESSION_KEY_PREFIX}${walletId}`;
}

// Get all active sessions from localStorage
function getActiveSessions(): Record<string, SessionMetadata> {
  try {
    const data = localStorage.getItem(STORAGE_KEYS.SESSION_METADATA);
    if (!data) return {};
    return JSON.parse(data);
  } catch {
    return {};
  }
}

// Save session metadata to localStorage
function saveSessionMetadata(walletId: string, loginTime: number, autoLockSetting: number): void {
  const sessions = getActiveSessions();
  sessions[walletId] = { walletId, loginTime, autoLockSetting };
  localStorage.setItem(STORAGE_KEYS.SESSION_METADATA, JSON.stringify(sessions));
}

// Remove session metadata from localStorage
function removeSessionMetadata(walletId: string): void {
  const sessions = getActiveSessions();
  delete sessions[walletId];
  localStorage.setItem(STORAGE_KEYS.SESSION_METADATA, JSON.stringify(sessions));
}

// Check if session is still valid (auto-lock not expired)
function isSessionValid(walletId: string): boolean {
  const sessions = getActiveSessions();
  const session = sessions[walletId];
  if (!session) return false;

  if (session.autoLockSetting === 0) return true; // Auto-lock disabled

  // Use last active timestamp instead of login time for accurate session validity
  const lastActive = getLastActive();
  const elapsed = (Date.now() - lastActive) / 1000 / 60; // minutes
  return elapsed < session.autoLockSetting;
}

// Store session key for a wallet (derived from password, not the password itself)
async function storeSessionKey(walletId: string, password: string): Promise<void> {
  const sessionKey = await deriveSessionKey(password);
  sessionStorage.setItem(getSessionKeyStorageKey(walletId), sessionKey);
  sessionStorage.setItem(SESSION_WALLET_ID_KEY, walletId);

  // Also store encrypted password (AES-GCM) for operations requiring password after refresh
  const encryptedPassword = await encryptPasswordWithSessionKey(password, sessionKey);
  sessionStorage.setItem(`${SESSION_PASSWORD_PREFIX}${walletId}`, encryptedPassword);
}

// Get decrypted password for a wallet
async function getStoredPassword(walletId: string): Promise<string | null> {
  const sessionKey = getStoredSessionKey(walletId);
  if (!sessionKey) return null;

  const encryptedPassword = sessionStorage.getItem(`${SESSION_PASSWORD_PREFIX}${walletId}`);
  if (!encryptedPassword) return null;

  try {
    return await decryptPasswordWithSessionKey(encryptedPassword, sessionKey);
  } catch {
    return null;
  }
}

// Get session key for a wallet
function getStoredSessionKey(walletId: string): string | null {
  return sessionStorage.getItem(getSessionKeyStorageKey(walletId));
}

// Remove session key for a wallet
function removeStoredSessionKey(walletId: string): void {
  sessionStorage.removeItem(getSessionKeyStorageKey(walletId));
  sessionStorage.removeItem(`${SESSION_VAULT_PREFIX}${walletId}`);
  sessionStorage.removeItem(`${SESSION_PASSWORD_PREFIX}${walletId}`);
  // If this was the active wallet, clear the active wallet ID
  if (sessionStorage.getItem(SESSION_WALLET_ID_KEY) === walletId) {
    sessionStorage.removeItem(SESSION_WALLET_ID_KEY);
  }
}

// Store decrypted vault in sessionStorage (encrypted with session key, cleared on tab close)
async function storeSessionVault(walletId: string, vault: VaultData): Promise<void> {
  try {
    const sessionKey = getStoredSessionKey(walletId);
    if (!sessionKey) {
      // Fallback: can't encrypt without a session key, skip storing
      return;
    }
    const plaintext = JSON.stringify(vault);
    const encrypted = await encryptPasswordWithSessionKey(plaintext, sessionKey);
    sessionStorage.setItem(`${SESSION_VAULT_PREFIX}${walletId}`, encrypted);
  } catch (error) {
    console.error('Failed to store vault in sessionStorage:', error);
  }
}

// Get decrypted vault from sessionStorage
async function getSessionVault(walletId: string): Promise<VaultData | null> {
  try {
    const data = sessionStorage.getItem(`${SESSION_VAULT_PREFIX}${walletId}`);
    if (!data) return null;
    const sessionKey = getStoredSessionKey(walletId);
    if (!sessionKey) return null;
    const decrypted = await decryptPasswordWithSessionKey(data, sessionKey);
    return JSON.parse(decrypted) as VaultData;
  } catch {
    return null;
  }
}

// Remove decrypted vault from sessionStorage
function removeSessionVault(walletId: string): void {
  sessionStorage.removeItem(`${SESSION_VAULT_PREFIX}${walletId}`);
}

// Check if a wallet has an active session (for navigation purposes)
export function hasActiveSession(walletId: string): boolean {
  return isSessionValid(walletId) && getStoredSessionKey(walletId) !== null;
}

// Get the currently active wallet ID from sessionStorage
export function getCurrentSessionWalletId(): string | null {
  return sessionStorage.getItem(SESSION_WALLET_ID_KEY);
}

// Restore session for a specific wallet (used when switching wallets)
export async function restoreWalletSession(walletId: string): Promise<boolean> {
  // Check if session is still valid
  if (!isSessionValid(walletId)) {
    return false;
  }

  // Get the session key for this wallet
  const sessionKey = getStoredSessionKey(walletId);
  if (!sessionKey) {
    return false;
  }

  // Session is valid - set state to unlocked
  // Note: We don't have the password to decrypt the vault, so we need to
  // reload from storage. The vault data should already be in memory if this
  // is a page refresh within the same tab.
  const state = useWalletStore.getState();
  if (state.isUnlocked && state.walletId === walletId) {
    return true;
  }

  // If vault is not in memory, user needs to re-enter password
  return false;
}

interface WalletState {
  // Current wallet
  walletId: string | null;
  vault: VaultData | null;
  isUnlocked: boolean;
  isLoading: boolean;
  error: string | null;

  // Active profile
  activeProfile: WalletProfile | null;

  // Auto-lock
  lastActivity: number;
  autoLockTimer: NodeJS.Timeout | null;

  // Session password - stored in memory only (not in sessionStorage)
  // This is needed to decrypt the vault for operations like sending transactions
  // Cleared on page close/refresh, requiring re-authentication
  sessionPassword: string | null;

  // Dashboard UI state — persists across in-app navigation, resets on page refresh
  dashboardCoinFilter: CoinType | 'all';
  setDashboardCoinFilter: (filter: CoinType | 'all') => void;

  // Actions
  unlock: (walletId: string, password: string) => Promise<boolean>;
  lock: () => void;
  createWallet: (mnemonic: string, password: string, name?: string) => Promise<boolean>;
  importWalletFromFile: (file: File, password: string, name?: string) => Promise<boolean>;
  importFromMnemonic: (mnemonic: string, password: string, name?: string) => Promise<boolean>;
  deleteWallet: (walletId?: string) => void;
  deleteProfile: (profileId: string) => Promise<void>;

  // Wallet management
  getWallets: () => WalletMetadata[];
  switchWallet: (walletId: string) => void;
  renameWallet: (name: string) => Promise<void>;

  // Profile management
  createNewProfile: (name: string) => Promise<boolean>;
  setActiveProfile: (profileId: string) => Promise<void>;
  updateProfileName: (name: string) => Promise<void>;
  updateSettings: (settings: Partial<WalletSettings>) => Promise<void>;

  // Account management
  addAccount: (coinType: CoinType, alias?: string) => Promise<Account>;
  addBatchAccounts: (coinType: CoinType, count: number) => Promise<Account[]>;
  removeAccount: (accountId: string) => Promise<void>;
  updateAccountAlias: (accountId: string, alias: string) => Promise<void>;
  toggleAccountVisibility: (accountId: string) => Promise<void>;

  // Private key derivation
  getAccountPrivateKey: (accountId: string) => Promise<string>;

  // Profile name validation
  isProfileNameTaken: (name: string, excludeProfileId?: string) => boolean;

  // Account alias validation within coin type
  isAccountAliasTaken: (coinType: CoinType, alias: string, excludeAccountId?: string) => boolean;

  // Balance management
  refreshBalances: () => Promise<void>;
  updateAccountBalance: (accountId: string, balance: string, usdValue: number) => void;

  // Error handling
  setError: (error: string | null) => void;
  clearError: () => void;

  // Activity tracking
  trackActivity: () => void;
  setupAutoLock: () => void;
  clearAutoLock: () => void;

  // Check vault exists
  hasVault: () => boolean;

  // Password verification
  verifyPassword: (password: string) => Promise<boolean>;

  // Migration
  checkAndMigrate: () => string | null;

  // Session restoration
  restoreSession: () => Promise<boolean>;

  // Cross-tab sync
  syncVaultFromStorage: () => Promise<void>;
}

export const useWalletStore = create<WalletState>((set, get) => ({
  walletId: null,
  vault: null,
  isUnlocked: false,
  isLoading: false,
  error: null,
  activeProfile: null,
  lastActivity: Date.now(),
  autoLockTimer: null,
  sessionPassword: null,
  dashboardCoinFilter: 'all',

  setDashboardCoinFilter: (filter) => set({ dashboardCoinFilter: filter }),

  hasVault: () => vaultExists(),

  getWallets: () => getWalletMetadataList(),

  checkAndMigrate: () => {
    // Check and migrate legacy vault if exists
    const migratedId = migrateLegacyVault();
    if (migratedId) {
      set({ walletId: migratedId });
    }
    return migratedId;
  },

  switchWallet: (walletId: string) => {
    // Don't lock current wallet - just set the new wallet ID
    setActiveWalletId(walletId);
    set({ walletId });
  },

  renameWallet: async (name: string) => {
    const { walletId, vault, sessionPassword } = get();
    if (!walletId || !vault || !sessionPassword) return;

    await encryptAndSaveVault(walletId, vault, sessionPassword, name);
  },

  unlock: async (walletId: string, password: string) => {
    set({ isLoading: true, error: null });

    try {
      const vault = await loadAndDecryptVault(walletId, password);

      if (!vault) {
        set({ isLoading: false, error: 'Invalid password or corrupted wallet' });
        return false;
      }

      // Store session key (derived from password) instead of plaintext password in sessionStorage
      await storeSessionKey(walletId, password);

      // Store encrypted vault in sessionStorage for refresh persistence
      await storeSessionVault(walletId, vault);

      // Get active profile and auto-lock setting
      const activeProfile = vault.profiles.find(
        p => p.id === vault.activeProfileId
      ) || vault.profiles[0];
      const autoLockTimeout = activeProfile.settings.autoLockTimeout;

      // Store session metadata in localStorage (persists across tabs/sessions)
      saveSessionMetadata(walletId, Date.now(), autoLockTimeout);

      // Update last accessed
      updateWalletAccessed(walletId);

      set({
        walletId,
        vault,
        isUnlocked: true,
        isLoading: false,
        error: null,
        activeProfile,
        lastActivity: Date.now(),
        sessionPassword: password, // Store in memory for vault operations
      });

      // Setup auto-lock
      get().setupAutoLock();

      return true;
    } catch {
      set({
        isLoading: false,
        error: 'Failed to unlock wallet',
      });
      return false;
    }
  },

  lock: () => {
    const { autoLockTimer, walletId } = get();

    if (autoLockTimer) {
      clearInterval(autoLockTimer);
    }

    // Clear session key and vault from sessionStorage (per-tab)
    if (walletId) {
      removeStoredSessionKey(walletId);
      removeSessionVault(walletId);
      removeSessionMetadata(walletId);
    }

    set({
      walletId: null,
      vault: null,
      isUnlocked: false,
      activeProfile: null,
      autoLockTimer: null,
      sessionPassword: null, // Clear password from memory
    });
  },

  createWallet: async (mnemonic: string, password: string, name?: string) => {
    set({ isLoading: true, error: null });

    try {
      const now = Date.now();
      const walletId = generateId();

      // Get existing wallets to determine default name
      const existingWallets = getWalletMetadataList();
      const walletName = name || `Wallet ${existingWallets.length + 1}`;

      const profile: WalletProfile = {
        id: generateId(),
        name: 'Main Profile',
        createdAt: now,
        updatedAt: now,
        accounts: [],
        settings: { ...DEFAULT_SETTINGS },
      };

      const vault: VaultData = {
        mnemonic,
        profiles: [profile],
        activeProfileId: profile.id,
      };

      // Add wallet metadata
      addWalletMetadata({
        id: walletId,
        name: walletName,
        createdAt: now,
        lastAccessed: now,
      });

      await encryptAndSaveVault(walletId, vault, password, walletName);

      // Store session key (derived from password) instead of plaintext password
      await storeSessionKey(walletId, password);

      // Store encrypted vault in sessionStorage for refresh persistence
      await storeSessionVault(walletId, vault);

      // Store session metadata in localStorage
      saveSessionMetadata(walletId, Date.now(), profile.settings.autoLockTimeout);

      set({
        walletId,
        vault,
        isUnlocked: true,
        isLoading: false,
        activeProfile: profile,
        lastActivity: Date.now(),
        sessionPassword: password, // Store in memory for vault operations
      });

      get().setupAutoLock();

      return true;
    } catch {
      set({
        isLoading: false,
        error: 'Failed to create wallet',
      });
      return false;
    }
  },

  importWalletFromFile: async (file: File, password: string, name?: string) => {
    set({ isLoading: true, error: null });

    try {
      const encryptedVault = await importVaultFromFile(file);

      // Create new wallet entry
      const walletId = generateId();
      const now = Date.now();
      const existingWallets = getWalletMetadataList();
      const walletName = name || encryptedVault.walletName || `Wallet ${existingWallets.length + 1}`;

      // Add metadata
      addWalletMetadata({
        id: walletId,
        name: walletName,
        createdAt: now,
        lastAccessed: now,
      });

      // Save the vault
      saveVault(walletId, encryptedVault);

      // Try to unlock
      const success = await get().unlock(walletId, password);
      if (success) {
        set({ isLoading: false });
        return true;
      } else {
        // Remove the failed import
        deleteVault(walletId);
        set({ isLoading: false, error: 'Invalid password for imported wallet' });
        return false;
      }
    } catch {
      set({
        isLoading: false,
        error: 'Failed to import wallet file',
      });
      return false;
    }
  },

  importFromMnemonic: async (mnemonic: string, password: string, name?: string) => {
    return get().createWallet(mnemonic, password, name);
  },

  deleteWallet: (walletId?: string) => {
    const currentWalletId = walletId || get().walletId;
    if (!currentWalletId) return;

    get().clearAutoLock();
    deleteVault(currentWalletId);
    removeStoredSessionKey(currentWalletId);
    removeSessionVault(currentWalletId);
    removeSessionMetadata(currentWalletId);

    set({
      walletId: null,
      vault: null,
      isUnlocked: false,
      activeProfile: null,
      sessionPassword: null,
    });
  },

  deleteProfile: async (profileId: string) => {
    const { vault, activeProfile, walletId, sessionPassword } = get();
    if (!vault || vault.profiles.length <= 1) {
      get().setError('Cannot delete the only wallet profile');
      return;
    }

    const updatedProfiles = vault.profiles.filter(p => p.id !== profileId);
    const newActiveProfile = activeProfile?.id === profileId
      ? updatedProfiles[0]
      : activeProfile;

    const updatedVault: VaultData = {
      ...vault,
      profiles: updatedProfiles,
      activeProfileId: newActiveProfile?.id || updatedProfiles[0].id,
    };

    set({
      vault: updatedVault,
      activeProfile: newActiveProfile || updatedProfiles[0],
    });

    // Persist changes
    if (sessionPassword && walletId) {
      await encryptAndSaveVault(walletId, updatedVault, sessionPassword);
    }
  },

  createNewProfile: async (name: string) => {
    const { vault, walletId, sessionPassword } = get();
    if (!vault) {
      throw new Error('No vault unlocked');
    }

    // Check for duplicate name
    if (vault.profiles.some(p => p.name.toLowerCase() === name.toLowerCase())) {
      throw new Error('A profile with this name already exists');
    }

    const now = Date.now();
    const newProfile: WalletProfile = {
      id: generateId(),
      name,
      createdAt: now,
      updatedAt: now,
      accounts: [],
      settings: { ...DEFAULT_SETTINGS },
    };

    const updatedVault: VaultData = {
      ...vault,
      profiles: [...vault.profiles, newProfile],
      activeProfileId: newProfile.id,
    };

    set({
      vault: updatedVault,
      activeProfile: newProfile,
    });

    // Persist changes
    if (sessionPassword && walletId) {
      await encryptAndSaveVault(walletId, updatedVault, sessionPassword);
    }

    return true;
  },

  setActiveProfile: async (profileId: string) => {
    const { vault, walletId, sessionPassword } = get();
    if (!vault) return;

    const profile = vault.profiles.find(p => p.id === profileId);
    if (!profile) return;

    const updatedVault = {
      ...vault,
      activeProfileId: profileId,
    };

    set({
      vault: updatedVault,
      activeProfile: profile,
    });

    // Persist changes
    if (sessionPassword && walletId) {
      await encryptAndSaveVault(walletId, updatedVault, sessionPassword);
    }
  },

  updateProfileName: async (name: string) => {
    const { vault, activeProfile, walletId, sessionPassword } = get();
    if (!vault || !activeProfile) return;

    // Check for duplicate name (excluding current profile)
    if (vault.profiles.some(p => p.id !== activeProfile.id && p.name.toLowerCase() === name.toLowerCase())) {
      get().setError('A profile with this name already exists');
      return;
    }

    const updatedProfile = {
      ...activeProfile,
      name,
      updatedAt: Date.now(),
    };

    const updatedVault = {
      ...vault,
      profiles: vault.profiles.map(p =>
        p.id === activeProfile.id ? updatedProfile : p
      ),
    };

    set({
      vault: updatedVault,
      activeProfile: updatedProfile,
    });

    // Persist changes
    if (sessionPassword && walletId) {
      await encryptAndSaveVault(walletId, updatedVault, sessionPassword);
    }
  },

  isProfileNameTaken: (name: string, excludeProfileId?: string): boolean => {
    const { vault } = get();
    if (!vault) return false;
    return vault.profiles.some(
      p => p.id !== excludeProfileId && p.name.toLowerCase() === name.toLowerCase()
    );
  },

  isAccountAliasTaken: (coinType: CoinType, alias: string, excludeAccountId?: string): boolean => {
    const { activeProfile } = get();
    if (!activeProfile) return false;
    return activeProfile.accounts.some(
      a => a.coinType === coinType && a.id !== excludeAccountId && a.alias.toLowerCase() === alias.toLowerCase()
    );
  },

  updateSettings: async (settings: Partial<WalletSettings>) => {
    const { vault, activeProfile, walletId, sessionPassword } = get();
    if (!vault || !activeProfile) return;

    const updatedProfile = {
      ...activeProfile,
      settings: {
        ...activeProfile.settings,
        ...settings,
      },
      updatedAt: Date.now(),
    };

    const updatedVault = {
      ...vault,
      profiles: vault.profiles.map(p =>
        p.id === activeProfile.id ? updatedProfile : p
      ),
    };

    set({
      vault: updatedVault,
      activeProfile: updatedProfile,
    });

    // Persist changes
    if (sessionPassword && walletId) {
      await encryptAndSaveVault(walletId, updatedVault, sessionPassword);
    }

    // Update session auto-lock setting if it changed
    if (settings.autoLockTimeout !== undefined && walletId) {
      const sessions = getActiveSessions();
      const session = sessions[walletId];
      if (session) {
        // Reset login time when auto-lock setting is decreased
        if (settings.autoLockTimeout < session.autoLockSetting) {
          saveSessionMetadata(walletId, Date.now(), settings.autoLockTimeout);
        } else {
          saveSessionMetadata(walletId, session.loginTime, settings.autoLockTimeout);
        }
      }
    }
  },

  addAccount: async (coinType: CoinType, alias?: string) => {
    const { vault, activeProfile, walletId, sessionPassword } = get();
    if (!vault || !activeProfile) {
      throw new Error('No active wallet');
    }

    const coin = getCoin(coinType);
    const seed = mnemonicToSeed(vault.mnemonic);

    // Find next derivation index for this coin across ALL profiles
    // This ensures new profiles don't reuse derivation paths from other profiles
    const allAccountsAcrossProfiles = vault.profiles.flatMap(p => p.accounts);
    const existingAccounts = allAccountsAcrossProfiles.filter(
      a => a.coinType === coinType
    );
    // Use max index + 1 to avoid collisions when accounts are removed
    const nextIndex = existingAccounts.length > 0
      ? Math.max(...existingAccounts.map(a => a.derivationIndex)) + 1
      : 0;

    const derivationPath = coin.getDerivationPath(nextIndex);
    const address = await coin.deriveAddress(seed, derivationPath, activeProfile.settings.network);

    // Generate alias and ensure it's unique within the same coin type
    const coinAccounts = activeProfile.accounts.filter(a => a.coinType === coinType);
    let finalAlias = alias || `${coinType} Account ${nextIndex + 1}`;

    // Check for duplicate alias within same coin type
    if (coinAccounts.some(a => a.alias.toLowerCase() === finalAlias.toLowerCase())) {
      // Find a unique alias by appending a number
      let counter = 1;
      const baseAlias = finalAlias;
      while (coinAccounts.some(a => a.alias.toLowerCase() === finalAlias.toLowerCase())) {
        finalAlias = `${baseAlias} (${counter})`;
        counter++;
      }
    }

    const newAccount: Account = {
      id: generateId(),
      coinType,
      address,
      derivationPath,
      derivationIndex: nextIndex,
      alias: finalAlias,
    };

    const updatedProfile = {
      ...activeProfile,
      accounts: [...activeProfile.accounts, newAccount],
      updatedAt: Date.now(),
    };

    const updatedVault = {
      ...vault,
      profiles: vault.profiles.map(p =>
        p.id === activeProfile.id ? updatedProfile : p
      ),
    };

    set({
      vault: updatedVault,
      activeProfile: updatedProfile,
    });

    // Persist changes
    if (sessionPassword && walletId) {
      await encryptAndSaveVault(walletId, updatedVault, sessionPassword);
    }

    return newAccount;
  },

  addBatchAccounts: async (coinType: CoinType, count: number) => {
    const { vault, activeProfile, walletId, sessionPassword } = get();
    if (!vault || !activeProfile) {
      throw new Error('No active wallet');
    }

    const coin = getCoin(coinType);
    const seed = mnemonicToSeed(vault.mnemonic);

    // Find next derivation index for this coin across ALL profiles
    // This ensures new profiles don't reuse derivation paths from other profiles
    const allAccountsAcrossProfiles = vault.profiles.flatMap(p => p.accounts);
    const existingAccounts = allAccountsAcrossProfiles.filter(
      a => a.coinType === coinType
    );
    // Use max index + 1 to avoid collisions when accounts are removed
    const startIndex = existingAccounts.length > 0
      ? Math.max(...existingAccounts.map(a => a.derivationIndex)) + 1
      : 0;

    // Get existing aliases for this coin type to avoid duplicates (check all profiles)
    const existingAliases = new Set(
      allAccountsAcrossProfiles
        .filter(a => a.coinType === coinType)
        .map(a => a.alias.toLowerCase())
    );

    const newAccounts: Account[] = [];

    for (let i = 0; i < count; i++) {
      const index = startIndex + i;
      const derivationPath = coin.getDerivationPath(index);
      const address = await coin.deriveAddress(seed, derivationPath, activeProfile.settings.network);

      // Generate unique alias
      let alias = `${coinType} Account ${index + 1}`;
      let counter = 1;
      const baseAlias = alias;
      while (existingAliases.has(alias.toLowerCase())) {
        alias = `${baseAlias} (${counter})`;
        counter++;
      }
      existingAliases.add(alias.toLowerCase());

      newAccounts.push({
        id: generateId(),
        coinType,
        address,
        derivationPath,
        derivationIndex: index,
        alias,
      });
    }

    const updatedProfile = {
      ...activeProfile,
      accounts: [...activeProfile.accounts, ...newAccounts],
      updatedAt: Date.now(),
    };

    const updatedVault = {
      ...vault,
      profiles: vault.profiles.map(p =>
        p.id === activeProfile.id ? updatedProfile : p
      ),
    };

    set({
      vault: updatedVault,
      activeProfile: updatedProfile,
    });

    // Persist changes
    if (sessionPassword && walletId) {
      await encryptAndSaveVault(walletId, updatedVault, sessionPassword);
    }

    return newAccounts;
  },

  removeAccount: async (accountId: string) => {
    const { vault, activeProfile, walletId, sessionPassword } = get();
    if (!vault || !activeProfile) return;

    const updatedProfile = {
      ...activeProfile,
      accounts: activeProfile.accounts.filter(a => a.id !== accountId),
      updatedAt: Date.now(),
    };

    const updatedVault = {
      ...vault,
      profiles: vault.profiles.map(p =>
        p.id === activeProfile.id ? updatedProfile : p
      ),
    };

    set({
      vault: updatedVault,
      activeProfile: updatedProfile,
    });

    // Persist changes
    if (sessionPassword && walletId) {
      await encryptAndSaveVault(walletId, updatedVault, sessionPassword);
    }
  },

  updateAccountAlias: async (accountId: string, alias: string) => {
    const { vault, activeProfile, walletId, sessionPassword } = get();
    if (!vault || !activeProfile) return;

    // Find the account being updated
    const account = activeProfile.accounts.find(a => a.id === accountId);
    if (!account) return;

    // Check for duplicate alias within same coin type (excluding current account)
    const coinAccounts = activeProfile.accounts.filter(
      a => a.coinType === account.coinType && a.id !== accountId
    );
    if (coinAccounts.some(a => a.alias.toLowerCase() === alias.toLowerCase())) {
      get().setError('An account with this alias already exists for this coin type');
      return;
    }

    const updatedProfile = {
      ...activeProfile,
      accounts: activeProfile.accounts.map(a =>
        a.id === accountId ? { ...a, alias } : a
      ),
      updatedAt: Date.now(),
    };

    const updatedVault = {
      ...vault,
      profiles: vault.profiles.map(p =>
        p.id === activeProfile.id ? updatedProfile : p
      ),
    };

    set({
      vault: updatedVault,
      activeProfile: updatedProfile,
    });

    // Persist changes
    if (sessionPassword && walletId) {
      await encryptAndSaveVault(walletId, updatedVault, sessionPassword);
    }
  },

  toggleAccountVisibility: async (accountId: string) => {
    const { vault, activeProfile, walletId, sessionPassword } = get();
    if (!vault || !activeProfile) return;

    const updatedProfile = {
      ...activeProfile,
      accounts: activeProfile.accounts.map(a =>
        a.id === accountId ? { ...a, hidden: !a.hidden } : a
      ),
      updatedAt: Date.now(),
    };

    const updatedVault = {
      ...vault,
      profiles: vault.profiles.map(p =>
        p.id === activeProfile.id ? updatedProfile : p
      ),
    };

    set({
      vault: updatedVault,
      activeProfile: updatedProfile,
    });

    // Persist changes
    if (sessionPassword && walletId) {
      await encryptAndSaveVault(walletId, updatedVault, sessionPassword);
    }
  },

  getAccountPrivateKey: async (accountId: string): Promise<string> => {
    const { vault, activeProfile } = get();
    if (!vault || !activeProfile) {
      throw new Error('No active wallet');
    }

    const account = activeProfile.accounts.find(a => a.id === accountId);
    if (!account) {
      throw new Error('Account not found');
    }

    const coin = getCoin(account.coinType);
    const seed = mnemonicToSeed(vault.mnemonic);

    return await coin.derivePrivateKey(seed, account.derivationPath, activeProfile.settings.network);
  },

  refreshBalances: (() => {
    // Module-level flag to prevent concurrent refreshes across all calls
    let isRefreshing = false;

    return async () => {
      const { activeProfile } = get();
      if (!activeProfile) return;

      // Prevent concurrent refreshes
      if (isRefreshing) return;
      isRefreshing = true;

      try {
        const network = activeProfile.settings.network;
        const currency = activeProfile.settings.currency;

        // Fetch balances and prices in parallel
        const [results, priceData] = await Promise.all([
          Promise.all(
            activeProfile.accounts.map(async (account) => {
              try {
                const balanceResponse = await getBalance(
                  account.address,
                  account.coinType,
                  network
                );
                return { accountId: account.id, coinType: account.coinType, ...balanceResponse };
              } catch (error) {
                console.error(`Error refreshing balance for ${account.coinType}:`, error);
                return null;
              }
            })
          ),
          fetchPrices(currency),
        ]);

        // Update balances with computed USD values
        for (const result of results) {
          if (result) {
            const price = priceData[result.coinType]?.usd || 0;
            const usdValue = parseFloat(result.balance) * price;
            get().updateAccountBalance(result.accountId, result.balance, usdValue);
          }
        }
      } finally {
        isRefreshing = false;
      }
    };
  })(),

  updateAccountBalance: (accountId: string, balance: string, usdValue: number) => {
    const { vault, activeProfile } = get();
    if (!vault || !activeProfile) return;

    const updatedProfile = {
      ...activeProfile,
      accounts: activeProfile.accounts.map(a =>
        a.id === accountId
          ? { ...a, balance, usdValue, lastBalanceUpdate: Date.now() }
          : a
      ),
    };

    set({
      activeProfile: updatedProfile,
      vault: {
        ...vault,
        profiles: vault.profiles.map(p =>
          p.id === activeProfile.id ? updatedProfile : p
        ),
      },
    });
  },

  setError: (error: string | null) => set({ error }),
  clearError: () => set({ error: null }),

  trackActivity: () => {
    const { walletId, activeProfile } = get();
    set({ lastActivity: Date.now() });
    updateLastActive();

    // Also update session metadata to extend session on activity
    if (walletId && activeProfile) {
      const sessions = getActiveSessions();
      const session = sessions[walletId];
      if (session) {
        // Reset login time to now to extend the session
        saveSessionMetadata(walletId, Date.now(), session.autoLockSetting);
      }
    }
  },

  setupAutoLock: () => {
    const { autoLockTimer } = get();
    if (autoLockTimer) {
      clearInterval(autoLockTimer);
    }

    const timer = setInterval(() => {
      const { activeProfile, lastActivity } = get();
      if (!activeProfile) return;

      const timeout = activeProfile.settings.autoLockTimeout;
      if (timeout === 0) return; // Auto-lock disabled

      const elapsed = (Date.now() - lastActivity) / 1000 / 60; // minutes
      if (elapsed >= timeout) {
        get().lock();
      }
    }, 60000); // Check every minute

    set({ autoLockTimer: timer });
  },

  clearAutoLock: () => {
    const { autoLockTimer } = get();
    if (autoLockTimer) {
      clearInterval(autoLockTimer);
      set({ autoLockTimer: null });
    }
  },

  verifyPassword: async (password: string): Promise<boolean> => {
    const { walletId } = get();
    if (!walletId) return false;

    try {
      const vault = await loadAndDecryptVault(walletId, password);
      return vault !== null;
    } catch {
      return false;
    }
  },

  restoreSession: async (): Promise<boolean> => {
    // Get the currently active wallet ID from sessionStorage
    const walletId = sessionStorage.getItem(SESSION_WALLET_ID_KEY);

    if (!walletId) {
      return false;
    }

    // Get the session key for this wallet (for validation only, not decryption)
    const sessionKey = getStoredSessionKey(walletId);

    if (!sessionKey) {
      return false;
    }

    // Check if session is still valid from localStorage metadata
    if (!isSessionValid(walletId)) {
      // Session expired, clear everything
      removeStoredSessionKey(walletId);
      removeSessionVault(walletId);
      removeSessionMetadata(walletId);
      return false;
    }

    // Try to restore vault from sessionStorage (encrypted, persists across refresh)
    const vault = await getSessionVault(walletId);
    if (!vault) {
      // Vault not in sessionStorage, user needs to re-enter password
      return false;
    }

    // Try to restore password from sessionStorage
    const password = await getStoredPassword(walletId);

    // Get active profile and auto-lock setting
    const activeProfile = vault.profiles.find(
      p => p.id === vault.activeProfileId
    ) || vault.profiles[0];

    // Restore the state
    set({
      walletId,
      vault,
      isUnlocked: true,
      isLoading: false,
      error: null,
      activeProfile,
      lastActivity: Date.now(),
      sessionPassword: password, // May be null if not stored, operations requiring it will need re-auth
    });

    // Setup auto-lock
    get().setupAutoLock();

    // Update last accessed
    updateLastActive();

    return true;
  },

  syncVaultFromStorage: async () => {
    const { walletId, activeProfile, vault: inMemoryVault, sessionPassword } = get();
    if (!walletId || !activeProfile || !sessionPassword) return;

    try {
      // Reload the vault from storage using in-memory password
      const storedVault = await loadAndDecryptVault(walletId, sessionPassword);
      if (!storedVault) return;

      // Compute a structural fingerprint of a vault — covers only fields that can
      // change via cross-tab edits (accounts, settings, profile names, active profile).
      // Ephemeral balance fields (balance, usdValue, lastBalanceUpdate) are excluded
      // because they are never written to localStorage.
      const structuralFingerprint = (vault: VaultData): string =>
        JSON.stringify({
          activeProfileId: vault.activeProfileId,
          profiles: vault.profiles.map(p => ({
            id: p.id,
            name: p.name,
            settings: p.settings,
            accounts: p.accounts.map(({ id, coinType, address, alias, derivationPath, derivationIndex, hidden }) =>
              ({ id, coinType, address, alias, derivationPath, derivationIndex, hidden })
            ),
          })),
        });

      // If the stored vault is structurally identical to what is already in memory,
      // there is nothing to sync — skip the set() call entirely. This prevents
      // spurious React re-renders on window focus that would otherwise cause:
      //   • SVG coin icons to be re-requested by the browser
      //   • the history page to re-fetch transactions (selectedAccount ref changes)
      //   • the balance refresh interval to be torn down and restarted
      if (inMemoryVault && structuralFingerprint(storedVault) === structuralFingerprint(inMemoryVault)) {
        return;
      }

      // Build a map of in-memory balance data keyed by account ID.
      // Balances are never persisted to localStorage (they're fetched from live APIs),
      // so we must re-apply them after reloading the vault from storage to avoid
      // wiping freshly-fetched balances on window focus / cross-tab sync.
      const balanceMap = new Map<string, {
        balance?: string;
        usdValue?: number;
        lastBalanceUpdate?: number;
      }>();
      if (inMemoryVault) {
        for (const profile of inMemoryVault.profiles) {
          for (const account of profile.accounts) {
            if (account.lastBalanceUpdate !== undefined) {
              balanceMap.set(account.id, {
                balance: account.balance,
                usdValue: account.usdValue,
                lastBalanceUpdate: account.lastBalanceUpdate,
              });
            }
          }
        }
      }

      // Merge balance data back into the freshly loaded vault
      const mergedVault: VaultData = {
        ...storedVault,
        profiles: storedVault.profiles.map(profile => ({
          ...profile,
          accounts: profile.accounts.map(account => {
            const cached = balanceMap.get(account.id);
            return cached ? { ...account, ...cached } : account;
          }),
        })),
      };

      // Find the active profile
      const currentProfileId = activeProfile.id;
      const updatedProfile = mergedVault.profiles.find(p => p.id === currentProfileId) || mergedVault.profiles[0];

      set({
        vault: mergedVault,
        activeProfile: updatedProfile,
      });
    } catch (error) {
      console.error('Failed to sync vault from storage:', error);
    }
  },
}));

// Keep sessionStorage vault in sync with in-memory vault state.
// Without this, restoreSession() after a page refresh would load a stale vault
// (the one saved at login time) instead of the latest state.
useWalletStore.subscribe((state, prevState) => {
  if (state.vault && state.walletId && state.vault !== prevState.vault) {
    void storeSessionVault(state.walletId, state.vault);
  }
});

// Track activity on user interaction (throttled to avoid excessive writes)
if (typeof window !== 'undefined') {
  let lastTracked = 0;
  const TRACK_THROTTLE_MS = 30000; // Only track once every 30 seconds

  const throttledTrackActivity = () => {
    const now = Date.now();
    if (now - lastTracked < TRACK_THROTTLE_MS) return;
    lastTracked = now;

    const state = useWalletStore.getState();
    if (state.isUnlocked) {
      state.trackActivity();
    }
  };

  ['mousedown', 'keydown', 'touchstart', 'scroll'].forEach(event => {
    window.addEventListener(event, throttledTrackActivity, { passive: true });
  });

  // Cross-tab synchronization: Listen for storage events
  window.addEventListener('storage', (event) => {
    const state = useWalletStore.getState();

    // Only sync if we're unlocked and the vaults storage changed
    if (state.isUnlocked && event.key === STORAGE_KEYS.VAULTS && event.newValue) {
      // Sync the vault from storage
      state.syncVaultFromStorage();
    }

    // Also sync wallet metadata if it changed
    if (state.isUnlocked && event.key === STORAGE_KEYS.WALLET_METADATA) {
      // Refresh wallets list
      state.getWallets();
    }
  });

  // Sync when window regains focus (in case changes were made in another tab)
  window.addEventListener('focus', () => {
    const state = useWalletStore.getState();
    if (state.isUnlocked) {
      state.syncVaultFromStorage();
    }
  });
}
