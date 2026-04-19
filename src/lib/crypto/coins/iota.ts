import * as ed25519HDKey from 'ed25519-hd-key';
import * as ed25519 from '@noble/ed25519';
import { blake2b } from '@noble/hashes/blake2b';
import { bech32 } from '@scure/base';
import type { CoinRegistryEntry, Network, Transaction, TransactionResult } from '@/types';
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
  const publicKey = await ed25519.getPublicKeyAsync(privateKey);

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

    const data = await response.json();
    const balances = data.result || [];

    const iotaBalance = balances.find(
      (b: { coinType: string }) => b.coinType === '0x2::iota::IOTA' || b.coinType === '0x1::iota::IOTA'
    );

    if (iotaBalance) {
      // Use BigInt for safe integer parsing
      return fromNanos(iotaBalance.totalBalance || '0');
    }

    return '0';
  } catch (error) {
    console.error('Error fetching IOTA balance:', error);
    return '0';
  }
}

/**
 * Get transactions for IOTA address using iotax_queryTransactionBlocks
 */
async function getTransactions(address: string, network: Network): Promise<Transaction[]> {
  try {
    const rpcUrl = rpcUrls[network];

    const response = await fetch(rpcUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        jsonrpc: '2.0',
        id: 1,
        method: 'iotax_queryTransactionBlocks',
        params: [
          {
            filter: {
              FromOrTo: {
                from: address,
                to: address,
              },
            },
            options: {
              showEffects: true,
              showInput: true,
            },
          },
          null,
          50,
          false,
        ],
      }),
    });

    if (!response.ok) return [];

    const data = await response.json();
    const txs = data.result?.data || [];

    return txs.map((tx: Record<string, unknown>) => {
      const effects = tx.effects as Record<string, unknown> | undefined;
      const transaction = tx.transaction as Record<string, unknown> | undefined;
      const txData = transaction?.data as Record<string, unknown> | undefined;
      const status = effects?.status as Record<string, unknown> | undefined;

      const from = (txData?.sender as string) || address;
      let to = '';
      let amount = '0';

      const events = effects?.events as Array<Record<string, unknown>> | undefined;
      if (events && events.length > 0) {
        const transferEvent = events.find((e) => {
          const eventType = e.type as string | undefined;
          return eventType?.includes('Transfer');
        });
        if (transferEvent) {
          to = (transferEvent.recipient as string) || '';
          amount = (transferEvent.amount as string) || '0';
        }
      }

      return {
        id: tx.digest as string,
        coinType: 'IOTA' as const,
        from,
        to,
        amount: fromNanos(amount),
        fee: fromNanos(String((effects?.gasUsed as Record<string, unknown>)?.computationCost || '0')),
        timestamp: (tx.timestampMs as number) || Date.now(),
        hash: tx.digest as string,
        status: status?.status === 'success' ? 'confirmed' : 'failed' as const,
      };
    });
  } catch (error) {
    console.error('Error fetching IOTA transactions:', error);
    return [];
  }
}

/**
 * Send IOTA transaction
 * IOTA Rebased uses similar transaction structure to Sui
 * Uses SLIP-0010 Ed25519 key derivation for signing with intent signing
 */
