import * as bitcoin from 'bitcoinjs-lib';
import { ECPairFactory } from 'ecpair';
import * as ecc from '@bitcoinerlab/secp256k1';
import { createHDWallet, getPrivateKey, getPublicKey } from '../hd-wallet';
import type { CoinRegistryEntry, Network, Transaction, TransactionResult } from '@/types';
import { API_ENDPOINTS } from '@/constants';

const ECPair = ECPairFactory(ecc);

// Bitcoin network configurations
const networks = {
  mainnet: bitcoin.networks.bitcoin,
  testnet: bitcoin.networks.testnet,
};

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
 * Get transactions for Bitcoin address
 */
async function getTransactions(address: string, network: Network): Promise<Transaction[]> {
  const baseUrl = network === 'mainnet'
    ? API_ENDPOINTS.BTC_MAINNET
    : API_ENDPOINTS.BTC_TESTNET;

  try {
    const response = await fetch(`${baseUrl}/address/${address}/txs`);
    if (!response.ok) throw new Error('Failed to fetch transactions');

    const txs = await response.json();

    return txs.map((tx: Record<string, unknown>) => {
      // Determine if this is incoming or outgoing
      const vin = tx.vin as Array<Record<string, unknown>>;
      const vout = tx.vout as Array<Record<string, unknown>>;

      const isOutgoing = vin.some((input) =>
        (input.prevout as Record<string, unknown>)?.scriptpubkey_address === address
      );

      // Calculate amount
      let amount = '0';
      if (isOutgoing) {
        amount = vout
          .filter((output) =>
            (output.scriptpubkey_address as string) !== address
          )
          .reduce((sum, output) =>
            sum + (output.value as number), 0
          ).toString();
      } else {
        amount = vout
          .filter((output) =>
            (output.scriptpubkey_address as string) === address
          )
          .reduce((sum, output) =>
            sum + (output.value as number), 0
          ).toString();
      }

      return {
        id: tx.txid as string,
        coinType: 'BTC' as const,
        from: (vin[0]?.prevout as Record<string, unknown>)?.scriptpubkey_address as string || '',
        to: address,
        amount: fromSatoshis(parseInt(amount)),
        fee: fromSatoshis(tx.fee as number || 0),
        timestamp: ((tx.status as Record<string, unknown>)?.block_time as number) || 0,
        hash: tx.txid as string,
        status: (tx.status as Record<string, unknown>)?.confirmed ? 'confirmed' : 'pending' as const,
        blockNumber: (tx.status as Record<string, unknown>)?.block_height as number,
      };
    });
  } catch (error) {
    console.error('Error fetching Bitcoin transactions:', error);
    return [];
  }
}

/**
 * Send Bitcoin transaction
 * Supports Native SegWit (P2WPKH) addresses
 */
