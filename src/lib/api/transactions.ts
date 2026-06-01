import type { CoinType, Network, Transaction, TransactionPage } from '@/types';
import { getCoin } from '@/lib/crypto/coin-registry';
import { COIN_CONFIGS } from '@/constants';

/**
 * Get transactions for an address.
 * cursor = opaque string from a previous TransactionPage.nextCursor (coin-specific format).
 * onTransaction = optional callback fired as each transaction resolves; enables
 *   progressive rendering for coins that fetch transactions serially (e.g. Solana).
 */
export async function getTransactions(
  address: string,
  coinType: CoinType,
  network: Network,
  cursor?: string,
  onTransaction?: (tx: Transaction) => void,
): Promise<TransactionPage> {
  try {
    const coin = getCoin(coinType);
    return await coin.getTransactions(address, network, cursor, onTransaction);
  } catch (error) {
    console.error(`Error fetching transactions for ${coinType}:`, error);
    return { transactions: [], nextCursor: null };
  }
}

/**
 * Get explorer URL for a transaction
 */
export function getExplorerUrl(
  hash: string,
  coinType: CoinType,
  network: Network
): string {
  const coin = getCoin(coinType);
  return coin.getExplorerUrl(hash, network);
}

/**
 * Get address explorer URL
 * Constructs the URL from coin config base explorer URLs
 */
export function getAddressExplorerUrl(
  address: string,
  coinType: CoinType,
  network: Network
): string {
  const config = COIN_CONFIGS[coinType];
  const baseUrl = network === 'mainnet' ? config.explorerUrl : config.testnetExplorerUrl;

  // Some explorers use query params for network selection
  let networkParam = '';
  if (network === 'testnet') {
    if (coinType === 'SOL') networkParam = '?cluster=devnet';
    else if (coinType === 'IOTA') networkParam = '?network=testnet';
  }

  return `${baseUrl}/address/${address}${networkParam}`;
}
