import { Connection, Keypair, PublicKey, Transaction as SolanaTransaction, SystemProgram, LAMPORTS_PER_SOL, sendAndConfirmTransaction } from '@solana/web3.js';
import * as ed25519 from 'ed25519-hd-key';
// Note: createHDWallet and getPrivateKey are not used directly - Solana uses ed25519-hd-key
// import { createHDWallet, getPrivateKey } from '../hd-wallet';
import type { CoinRegistryEntry, Network, Transaction, TransactionResult } from '@/types';
import { API_ENDPOINTS } from '@/constants';
import bs58 from 'bs58';

// RPC endpoints with fallbacks
const rpcUrls = {
  mainnet: [API_ENDPOINTS.SOL_MAINNET_RPC, API_ENDPOINTS.SOL_MAINNET_RPC_FALLBACK],
  testnet: [API_ENDPOINTS.SOL_DEVNET_RPC, API_ENDPOINTS.SOL_DEVNET_RPC_FALLBACK],
};

/**
 * Get derivation path for Solana
 * Solana uses m/44'/501'/account'/0'
 */
function getDerivationPath(index: number): string {
  return `m/44'/501'/${index}'/0'`;
}

/**
 * Derive Solana address from seed
 */
async function deriveAddress(seed: Uint8Array, path: string): Promise<string> {
  const seedHex = Buffer.from(seed).toString('hex');
  const derivedSeed = ed25519.derivePath(path, seedHex).key;
  const keypair = Keypair.fromSeed(derivedSeed);
  return keypair.publicKey.toBase58();
}

/**
 * Derive private key for Solana
 * Returns base58 encoded private key (full keypair) for Phantom wallet compatibility
 */
async function derivePrivateKey(seed: Uint8Array, path: string): Promise<string> {
  const seedHex = Buffer.from(seed).toString('hex');
  const derivedSeed = ed25519.derivePath(path, seedHex).key;
  const keypair = Keypair.fromSeed(derivedSeed);
  // Return the full secret key as base58 (Phantom compatible format)
  return bs58.encode(keypair.secretKey);
}

/**
 * Validate Solana address
 * Note: Accepts both on-curve addresses and PDAs (Program Derived Addresses)
 * PDAs are valid addresses used by many Solana programs
 */
function validateAddress(address: string): boolean {
  try {
    // Just check if it's a valid public key format
    // Don't check isOnCurve because PDAs are valid but off-curve
    new PublicKey(address);
    return true;
  } catch {
    return false;
  }
}

/**
 * Get connection for network with fallback support
 */
async function getConnectionWithFallback(network: Network): Promise<Connection> {
  const urls = rpcUrls[network];

  for (const url of urls) {
    try {
      const connection = new Connection(url, 'confirmed');
      // Quick health check using getSlot
      await connection.getSlot();
      return connection;
    } catch {
      console.warn(`Solana RPC ${url} failed, trying fallback...`);
    }
  }

  // Return primary connection even if health check failed
  return new Connection(urls[0], 'confirmed');
}



/**
 * Get balance for Solana address with retry logic
 */
async function getBalance(address: string, network: Network): Promise<string> {
  const urls = rpcUrls[network];
  let lastError: Error | null = null;

  for (const url of urls) {
    try {
      const connection = new Connection(url, 'confirmed');
      const pubkey = new PublicKey(address);
      const balance = await connection.getBalance(pubkey);
      return (balance / LAMPORTS_PER_SOL).toFixed(9);
    } catch (error) {
      lastError = error instanceof Error ? error : new Error('Unknown error');
      console.warn(`Solana RPC ${url} failed:`, lastError.message);
    }
  }

  console.error('Error fetching Solana balance:', lastError);
  return '0';
}

/**
 * Get transactions for Solana address
 */
