import * as bitcoin from 'bitcoinjs-lib';
import { ECPairFactory } from 'ecpair';
import * as ecc from '@bitcoinerlab/secp256k1';
import { createHDWallet, getPrivateKey, getPublicKey } from '../hd-wallet';
import type { CoinRegistryEntry, Network, Transaction, TransactionPage, TransactionResult, SendOptions, FeePriority } from '@/types';
import { API_ENDPOINTS } from '@/constants';

// ─── Fee estimation types ─────────────────────────────────────────────────────

export interface BtcFeeEstimate {
  /** sat/vbyte rate used */
  feeRate: number;
  /** Total fee in satoshis */
  feeSat: number;
  /** Total fee as BTC string (e.g. "0.00000155") */
  feeBTC: string;
  /** Human-readable confirmation time (derived from mempool state) */
  timeLabel: string;
}

export interface BtcFeeEstimates {
  fast:   BtcFeeEstimate;
  normal: BtcFeeEstimate;
  slow:   BtcFeeEstimate;
  /**
   * True when all three tiers have the same rate — indicates a clear mempool
   * where any transaction will confirm quickly regardless of tier chosen.
   */
  mempoolClear: boolean;
}

const ECPair = ECPairFactory(ecc);

// bitcoinjs-lib v6 makes ECC an optional dependency. Taproot (P2TR / bech32m,
// witness v1) addresses embed an x-only public key that must be validated as a
// curve point, so both address validation and building their output script
// require an ECC backend. Without this call, toOutputScript throws
// "No ECC Library provided" for any bc1p... address.
bitcoin.initEccLib(ecc);

// Bitcoin network configurations
const networks = {
  mainnet: bitcoin.networks.bitcoin,
  testnet: bitcoin.networks.testnet,
};

// ─── Internal fee-rate helper ─────────────────────────────────────────────────

interface RawFeeRates {
  fast:   number; // sat/vbyte
  normal: number;
  slow:   number;
}

/**
 * Fetch sat/vbyte rates for each tier.
 *
 * Primary source: mempool.space — provides semantic tiers (fastestFee,
 * halfHourFee, economyFee) that differentiate better than raw block targets.
 *
 * Fallback: Blockstream /fee-estimates — used when mempool.space is unreachable.
 */
async function fetchFeeRates(network: Network): Promise<RawFeeRates> {
  const mempoolBase =
    network === 'mainnet'
      ? 'https://mempool.space/api'
      : 'https://mempool.space/testnet4/api';

  try {
    const res = await fetch(`${mempoolBase}/v1/fees/recommended`, {
      signal: AbortSignal.timeout(5000),
    });
    if (!res.ok) throw new Error('mempool.space unavailable');

    const data = await res.json() as {
      fastestFee:  number;
      halfHourFee: number;
      hourFee:     number;
      economyFee:  number;
      minimumFee:  number;
    };

    return {
      fast:   Math.max(data.fastestFee,  1),
      normal: Math.max(data.halfHourFee, 1),
      slow:   Math.max(data.economyFee,  1),
    };
  } catch {
    // Fallback: Blockstream /fee-estimates (block-target keys)
    const baseUrl = network === 'mainnet' ? API_ENDPOINTS.BTC_MAINNET : API_ENDPOINTS.BTC_TESTNET;
    const res = await fetch(`${baseUrl}/fee-estimates`);
    if (!res.ok) throw new Error('Failed to fetch fee estimates');

    const rates = await res.json() as Record<string, number>;
    return {
      fast:   Math.max(rates['1']   ?? rates['2']   ?? rates['3']   ?? 5, 1),
      normal: Math.max(rates['6']   ?? rates['10']  ?? rates['20']  ?? 3, 1),
      slow:   Math.max(rates['144'] ?? rates['504'] ?? rates['1008'] ?? 1, 1),
    };
  }
}

/**
 * Convert a decimal amount string to satoshis (integer) safely
 * Avoids floating-point precision issues with parseFloat * 100000000
 */
function toSatoshis(amount: string): number {
  const [whole, frac = ''] = amount.split('.');
  const paddedFrac = (frac + '00000000').slice(0, 8);
  return parseInt(whole + paddedFrac, 10);
}

/**
 * Convert satoshis (integer) to decimal BTC string safely
 * Avoids floating-point precision issues
 */
