import * as ed25519HDKey from 'ed25519-hd-key';
import { blake2b } from '@noble/hashes/blake2b';
import { bech32 } from '@scure/base';
import { IotaClient } from '@iota/iota-sdk/client';
import { Transaction } from '@iota/iota-sdk/transactions';
import { Ed25519Keypair } from '@iota/iota-sdk/keypairs/ed25519';
import type { CoinRegistryEntry, Network, Transaction as WalletTransaction, TransactionPage, TransactionResult, SendOptions } from '@/types';
import { API_ENDPOINTS } from '@/constants';

// Bech32 HRP for IOTA private keys (as used by the official IOTA SDK)
const IOTA_PRIVKEY_HRP = 'iotaprivkey';

// RPC endpoints
const rpcUrls = {
  mainnet: API_ENDPOINTS.IOTA_MAINNET_RPC,
  testnet: API_ENDPOINTS.IOTA_TESTNET_RPC,
};

/**
 * Convert a decimal amount string to nanos (integer) safely
 * Avoids floating-point precision issues with parseFloat * 1_000_000_000
 */
function toNanos(amount: string): string {
  const [whole, frac = ''] = amount.split('.');
  const paddedFrac = (frac + '000000000').slice(0, 9);
  return (BigInt(whole + paddedFrac)).toString();
}

/**
 * Get derivation path for IOTA
 * IOTA Rebased uses SLIP-0010 (Ed25519) with m/44'/4218'/account'/change'/address'
 * All path components are hardened (required by SLIP-0010 for Ed25519)
 *
 * For multiple addresses from the same mnemonic, IOTA increments the account field:
 *   Address 0: m/44'/4218'/0'/0'/0'
 *   Address 1: m/44'/4218'/1'/0'/0'
 *   Address 2: m/44'/4218'/2'/0'/0'
 *
 * This matches the official IOTA Fire Wallet behavior.
 */
function getDerivationPath(index: number, _account?: number, _change?: number): string {
  // IOTA increments the account field for different addresses (not address_index)
  const changeIndex = _change ?? 0;
  return `m/44'/4218'/${index}'/${changeIndex}'/0'`;
}

/**
 * Derive IOTA address from seed
 * IOTA Rebased uses ed25519 keys with BLAKE2b-256 hash for addresses
 * Addresses are 32 bytes, displayed as 0x-prefixed hex
 * Uses SLIP-0010 for Ed25519 key derivation
 */
async function deriveAddress(seed: Uint8Array, path: string): Promise<string> {
  const seedHex = Buffer.from(seed).toString('hex');
  const { key: privateKey } = ed25519HDKey.derivePath(path, seedHex);
  // Derive keypair via the official IOTA SDK to guarantee address format compatibility
  const keypair = Ed25519Keypair.fromSecretKey(privateKey);
  const publicKey = keypair.getPublicKey().toRawBytes();

  // IOTA address is BLAKE2b-256 hash of the ed25519 public key
  const addressBytes = blake2b(publicKey, { dkLen: 32 });

  return '0x' + Buffer.from(addressBytes).toString('hex');
}

/**
 * Derive private key for IOTA
 * Returns Bech32 encoded private key (iotaprivkey...) for wallet compatibility
 * Format: 1 byte flag (0x00 for Ed25519) + 32 bytes private key, Bech32 encoded
 * Uses @scure/base for reliable Bech32 encoding (compatible with official IOTA SDK)
 */
async function derivePrivateKey(seed: Uint8Array, path: string): Promise<string> {
  const seedHex = Buffer.from(seed).toString('hex');
  const { key: privateKey } = ed25519HDKey.derivePath(path, seedHex);

  // Create 33-byte array: flag (0x00 for Ed25519) + private key
  const flagAndKey = new Uint8Array(33);
  flagAndKey[0] = 0x00; // Ed25519 flag
  flagAndKey.set(privateKey, 1);

  // Encode as Bech32 with "iotaprivkey" HRP using audited library
  return bech32.encode(IOTA_PRIVKEY_HRP, bech32.toWords(flagAndKey));
}

/**
 * Validate IOTA address
 * IOTA addresses are 32 bytes (64 hex chars), optionally 0x-prefixed
 */
function validateAddress(address: string): boolean {
  const cleanAddress = address.startsWith('0x') ? address.slice(2) : address;

  // Must be 64 hex characters (32 bytes)
  if (cleanAddress.length !== 64) {
    return false;
  }

  return /^[0-9a-fA-F]{64}$/.test(cleanAddress);
}

/**
 * Decode IOTA private key from Bech32 or hex format
 */