async function sendTransaction(
  privateKey: string,
  to: string,
  amount: string,
  network: Network
): Promise<TransactionResult> {
  try {
    const rpcUrl = rpcUrls[network];
    const privateKeyBytes = decodePrivateKey(privateKey);
    const publicKey = await ed25519.getPublicKeyAsync(privateKeyBytes);

    // Calculate sender address (BLAKE2b-256 of public key)
    const addressBytes = blake2b(publicKey, { dkLen: 32 });
    const fromAddress = '0x' + Buffer.from(addressBytes).toString('hex');

    // Get reference gas price
    const gasResponse = await fetch(rpcUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        jsonrpc: '2.0',
        id: 1,
        method: 'iotax_getReferenceGasPrice',
        params: [],
      }),
    });

    const gasData = await gasResponse.json();
    // Gas price is fetched for potential future use in fee estimation
    void gasData.result;

    // Get coin objects for the sender
    // IOTA uses object-based model - we need a specific coin object to spend
    const coinsResponse = await fetch(rpcUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        jsonrpc: '2.0',
        id: 1,
        method: 'iotax_getCoins',
        params: [
          fromAddress,
          '0x2::iota::IOTA', // coin type
          null, // cursor
          1, // limit - get first coin
        ],
      }),
    });

    const coinsData = await coinsResponse.json();
    if (coinsData.error) {
      throw new Error(coinsData.error.message || 'Failed to get coins');
    }

    const coins = coinsData.result?.data || [];
    if (coins.length === 0) {
      return {
        success: false,
        error: 'No IOTA coins found at this address. Please fund the address first.',
      };
    }

    const coinObjectId = coins[0].coinObjectId;

    // Use unsafe_transferIota for simple transfers
    // Params: signer, iotaObjectId, gasBudget, recipient, amount
    // Based on IOTA SDK: UnsafeTransferIotaParams
    const txResponse = await fetch(rpcUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        jsonrpc: '2.0',
        id: 1,
        method: 'unsafe_transferIota',
        params: [
          fromAddress, // signer address
          coinObjectId, // coin object to split/spend
          '10000000', // gasBudget
          to, // recipient address
          toNanos(amount), // amount to transfer
        ],
      }),
    });

    const txData = await txResponse.json();

    if (txData.error) {
      throw new Error(txData.error.message || txData.error.code || 'Transaction creation failed');
    }

    const txBytes = txData.result?.txBytes;
    if (!txBytes) {
      throw new Error('Failed to create transaction');
    }

    // Sign the transaction using IOTA intent signing
    // Intent = [Scope=0, Version=0, AppId=0] for TransactionData
    // Signature = ed25519_sign(blake2b(intent || txBytes, 32), privateKey)
    const txBytesBuffer = Buffer.from(txBytes, 'base64');
    const intentMessage = new Uint8Array(3 + txBytesBuffer.length);
    intentMessage[0] = 0; // Scope: TransactionData
    intentMessage[1] = 0; // Version: V0
    intentMessage[2] = 0; // AppId: Sui
    intentMessage.set(txBytesBuffer, 3);

    const digest = blake2b(intentMessage, { dkLen: 32 });
    const signatureBytes = await ed25519.signAsync(digest, privateKeyBytes);

    // Signature format: flag (0x00 for Ed25519) || signature (64 bytes) || publicKey (32 bytes)
    const signatureWithFlag = new Uint8Array(1 + signatureBytes.length + publicKey.length);
    signatureWithFlag[0] = 0x00;
    signatureWithFlag.set(signatureBytes, 1);
    signatureWithFlag.set(publicKey, 1 + signatureBytes.length);

    const signatureBase64 = Buffer.from(signatureWithFlag).toString('base64');

    // Execute the signed transaction
    const execResponse = await fetch(rpcUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        jsonrpc: '2.0',
        id: 1,
        method: 'iota_executeTransactionBlock',
        params: [
          txBytes,
          [signatureBase64],
          { showEffects: true },
        ],
      }),
    });

    const execData = await execResponse.json();

    if (execData.error) {
      throw new Error(execData.error.message || execData.error.code || 'Transaction execution failed');
    }

    // Check transaction effects status - transaction can have a digest but still fail
    const effects = execData.result?.effects;
    const status = effects?.status?.status;
    const txError = effects?.status?.error;

    if (status === 'failure') {
      throw new Error(txError || 'Transaction failed');
    }

    return {
      success: true,
      hash: execData.result?.digest || '',
    };
  } catch (error) {
    const errorMessage = error instanceof Error ? error.message : 'Unknown error';
    let friendlyMessage = errorMessage;
    if (errorMessage.includes('insufficient')) {
      friendlyMessage = 'Insufficient balance for this transaction';
    } else if (errorMessage.includes('InvalidGasObject')) {
      friendlyMessage = 'Insufficient balance for gas fees';
    } else if (errorMessage.includes('does not exist') || errorMessage.includes('Could not find')) {
      friendlyMessage = 'Account not found on chain. Please fund the address first.';
    } else if (errorMessage.includes('Invalid transaction')) {
      friendlyMessage = 'Invalid transaction parameters';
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
  const baseUrl = 'https://explorer.iota.org';
  const networkParam = network === 'mainnet' ? '' : '?network=testnet';
  return `${baseUrl}/tx/${hash}${networkParam}`;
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