function fromSatoshis(satoshis: number): string {
  const whole = Math.floor(satoshis / 100000000).toString();
  const frac = (satoshis % 100000000).toString().padStart(8, '0');
  // Trim trailing zeros
  const trimmedFrac = frac.replace(/0+$/, '');
  return trimmedFrac ? `${whole}.${trimmedFrac}` : whole;
}

// ─── Public fee estimation ────────────────────────────────────────────────────

/**
 * Fetch current fee rates for all three priority tiers WITHOUT fetching UTXOs.
 *
 * Returns a full `BtcFeeEstimates` object (rate, fee BTC, time label) based on
 * a 1-input P2WPKH transfer (141 vbytes).  The batch-send page uses this for
 * its per-tier display and for computing a ballpark `balance - fee` warning.
 *
 * Returns null when the rate call fails.
 */
export async function estimateBtcFeeRates(network: Network): Promise<BtcFeeEstimates | null> {
  try {
    const rates = await fetchFeeRates(network);
    const vsize1in = 141; // 1-input P2WPKH

    const fastSat   = Math.ceil(vsize1in * rates.fast);
    const normalSat = Math.ceil(vsize1in * rates.normal);
    const slowSat   = Math.ceil(vsize1in * rates.slow);
    return {
      fast:   { feeRate: rates.fast,   feeSat: fastSat,   feeBTC: fromSatoshis(fastSat),   timeLabel: '~10 min' },
      normal: { feeRate: rates.normal, feeSat: normalSat, feeBTC: fromSatoshis(normalSat), timeLabel: '~30 min' },
      slow:   { feeRate: rates.slow,   feeSat: slowSat,   feeBTC: fromSatoshis(slowSat),   timeLabel: '1–6 hrs' },
      mempoolClear: rates.fast === rates.slow,
    };
  } catch {
    return null;
  }
}

/**
 * Estimate the network fee for each priority tier before the user confirms.
 *
 * Fetches the sender's UTXOs and current fee rates in parallel, then simulates
 * UTXO selection (largest-first) to compute an accurate vsize and fee for the
 * requested amount.
 *
 * @param fromAddress   Sender's P2WPKH address
 * @param amount        Amount to send (BTC string); pass "0" for a ballpark
 * @param network       mainnet | testnet
 * @param memoByteLength  UTF-8 byte length of any OP_RETURN memo (0 = no memo)
 *
 * Returns null when UTXOs or fee rates cannot be fetched (network error).
 */
export async function estimateBtcFee(
  fromAddress: string,
  amount: string,
  network: Network,
  memoByteLength = 0,
): Promise<BtcFeeEstimates | null> {
  const baseUrl = network === 'mainnet' ? API_ENDPOINTS.BTC_MAINNET : API_ENDPOINTS.BTC_TESTNET;

  try {
    const [utxosRes, rates] = await Promise.all([
      fetch(`${baseUrl}/address/${fromAddress}/utxo`),
      fetchFeeRates(network),
    ]);

    if (!utxosRes.ok) return null;
    const utxos = await utxosRes.json() as Array<{ txid: string; vout: number; value: number }>;

    const targetSat = toSatoshis(amount) || 0;
    const sortedUtxos = [...utxos].sort((a, b) => b.value - a.value);
    const memoExtra = memoByteLength > 0 ? 11 + memoByteLength : 0;

    /** Simulate UTXO selection for a given fee rate; return the estimated fee. */
    function simulateFee(feeRate: number): number {
      if (!sortedUtxos.length) {
        // No UTXOs yet — estimate with a single-input tx
        return Math.ceil((141 + memoExtra) * feeRate);
      }

      let totalInput = 0;
      let nInputs    = 0;
      for (const utxo of sortedUtxos) {
        nInputs++;
        totalInput += utxo.value;
        const vsize = 141 + Math.max(0, nInputs - 1) * 68 + memoExtra;
        if (totalInput >= targetSat + Math.ceil(vsize * feeRate)) break;
      }
      const vsize = 141 + Math.max(0, nInputs - 1) * 68 + memoExtra;
      return Math.ceil(vsize * feeRate);
    }

    const fastSat   = simulateFee(rates.fast);
    const normalSat = simulateFee(rates.normal);
    const slowSat   = simulateFee(rates.slow);

    // Mempool is "clear" when all three tiers cost the same sat/vbyte rate
    const mempoolClear = rates.fast === rates.slow;

    // Derive time labels from mempool state rather than hardcoding
    const timeLabels = mempoolClear
      ? { fast: '~10 min', normal: '~10 min', slow: '~10 min' }
      : { fast: '~10 min', normal: '~30 min', slow:  '1–6 hrs' };

    return {
      fast:   { feeRate: rates.fast,   feeSat: fastSat,   feeBTC: fromSatoshis(fastSat),   timeLabel: timeLabels.fast   },
      normal: { feeRate: rates.normal, feeSat: normalSat, feeBTC: fromSatoshis(normalSat), timeLabel: timeLabels.normal },
      slow:   { feeRate: rates.slow,   feeSat: slowSat,   feeBTC: fromSatoshis(slowSat),   timeLabel: timeLabels.slow   },
      mempoolClear,
    };
  } catch {
    return null;
  }
}