function decodePrivateKey(privateKey: string): Uint8Array {
  if (privateKey.startsWith(IOTA_PRIVKEY_HRP)) {
    const decoded = bech32.decode(privateKey as `${string}1${string}`);
    const bytes = bech32.fromWords(decoded.words);
    return new Uint8Array(bytes.slice(1)); // Skip the flag byte
  }
  // Assume hex format
  return new Uint8Array(Buffer.from(privateKey, 'hex'));
}

const NANOS_PER_IOTA = BigInt('1000000000');

/**
 * Convert nanos (integer string) to decimal IOTA string safely
 * Avoids floating-point precision issues
 */
function fromNanos(nanos: string): string {
  const bigNanos = BigInt(nanos);
  const whole = (bigNanos / NANOS_PER_IOTA).toString();
  const frac = (bigNanos % NANOS_PER_IOTA).toString().padStart(9, '0');
  // Trim trailing zeros
  const trimmedFrac = frac.replace(/0+$/, '');
  return trimmedFrac ? `${whole}.${trimmedFrac}` : whole;
}

/**
 * Get balance for IOTA address using iotax_getAllBalances
 */
async function getBalance(address: string, network: Network): Promise<string> {
  try {
    const rpcUrl = rpcUrls[network];

    const response = await fetch(rpcUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        jsonrpc: '2.0',
        id: 1,
        method: 'iotax_getAllBalances',
        params: [address],
      }),
    });

    if (!response.ok) return '0';

    const data = await response.json() as { result?: Array<{ coinType: string; totalBalance: string }> };
    const balances = data.result || [];

    const iotaBalance = balances.find(
      (b) => b.coinType === '0x2::iota::IOTA' || b.coinType === '0x1::iota::IOTA'
    );

    if (iotaBalance) {
      return fromNanos(iotaBalance.totalBalance || '0');
    }

    return '0';
  } catch (error) {
    console.error('Error fetching IOTA balance:', error);
    return '0';
  }
}

/**
 * Safely parse a value as BigInt, returning BigInt(0) on failure.
 */
function safeBigInt(val: unknown): bigint {
  try {
    return BigInt(String(val ?? '0'));
  } catch {
    return BigInt(0);
  }
}

/**
 * Fetch a page of transaction blocks using a single filter.
 * cursor = RPC nextCursor string from the previous page (null for first page).
 * descending_order = true so newest transactions come first, making cursor-based
 * pagination traverse towards older history on each subsequent call.
 * Returns raw tx objects plus the RPC's nextCursor for the following page.
 */
async function fetchTxBlocks(
  rpcUrl: string,
  filter: Record<string, unknown>,
  options: Record<string, boolean>,
  limit: number,
  cursor: string | null = null,
): Promise<{ data: Record<string, unknown>[], nextCursor: string | null }> {
  try {
    const response = await fetch(rpcUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        jsonrpc: '2.0',
        id: 1,
        method: 'iotax_queryTransactionBlocks',
        params: [{ filter, options }, cursor, limit, true], // true = descending (newest first)
      }),
    });
    if (!response.ok) return { data: [], nextCursor: null };
    const data = await response.json();
    if (data.error) {
      console.error('IOTA RPC error:', data.error);
      return { data: [], nextCursor: null };
    }
    const resultData = (data.result?.data || []) as Record<string, unknown>[];
    const nextCursor = data.result?.hasNextPage ? (data.result?.nextCursor ?? null) : null;
    return { data: resultData, nextCursor };
  } catch {
    return { data: [], nextCursor: null };
  }
}

/**
 * Map a raw IOTA transaction block object to our Transaction type.
 */
