import type { PriceData, CoinType } from '@/types';
import { API_ENDPOINTS, CURRENCY_SYMBOLS } from '@/constants';

// Coin ID mapping for CoinGecko
const coinIds: Record<CoinType, string> = {
  BTC: 'bitcoin',
  ETH: 'ethereum',
  SOL: 'solana',
  IOTA: 'iota',
};

// Currency mapping for CoinGecko
const currencyIds: Record<string, string> = {
  USD: 'usd',
  EUR: 'eur',
  GBP: 'gbp',
  JPY: 'jpy',
  INR: 'inr',
};

// Cache for price data per currency
const priceCacheMap: Map<string, {
  data: PriceData;
  timestamp: number;
}> = new Map();

const PRICE_CACHE_DURATION = 60000; // 1 minute

/**
 * Fetch prices for all supported coins in a specific currency
 */
export async function fetchPrices(currency: string = 'USD'): Promise<PriceData> {
  const now = Date.now();
  const cacheKey = currency.toLowerCase();

  // Return cached prices if still valid
  const cached = priceCacheMap.get(cacheKey);
  if (cached && now - cached.timestamp < PRICE_CACHE_DURATION) {
    return cached.data;
  }

  try {
    const ids = Object.values(coinIds).join(',');
    const vsCurrency = currencyIds[currency] || 'usd';
    const response = await fetch(
      `${API_ENDPOINTS.PRICE_API}/simple/price?ids=${ids}&vs_currencies=${vsCurrency}&include_24hr_change=true`
    );

    if (!response.ok) {
      throw new Error('Failed to fetch prices');
    }

    const data = await response.json();

    // Transform to our format
    const priceData: PriceData = {};
    for (const [coinType, cgId] of Object.entries(coinIds)) {
      if (data[cgId]) {
        priceData[coinType as CoinType] = {
          usd: data[cgId][vsCurrency] || 0,
          usd_24h_change: data[cgId][`${vsCurrency}_24h_change`] || 0,
        };
      }
    }

    // Update cache
    priceCacheMap.set(cacheKey, {
      data: priceData,
      timestamp: now,
    });

    return priceData;
  } catch (error) {
    console.error('Error fetching prices:', error);
    // Return cached data if available, otherwise empty object
    return cached?.data || {};
  }
}

/**
 * Get price for a specific coin in a specific currency
 */
export async function getPrice(coinType: CoinType, currency: string = 'USD'): Promise<number> {
  const prices = await fetchPrices(currency);
  return prices[coinType]?.usd || 0;
}

/**
 * Get fiat value for an amount of a coin
 */
export async function getFiatValue(coinType: CoinType, amount: string, currency: string = 'USD'): Promise<number> {
  const price = await getPrice(coinType, currency);
  return parseFloat(amount) * price;
}

/**
 * Get all prices with formatted values
 */
export async function getAllPrices(currency: string = 'USD'): Promise<{
  prices: PriceData;
  lastUpdated: number;
}> {
  const prices = await fetchPrices(currency);
  const cacheKey = currency.toLowerCase();
  const cached = priceCacheMap.get(cacheKey);
  return {
    prices,
    lastUpdated: cached?.timestamp || Date.now(),
  };
}

/**
 * Clear all price caches
 */
export function clearPriceCache(): void {
  priceCacheMap.clear();
}

/**
 * Get currency symbol
 */
export function getCurrencySymbol(currency: string): string {
  return CURRENCY_SYMBOLS[currency] || currency;
}