/**
 * Get derivation path for Bitcoin
 * Uses BIP-84 Native SegWit (P2WPKH): m/84'/0'/account'/change/index
 * Produces bc1q addresses.
 */
function getDerivationPath(index: number, account: number = 0, change: number = 0): string {
  return `m/84'/0'/${account}'/${change}/${index}`;
}

/**
 * Derive Bitcoin address from seed
 * Uses BIP-84 Native SegWit (P2WPKH) - addresses start with bc1q (mainnet) or tb1q (testnet)
 */
async function deriveAddress(seed: Uint8Array, path: string, network: Network = 'mainnet'): Promise<string> {
  const hdWallet = createHDWallet(seed);
  const derived = hdWallet.derive(path);
  const publicKey = getPublicKey(derived);

  const btcNetwork = network === 'mainnet' ? networks.mainnet : networks.testnet;

  // Generate P2WPKH address (Native SegWit)
  const { address } = bitcoin.payments.p2wpkh({
    pubkey: Buffer.from(publicKey),
    network: btcNetwork,
  });

  if (!address) {
    throw new Error('Failed to derive Bitcoin address');
  }

  return address;
}

/**
 * Derive private key for Bitcoin
 * Returns WIF (Wallet Import Format) for Phantom and other wallet compatibility
 * WIF format: Base58Check encoded private key with network-specific prefix and compression flag
 */
async function derivePrivateKey(seed: Uint8Array, path: string, network: Network = 'mainnet'): Promise<string> {
  const hdWallet = createHDWallet(seed);
  const derived = hdWallet.derive(path);
  const privateKey = getPrivateKey(derived);

  const btcNetwork = network === 'mainnet' ? networks.mainnet : networks.testnet;

  // Create ECPair from private key and convert to WIF format
  const keyPair = ECPair.fromPrivateKey(Buffer.from(privateKey), {
    network: btcNetwork,
    compressed: true, // Use compressed public key (standard for modern wallets)
  });

  // WIF format is the standard for importing Bitcoin private keys
  return keyPair.toWIF();
}

/**
 * Return the SegWit witness version of a bech32/bech32m address, or null for
 * non-SegWit (legacy base58) addresses that don't have a witness version.
 *
 *   v0  → bc1q… (P2WPKH / P2WSH)
 *   v1  → bc1p… (P2TR / Taproot)
 *   v2+ → future SegWit versions with no defined spending rules yet
 *
 * Used by the UI to warn before sending to unknown future witness versions,
 * where funds could become unspendable.
 */
export function getBtcWitnessVersion(address: string): number | null {
  try {
    return bitcoin.address.fromBech32(address).version;
  } catch {
    return null;
  }
}

/**
 * Validate Bitcoin address
 */
function validateAddress(address: string): boolean {
  try {
    bitcoin.address.toOutputScript(address, networks.mainnet);
    return true;
  } catch {
    try {
      bitcoin.address.toOutputScript(address, networks.testnet);
      return true;
    } catch {
      return false;
    }
  }
}

/**
 * Get balance for Bitcoin address
 */
async function getBalance(address: string, network: Network): Promise<string> {
  const baseUrl = network === 'mainnet'
    ? API_ENDPOINTS.BTC_MAINNET
    : API_ENDPOINTS.BTC_TESTNET;

  try {
    const response = await fetch(`${baseUrl}/address/${address}`);
    if (!response.ok) throw new Error('Failed to fetch balance');

    const data = await response.json();
    // Convert from satoshis to BTC using safe integer arithmetic
    const balanceSat = data.chain_stats.funded_txo_sum - data.chain_stats.spent_txo_sum;
    return fromSatoshis(balanceSat);
  } catch (error) {
    console.error('Error fetching Bitcoin balance:', error);
    return '0';
  }
}

/**
 * Map a raw Blockstream tx object to our Transaction type.
 */