function mapIotaTx(tx: Record<string, unknown>, address: string): WalletTransaction {
  const effects = tx.effects as Record<string, unknown> | undefined;
  const transaction = tx.transaction as Record<string, unknown> | undefined;
  const txData = transaction?.data as Record<string, unknown> | undefined;
  const statusObj = effects?.status as Record<string, unknown> | undefined;

  const sender = (txData?.sender as string) || address;

  const balanceChanges =
    (tx.balanceChanges as Array<Record<string, unknown>>) || [];
  const iotaChanges = balanceChanges.filter((c) => {
    const coinType = (c.coinType as string) || '';
    return coinType.toLowerCase().includes('iota');
  });

  const recipientChange = iotaChanges.find((c) => {
    const amt = safeBigInt(c.amount);
    const ownerAddr =
      ((c.owner as Record<string, unknown>)?.AddressOwner as string) || '';
    return amt > BigInt(0) && ownerAddr.toLowerCase() !== sender.toLowerCase();
  });

  let to = '';
  let amount = '0';

  if (recipientChange) {
    to =
      ((recipientChange.owner as Record<string, unknown>)?.AddressOwner as string) || '';
    const absAmt = safeBigInt(recipientChange.amount);
    amount = fromNanos((absAmt < BigInt(0) ? -absAmt : absAmt).toString());
  } else {
    const anyPositive = iotaChanges.find((c) => safeBigInt(c.amount) > BigInt(0));
    if (anyPositive) {
      to = ((anyPositive.owner as Record<string, unknown>)?.AddressOwner as string) || '';
      const absAmt = safeBigInt(anyPositive.amount);
      amount = fromNanos((absAmt < BigInt(0) ? -absAmt : absAmt).toString());
    }
  }

  const gasUsed = effects?.gasUsed as Record<string, unknown> | undefined;
  const totalGas =
    safeBigInt(gasUsed?.computationCost) +
    safeBigInt(gasUsed?.storageCost) -
    safeBigInt(gasUsed?.storageRebate);

  return {
    id: tx.digest as string,
    coinType: 'IOTA' as const,
    from: sender,
    to,
    amount,
    fee: fromNanos((totalGas > BigInt(0) ? totalGas : BigInt(0)).toString()),
    timestamp: Number(tx.timestampMs) || Date.now(),
    hash: tx.digest as string,
    status: statusObj?.status === 'success' ? 'confirmed' : 'failed' as const,
  };
}

/**
 * Get transactions for IOTA address.
 * Queries FromAddress and ToAddress separately in parallel (FromOrToAddress is
 * unsupported on public nodes), then merges and deduplicates by digest.
 *
 * cursor = JSON-serialised { from: string|null, to: string|null } holding the
 * individual RPC cursors for each filter so they advance independently.
 */
async function getTransactions(
  address: string,
  network: Network,
  cursor?: string,
  onTransaction?: (tx: WalletTransaction) => void,
): Promise<TransactionPage> {
  try {
    const rpcUrl = rpcUrls[network];
    const options = {
      showEffects: true,
      showInput: true,
      showBalanceChanges: true,
    };

    // Parse per-filter cursors from the combined cursor string
    const parsedCursor = cursor
      ? (JSON.parse(cursor) as { from: string | null; to: string | null })
      : { from: null, to: null };

    // Fetch sent and received transactions in parallel
    const [fromResult, toResult] = await Promise.all([
      fetchTxBlocks(rpcUrl, { FromAddress: address }, options, 25, parsedCursor.from),
      fetchTxBlocks(rpcUrl, { ToAddress: address }, options, 25, parsedCursor.to),
    ]);

    // Merge and deduplicate by digest
    const seen = new Set<string>();
    const merged: Record<string, unknown>[] = [];
    for (const tx of [...fromResult.data, ...toResult.data]) {
      const digest = tx.digest as string;
      if (digest && !seen.has(digest)) {
        seen.add(digest);
        merged.push(tx);
      }
    }

    const transactions = merged.map((tx) => {
      const mapped = mapIotaTx(tx, address);
      onTransaction?.(mapped);
      return mapped;
    });

    // Keep paginating as long as either filter still has more pages
    const nextFromCursor = fromResult.nextCursor;
    const nextToCursor = toResult.nextCursor;
    const nextCursor = (nextFromCursor !== null || nextToCursor !== null)
      ? JSON.stringify({ from: nextFromCursor, to: nextToCursor })
      : null;

    return { transactions, nextCursor };
  } catch (error) {
    console.error('Error fetching IOTA transactions:', error);
    return { transactions: [], nextCursor: null };
  }
}

/**
 * Fetch every IOTA coin object owned by an address via paginated getCoins.
 *
 * The SDK's default gas-payment auto-resolution only collects enough coin
 * objects to satisfy the gas budget — not the send amount. For wallets whose
 * balance is fragmented across many small coin objects this causes two classes
 * of failure:
 *   • Normal send: gas coin doesn't cover split amount → InsufficientCoinBalance
 *   • Intermittent: different RPC nodes return different object-version sets,
 *     causing object-version-mismatch rejections on some attempts.
 *
 * Setting all coin objects as explicit gas payment via tx.setGasPayment() fixes
 * both: the protocol merges every coin into the gas coin before execution, so
 * tx.gas always holds the true full balance with consistent object versions.
 */
async function fetchAllCoinRefs(
  client: IotaClient,
  owner: string,
): Promise<CoinRef[]> {
  const refs: CoinRef[] = [];
  let cursor: string | undefined = undefined;
  do {
    const page = await client.getCoins({
      owner,
      coinType: '0x2::iota::IOTA',
      cursor,
    });
    for (const coin of page.data) {
      refs.push({
        objectId: coin.coinObjectId,
        version: coin.version,
        digest: coin.digest,
      });
    }
    cursor = page.hasNextPage ? (page.nextCursor ?? undefined) : undefined;
  } while (cursor !== undefined);
  return refs;
}

