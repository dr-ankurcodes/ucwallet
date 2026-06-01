import { ethers } from 'ethers';
import { createHDWallet, getPrivateKey } from '../hd-wallet';
import type { CoinRegistryEntry, Network, Transaction, TransactionPage, TransactionResult, SendOptions } from '@/types';
import { API_ENDPOINTS } from '@/constants';

// RPC endpoints with fallbacks
const rpcUrls = {
  mainnet: [API_ENDPOINTS.ETH_MAINNET_RPC, 'https://eth.drpc.org'],
  testnet: [API_ENDPOINTS.ETH_SEPOLIA_RPC, 'https://ethereum-sepolia.blockpi.network/v1/rpc/public'],
};

// Provider cache: re-use a known-working provider for 60 s before re-probing.
// This avoids a live getBlockNumber() health-check on every sendTransaction call.
interface ProviderCacheEntry {
  provider: ethers.JsonRpcProvider;
  expiresAt: number;
}
const providerCache: Partial<Record<Network, ProviderCacheEntry>> = {};
const PROVIDER_CACHE_TTL = 60_000; // ms

/**
 * Get derivation path for Ethereum
 */
function getDerivationPath(index: number, account: number = 0, change: number = 0): string {
  // Ethereum uses the same path for all addresses
  return `m/44'/60'/${account}'/${change}/${index}`;
}

/**
 * Derive Ethereum address from seed
 */
async function deriveAddress(seed: Uint8Array, path: string): Promise<string> {
  const hdWallet = createHDWallet(seed);
  const derived = hdWallet.derive(path);
  const privateKey = getPrivateKey(derived);

  // Use ethers to derive address from private key
  const wallet = new ethers.Wallet(Buffer.from(privateKey).toString('hex'));
  return wallet.address;
}

/**
 * Derive private key for Ethereum
 * Returns hex-encoded private key (standard format for Ethereum wallets)
 */
async function derivePrivateKey(seed: Uint8Array, path: string): Promise<string> {
  const hdWallet = createHDWallet(seed);
  const derived = hdWallet.derive(path);
  const privateKey = getPrivateKey(derived);
  return Buffer.from(privateKey).toString('hex');
}

/**
 * Validate Ethereum address
 */
function validateAddress(address: string): boolean {
  return ethers.isAddress(address);
}

/**
 * Get provider for network with fallback and TTL-based caching.
 *
 * A module-level cache stores the last known-working provider for 60 s.
 * On a cache hit the provider is returned immediately with no extra RPC call.
 * On a cache miss (first call or after TTL expiry) each URL is probed once
 * with getBlockNumber(); the first that responds is cached and returned.
 * If all probes fail, the primary URL is returned unchecked — ethers.js will
 * surface the error naturally on the actual sendTransaction call.
 */
async function getProvider(network: Network): Promise<ethers.JsonRpcProvider> {
  const now = Date.now();
  const cached = providerCache[network];
  if (cached && now < cached.expiresAt) {
    return cached.provider;
  }

  const urls = rpcUrls[network];
  for (const url of urls) {
    try {
      const provider = new ethers.JsonRpcProvider(url);
      await provider.getBlockNumber();
      providerCache[network] = { provider, expiresAt: now + PROVIDER_CACHE_TTL };
      return provider;
    } catch {
      console.warn(`Ethereum RPC ${url} failed, trying fallback...`);
    }
  }

  // All probes failed — return primary and let the caller handle the error
  const fallbackProvider = new ethers.JsonRpcProvider(urls[0]);
  providerCache[network] = { provider: fallbackProvider, expiresAt: now + PROVIDER_CACHE_TTL };
  return fallbackProvider;
}

/**
 * Get balance for Ethereum address
 */
async function getBalance(address: string, network: Network): Promise<string> {
  const urls = rpcUrls[network];
  let lastError: Error | null = null;

  for (const url of urls) {
    try {
      const provider = new ethers.JsonRpcProvider(url);
      const balance = await provider.getBalance(address);
      return ethers.formatEther(balance);
    } catch (error) {
      lastError = error instanceof Error ? error : new Error('Unknown error');
      console.warn(`Ethereum RPC ${url} failed:`, lastError.message);
    }
  }

  console.error('Error fetching Ethereum balance:', lastError);
  return '0';
}

/**
 * Get transactions for Ethereum address.
 * Uses Blockscout (no API key). cursor = page number as a string ("1", "2", …).
 */
