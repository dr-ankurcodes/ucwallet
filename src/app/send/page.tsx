"use client";

import { useState, useEffect, useRef, Suspense, useMemo, useCallback } from "react";
import { useSearchParams } from "next/navigation";
import { Header } from "@/components/layout/header";
import { Footer } from "@/components/layout/footer";
import { ProtectedRoute } from "@/components/wallet/protected-route";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { useWalletStore } from "@/store/wallet";
import { useToast } from "@/components/ui/toast";
import { getCoin } from "@/lib/crypto/coin-registry";
import { mnemonicToSeed } from "@/lib/crypto/mnemonic";
import { truncateAddress, formatBalance, formatFiat, getConciseError, isAmountGreater } from "@/lib/utils";
import { CURRENCY_SYMBOLS } from "@/constants";
import { estimateBtcFee, estimateBtcMaxSendable, getBtcWitnessVersion } from "@/lib/crypto/coins/bitcoin";
import type { BtcFeeEstimates } from "@/lib/crypto/coins/bitcoin";
import { estimateEthFee } from "@/lib/crypto/coins/ethereum";
import { estimateSolFee } from "@/lib/crypto/coins/solana";
import { estimateIotaFee } from "@/lib/crypto/coins/iota";
import { ArrowLeft, Loader2, Send, AlertTriangle, AlertCircle, Zap, Clock, Turtle, Info } from "lucide-react";
import Link from "next/link";
import { CoinIcon } from "@/components/wallet/coin-icon";
import type { FeePriority } from "@/types";

// Static tier config — labels and icons only; amounts/times come from the API
const FEE_TIERS: { value: FeePriority; label: string; Icon: React.ElementType }[] = [
  { value: "slow",   label: "Slow",   Icon: Turtle },
  { value: "normal", label: "Normal", Icon: Clock  },
  { value: "fast",   label: "Fast",   Icon: Zap    },
];