type CoinRef = { objectId: string; version: string; digest: string };

/**
 * Protocol / programmable-transaction limits, with safety headroom.
 *
 * IOTA (a Sui fork) rejects a transaction whose gas payment lists more than 256
 * coin objects ("maximum number of gas payment objects is 256"). Regular object
 * inputs have a much higher ceiling (~2048), and a single command's argument
 * list is capped (~512). We therefore cap gas payment at 256 and fold any
 * remaining coins into the gas coin via chunked mergeCoins commands.
 */
const MAX_GAS_PAYMENT_COINS = 200;    // kept safely below the hard 256 gas-payment cap (boundary margin)
const MAX_MERGE_COINS_PER_TX = 1500;  // extra coins merged as inputs per tx (input-object limit ~2048)
const MERGE_ARGS_CHUNK = 500;         // source coins per mergeCoins command (argument limit ~512)

/**
 * Split coin refs into the gas-payment set and the overflow set that must be
 * folded into the gas coin via mergeCoins as regular object inputs. The
 * gas-payment set is kept below the 256-object protocol cap (with margin); the
 * chosen coins are smashed into a single gas coin whose value covers the fee.
 */
function planCoinUsage(refs: CoinRef[]): { gasPayment: CoinRef[]; toMerge: CoinRef[] } {
  return {
    gasPayment: refs.slice(0, MAX_GAS_PAYMENT_COINS),
    toMerge: refs.slice(MAX_GAS_PAYMENT_COINS),
  };
}

/**
 * Append mergeCoins commands that fold `toMerge` coins into the gas coin.
 * Chunked to stay under the per-command argument limit. After these commands
 * run, tx.gas holds the combined balance of the gas-payment coins plus every
 * merged coin — i.e. the address's full balance.
 */
function addMergeCommands(tx: Transaction, toMerge: CoinRef[]): void {
  for (let i = 0; i < toMerge.length; i += MERGE_ARGS_CHUNK) {
    const chunk = toMerge.slice(i, i + MERGE_ARGS_CHUNK);
    tx.mergeCoins(tx.gas, chunk.map((ref) => tx.objectRef(ref)));
  }
}

/**
 * Consolidate a badly-fragmented address so its coin objects fit within a
 * single transaction.
 *
 * An address that received many small payments can hold thousands of coin
 * objects — more than one transaction can reference (gas payment <=256, object
 * inputs ~2048). Each round smashes up to (MAX_GAS_PAYMENT_COINS +
 * MAX_MERGE_COINS_PER_TX) coins into a single coin, then re-fetches fresh
 * object versions. Loops until the remaining coin count fits in one tx.
 *
 * No-ops (returns the input unchanged) for the common case where the address
 * already holds few enough coins.
 */
async function consolidateCoins(
  client: IotaClient,
  keypair: Ed25519Keypair,
  senderAddress: string,
  refs: CoinRef[],
): Promise<CoinRef[]> {
  const perTx = MAX_GAS_PAYMENT_COINS + MAX_MERGE_COINS_PER_TX;
  let current = refs;
  while (current.length > perTx) {
    const batch = current.slice(0, perTx);
    const { gasPayment, toMerge } = planCoinUsage(batch);

    const tx = new Transaction();
    tx.setSender(senderAddress);
    tx.setGasPayment(gasPayment);
    addMergeCommands(tx, toMerge);

    const result = await client.signAndExecuteTransaction({
      transaction: tx,
      signer: keypair,
      options: { showEffects: true },
    });
    if (result.effects?.status?.status === 'failure') {
      throw new Error(result.effects.status.error ?? 'Coin consolidation failed');
    }

    // Wait for finality so the next fetch returns consistent, up-to-date versions.
    await client.waitForTransaction({ digest: result.digest });
    current = await fetchAllCoinRefs(client, senderAddress);
  }
  return current;
}

/**
 * Send IOTA transaction using the official @iota/iota-sdk.
 *
 * The gas payment is capped at 256 coin objects (a hard protocol limit). Any
 * coins beyond that cap are folded into the gas coin via mergeCoins as regular
 * object inputs, so tx.gas always represents the sender's true full balance
 * regardless of how many coin objects the wallet holds. Extremely fragmented
 * addresses (more coins than a single tx can reference) are consolidated first.
 *
 * Normal send (options.sendAll !== true):
 *   setGasPayment(<=256) → mergeCoins(gas, overflow) → splitCoins(gas, [amount]) → transferObjects([splitCoin], to)
 *   Sender retains balance − amount − net_gas_fee.
 *
 * Send-all (options.sendAll === true):
 *   setGasPayment(<=256) → mergeCoins(gas, overflow) → transferObjects([tx.gas], to)
 *   The protocol settles fees against the gas coin during execution; the net
 *   remainder is transferred to the recipient. Sender ends up with exactly 0.
 */