function mapBtcTx(tx: Record<string, unknown>, address: string): Transaction {
  const vin = tx.vin as Array<Record<string, unknown>>;
  const vout = tx.vout as Array<Record<string, unknown>>;

  const isOutgoing = vin.some((input) =>
    (input.prevout as Record<string, unknown>)?.scriptpubkey_address === address
  );

  let amount = '0';
  if (isOutgoing) {
    amount = vout
      .filter((output) => (output.scriptpubkey_address as string) !== address)
      .reduce((sum, output) => sum + (output.value as number), 0)
      .toString();
  } else {
    amount = vout
      .filter((output) => (output.scriptpubkey_address as string) === address)
      .reduce((sum, output) => sum + (output.value as number), 0)
      .toString();
  }

  const fromAddress = isOutgoing
    ? address
    : ((vin[0]?.prevout as Record<string, unknown>)?.scriptpubkey_address as string || '');
  const toAddress = isOutgoing
    ? (vout.find((output) => (output.scriptpubkey_address as string) !== address)
        ?.scriptpubkey_address as string || address)
    : address;

  return {
    id: tx.txid as string,
    coinType: 'BTC' as const,
    from: fromAddress,
    to: toAddress,
    amount: fromSatoshis(parseInt(amount)),
    fee: fromSatoshis(tx.fee as number || 0),
    timestamp: ((tx.status as Record<string, unknown>)?.block_time as number) || 0,
    hash: tx.txid as string,
    status: (tx.status as Record<string, unknown>)?.confirmed ? 'confirmed' : 'pending' as const,
    blockNumber: (tx.status as Record<string, unknown>)?.block_height as number,
  };
}

/**
 * Get transactions for Bitcoin address.
 * First page: GET /address/{addr}/txs (unconfirmed + last 25 confirmed).
 * Subsequent pages: GET /address/{addr}/txs/chain/{last_seen_txid} (25 confirmed before cursor).
 * cursor = last confirmed txid from previous page.
 */
async function getTransactions(
  address: string,
  network: Network,
  cursor?: string,
  onTransaction?: (tx: Transaction) => void,
): Promise<TransactionPage> {
  const baseUrl = network === 'mainnet'
    ? API_ENDPOINTS.BTC_MAINNET
    : API_ENDPOINTS.BTC_TESTNET;

  try {
    const url = cursor
      ? `${baseUrl}/address/${address}/txs/chain/${cursor}`
      : `${baseUrl}/address/${address}/txs`;

    const response = await fetch(url);
    if (!response.ok) throw new Error('Failed to fetch transactions');

    const rawTxs = await response.json() as Array<Record<string, unknown>>;

    const transactions: Transaction[] = [];
    for (const raw of rawTxs) {
      const tx = mapBtcTx(raw, address);
      transactions.push(tx);
      onTransaction?.(tx);
    }

    // Determine next cursor.
    // First page (/txs): mix of mempool + confirmed. Paginate if confirmed count >= 25.
    // Subsequent pages (/txs/chain): all confirmed. Paginate if result count >= 25.
    let nextCursor: string | null = null;
    if (!cursor) {
      const confirmedIds = rawTxs
        .filter((t) => (t.status as Record<string, unknown>)?.confirmed === true)
        .map((t) => t.txid as string);
      if (confirmedIds.length >= 25) {
        nextCursor = confirmedIds[confirmedIds.length - 1];
      }
    } else {
      if (rawTxs.length >= 25) {
        nextCursor = rawTxs[rawTxs.length - 1].txid as string;
      }
    }

    return { transactions, nextCursor };
  } catch (error) {
    console.error('Error fetching Bitcoin transactions:', error);
    return { transactions: [], nextCursor: null };
  }
}

/**
 * Send Bitcoin transaction — BIP-84 Native SegWit (P2WPKH).
 *
 * feePriority maps to Blockstream fee-estimate block targets:
 *   slow   → 144 blocks (~24 h, cheapest)
 *   normal → 6 blocks   (~1 h, default)
 *   fast   → 1 block    (~10 min, most expensive)
 *
 * memo is encoded as an OP_RETURN output (max 80 bytes, 0 value) when provided.
 * OP_RETURN outputs are unspendable and relay the memo on-chain permanently.
 * Visible in block explorers under "OP_RETURN" / "Decoded" output.
 *
 * RBF is always enabled (sequence 0xfffffffd) so stuck transactions can be
 * fee-bumped via a replacement broadcast.
 */