async function getTransactions(address: string, network: Network): Promise<Transaction[]> {
  try {
    const connection = await getConnectionWithFallback(network);
    const pubkey = new PublicKey(address);

    const signatures = await connection.getSignaturesForAddress(pubkey, {
      limit: 50,
    });

    const transactions: Transaction[] = [];

    for (const sig of signatures) {
      const tx = await connection.getParsedTransaction(sig.signature, {
        maxSupportedTransactionVersion: 0,
      });

      if (!tx || !tx.transaction.message) continue;

      const message = tx.transaction.message;
      const accountKeys = message.accountKeys;

      // Find if this is a SOL transfer
      const preBalances = tx.meta?.preBalances || [];
      const postBalances = tx.meta?.postBalances || [];

      // Find the amount transferred
      let amount = '0';
      let from = address;
      let to = '';

      for (let i = 0; i < accountKeys.length; i++) {
        const diff = preBalances[i] - postBalances[i];
        if (diff > 0) {
          from = accountKeys[i].pubkey.toBase58();
          amount = (diff / LAMPORTS_PER_SOL).toFixed(9);
        } else if (diff < 0 && accountKeys[i].pubkey.toBase58() === address) {
          amount = Math.abs(diff / LAMPORTS_PER_SOL).toFixed(9);
        }
      }

      // Find recipient
      for (let i = 0; i < accountKeys.length; i++) {
        if (postBalances[i] > preBalances[i] && accountKeys[i].pubkey.toBase58() !== from) {
          to = accountKeys[i].pubkey.toBase58();
          break;
        }
      }

      transactions.push({
        id: sig.signature,
        coinType: 'SOL' as const,
        from,
        to,
        amount,
        fee: ((tx.meta?.fee || 0) / LAMPORTS_PER_SOL).toFixed(9),
        timestamp: sig.blockTime || 0,
        hash: sig.signature,
        status: sig.confirmationStatus === 'finalized' ? 'confirmed' : 'pending' as const,
        blockNumber: tx.slot,
      });
    }

    return transactions;
  } catch (error) {
    console.error('Error fetching Solana transactions:', error);
    return [];
  }
}

/**
 * Convert a decimal amount string to lamports (integer) safely
 * Avoids floating-point precision issues with parseFloat * LAMPORTS_PER_SOL
 */
function toLamports(amount: string): number {
  const [whole, frac = ''] = amount.split('.');
  const paddedFrac = (frac + '000000000').slice(0, 9);
  return parseInt(whole + paddedFrac, 10);
}

/**
 * Send Solana transaction
 */
async function sendTransaction(
  privateKey: string,
  to: string,
  amount: string,
  network: Network
): Promise<TransactionResult> {
  try {
    const connection = await getConnectionWithFallback(network);

    // Decode the private key
    const secretKey = bs58.decode(privateKey);
    const keypair = Keypair.fromSecretKey(secretKey);

    const toPubkey = new PublicKey(to);

    const transaction = new SolanaTransaction().add(
      SystemProgram.transfer({
        fromPubkey: keypair.publicKey,
        toPubkey,
        lamports: toLamports(amount),
      })
    );

    const signature = await sendAndConfirmTransaction(
      connection,
      transaction,
      [keypair],
      {
        commitment: 'confirmed',
      }
    );

    return {
      success: true,
      hash: signature,
    };
  } catch (error) {
    const errorMessage = error instanceof Error ? error.message : 'Unknown error';
    // Extract user-friendly error message
    let friendlyMessage = errorMessage;
    if (errorMessage.includes('insufficient')) {
      friendlyMessage = 'Insufficient balance for this transaction';
    } else if (errorMessage.includes('403')) {
      friendlyMessage = 'RPC rate limited. Please try again later.';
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
  const baseUrl = 'https://explorer.solana.com';
  const cluster = network === 'mainnet' ? '' : '?cluster=devnet';
  return `${baseUrl}/tx/${hash}${cluster}`;
}

export const solanaCoin: CoinRegistryEntry = {
  symbol: 'SOL',
  name: 'Solana',
  decimals: 9,
  getDerivationPath,
  deriveAddress,
  derivePrivateKey,
  validateAddress,
  getBalance,
  getTransactions,
  sendTransaction,
  getExplorerUrl,
};