async function sendTransaction(
  privateKey: string,
  to: string,
  amount: string,
  network: Network,
  _options?: SendOptions
): Promise<TransactionResult> {
  try {
    const rpcUrl = rpcUrls[network];
    const privateKeyBytes = decodePrivateKey(privateKey);

    const keypair = Ed25519Keypair.fromSecretKey(privateKeyBytes);
    const client = new IotaClient({ url: rpcUrl });
    const senderAddress = keypair.getPublicKey().toIotaAddress();

    // Fetch all coin objects before building. The gas payment is capped at 256
    // objects (a hard protocol limit); any coins beyond that are folded into the
    // gas coin via mergeCoins so tx.gas holds the full balance with consistent
    // object versions, eliminating fragmentation and version-mismatch failures.
    const initialRefs = await fetchAllCoinRefs(client, senderAddress);
    if (initialRefs.length === 0) {
      return { success: false, error: 'No coin objects found — balance may not yet be confirmed on-chain' };
    }

    // Consolidate first if the address is fragmented beyond what one tx can hold.
    const allCoinRefs = await consolidateCoins(client, keypair, senderAddress, initialRefs);

    const { gasPayment, toMerge } = planCoinUsage(allCoinRefs);

    const tx = new Transaction();
    tx.setSender(senderAddress);
    tx.setGasPayment(gasPayment);
    // Fold coins beyond the 256 gas-payment cap into the gas coin.
    if (toMerge.length > 0) {
      addMergeCommands(tx, toMerge);
    }

    if (_options?.sendAll) {
      // Transfer the entire gas coin. Fees are settled against it during
      // execution; the net remainder goes to the recipient. No dust left.
      tx.transferObjects([tx.gas], to);
    } else {
      // Split the requested amount and transfer only that coin.
      const [sendCoin] = tx.splitCoins(tx.gas, [BigInt(toNanos(amount))]);
      tx.transferObjects([sendCoin], to);
    }

    const result = await client.signAndExecuteTransaction({
      transaction: tx,
      signer: keypair,
      options: { showEffects: true },
    });

    const status = result.effects?.status?.status;
    const txError = result.effects?.status?.error;

    if (status === 'failure') {
      throw new Error(txError ?? 'Transaction executed but failed on-chain');
    }

    return { success: true, hash: result.digest };
  } catch (error) {
    const msg = error instanceof Error ? error.message : 'Unknown error';
    let friendly = msg;

    if (msg.includes('InsufficientCoinBalance') || msg.includes('InvalidGasObject')) {
      friendly = 'Insufficient balance to cover gas fees — add more IOTA to this address';
    } else if (msg.includes('insufficient') || msg.includes('Insufficient')) {
      friendly = 'Insufficient balance for this transaction (including gas fees)';
    } else if (msg.includes('does not exist') || msg.includes('Could not find') || msg.includes('ObjectNotFound')) {
      friendly = 'Account not found on chain — please fund this address first';
    } else if (msg.includes('Invalid transaction') || msg.includes('InvalidTransactionData')) {
      friendly = 'Invalid transaction parameters';
    } else if (msg.includes('failed on-chain')) {
      friendly = msg;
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
  const baseUrl = 'https://explorer.iota.org';
  const networkParam = network === 'mainnet' ? '' : '?network=testnet';
  return `${baseUrl}/tx/${hash}${networkParam}`;
}

/**
 * Estimate the gas fee for a plain IOTA transfer (5 000 gas units) in IOTA units.
 * Uses the IotaClient SDK to get the reference gas price — this abstracts the
 * correct RPC method name for the current network version.
 *
 * Used only for the UI near-max warning threshold — a rough estimate is fine here.
 *
 * Returns null when the RPC call fails.
 */
export async function estimateIotaFee(network: Network): Promise<string | null> {
  try {
    const client = new IotaClient({ url: rpcUrls[network] });
    const refGasPrice = await client.getReferenceGasPrice();
    return fromNanos((BigInt(refGasPrice) * BigInt(5_000)).toString());
  } catch {
    return null;
  }
}

export const iotaCoin: CoinRegistryEntry = {
  symbol: 'IOTA',
  name: 'IOTA',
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
