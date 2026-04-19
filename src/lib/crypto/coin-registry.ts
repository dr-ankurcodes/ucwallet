import type { CoinType, CoinRegistryEntry } from '@/types';
import { bitcoinCoin } from './coins/bitcoin';
import { ethereumCoin } from './coins/ethereum';
import { solanaCoin } from './coins/solana';
import { iotaCoin } from './coins/iota';

// Coin registry - plugin pattern for adding new coins
const coinRegistry: Record<CoinType, CoinRegistryEntry> = {
  BTC: bitcoinCoin,
  ETH: ethereumCoin,
  SOL: solanaCoin,
  IOTA: iotaCoin,
};

/**
 * Get coin configuration by symbol
 */
export function getCoin(symbol: CoinType): CoinRegistryEntry {
  const coin = coinRegistry[symbol];
  if (!coin) {
    throw new Error(`Unsupported coin: ${symbol}`);
  }
  return coin;
}

/**
 * Get all supported coins
 */
export function getSupportedCoins(): CoinType[] {
  return Object.keys(coinRegistry) as CoinType[];
}

/**
 * Check if a coin is supported
 */
export function isCoinSupported(symbol: string): symbol is CoinType {
  return symbol in coinRegistry;
}

export { coinRegistry };
