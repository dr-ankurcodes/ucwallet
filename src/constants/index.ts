import type { CoinConfig, CoinType } from '@/types';

// Supported coin types
export const COIN_TYPES: CoinType[] = ['BTC', 'ETH', 'SOL', 'IOTA'];

// Derivation paths (BIP-44)
export const DERIVATION_PATHS = {
  BTC: "m/84'/0'/0'/0",   // BIP-84: Native SegWit (P2WPKH)
  ETH: "m/44'/60'/0'/0",
  SOL: "m/44'/501'/0'/0'",
  IOTA: "m/44'/4218'/0'/0'/0'", // SLIP-0010 Ed25519; account field increments for each address
} as const;

// Coin configurations
export const COIN_CONFIGS: Record<CoinType, CoinConfig> = {
  BTC: {
    symbol: 'BTC',
    name: 'Bitcoin',
    decimals: 8,
    derivationPath: DERIVATION_PATHS.BTC,
    icon: '/icons/bitcoin.svg',
    explorerUrl: 'https://www.blockchain.com/btc',
    testnetExplorerUrl: 'https://www.blockchain.com/btc-testnet',
  },
  ETH: {
    symbol: 'ETH',
    name: 'Ethereum',
    decimals: 18,
    derivationPath: DERIVATION_PATHS.ETH,
    icon: '/icons/ethereum.svg',
    explorerUrl: 'https://etherscan.io',
    testnetExplorerUrl: 'https://sepolia.etherscan.io',
  },
  SOL: {
    symbol: 'SOL',
    name: 'Solana',
    decimals: 9,
    derivationPath: DERIVATION_PATHS.SOL,
    icon: '/icons/solana.svg',
    explorerUrl: 'https://explorer.solana.com',
    testnetExplorerUrl: 'https://explorer.solana.com',
  },
  IOTA: {
    symbol: 'IOTA',
    name: 'IOTA',
    decimals: 9, // IOTA uses 9 decimals (nanos)
    derivationPath: DERIVATION_PATHS.IOTA,
    icon: '/icons/iota-logo.svg',
    explorerUrl: 'https://explorer.iota.org',
    testnetExplorerUrl: 'https://explorer.iota.org',
  },
};

// API endpoints
export const API_ENDPOINTS = {
  // Bitcoin APIs
  BTC_MAINNET: 'https://blockstream.info/api',
  BTC_TESTNET: 'https://blockstream.info/testnet/api',

  // Ethereum APIs (using reliable public RPCs)
  ETH_MAINNET_RPC: 'https://ethereum.publicnode.com',
  ETH_SEPOLIA_RPC: 'https://ethereum-sepolia.publicnode.com',

  // Solana APIs — send/balance (speed-optimised)
  SOL_MAINNET_RPC: 'https://solana.publicnode.com',
  SOL_DEVNET_RPC: 'https://solana-devnet.publicnode.com',
  SOL_MAINNET_RPC_FALLBACK: 'https://api.mainnet-beta.solana.com',
  SOL_DEVNET_RPC_FALLBACK: 'https://api.devnet.solana.com',

  // Solana APIs — transaction history (archival-first, full history since genesis)
  // publicnode.com has a shallow rolling window (~10-20 sigs) so it is listed
  // last here; the official Foundation node and Ankr both hold full history.
  SOL_MAINNET_HISTORY_RPCS: [
    'https://api.mainnet-beta.solana.com',
    'https://solana.publicnode.com',
  ],
  SOL_DEVNET_HISTORY_RPCS: [
    'https://api.devnet.solana.com',
    'https://solana-devnet.publicnode.com',
  ],

  // IOTA APIs (using iota_ prefix methods)
  IOTA_MAINNET_RPC: 'https://api.mainnet.iota.cafe',
  IOTA_TESTNET_RPC: 'https://api.testnet.iota.cafe',

  // Price API
  PRICE_API: 'https://api.coingecko.com/api/v3',
};

// Encryption constants
export const PBKDF2_ITERATIONS = 600000;
export const AES_KEY_LENGTH = 256;
export const SALT_LENGTH = 16;
export const IV_LENGTH = 12;

// Storage keys
export const STORAGE_KEYS = {
  VAULT: 'ucwallet_vault', // Legacy single vault (for migration)
  VAULTS: 'ucwallet_vaults', // Multiple vaults (walletId -> EncryptedVault)
  WALLET_METADATA: 'ucwallet_wallets', // Wallet metadata list
  ACTIVE_WALLET_ID: 'ucwallet_active_wallet', // Currently active wallet ID
  THEME: 'ucwallet_theme',
  LAST_ACTIVE: 'ucwallet_last_active',
  SESSION_METADATA: 'ucwallet_session', // Session metadata in localStorage (login time, auto-lock)
};

// Auto-lock timeouts (in minutes)
export const AUTO_LOCK_TIMEOUTS = [0, 1, 5, 10, 15, 30, 60];

// Supported currencies for fiat display
export const SUPPORTED_CURRENCIES = ['USD', 'EUR', 'GBP', 'JPY', 'INR'] as const;

// Currency symbols
export const CURRENCY_SYMBOLS: Record<string, string> = {
  USD: '$',
  EUR: '€',
  GBP: '£',
  JPY: '¥',
  INR: '₹',
};

// Balance refresh interval (30 seconds)
export const BALANCE_REFRESH_INTERVAL = 30000;

// Balance cache duration (60 seconds)
export const BALANCE_CACHE_DURATION = 60000;

// Default wallet settings
export const DEFAULT_SETTINGS = {
  theme: 'system' as const,
  currency: 'USD' as const,
  autoLockTimeout: 15,
  network: 'mainnet' as const,
};

// Mnemonic word counts
export const MNEMONIC_LENGTHS = [12, 24] as const;

// File extension for wallet exports
export const WALLET_FILE_EXTENSION = '.ucwallet';

// Version for vault format
export const VAULT_VERSION = 1;