async function sendTransaction(
  privateKey: string,
  to: string,
  amount: string,
  network: Network
): Promise<TransactionResult> {
  try {
    const btcNetwork = network === 'mainnet'
      ? networks.mainnet
      : networks.testnet;

    // Parse private key - could be WIF or hex
    let keyPair;
    try {
      // Try WIF first (Base58Check encoded, starts with K/L/5 on mainnet, c on testnet)
      keyPair = ECPair.fromWIF(privateKey, btcNetwork);
    } catch {
      // Fall back to hex format
      keyPair = ECPair.fromPrivateKey(
        Buffer.from(privateKey, 'hex'),
        { network: btcNetwork, compressed: true }
      );
    }

    // Wrap keyPair to be compatible with Signer interface
    const signer = {
      publicKey: Buffer.from(keyPair.publicKey),
      sign: (hash: Buffer) => Buffer.from(keyPair.sign(hash)),
    };

    const p2wpkh = bitcoin.payments.p2wpkh({
      pubkey: signer.publicKey,
      network: btcNetwork,
    });

    const fromAddress = p2wpkh.address;
    if (!fromAddress) {
      throw new Error('Failed to derive from address');
    }

    // Get UTXOs
    const baseUrl = network === 'mainnet'
      ? API_ENDPOINTS.BTC_MAINNET
      : API_ENDPOINTS.BTC_TESTNET;

    const utxosResponse = await fetch(`${baseUrl}/address/${fromAddress}/utxo`);
    if (!utxosResponse.ok) throw new Error('Failed to fetch UTXOs');

    const utxos = await utxosResponse.json();

    if (!utxos.length) {
      return {
        success: false,
        error: 'No funds available at this address. Please send some Bitcoin to this address first.',
      };
    }

    // Get fee estimates
    const feeResponse = await fetch(`${baseUrl}/fee-estimates`);
    const feeRates = await feeResponse.json();
    const feeRate = feeRates['6'] || 10; // 6 block confirmation

    // Build transaction using P2WPKH (Native SegWit)
    const psbt = new bitcoin.Psbt({ network: btcNetwork });

    const targetAmount = toSatoshis(amount);
    let totalInput = 0;

    for (const utxo of utxos) {
      const txResponse = await fetch(`${baseUrl}/tx/${utxo.txid}`);
      const tx = await txResponse.json();

      // Find the output script for this UTXO
      const vout = tx.vout[utxo.vout] as Record<string, unknown>;
      const scriptPubKey = Buffer.from(vout.scriptpubkey as string, 'hex');

      // For P2WPKH, use witnessUtxo (SegWit-style input)
      psbt.addInput({
        hash: utxo.txid,
        index: utxo.vout,
        witnessUtxo: {
          script: scriptPubKey,
          value: utxo.value,
        },
      });

      totalInput += utxo.value;

      // Iteratively recalculate fee estimate as inputs are added
      const estimatedVsize = 141 + Math.max(0, psbt.data.inputs.length - 1) * 68;
      const estimatedFee = Math.floor(estimatedVsize * feeRate);
      if (totalInput >= targetAmount + estimatedFee) {
        break;
      }
    }

    const amountSat = targetAmount;
    // P2WPKH fee estimate: ~141 vbytes base + ~68 vbytes per additional input
    const estimatedVsize = 141 + Math.max(0, psbt.data.inputs.length - 1) * 68;
    const estimatedFee = Math.floor(estimatedVsize * feeRate);

    if (totalInput < amountSat + estimatedFee) {
      return {
        success: false,
        error: 'Insufficient balance for this transaction (including fees)',
      };
    }

    psbt.addOutput({
      address: to,
      value: amountSat,
    });

    const change = totalInput - amountSat - estimatedFee;
    if (change > 546) { // Dust limit
      psbt.addOutput({
        address: fromAddress,
        value: change,
      });
    }

    psbt.signAllInputs(signer);
    psbt.finalizeAllInputs();

    const txHex = psbt.extractTransaction().toHex();

    // Broadcast transaction
    const broadcastResponse = await fetch(`${baseUrl}/tx`, {
      method: 'POST',
      body: txHex,
    });

    if (!broadcastResponse.ok) {
      const errorText = await broadcastResponse.text();
      // Extract concise error from broadcast response
      let conciseError = errorText;
      try {
        const parsed = JSON.parse(errorText);
        conciseError = parsed.message || parsed.error || errorText.slice(0, 100);
      } catch {
        conciseError = errorText.length > 100 ? errorText.slice(0, 97) + '...' : errorText;
      }
      return {
        success: false,
        error: `Broadcast failed: ${conciseError}`,
      };
    }

    const txid = await broadcastResponse.text();

    return {
      success: true,
      hash: txid,
    };
  } catch (error) {
    const errorMessage = error instanceof Error ? error.message : 'Unknown error';
    let friendlyMessage = errorMessage;
    if (errorMessage.includes('insufficient')) {
      friendlyMessage = 'Insufficient balance for this transaction';
    } else if (errorMessage.includes('No UTXOs')) {
      friendlyMessage = 'No funds available at this address. Please add funds first.';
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
    ? API_ENDPOINTS.BTC_MAINNET.replace('/api', '')
    : API_ENDPOINTS.BTC_TESTNET.replace('/api', '');
  return `${baseUrl}/tx/${hash}`;
}

export const bitcoinCoin: CoinRegistryEntry = {
  symbol: 'BTC',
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