async function getTransactions(
  address: string,
  network: Network,
  cursor?: string,
  onTransaction?: (tx: Transaction) => void,
): Promise<TransactionPage> {
  try {
    // Blockscout: open-source, no API key required, Etherscan-compatible response format
    const baseUrl = network === 'mainnet'
      ? 'https://eth.blockscout.com/api'
      : 'https://eth-sepolia.blockscout.com/api';

    const page = cursor ? parseInt(cursor, 10) : 1;
    const response = await fetch(
      `${baseUrl}?module=account&action=txlist&address=${address}&sort=desc&page=${page}&offset=25`
    );

    if (!response.ok) {
      return { transactions: [], nextCursor: null };
    }

    const data = await response.json();

    if (data.status !== '1' || !data.result || !Array.isArray(data.result)) {
      return { transactions: [], nextCursor: null };
    }

    const transactions: Transaction[] = data.result.map((tx: Record<string, string>) => {
      const mapped: Transaction = {
        id: tx.hash,
        coinType: 'ETH' as const,
        from: tx.from,
        to: tx.to,
        amount: ethers.formatEther(tx.value),
        fee: ethers.formatEther(BigInt(tx.gasUsed || '0') * BigInt(tx.gasPrice || '0')),
        timestamp: parseInt(tx.timeStamp || '0'),
        hash: tx.hash,
        status: tx.isError === '0' || tx.isError === undefined ? 'confirmed' : 'failed' as const,
        blockNumber: parseInt(tx.blockNumber || '0'),
      };
      onTransaction?.(mapped);
      return mapped;
    });

    // If we got a full page of 50, assume there may be more
    const nextCursor = data.result.length >= 25 ? String(page + 1) : null;

    return { transactions, nextCursor };
  } catch (error) {
    console.error('Error fetching Ethereum transactions:', error);
    return { transactions: [], nextCursor: null };
  }
}

/**
 * Send Ethereum transaction.
 *
 * memo is encoded as UTF-8 hex in the transaction's data field.
 * It is visible in Etherscan under "Input Data" → "UTF-8" decode.
 *
 * The provider cache is invalidated on network-level failures so the next
 * call re-probes the RPC list rather than retrying a known-broken endpoint.
 */
async function sendTransaction(
  privateKey: string,
  to: string,
  amount: string,
  network: Network,
  options?: SendOptions
): Promise<TransactionResult> {
  try {
    const provider = await getProvider(network);
    const wallet = new ethers.Wallet(privateKey.startsWith('0x') ? privateKey : '0x' + privateKey, provider);

    // Encode memo as hex data field if provided
    const memoText = options?.memo?.trim() ?? '';
    const txData = memoText ? ethers.hexlify(ethers.toUtf8Bytes(memoText)) : undefined;

    const tx = await wallet.sendTransaction({
      to,
      value: ethers.parseEther(amount),
      ...(txData ? { data: txData } : {}),
    });

    return { success: true, hash: tx.hash };
  } catch (error) {
    const msg = error instanceof Error ? error.message : 'Unknown error';
    let friendly = msg;

    if (msg.includes('insufficient funds')) {
      friendly = 'Insufficient balance for this transaction (including gas)';
    } else if (msg.includes('gas')) {
      friendly = 'Gas estimation failed — the transaction may revert';
    } else if (msg.includes('nonce')) {
      friendly = 'Nonce error — please wait for pending transactions to settle and retry';
    } else if (msg.includes('network') || msg.includes('could not detect network')) {
      delete providerCache[network];
      friendly = 'Network error — unable to reach an Ethereum RPC. Please try again.';
    } else if (msg.includes('429') || msg.includes('rate limit') || msg.includes('rate-limit')) {
      delete providerCache[network];
      friendly = 'RPC rate limited — please wait a moment and try again';
    } else if (msg.includes('rejected') || msg.includes('denied') || msg.includes('user rejected')) {
      friendly = 'Transaction rejected';
    } else if (msg.includes('replacement fee too low')) {
      friendly = 'A pending transaction with the same nonce exists — try again with a higher fee';
    } else if (msg.length > 150) {
      friendly = msg.slice(0, 147) + '...';
    }

    return { success: false, error: friendly };
  }
}

/**
 * Get explorer URL for transaction
 */
function getExplorerUrl(hash: string, network: Network): string {
  const baseUrl = network === 'mainnet'
    ? 'https://etherscan.io'
    : 'https://sepolia.etherscan.io';
  return `${baseUrl}/tx/${hash}`;
}

/**
 * Estimate the gas fee for a plain ETH transfer (21 000 gas) in ETH units.
 * Does NOT fetch the user's balance — the caller uses the locally-cached balance
 * to compute `balance - fee` for warnings and max-sendable.
 *
 * Returns null when the provider is unreachable.
 */
export async function estimateEthFee(network: Network): Promise<string | null> {
  try {
    const provider = await getProvider(network);
    const feeData = await provider.getFeeData();
    const gasPriceWei = feeData.maxFeePerGas ?? feeData.gasPrice ?? BigInt(0);
    return ethers.formatEther(BigInt(21_000) * gasPriceWei);
  } catch {
    return null;
  }
}

export const ethereumCoin: CoinRegistryEntry = {
  symbol: 'ETH',
  name: 'Ethereum',
  decimals: 18,
  getDerivationPath,
  deriveAddress,
  derivePrivateKey,
  validateAddress,
  getBalance,
  getTransactions,
  sendTransaction,
  getExplorerUrl,
};
