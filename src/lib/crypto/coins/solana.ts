import { Connection, Keypair, PublicKey, Transaction as SolanaTransaction, TransactionInstruction, SystemProgram, LAMPORTS_PER_SOL } from '@solana/web3.js';
import * as ed25519 from 'ed25519-hd-key';
// Note: createHDWallet and getPrivateKey are not used directly - Solana uses ed25519-hd-key
// import { createHDWallet, getPrivateKey } from '../hd-wallet';
import type { CoinRegistryEntry, Network, Transaction, TransactionPage, TransactionResult, SendOptions } from '@/types';
import { API_ENDPOINTS } from '@/constants';
import bs58 from 'bs58';

// Solana Memo Program v2 — attaches a UTF-8 string to a transaction on-chain
const MEMO_PROGRAM_ID = new PublicKey('MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr');

// RPC endpoints — two separate priority lists
// Send / balance: speed-optimised (publicnode first, low latency)
const rpcUrls = {
  mainnet: [API_ENDPOINTS.SOL_MAINNET_RPC, API_ENDPOINTS.SOL_MAINNET_RPC_FALLBACK],
  testnet: [API_ENDPOINTS.SOL_DEVNET_RPC, API_ENDPOINTS.SOL_DEVNET_RPC_FALLBACK],
};

