// Supported cryptocurrency types
export type CoinType = 'BTC' | 'ETH' | 'SOL' | 'IOTA';

// Network types
export type Network = 'mainnet' | 'testnet';

// Account structure
export interface Account {
  id: string;
  coinType: CoinType;
  address: string;
  derivationPath: string;
  derivationIndex: number;
  alias: string;
  balance?: string;
  usdValue?: number;
  lastBalanceUpdate?: number;
  hidden?: boolean;
}

// Wallet profile (within a vault)
export interface WalletProfile {
  id: string;
  name: string;
  createdAt: number;
  updatedAt: number;
  accounts: Account[];
  settings: WalletSettings;
}

// Wallet settings
export interface WalletSettings {
  theme: 'light' | 'dark' | 'system';
  currency: 'USD' | 'EUR' | 'GBP' | 'JPY' | 'INR';
  autoLockTimeout: number; // minutes, 0 = disabled
  network: Network;
}

// Encrypted vault data structure (single wallet)
export interface EncryptedVault {
  version: 1;
  salt: string; // hex
  iv: string; // hex
  ciphertext: string; // hex
  authTag: string; // hex
  walletName?: string; // Optional name for the wallet
  mnemonicHash?: string; // Hash of mnemonic for duplicate detection
}

// Decrypted vault data (in memory only) - single wallet
export interface VaultData {
  mnemonic: string;
  profiles: WalletProfile[];
  activeProfileId: string | null;
}

// Wallet metadata (stored separately for listing)
export interface WalletMetadata {
  id: string;
  name: string;
  createdAt: number;
  lastAccessed?: number;
}

// Paginated transaction result returned by every coin's getTransactions()
export interface TransactionPage {
  transactions: Transaction[];
  /** Opaque cursor for the next page; null means no more pages. */
  nextCursor: string | null;
}

// Transaction structure
export interface Transaction {
  id: string;
  coinType: CoinType;
  from: string;
  to: string;
  amount: string;
  fee: string;
  timestamp: number;
  hash: string;
  status: 'pending' | 'confirmed' | 'failed';
  blockNumber?: number;
  memo?: string;
}

// Coin configuration
export interface CoinConfig {
  symbol: CoinType;
  name: string;
  decimals: number;
  derivationPath: string;
  icon: string;
  explorerUrl: string;
  testnetExplorerUrl: string;
}

// Balance response
export interface BalanceResponse {
  balance: string;
  usdValue: number;
  lastUpdated: number;
}

// Price data
export interface PriceData {
  [key: string]: {
    usd: number;
    usd_24h_change: number;
  };
}

// Form validation
export interface ValidationResult {
  isValid: boolean;
  error?: string;
}

// Send transaction input
export interface SendTransactionInput {
  coinType: CoinType;
  fromAddress: string;
  toAddress: string;
  amount: string;
  memo?: string;
}

// Transaction result
export interface TransactionResult {
  success: boolean;
  hash?: string;
  error?: string;
}

// Options passed to sendTransaction for every coin.
// feePriority is only meaningful for BTC (maps to block-target fee rate).
// memo is supported by BTC (OP_RETURN), ETH (tx.data), and SOL (Memo program);
// IOTA does not support native memos in Move-based transfers.
export type FeePriority = 'slow' | 'normal' | 'fast';

export interface SendOptions {
  memo?: string;
  feePriority?: FeePriority;
  /** IOTA only: when true, transfer the entire gas coin object so the sender
   *  ends up with exactly 0 (no dust). The amount parameter is ignored. */
  sendAll?: boolean;
}

// API response types
export interface ApiResponse<T> {
  data?: T;
  error?: string;
  success: boolean;
}

// Coin registry entry
export interface CoinRegistryEntry {
  symbol: CoinType;
  name: string;
  decimals: number;
  getDerivationPath: (index: number, account?: number, change?: number) => string;
  deriveAddress: (seed: Uint8Array, path: string, network?: Network) => Promise<string>;
  derivePrivateKey: (seed: Uint8Array, path: string, network?: Network) => Promise<string>;
  validateAddress: (address: string) => boolean;
  getBalance: (address: string, network: Network) => Promise<string>;
  getTransactions: (
    address: string,
    network: Network,
    cursor?: string,
    onTransaction?: (tx: Transaction) => void,
  ) => Promise<TransactionPage>;
  sendTransaction: (privateKey: string, to: string, amount: string, network: Network, options?: SendOptions) => Promise<TransactionResult>;
  getExplorerUrl: (hash: string, network: Network) => string;
}