async function sendTransaction(
  privateKey: string,
  to: string,
  amount: string,
  network: Network,
  options?: SendOptions
): Promise<TransactionResult> {
  try {
    const btcNetwork = network === 'mainnet' ? networks.mainnet : networks.testnet;

    // Parse private key — WIF first, hex fallback
    let keyPair;
    try {
      keyPair = ECPair.fromWIF(privateKey, btcNetwork);
    } catch {
      keyPair = ECPair.fromPrivateKey(
        Buffer.from(privateKey, 'hex'),
        { network: btcNetwork, compressed: true }
      );
    }

    const signer = {
      publicKey: Buffer.from(keyPair.publicKey),
      sign: (hash: Buffer) => Buffer.from(keyPair.sign(hash)),
    };

    const p2wpkh = bitcoin.payments.p2wpkh({ pubkey: signer.publicKey, network: btcNetwork });
    const fromAddress = p2wpkh.address;
    if (!fromAddress) throw new Error('Failed to derive sender address');

    // scriptPubKey is constant for a P2WPKH address — no per-UTXO tx fetch needed
    const scriptPubKey = p2wpkh.output!;

    const baseUrl = network === 'mainnet' ? API_ENDPOINTS.BTC_MAINNET : API_ENDPOINTS.BTC_TESTNET;

    // Fetch UTXOs and fee estimates in parallel
    const [utxosResponse, rates] = await Promise.all([
      fetch(`${baseUrl}/address/${fromAddress}/utxo`),
      fetchFeeRates(network),
    ]);

    if (!utxosResponse.ok) throw new Error('Failed to fetch UTXOs from Blockstream');

    const utxos = await utxosResponse.json() as Array<{ txid: string; vout: number; value: number }>;

    if (!utxos.length) {
      return { success: false, error: 'No funds available at this address. Send some Bitcoin here first.' };
    }

    // Pick the sat/vbyte rate for the chosen priority
    const priority = options?.feePriority ?? 'normal';
    const feeRate  = rates[priority];

    // Validate memo — OP_RETURN data is limited to 80 bytes
    const memoText = options?.memo?.trim() ?? '';
    const memoBytes = memoText ? Buffer.from(memoText, 'utf-8') : null;
    if (memoBytes && memoBytes.length > 80) {
      return { success: false, error: 'Memo is too long — Bitcoin OP_RETURN is limited to 80 bytes' };
    }

    const psbt = new bitcoin.Psbt({ network: btcNetwork });
    const targetAmount = toSatoshis(amount);
    let totalInput = 0;

    // Sort UTXOs largest-first to minimise input count
    const sortedUtxos = [...utxos].sort((a, b) => b.value - a.value);

    for (const utxo of sortedUtxos) {
      psbt.addInput({
        hash: utxo.txid,
        index: utxo.vout,
        witnessUtxo: { script: scriptPubKey, value: utxo.value },
        sequence: 0xfffffffd, // RBF opt-in
      });
      totalInput += utxo.value;

      const nInputs = psbt.data.inputs.length;
      const estimatedVsize = 141 + Math.max(0, nInputs - 1) * 68 + (memoBytes ? 11 + memoBytes.length : 0);
      if (totalInput >= targetAmount + Math.ceil(estimatedVsize * feeRate)) break;
    }

    const nInputs = psbt.data.inputs.length;
    // vsize breakdown:
    //   P2WPKH 1-in-2-out: ~141 vbytes base
    //   each additional input: ~68 vbytes
    //   OP_RETURN output: 8 (value) + 1 (script length) + 1 (OP_RETURN) + 1 (push) + N (data) ≈ 11+N vbytes
    const estimatedVsize = 141 + Math.max(0, nInputs - 1) * 68 + (memoBytes ? 11 + memoBytes.length : 0);
    const estimatedFee = Math.ceil(estimatedVsize * feeRate);

    if (totalInput < targetAmount + estimatedFee) {
      return { success: false, error: 'Insufficient balance to cover this amount plus network fees' };
    }

    // Recipient output
    psbt.addOutput({ address: to, value: targetAmount });

    // Change output (above dust limit)
    const change = totalInput - targetAmount - estimatedFee;
    if (change > 546) {
      psbt.addOutput({ address: fromAddress, value: change });
    }

    // OP_RETURN memo output (0 value, unspendable)
    if (memoBytes) {
      const opReturnScript = bitcoin.script.compile([
        bitcoin.opcodes.OP_RETURN,
        memoBytes,
      ]);
      psbt.addOutput({ script: opReturnScript, value: 0 });
    }

    psbt.signAllInputs(signer);
    psbt.finalizeAllInputs();

    const finalTx = psbt.extractTransaction();
    const exactVsize = finalTx.virtualSize();
    const exactFee = totalInput - targetAmount - (change > 546 ? change : 0);
    const actualFeeRate = exactFee / exactVsize;

    if (actualFeeRate < feeRate * 0.5 || actualFeeRate > feeRate * 2) {
      console.warn(
        `BTC fee rate deviation: target=${feeRate} sat/vb actual=${actualFeeRate.toFixed(2)} sat/vb (${exactVsize} vbytes)`
      );
    }

    const broadcastResponse = await fetch(`${baseUrl}/tx`, {
      method: 'POST',
      body: finalTx.toHex(),
    });

    if (!broadcastResponse.ok) {
      const errorText = await broadcastResponse.text();
      let conciseError = errorText;
      try {
        const parsed = JSON.parse(errorText) as Record<string, string>;
        conciseError = parsed.message ?? parsed.error ?? errorText.slice(0, 120);
      } catch {
        conciseError = errorText.length > 120 ? errorText.slice(0, 117) + '...' : errorText;
      }
      return { success: false, error: `Broadcast failed: ${conciseError}` };
    }

    const txid = (await broadcastResponse.text()).trim();
    return { success: true, hash: txid };
  } catch (error) {
    const msg = error instanceof Error ? error.message : 'Unknown error';
    let friendly = msg;
    if (msg.includes('insufficient') || msg.includes('Insufficient')) {
      friendly = 'Insufficient balance for this transaction (including fees)';
    } else if (msg.includes('dust')) {
      friendly = 'Send amount is too small (below dust limit)';
    } else if (msg.includes('No funds') || msg.includes('No UTXOs')) {
      friendly = 'No funds available at this address';
    } else if (msg.includes('Invalid address') || msg.includes('invalid address')) {
      friendly = 'Recipient address is invalid';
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
  const base = network === 'mainnet'
    ? 'https://www.blockchain.com/btc'
    : 'https://www.blockchain.com/btc-testnet';
  return `${base}/tx/${hash}`;
}

/**
 * Estimate the maximum sendable BTC after network fees for a sweep/drain operation.
 *
 * Uses ALL available UTXOs as inputs (no change output needed when sending
 * everything), then computes the fee for that exact input set.
 * The existing sendTransaction fee formula is used as a conservative upper bound
 * (it assumes a 2-output tx; a real sweep has 1 output, so the actual fee will
 * be a tiny bit lower and the user ends up with slightly more — never less).
 *
 * Returns null when UTXOs or fee rates cannot be fetched, or when the balance
 * is at or below the dust limit after fees.
 */
export async function estimateBtcMaxSendable(
  address: string,
  network: Network,
  feePriority: FeePriority = 'normal',
): Promise<string | null> {
  const baseUrl = network === 'mainnet' ? API_ENDPOINTS.BTC_MAINNET : API_ENDPOINTS.BTC_TESTNET;
  try {
    const [utxosRes, rates] = await Promise.all([
      fetch(`${baseUrl}/address/${address}/utxo`),
      fetchFeeRates(network),
    ]);
    if (!utxosRes.ok) return null;
    const utxos = await utxosRes.json() as Array<{ txid: string; vout: number; value: number }>;
    if (!utxos.length) return null;

    const totalSat = utxos.reduce((sum, u) => sum + u.value, 0);
    const nInputs  = utxos.length;
    const feeRate  = rates[feePriority];

    // Conservative vsize: uses the standard 2-output formula.
    // Actual sweep tx has 1 output → true fee is a bit less, which is fine.
    const vsize  = 141 + Math.max(0, nInputs - 1) * 68;
    const feeSat = Math.ceil(vsize * feeRate);
    const maxSat = totalSat - feeSat;

    // P2WPKH dust limit is 294 sat; anything below isn't economically sendable
    if (maxSat <= 546) return null;
    return fromSatoshis(maxSat);
  } catch {
    return null;
  }
}

export const bitcoinCoin: CoinRegistryEntry = {  symbol: 'BTC',
  name: 'Bitcoin',
  decimals: 8,
  getDerivationPath,
  deriveAddress,
  derivePrivateKey,
  validateAddress,
  getBalance,
  getTransactions,
  sendTransaction,
  getExplorerUrl,
};