function SendContent() {
  const searchParams = useSearchParams();
  const { activeProfile, vault } = useWalletStore();
  const toast = useToast();

  const [selectedAccountId, setSelectedAccountId] = useState<string | null>(null);
  const urlInitialized = useRef(false);
  const [toAddress, setToAddress] = useState("");
  const [amount, setAmount] = useState("");
  const [memo, setMemo] = useState("");
  const [feePriority, setFeePriority] = useState<FeePriority>("normal");
  const [isLoading, setIsLoading] = useState(false);
  const [txHash, setTxHash] = useState<string | null>(null);

  // ── Fee state ───────────────────────────────────────────────────────────────
  // BTC: per-tier estimates (UTXO-accurate on initial load, rate-only on refresh).
  // ETH / SOL / IOTA: single fee amount in native units.
  const [btcFeeEstimates, setBtcFeeEstimates] = useState<BtcFeeEstimates | null>(null);
  const [nonBtcFeeAmount, setNonBtcFeeAmount] = useState<string | null>(null);
  const [feeLoading, setFeeLoading] = useState(false);

  const accounts = useMemo(() => activeProfile?.accounts || [], [activeProfile?.accounts]);
  const network = activeProfile?.settings.network || "mainnet";
  const currency = activeProfile?.settings.currency || "USD";
  const currencySymbol = CURRENCY_SYMBOLS[currency] || currency;

  const selectedAccount = useMemo(() => {
    if (!selectedAccountId) return null;
    return accounts.find((a) => a.id === selectedAccountId) || null;
  }, [selectedAccountId, accounts]);

  const isBTC  = selectedAccount?.coinType === "BTC";
  const isIOTA = selectedAccount?.coinType === "IOTA";

  // BTC memo byte counter (UTF-8 encoded, max 80 bytes for OP_RETURN)
  const memoByteLength = useMemo(
    () => (isBTC ? new TextEncoder().encode(memo).length : 0),
    [isBTC, memo]
  );
  const memoTooLong = isBTC && memoByteLength > 80;

  // Price-per-coin derived from the cached usdValue — works for all coin types
  const pricePerCoin = useMemo(() => {
    if (!selectedAccount?.usdValue || !selectedAccount?.balance) return null;
    const bal = parseFloat(selectedAccount.balance);
    if (bal === 0) return null;
    return selectedAccount.usdValue / bal;
  }, [selectedAccount]);

  // Live fiat value of the entered amount
  const amountFiatValue = useMemo(() => {
    if (!pricePerCoin || !amount) return null;
    const amt = parseFloat(amount);
    if (isNaN(amt) || amt <= 0) return null;
    return amt * pricePerCoin;
  }, [pricePerCoin, amount]);

  // Detect if recipient address belongs to one of our own accounts
  const ownRecipientAccount = useMemo(() => {
    if (!toAddress.trim()) return null;
    return accounts.find(
      (a) => a.address.toLowerCase() === toAddress.trim().toLowerCase()
    ) ?? null;
  }, [toAddress, accounts]);

  // True when the recipient is the exact same account we're sending from
  const isSelfSend = useMemo(
    () => !!selectedAccount && !!ownRecipientAccount &&
      ownRecipientAccount.id === selectedAccount.id,
    [selectedAccount, ownRecipientAccount]
  );

  // Inline address validation — mirrors batch-send behaviour
  const isAddressValid = useMemo(() => {
    if (!selectedAccount || !toAddress.trim()) return false;
    return getCoin(selectedAccount.coinType).validateAddress(toAddress.trim());
  }, [selectedAccount, toAddress]);

  // ── Fee fetching: single fetch on account selection ─────────────────────────
  // Fee is only needed for the near-max warning threshold — not for the actual
  // send (all coins recalculate live at send time). One fetch per account/network
  // change is sufficient; a polling interval would add complexity for no benefit.
  // BTC: UTXO-aware estimate (covers all UTXOs → accurate worst-case threshold).
  // ETH/IOTA: one network call. SOL: synchronous constant, no network call.
  useEffect(() => {
    if (!selectedAccount) {
      setBtcFeeEstimates(null);
      setNonBtcFeeAmount(null);
      return;
    }

    let cancelled = false;

    const fetchFees = async () => {
      setFeeLoading(true);
      try {
        if (isBTC) {
          // Accurate UTXO-based estimate using the full balance as the target amount
          // so UTXO selection covers all UTXOs — gives a real fee, not a 1-input guess.
          const est = await estimateBtcFee(selectedAccount.address, selectedAccount.balance || "0", network, memoByteLength);
          if (!cancelled) setBtcFeeEstimates(est);
        } else if (selectedAccount.coinType === "ETH") {
          const fee = await estimateEthFee(network);
          if (!cancelled) setNonBtcFeeAmount(fee);
        } else if (selectedAccount.coinType === "SOL") {
          // SOL fee is a fixed constant — no network call required
          if (!cancelled) setNonBtcFeeAmount(estimateSolFee());
        } else if (selectedAccount.coinType === "IOTA") {
          const fee = await estimateIotaFee(network);
          if (!cancelled) setNonBtcFeeAmount(fee);
        }
      } catch {
        // Fee estimate failed — warning threshold will be unavailable
      } finally {
        if (!cancelled) setFeeLoading(false);
      }
    };

    void fetchFees();

    return () => { cancelled = true; };
  // memoByteLength deliberately excluded from deps — changing memo text shouldn't
  // trigger a UTXO re-fetch; the ≤ prefix on the label communicates it's an estimate.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedAccount?.id, isBTC, network]);

  // Approximate fee for the selected tier — drives warning threshold for all coins
  const approxFee = useMemo((): string | null => {
    if (isBTC && btcFeeEstimates) return btcFeeEstimates[feePriority].feeBTC;
    return nonBtcFeeAmount;
  }, [isBTC, btcFeeEstimates, feePriority, nonBtcFeeAmount]);

  // ── 4-case amount validation ────────────────────────────────────────────────
  // a. amount < balance - fee        → normal (no indicator)
  // b. balance - fee < amount < balance → warning (likely to fail)
  // c. amount === balance            → send-all (fee deducted at send time)
  // d. amount > balance              → error   (inline red, button disabled)
  const amountValidation = useMemo((): {
    hasError: boolean;
    hasWarning: boolean;
    isSendAll: boolean;
  } => {
    if (!selectedAccount || !amount) return { hasError: false, hasWarning: false, isSendAll: false };
    const amt = parseFloat(amount);
    if (isNaN(amt) || amt <= 0) return { hasError: false, hasWarning: false, isSendAll: false };

    // Case d: exceeds balance — impossible transaction
    if (isAmountGreater(amount, selectedAccount.balance ?? "0")) {
      return { hasError: true, hasWarning: false, isSendAll: false };
    }

    // Case c: send-all — Max button sets amount === balance as exact string
    if (amount === (selectedAccount.balance ?? "0")) {
      return { hasError: false, hasWarning: false, isSendAll: true };
    }

    // Case b: near-max — requires fee data to compute threshold
    if (approxFee !== null) {
      const bal = parseFloat(selectedAccount.balance ?? "0");
      const fee = parseFloat(approxFee);
      const threshold = bal - fee;
      if (threshold > 0 && amt > threshold) {
        return { hasError: false, hasWarning: true, isSendAll: false };
      }
    }

    // Case a: normal
    return { hasError: false, hasWarning: false, isSendAll: false };
  }, [selectedAccount, amount, approxFee]);

  // ── URL ?account= init — only on first mount ────────────────────────────────
  useEffect(() => {
    if (urlInitialized.current) return;
    const accountId = searchParams.get("account");
    if (!accountId) return;
    const account = accounts.find((a) => a.id === accountId);
    if (account) {
      setSelectedAccountId(accountId);
      urlInitialized.current = true;
    }
  }, [searchParams, accounts]);

  // ── Resolve actual send amount at execution time ────────────────────────────
  // When the user clicks Max (amount === balance), compute balance - fee so the
  // transaction doesn't fail due to insufficient funds for network fees.
  const resolveSendAmount = useCallback(async (): Promise<string | null> => {
    if (!selectedAccount) return null;
    if (!amountValidation.isSendAll) return amount;

    const bal = parseFloat(selectedAccount.balance ?? "0");
    if (bal <= 0) return null;

    if (isBTC) {
      // BTC: compute exact max using all UTXOs at send time
      return await estimateBtcMaxSendable(selectedAccount.address, network, feePriority);
    }

    if (selectedAccount.coinType === "SOL") {
      // SOL fee is a fixed constant
      const fee = parseFloat(estimateSolFee());
      const max = bal - fee;
      return max > 0 ? max.toFixed(9) : null;
    }

    if (selectedAccount.coinType === "ETH") {
      // Re-fetch fee at send time — eliminates the stale-cache race condition
      // where the cached maxFeePerGas differs from the value ethers.js fetches
      // internally during sendTransaction, causing "insufficient funds" rejections.
      // The 10% buffer absorbs last-second gas spikes; the tiny over-deduction
      // stays in the account rather than causing an on-chain rejection.
      const freshFee = await estimateEthFee(network);
      if (freshFee === null) return null;
      const feeWithBuffer = parseFloat(freshFee) * 1.1;
      const max = bal - feeWithBuffer;
      // toFixed(18) caps decimal places to ETH's 18-decimal precision.
      // Using .toString() on a float can produce >18 decimal digits for small
      // balances (e.g. 0.00007690000000000001), causing ethers to throw
      // "Too many decimals for format".
      return max > 0 ? max.toFixed(18) : null;
    }

    // IOTA send-all: the sendTransaction function uses transferObjects([tx.gas])
    // with all coin objects as explicit gas payment — no pre-computed amount
    // needed. Return the full balance as a valid non-zero placeholder.
    return selectedAccount.balance ?? "0";
  }, [selectedAccount, amount, amountValidation.isSendAll, isBTC, network, feePriority]);

  const handleSend = async () => {
    if (!selectedAccount || !vault) { toast.error("No account selected"); return; }
    if (!toAddress.trim())          { toast.error("Please enter a recipient address"); return; }
    if (!amount || parseFloat(amount) <= 0) { toast.error("Please enter a valid amount"); return; }
    if (memoTooLong)                { toast.error("Memo exceeds 80-byte OP_RETURN limit"); return; }

    const coin = getCoin(selectedAccount.coinType);

    // Warn before sending to an unknown future SegWit version (witness v2+).
    // v0 (bc1q) and v1 (bc1p Taproot) have defined spending rules; anything
    // higher has no defined spending semantics under current consensus — such
    // outputs are effectively anyone-can-spend and may be unrecoverable. A
    // confirmed send does NOT prove spendability, so we must not imply that a
    // small test transaction makes it safe.
    if (isBTC) {
      const witnessVersion = getBtcWitnessVersion(toAddress.trim());
      if (witnessVersion !== null && witnessVersion >= 2) {
        const proceed = window.confirm(
          `This is a future SegWit version (v${witnessVersion}) address.\n\n` +
          `Under current Bitcoin rules this version has no defined spending ` +
          `semantics — coins sent here go to an output that may be unspendable ` +
          `or claimable by anyone, risking PERMANENT LOSS.\n\n` +
          `Warning: a confirmed transaction does NOT prove the funds are ` +
          `recoverable. The only real test is having the recipient spend a ` +
          `small amount back out first.\n\n` +
          `Proceed anyway?`
        );
        if (!proceed) return;
      }
    }

    setIsLoading(true);
    try {
      // Resolve the actual amount to send — handles fee deduction for send-all rows
      const sendAmount = await resolveSendAmount();
      if (!sendAmount || parseFloat(sendAmount) <= 0) {
        toast.error(
          "Unable to compute send amount",
          amountValidation.isSendAll
            ? "Fee data unavailable — cannot compute max sendable. Please try again."
            : "Invalid amount."
        );
        return;
      }

      // Client-side pre-flight fee check — catches near-max amounts before they
      // hit the network and produces a clear message for all coin types.
      // (send-all rows are exempt — resolveSendAmount already deducted the fee.)
      if (!amountValidation.isSendAll && approxFee !== null) {
        const sendAmt = parseFloat(sendAmount);
        const fee     = parseFloat(approxFee);
        const balance = parseFloat(selectedAccount.balance ?? "0");
        if (sendAmt + fee > balance) {
          toast.error("Insufficient balance to cover this amount plus network fee");
          return;
        }
      }

      const seed = mnemonicToSeed(vault.mnemonic);
      const privateKey = await coin.derivePrivateKey(seed, selectedAccount.derivationPath, network);

      const result = await coin.sendTransaction(
        privateKey,
        toAddress,
        sendAmount,
        network,
        {
          memo: memo.trim() || undefined,
          feePriority: isBTC ? feePriority : undefined,
          sendAll: isIOTA && amountValidation.isSendAll,
        }
      );

      if (result.success && result.hash) {
        setTxHash(result.hash);
        toast.success("Transaction sent!", result.hash);
      } else {
        toast.error("Transaction failed", getConciseError(result.error || "Unknown error"));
      }
    } catch (error) {
      toast.error("Failed to send transaction", getConciseError(error));
    } finally {
      setIsLoading(false);
    }
  };

  const getExplorerUrl = (hash: string) => {
    if (!selectedAccount) return "#";
    return getCoin(selectedAccount.coinType).getExplorerUrl(hash, network);
  };

  /** Format a BTC fee tier label: "≤ 0.00000155 BTC · ₹12.34" */
  function formatFeeLabel(feeBTC: string): string {
    const fiat = pricePerCoin ? (parseFloat(feeBTC) * pricePerCoin).toFixed(2) : null;
    return fiat ? `≤ ${feeBTC} BTC · ${currencySymbol}${fiat}` : `≤ ${feeBTC} BTC`;
  }

  // Amount input border driven by the current validation state
  const amountInputStyle = amountValidation.hasError
    ? { borderColor: "var(--error, #ef4444)" }
    : amountValidation.hasWarning
    ? { borderColor: "#f59e0b" }
    : amountValidation.isSendAll
    ? { borderColor: "var(--accent)" }
    : {};

  return (
    <div className="flex flex-col min-h-screen">
      <Header />

      <main className="flex-1 px-4 sm:px-6 lg:px-8 py-8">
        <div className="max-w-xl mx-auto space-y-6">
          <div className="flex items-center gap-2">
            <Link href="/dashboard">
              <Button variant="ghost" size="sm">
                <ArrowLeft className="h-4 w-4 mr-2" />
                Back
              </Button>
            </Link>
          </div>

          {txHash ? (
            <Card>
              <CardHeader>
                <CardTitle>Transaction Sent!</CardTitle>
                <CardDescription>Your transaction has been broadcast to the network.</CardDescription>
              </CardHeader>
              <CardContent className="space-y-4">
                <div className="p-4 bg-green-50 dark:bg-green-950/30 rounded-lg border border-green-200 dark:border-green-800">
                  <p className="text-sm font-mono break-all text-green-800 dark:text-green-200">{txHash}</p>
                </div>
                <div className="flex gap-2">
                  <a href={getExplorerUrl(txHash)} target="_blank" rel="noopener noreferrer" className="flex-1">
                    <Button variant="outline" className="w-full">View on Explorer</Button>
                  </a>
                  <Link href="/dashboard" className="flex-1">
                    <Button className="w-full">Back to Dashboard</Button>
                  </Link>
                </div>
              </CardContent>
            </Card>
          ) : (
            <Card>
              <CardHeader>
                <CardTitle className="flex items-center gap-2">
                  <Send className="h-5 w-5" />
                  Send Crypto
                </CardTitle>
                <CardDescription>Send cryptocurrency to another address.</CardDescription>
              </CardHeader>
              <CardContent className="space-y-4">

                {/* ── Account Selection ─────────────────────────────────── */}
                <div className="space-y-2">
                  <Label>From Account</Label>
                  {selectedAccount ? (
                    <div className="p-3 rounded-lg flex items-center gap-3" style={{ backgroundColor: "var(--bg-tertiary)" }}>
                      <div className="relative h-8 w-8"><CoinIcon coinType={selectedAccount.coinType} /></div>
                      <div className="flex-1">
                        <p className="font-medium" style={{ color: "var(--text-primary)" }}>{selectedAccount.alias}</p>
                        <p className="text-sm" style={{ color: "var(--text-muted)" }}>
                          {truncateAddress(selectedAccount.address)} •{" "}
                          {formatBalance(selectedAccount.balance || "0")} {selectedAccount.coinType}
                          {selectedAccount.usdValue != null && selectedAccount.usdValue > 0 && (
                            <> · {formatFiat(selectedAccount.usdValue, currency)}</>
                          )}
                        </p>
                      </div>
                      <Button variant="ghost" size="sm" onClick={() => setSelectedAccountId(null)}>Change</Button>
                    </div>
                  ) : (
                    <div className="grid gap-2">
                      {accounts.map((account) => (
                        <button
                          key={account.id}
                          onClick={() => setSelectedAccountId(account.id)}
                          className="p-3 rounded-lg flex items-center gap-3 text-left transition-colors"
                          style={{ backgroundColor: "var(--bg-tertiary)" }}
                          onMouseEnter={(e) => e.currentTarget.style.backgroundColor = "var(--accent-hover)"}
                          onMouseLeave={(e) => e.currentTarget.style.backgroundColor = "var(--bg-tertiary)"}
                        >
                          <div className="relative h-8 w-8"><CoinIcon coinType={account.coinType} /></div>
                          <div className="flex-1">
                            <p className="font-medium" style={{ color: "var(--text-primary)" }}>{account.alias}</p>
                            <p className="text-sm" style={{ color: "var(--text-muted)" }}>
                              {truncateAddress(account.address)} •{" "}
                              {formatBalance(account.balance || "0")} {account.coinType}
                              {account.usdValue != null && account.usdValue > 0 && (
                                <> · {formatFiat(account.usdValue, currency)}</>
                              )}
                            </p>
                          </div>
                        </button>
                      ))}
                    </div>
                  )}
                </div>

                {selectedAccount && (
                  <>
                    {/* ── Recipient Address ──────────────────────────────── */}
                    <div className="space-y-2">
                      <Label htmlFor="to">Recipient Address</Label>
                      <Input
                        id="to"
                        value={toAddress}
                        onChange={(e) => setToAddress(e.target.value)}
                        placeholder={`Enter ${selectedAccount.coinType} address`}
                      />
                      {/* Inline address validation + contextual hints */}
                      {toAddress.trim().length > 0 && !isAddressValid ? (
                        <p className="text-xs text-red-500 flex items-center gap-1">
                          <AlertCircle className="h-3.5 w-3.5 shrink-0" />
                          Invalid {selectedAccount.coinType} address
                        </p>
                      ) : isSelfSend ? (
                        <div className="flex items-center gap-1.5 text-xs text-amber-600 dark:text-amber-400">
                          <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                          <span>
                            This is your own sending address — you will pay fees with no net gain.
                          </span>
                        </div>
                      ) : ownRecipientAccount ? (
                        <p className="text-xs" style={{ color: "var(--text-muted)" }}>
                          ~ {ownRecipientAccount.alias}
                        </p>
                      ) : null}
                    </div>

                    {/* ── Amount ────────────────────────────────────────── */}
                    <div className="space-y-2">
                      <Label htmlFor="amount">Amount ({selectedAccount.coinType})</Label>
                      <div className="flex gap-2">
                        <Input
                          id="amount"
                          type="text"
                          inputMode="decimal"
                          value={amount}
                          onChange={(e) => {
                            const v = e.target.value;
                            if (v === "" || /^\d*\.?\d*$/.test(v)) setAmount(v);
                          }}
                          placeholder="0.00"
                          className="flex-1"
                          style={amountInputStyle}
                        />
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={() => setAmount(selectedAccount.balance || "0")}
                          type="button"
                        >
                          Max
                        </Button>
                      </div>

                      {/* Available balance + fiat equivalent — shown first for context */}
                      {amountFiatValue != null ? (
                        <p className="text-xs" style={{ color: "var(--text-muted)" }}>
                          ≈ {formatFiat(amountFiatValue, currency)} · Available: {formatBalance(selectedAccount.balance || "0")} {selectedAccount.coinType}
                        </p>
                      ) : (
                        <p className="text-xs" style={{ color: "var(--text-muted)" }}>
                          Available: {formatBalance(selectedAccount.balance || "0")} {selectedAccount.coinType}
                        </p>
                      )}

                      {/* Inline validation messages — one at a time */}
                      {amountValidation.hasError && (
                        <p className="text-xs text-red-500 flex items-center gap-1">
                          <AlertCircle className="h-3 w-3 shrink-0" />
                          Exceeds balance
                        </p>
                      )}
                      {amountValidation.hasWarning && (
                        <p className="text-xs text-amber-500 flex items-center gap-1">
                          <AlertTriangle className="h-3 w-3 shrink-0" />
                          May leave insufficient funds for network fees — transaction is likely to fail
                        </p>
                      )}
                      {amountValidation.isSendAll && (
                        <p className="text-xs text-blue-500 dark:text-blue-400 flex items-center gap-1">
                          <Info className="h-3 w-3 shrink-0" />
                          Network fee will be deducted automatically from this amount at send time
                        </p>
                      )}
                    </div>

                    {/* ── BTC: Transaction speed selector ───────────────── */}
                    {isBTC && (
                      <div className="space-y-2">
                        <Label>Transaction Speed</Label>

                        <div className="grid grid-cols-3 gap-2">
                          {FEE_TIERS.map(({ value, label, Icon }) => {
                            const est = btcFeeEstimates?.[value];
                            const isSelected = feePriority === value;
                            return (
                              <button
                                key={value}
                                type="button"
                                onClick={() => setFeePriority(value)}
                                className="flex flex-col items-center gap-1 p-3 rounded-lg border text-sm transition-colors"
                                style={{
                                  borderColor:     isSelected ? "var(--accent)"        : "var(--border)",
                                  backgroundColor: isSelected ? "var(--accent-subtle)" : "var(--bg-secondary)",
                                  color:           isSelected ? "var(--accent)"        : "var(--text-secondary)",
                                }}
                              >
                                <Icon className="h-4 w-4" />
                                <span className="font-medium">{label}</span>

                                {est ? (
                                  <>
                                    <span className="text-xs font-mono leading-tight text-center" style={{ opacity: 0.85 }}>
                                      {formatFeeLabel(est.feeBTC)}
                                    </span>
                                    <span className="text-xs leading-tight" style={{ opacity: 0.6 }}>
                                      {est.timeLabel}
                                    </span>
                                  </>
                                ) : feeLoading ? (
                                  <span className="text-xs opacity-40">loading…</span>
                                ) : (
                                  <span className="text-xs opacity-50">—</span>
                                )}
                              </button>
                            );
                          })}
                        </div>

                        {/* Mempool-clear notice */}
                        {btcFeeEstimates?.mempoolClear && (
                          <div className="flex items-start gap-2 rounded-lg px-3 py-2 text-xs" style={{ backgroundColor: "var(--bg-tertiary)", color: "var(--text-muted)" }}>
                            <Info className="h-3.5 w-3.5 mt-0.5 shrink-0" />
                            <span>
                              *Mempool is clear — fees are identical across all tiers.
                              Any tier will confirm in the next block (~10 min).
                            </span>
                          </div>
                        )}

                        <div className="space-y-1">
                          <p className="text-xs" style={{ color: "var(--text-muted)" }}>
                            *RBF opt-in is set — third-party tools like mempool.space can fee-bump
                            a stuck transaction.
                          </p>
                        </div>
                      </div>
                    )}

                    {/* ── Memo ──────────────────────────────────────────── */}
                    {!isIOTA ? (
                      <div className="space-y-2">
                        <Label htmlFor="memo">
                          Memo{" "}
                          <span style={{ color: "var(--text-muted)", fontWeight: 400 }}>(optional)</span>
                        </Label>
                        <Input
                          id="memo"
                          value={memo}
                          onChange={(e) => setMemo(e.target.value)}
                          placeholder={
                            isBTC
                              ? "Stored as OP_RETURN on-chain (max 80 bytes)"
                              : selectedAccount.coinType === "ETH"
                              ? "Stored in the transaction data field"
                              : "Stored via Solana Memo program"
                          }
                          maxLength={isBTC ? undefined : 256}
                        />
                        {isBTC && memo.length > 0 && (
                          <p className="text-xs" style={{ color: memoTooLong ? "var(--error, #ef4444)" : "var(--text-muted)" }}>
                            {memoByteLength} / 80 bytes
                          </p>
                        )}
                      </div>
                    ) : (
                      <div
                        className="rounded-lg p-3 text-sm"
                        style={{
                          backgroundColor: "var(--bg-tertiary)",
                          color: "var(--text-muted)",
                          borderLeft: "3px solid var(--border)",
                        }}
                      >
                        Memo is not supported for IOTA — Move-based transfers do not carry an arbitrary data field.
                      </div>
                    )}

                    {/* ── Caution ───────────────────────────────────────── */}
                    <div className="bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800 rounded-lg p-3 flex gap-2">
                      <AlertTriangle className="h-5 w-5 text-amber-500 shrink-0" />
                      <p className="text-sm text-amber-800 dark:text-amber-200">
                        Double-check the recipient address. Transactions cannot be reversed once confirmed.
                      </p>
                    </div>

                    {/* ── Send button ───────────────────────────────────── */}
                    <Button
                      onClick={handleSend}
                      disabled={isLoading || !toAddress.trim() || !isAddressValid || !amount || memoTooLong || amountValidation.hasError}
                      className="w-full"
                    >
                      {isLoading ? (
                        <><Loader2 className="h-4 w-4 mr-2 animate-spin" />Sending...</>
                      ) : amountValidation.isSendAll ? (
                        <><Send className="h-4 w-4 mr-2" />Send All {selectedAccount.coinType} (fee deducted)</>
                      ) : (
                        <><Send className="h-4 w-4 mr-2" />Send {amount || "0"} {selectedAccount.coinType}</>
                      )}
                    </Button>
                  </>
                )}
              </CardContent>
            </Card>
          )}
        </div>
      </main>

      <Footer />
    </div>
  );
}

export default function SendPage() {
  return (
    <ProtectedRoute>
      <Suspense fallback={
        <div className="min-h-screen flex items-center justify-center">
          <Loader2 className="h-8 w-8 animate-spin" />
        </div>
      }>
        <SendContent />
      </Suspense>
    </ProtectedRoute>
  );
}
