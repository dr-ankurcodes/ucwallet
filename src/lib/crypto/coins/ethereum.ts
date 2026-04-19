import { ethers } from 'ethers';
import { createHDWallet, getPrivateKey } from '../hd-wallet';
import type { CoinRegistryEntry, Network, Transaction, TransactionResult } from '@/types';
import { API_ENDPOINTS } from '@/constants';

// RPC endpoints with fallbacks
const rpcUrls = {
  mainnet: [API_ENDPOINTS.ETH_MAINNET_RPC, 'https://eth.drpc.org'],
  testnet: [API_ENDPOINTS.ETH_SEPOLIA_RPC, 'https://ethereum-sepolia.blockpi.network/v1/rpc/public'],
};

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
 * Get provider for network with fallback
 */
async function getProvider(network: Network): Promise<ethers.JsonRpcProvider> {
  const urls = rpcUrls[network];

  for (const url of urls) {
    try {
      const provider = new ethers.JsonRpcProvider(url);
      // Quick check
      await provider.getBlockNumber();
      return provider;
    } catch {
      console.warn(`Ethereum RPC ${url} failed, trying fallback...`);
    }
  }

  return new ethers.JsonRpcProvider(urls[0]);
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
 * Get transactions for Ethereum address
 * Uses Etherscan API with free tier (rate limited)
 * Users can optionally configure their own API key for higher limits
 */
async function getTransactions(address: string, network: Network): Promise<Transaction[]> {
  try {
    // Use Etherscan API (free tier - rate limited)
    // For production use, users should provide their own API key
    const baseUrl = network === 'mainnet'
      ? 'https://api.etherscan.io/api'
      : 'https://api-sepolia.etherscan.io/api';

    // Try without API key first (free tier is rate limited)
    const response = await fetch(
      `${baseUrl}?module=account&action=txlist&address=${address}&sort=desc&page=1&offset=50`
    );

    if (!response.ok) {
      return [];
    }

    const data = await response.json();

    // Etherscan returns status "0" for no transactions or errors
    // status "1" for success
    if (data.status !== '1' || !data.result || !Array.isArray(data.result)) {
      return [];
    }

    return data.result.map((tx: Record<string, string>) => ({
      id: tx.hash,
      coinType: 'ETH' as const,
      from: tx.from,
      to: tx.to,
      amount: ethers.formatEther(tx.value),
      fee: ethers.formatEther(BigInt(tx.gasUsed || '0') * BigInt(tx.gasPrice || '0')),
      timestamp: parseInt(tx.timeStamp || '0'),
      hash: tx.hash,
      status: tx.isError === '0' ? 'confirmed' : 'failed' as const,
      blockNumber: parseInt(tx.blockNumber || '0'),
    }));
  } catch (error) {
    console.error('Error fetching Ethereum transactions:', error);
    return [];
  }
}

/**
 * Send Ethereum transaction
 */
async function sendTransaction(
  privateKey: string,
  to: string,
  amount: string,
  network: Network
): Promise<TransactionResult> {
  try {
    const provider = await getProvider(network);
    const wallet = new ethers.Wallet(privateKey.startsWith('0x') ? privateKey : '0x' + privateKey, provider);

    const tx = await wallet.sendTransaction({
      to,
      value: ethers.parseEther(amount),
    });

    return {
      success: true,
      hash: tx.hash,
    };
  } catch (error) {
    const errorMessage = error instanceof Error ? error.message : 'Unknown error';
    let friendlyMessage = errorMessage;

    // Extract user-friendly error messages
    if (errorMessage.includes('insufficient funds')) {
      friendlyMessage = 'Insufficient balance for this transaction';
    } else if (errorMessage.includes('gas')) {
      friendlyMessage = 'Gas estimation failed. The transaction may fail.';
    } else if (errorMessage.includes('nonce')) {
      friendlyMessage = 'Transaction nonce error. Please try again.';
    } else if (errorMessage.includes('network')) {
      friendlyMessage = 'Network error. Please check your connection.';
    } else if (errorMessage.includes('429') || errorMessage.includes('rate limit')) {
      friendlyMessage = 'Rate limited. Please wait and try again.';
    } else if (errorMessage.includes('rejected') || errorMessage.includes('denied')) {
      friendlyMessage = 'Transaction rejected';
    } else if (errorMessage.length > 150) {
      friendlyMessage = errorMessage.slice(0, 147) + '...';
    }

    return {
      success: false,
      error: friendlyMessage,
    };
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