// History endpoints: archival-first (full history since genesis)
const historyRpcUrls = {
  mainnet: API_ENDPOINTS.SOL_MAINNET_HISTORY_RPCS as string[],
  testnet: API_ENDPOINTS.SOL_DEVNET_HISTORY_RPCS as string[],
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
 * Get connection optimised for transaction history queries.
 *
 * Uses an archival-first endpoint order so that getSignaturesForAddress
 * returns the full history since genesis rather than the shallow rolling
 * window offered by CDN-backed nodes like publicnode.com.
 *
 * The health check intentionally uses getSignaturesForAddress (limit 1) rather
 * than getSlot: a node can answer getSlot while still having a shallow index,
 * so we verify the index itself is reachable before committing to that node.
 */
async function getHistoryConnection(network: Network, address: string): Promise<Connection> {
  const urls = historyRpcUrls[network];
  const pubkey = new PublicKey(address);

  for (const url of urls) {
    try {
      const connection = new Connection(url, 'confirmed');
      await connection.getSignaturesForAddress(pubkey, { limit: 1 });
      return connection;
    } catch {
      console.warn(`Solana history RPC ${url} failed, trying next...`);
    }
  }

  // All health checks failed — return the first archival node anyway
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
 * Get transactions for Solana address.
 *
 * Uses getParsedTransaction with instruction-level parsing instead of
 * balance-diff heuristics. For each SystemProgram.transfer instruction we
 * read the explicit source, destination, and lamports from the parsed
 * representation — this is accurate for both sent and received transactions
 * and is unaffected by validator fee rebates, rent deposits, or program-owned
 * balance changes that previously caused the balance-diff approach to produce
 * wrong from/to/amount values or to silently drop transactions.
 *
 * cursor = last signature from the previous page (passed as `before` to
 * getSignaturesForAddress to fetch the next 25 older signatures).
 *
 * onTransaction fires immediately after each individual tx is resolved,
 * enabling progressive rendering in the history page.
 */
async function getTransactions(
  address: string,
  network: Network,
  cursor?: string,
  onTransaction?: (tx: Transaction) => void,
): Promise<TransactionPage> {
  try {
    const connection = await getHistoryConnection(network, address);
    const pubkey = new PublicKey(address);

    const signatures = await connection.getSignaturesForAddress(pubkey, {
      limit: 25,
      ...(cursor ? { before: cursor } : {}),
    });

    if (signatures.length === 0) return { transactions: [], nextCursor: null };

    const transactions: Transaction[] = [];

    for (const sig of signatures) {
      // Build a minimal transaction from the signature-index metadata first.
      // This is always available from getSignaturesForAddress regardless of
      // whether the node still holds the full transaction detail.
      const minimal: Transaction = {
        id: sig.signature,
        coinType: 'SOL' as const,
        from: '',
        to: '',
        amount: '0.000000000',
        fee: '0.000000000',
        timestamp: sig.blockTime || 0,
        hash: sig.signature,
        status: sig.err
          ? 'failed'
          : sig.confirmationStatus === 'finalized'
          ? 'confirmed'
          : 'pending',
        blockNumber: sig.slot,
      };

      try {
        const tx = await connection.getParsedTransaction(sig.signature, {
          maxSupportedTransactionVersion: 0,
        });

        if (!tx || !tx.transaction.message) {
          // Node pruned the detail — emit the minimal record so the signature
          // still appears as a row in the history table. The user can open the
          // explorer link for full details.
          onTransaction?.(minimal);
          transactions.push(minimal);
          continue;
        }

        // Find all SystemProgram.transfer instructions in this transaction.
        // This is accurate for both sent and received txs and handles
        // multi-instruction transactions correctly.
        const instructions = tx.transaction.message.instructions;

        let from = '';
        let to = '';
        let transferLamports = 0;

        for (const ix of instructions) {
          if (
            'parsed' in ix &&
            ix.program === 'system' &&
            ix.parsed?.type === 'transfer'
          ) {
            const info = ix.parsed.info as { source: string; destination: string; lamports: number };
            // Pick the instruction that involves our address as source or dest.
            if (info.source === address || info.destination === address) {
              from = info.source;
              to = info.destination;
              transferLamports = info.lamports;
              break;
            }
          }
        }

        // If no SystemProgram.transfer found (e.g. program interaction, vote tx),
        // fall back to the fee-payer as sender with zero amount so the tx still
        // appears in history rather than being silently dropped.
        if (!from) {
          const keys = tx.transaction.message.accountKeys;
          from = keys.length > 0 ? keys[0].pubkey.toBase58() : address;
          to = '';
          transferLamports = 0;
        }

        const mapped: Transaction = {
          ...minimal,
          from,
          to,
          amount: (transferLamports / LAMPORTS_PER_SOL).toFixed(9),
          fee: ((tx.meta?.fee || 0) / LAMPORTS_PER_SOL).toFixed(9),
          blockNumber: tx.slot,
        };

        onTransaction?.(mapped);
        transactions.push(mapped);
      } catch {
        // getParsedTransaction threw (network error, timeout, etc.) — still
        // emit the minimal record so no signature is silently lost.
        onTransaction?.(minimal);
        transactions.push(minimal);
      }
    }

    // Use > 0 (not === 25) because public nodes may return fewer results than
    // the requested limit due to rate-limiting or pruning, yet more history can
    // still exist. Cursor is always set when any signatures were returned;
    // pagination terminates naturally when the next call returns 0 results.
    const nextCursor = signatures.length > 0
      ? signatures[signatures.length - 1].signature
      : null;

    return { transactions, nextCursor };
  } catch (error) {
    console.error('Error fetching Solana transactions:', error);
    return { transactions: [], nextCursor: null };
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
 * Send Solana transaction.
 *
 * Uses an explicit blockhash flow instead of sendAndConfirmTransaction() so
 * there is a concrete expiry window (~60 s) rather than an indefinite hang.
 *
 * Robustness against WebSocket failures on free-tier RPCs:
 *   confirmTransaction() relies on WebSocket notifications that public nodes
 *   often drop. When that happens the SDK falls back to block-height polling
 *   and eventually throws TransactionExpiredBlockheightExceededError even
 *   though the transaction may have already been confirmed on-chain. We catch
 *   that class of error and do a final getSignatureStatus() probe; if the
 *   signature is confirmed/finalized we return success rather than a false
 *   failure.
 */
async function sendTransaction(
  privateKey: string,
  to: string,
  amount: string,
  network: Network,
  options?: SendOptions
): Promise<TransactionResult> {
  let broadcastSignature: string | null = null;

  try {
    const connection = await getConnectionWithFallback(network);

    const secretKey = bs58.decode(privateKey);
    const keypair = Keypair.fromSecretKey(secretKey);
    const toPubkey = new PublicKey(to);

    // Step 1: fetch blockhash + expiry height
    const { blockhash, lastValidBlockHeight } =
      await connection.getLatestBlockhash('confirmed');

    // Step 2: build transaction with explicit blockhash
    const transaction = new SolanaTransaction({
      feePayer: keypair.publicKey,
      recentBlockhash: blockhash,
    }).add(
      SystemProgram.transfer({
        fromPubkey: keypair.publicKey,
        toPubkey,
        lamports: toLamports(amount),
      })
    );

    // Attach memo instruction if provided (Memo Program v2)
    if (options?.memo?.trim()) {
      transaction.add(
        new TransactionInstruction({
          keys: [{ pubkey: keypair.publicKey, isSigner: true, isWritable: false }],
          programId: MEMO_PROGRAM_ID,
          data: Buffer.from(options.memo.trim(), 'utf-8'),
        })
      );
    }

    transaction.sign(keypair);

    // Step 3: broadcast — resolves with signature immediately
    broadcastSignature = await connection.sendRawTransaction(transaction.serialize(), {
      skipPreflight: false,
      preflightCommitment: 'confirmed',
    });

    // Step 4: confirm — resolves on confirmation or blockhash expiry (~60 s)
    try {
      const confirmation = await connection.confirmTransaction(
        { signature: broadcastSignature, blockhash, lastValidBlockHeight },
        'confirmed'
      );

      if (confirmation.value.err) {
        const errDetail = JSON.stringify(confirmation.value.err);
        throw new Error(`Transaction confirmed but failed on-chain: ${errDetail}`);
      }

      return { success: true, hash: broadcastSignature };
    } catch (confirmError) {
      const confirmMsg = confirmError instanceof Error ? confirmError.message : '';

      // WebSocket delivery failure on free-tier RPCs causes a false
      // "block height exceeded" / "expired" error even for confirmed txs.
      // Some public nodes also return the slot number instead of the true block
      // height, which makes confirmTransaction() declare expiry immediately upon
      // broadcast. We probe the actual on-chain status before reporting failure.
      const isExpiredError =
        confirmMsg.includes('block height exceeded') ||
        confirmMsg.includes('BlockheightBasedTransactionExpired') ||
        confirmMsg.includes('TransactionExpiredBlockheightExceededError') ||
        confirmMsg.includes('has expired') ||
        confirmMsg.includes('Blockhash not found');

      if (isExpiredError && broadcastSignature) {
        // The transaction may still be in-flight or just confirmed but not yet
        // indexed on this node. Retry the status probe up to 5 times with a 2 s
        // delay between each attempt (10 s total) to give the network time to
        // propagate and the node time to index the signature.
        const MAX_PROBES = 5;
        const PROBE_DELAY_MS = 2000;

        for (let attempt = 0; attempt < MAX_PROBES; attempt++) {
          // Wait before each probe — including the first — because the node that
          // misbehaved with getBlockHeight is likely also not yet indexed the tx.
          await new Promise((resolve) => setTimeout(resolve, PROBE_DELAY_MS));

          const status = await connection.getSignatureStatus(broadcastSignature, {
            searchTransactionHistory: true,
          });

          const sigStatus = status?.value;

          if (
            sigStatus &&
            !sigStatus.err &&
            (sigStatus.confirmationStatus === 'confirmed' ||
              sigStatus.confirmationStatus === 'finalized')
          ) {
            // Transaction IS confirmed — WebSocket / block-height check was wrong
            return { success: true, hash: broadcastSignature };
          }

          if (sigStatus?.err) {
            const errDetail = JSON.stringify(sigStatus.err);
            throw new Error(`Transaction failed on-chain: ${errDetail}`);
          }

          // null means not yet indexed — loop and try again
        }
      }

      // Re-throw for the outer catch to handle
      throw confirmError;
    }
  } catch (error) {
    const msg = error instanceof Error ? error.message : 'Unknown error';
    let friendly = msg;

    if (
      msg.includes('insufficient') ||
      msg.includes('Insufficient') ||
      // Solana SystemProgram error 0x1 = InsufficientFunds — the RPC surfaces this as
      // "custom program error: 0x1" without using the word "insufficient"
      msg.includes('custom program error: 0x1')
    ) {
      friendly = 'Insufficient balance for this transaction (including fees)';
    } else if (
      msg.includes('block height exceeded') ||
      msg.includes('has expired') ||
      msg.includes('Blockhash not found')
    ) {
      friendly = 'Transaction expired — the network was busy. Please try again.';
    } else if (msg.includes('failed on-chain')) {
      friendly = msg;
    } else if (msg.includes('403') || msg.includes('429') || msg.includes('rate limit')) {
      friendly = 'RPC rate limited — please wait a moment and try again';
    } else if (msg.includes('Invalid public key') || msg.includes('invalid public key')) {
      friendly = 'Recipient address is not a valid Solana public key';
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
  const baseUrl = 'https://explorer.solana.com';
  const cluster = network === 'mainnet' ? '' : '?cluster=devnet';
  return `${baseUrl}/tx/${hash}${cluster}`;
}

/**
 * Return the network fee for a plain SOL transfer (single-signature).
 * This is a constant — no network call needed.
 * Always 5 000 lamports = 0.000005 SOL.
 */
export function estimateSolFee(): string {
  return (5_000 / LAMPORTS_PER_SOL).toFixed(9);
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
