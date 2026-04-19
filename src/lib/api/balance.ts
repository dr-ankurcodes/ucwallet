import type { CoinType, Network, BalanceResponse } from '@/types';
import { getCoin } from '@/lib/crypto/coin-registry';
import { BALANCE_CACHE_DURATION } from '@/constants';

// Cache for balance data
const balanceCache = new Map<string, { balance: string; timestamp: number }>();

/**
 * Get cache key for balance
 */
function getCacheKey(address: string, coinType: CoinType, network: Network): string {
  return `${coinType}:${network}:${address}`;
}

/**
 * Get balance for an address
 */
export async function getBalance(
  address: string,
  coinType: CoinType,
  network: Network
): Promise<BalanceResponse> {
  const cacheKey = getCacheKey(address, coinType, network);
  const cached = balanceCache.get(cacheKey);
  const now = Date.now();

  // Return cached balance if still valid
  if (cached && now - cached.timestamp < BALANCE_CACHE_DURATION) {
    return {
      balance: cached.balance,
      usdValue: 0, // Will be updated by price API
      lastUpdated: cached.timestamp,
    };
  }

  try {
    const coin = getCoin(coinType);
    const balance = await coin.getBalance(address, network);

    // Update cache
    balanceCache.set(cacheKey, { balance, timestamp: now });

    return {
      balance,
      usdValue: 0,
      lastUpdated: now,
    };
  } catch (error) {
    console.error(`Error fetching balance for ${coinType}:`, error);
    return {
      balance: '0',
      usdValue: 0,
      lastUpdated: now,
    };
  }
}

/**
 * Get balances for multiple addresses
 */
export async function getBalances(
  addresses: Array<{ address: string; coinType: CoinType }>,
  network: Network
): Promise<Map<string, BalanceResponse>> {
  const results = new Map<string, BalanceResponse>();

  await Promise.all(
    addresses.map(async ({ address, coinType }) => {
      const balance = await getBalance(address, coinType, network);
      results.set(`${coinType}:${address}`, balance);
    })
  );

  return results;
}

/**
 * Clear balance cache
 */
export function clearBalanceCache(): void {
  balanceCache.clear();
}

/**
 * Clear balance cache for specific address
 */
export function clearAddressCache(address: string, coinType: CoinType, network: Network): void {
  const cacheKey = getCacheKey(address, coinType, network);
  balanceCache.delete(cacheKey);
}
