"use client";

import { useState, useEffect, useRef, Suspense, useMemo, useCallback } from "react";
import { useSearchParams, useRouter } from "next/navigation";
import { Header } from "@/components/layout/header";
import { Footer } from "@/components/layout/footer";
import { ProtectedRoute } from "@/components/wallet/protected-route";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { useWalletStore } from "@/store/wallet";
import { getCoin } from "@/lib/crypto/coin-registry";
import { mnemonicToSeed } from "@/lib/crypto/mnemonic";
import {
  truncateAddress,
  formatBalance,
  formatFiat,
  getConciseError,
  isAmountGreater,
} from "@/lib/utils";
import { COIN_TYPES, CURRENCY_SYMBOLS } from "@/constants";
import { estimateBtcFeeRates, estimateBtcMaxSendable, getBtcWitnessVersion } from "@/lib/crypto/coins/bitcoin";
import type { BtcFeeEstimates } from "@/lib/crypto/coins/bitcoin";
import { estimateEthFee } from "@/lib/crypto/coins/ethereum";
import { estimateSolFee } from "@/lib/crypto/coins/solana";
import { estimateIotaFee } from "@/lib/crypto/coins/iota";
import {
  ArrowLeft,
  ArrowRight,
  ArrowUpToLine,
  Loader2,
  AlertTriangle,
  AlertCircle,
  CheckCircle2,
  XCircle,
  Clock,
  Zap,
  Turtle,
  Info,
  RotateCcw,
  Layers,
  Square,
  CheckSquare,
} from "lucide-react";
import Link from "next/link";
import { CoinIcon } from "@/components/wallet/coin-icon";
import type { CoinType, Account, FeePriority } from "@/types";

// ── Types ────────────────────────────────────────────────────────────────────

type SweepStep = "setup" | "confirm" | "execute" | "results";
type TxStatus = "pending" | "sending" | "success" | "failed";

interface SweepRow {
  account: Account;
  selected: boolean;
  /** Amount the user typed. Equal to account.balance means "send all minus fee". */
  amount: string;
}

interface SweepResult {
  accountId: string;
  alias: string;
  address: string;
  coinType: CoinType;
  /** The amount that was actually attempted (may be adjusted from original for send-all rows). */
  amount: string;
  status: TxStatus;
  txHash?: string;
  error?: string;
}

// ── Fee cache ────────────────────────────────────────────────────────────────

interface FeeCache {
  /** BTC: full per-tier estimates (rate + feeBTC + time label) */
  btcRates: BtcFeeEstimates | null;
  /** ETH / SOL / IOTA: single-transfer fee in native units */
  feeAmount: string | null;
  loading: boolean;
}

// ── Fee tier config ───────────────────────────────────────────────────────────

const FEE_TIERS: { value: FeePriority; label: string; Icon: React.ElementType }[] = [
  { value: "slow",   label: "Slow",   Icon: Turtle },
  { value: "normal", label: "Normal", Icon: Clock  },
  { value: "fast",   label: "Fast",   Icon: Zap    },
];

// ── Main component ────────────────────────────────────────────────────────────

function BatchSendContent() {
  const searchParams = useSearchParams();
  const router = useRouter();
  const { activeProfile, vault } = useWalletStore();

  const accounts = useMemo(() => activeProfile?.accounts || [], [activeProfile?.accounts]);
  const network = activeProfile?.settings.network || "mainnet";
  const currency = activeProfile?.settings.currency || "USD";
  const currencySymbol = CURRENCY_SYMBOLS[currency] || "$";

  const availableCoins = useMemo(
    () => COIN_TYPES.filter(c => accounts.some(a => a.coinType === c)),
    [accounts]
  );

  const urlCoin = searchParams.get("coin") as CoinType | null;
  const [selectedCoin, setSelectedCoin] = useState<CoinType>(() => {
    if (urlCoin && COIN_TYPES.includes(urlCoin) && accounts.some(a => a.coinType === urlCoin)) {
      return urlCoin;
    }
    return availableCoins[0] ?? "BTC";
  });

  const [step, setStep] = useState<SweepStep>("setup");
  const [destination, setDestination] = useState("");
  const [rows, setRows] = useState<SweepRow[]>([]);
  const [feePriority, setFeePriority] = useState<FeePriority>("normal");
  const [results, setResults] = useState<SweepResult[]>([]);
  const [isExecuting, setIsExecuting] = useState(false);

  // Fee cache — fetched once on coin / network change. No interval refresh:
  // fee is only used for the per-row warning threshold; all coins recalculate
  // live at execution time, so staleness has no effect on the actual send.
  const [feeCache, setFeeCache] = useState<FeeCache>({
    btcRates: null,
    feeAmount: null,
    loading: false,
  });

  const isExecutingRef = useRef(false);

  // ── Fee fetch: single fetch whenever selectedCoin / network changes ──────────

  useEffect(() => {
    let cancelled = false;

    const fetchFees = async () => {
      setFeeCache({ btcRates: null, feeAmount: null, loading: true });
      try {
        if (selectedCoin === "BTC") {
          const rates = await estimateBtcFeeRates(network);
          if (!cancelled) setFeeCache({ btcRates: rates, feeAmount: null, loading: false });
        } else if (selectedCoin === "ETH") {
          const fee = await estimateEthFee(network);
          if (!cancelled) setFeeCache({ btcRates: null, feeAmount: fee, loading: false });
        } else if (selectedCoin === "SOL") {
          if (!cancelled) setFeeCache({ btcRates: null, feeAmount: estimateSolFee(), loading: false });
        } else if (selectedCoin === "IOTA") {
          const fee = await estimateIotaFee(network);
          if (!cancelled) setFeeCache({ btcRates: null, feeAmount: fee, loading: false });
        }
      } catch {
        if (!cancelled) setFeeCache(prev => ({ ...prev, loading: false }));
      }
    };

    void fetchFees();

    return () => { cancelled = true; };
  }, [selectedCoin, network]);

  // ── Effect 1: init rows when coin changes ────────────────────────────────

  useEffect(() => {
    const coinAccounts = accounts.filter(a => a.coinType === selectedCoin);
    setRows(coinAccounts.map(account => ({ account, selected: false, amount: "" })));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedCoin]);

  // ── Effect 2: sync fresh balance/usdValue without wiping user state ───────

  useEffect(() => {
    setRows(prev =>
      prev.map(row => {
        const updated = accounts.find(a => a.id === row.account.id);
        return updated ? { ...row, account: updated } : row;
      })
    );
  }, [accounts]);

  // ── beforeunload guard ────────────────────────────────────────────────────

  useEffect(() => {
    const guard = (e: BeforeUnloadEvent) => {
      if (!isExecutingRef.current) return;
      e.preventDefault();
      e.returnValue = "";
    };
    window.addEventListener("beforeunload", guard);
    return () => window.removeEventListener("beforeunload", guard);
  }, []);

  // ── Approx fee for the selected tier (used for warning threshold) ─────────

  const approxFee = useMemo((): string | null => {
    if (selectedCoin === "BTC" && feeCache.btcRates) {
      return feeCache.btcRates[feePriority]?.feeBTC ?? null;
    }
    return feeCache.feeAmount ?? null;
  }, [selectedCoin, feeCache, feePriority]);

  // ── True if this row is a "send-all" row (amount === full balance) ────────

  const isSendAll = useCallback((row: SweepRow): boolean => {
    if (!row.amount || !row.account.balance) return false;
    return row.amount === row.account.balance;
  }, []);

  // ── Per-row fiat value ────────────────────────────────────────────────────

  const rowFiatValue = useCallback((row: SweepRow): number | null => {
    if (!row.account.usdValue || !row.account.balance) return null;
    const bal = parseFloat(row.account.balance);
    if (bal <= 0) return null;
    const amt = parseFloat(row.amount);
    if (isNaN(amt) || amt <= 0) return null;
    return (row.account.usdValue / bal) * amt;
  }, []);

  // ── Per-row validation ────────────────────────────────────────────────────
  // Three cases:
  //   error:   amount > balance (impossible transaction)
  //   warning: balance - fee < amount < balance (likely insufficient for fee)
  //   sendAll: amount === balance (fee handled at execution time — no warning)

  const getRowValidation = useCallback((row: SweepRow): {
    hasError: boolean;
    hasWarning: boolean;
    isSendAllRow: boolean;
  } => {
    if (!row.selected || !row.amount) return { hasError: false, hasWarning: false, isSendAllRow: false };
    const amt = parseFloat(row.amount);
    if (isNaN(amt) || amt <= 0) return { hasError: false, hasWarning: false, isSendAllRow: false };

    if (isAmountGreater(row.amount, row.account.balance ?? "0")) {
      return { hasError: true, hasWarning: false, isSendAllRow: false };
    }

    if (isSendAll(row)) {
      return { hasError: false, hasWarning: false, isSendAllRow: true };
    }

    if (approxFee !== null) {
      const bal = parseFloat(row.account.balance ?? "0");
      const fee = parseFloat(approxFee);
      const threshold = bal - fee;
      if (threshold > 0 && amt > threshold) {
        return { hasError: false, hasWarning: true, isSendAllRow: false };
      }
    }

    return { hasError: false, hasWarning: false, isSendAllRow: false };
  }, [approxFee, isSendAll]);

  // ── Derived values ────────────────────────────────────────────────────────

  const isBTC = selectedCoin === "BTC";

  const coinAccounts = useMemo(
    () => accounts.filter(a => a.coinType === selectedCoin),
    [accounts, selectedCoin]
  );

  const selectedRows = useMemo(
    () => rows.filter(r => r.selected && parseFloat(r.amount) > 0),
    [rows]
  );

  const totalAmount = useMemo(
    () => selectedRows.reduce((sum, r) => sum + parseFloat(r.amount), 0),
    [selectedRows]
  );

  const totalUsdValue = useMemo(() => {
    const values = selectedRows.map(r => rowFiatValue(r));
    if (values.every(v => v === null)) return null;
    return values.reduce<number>((sum, v) => sum + (v ?? 0), 0);
  }, [selectedRows, rowFiatValue]);

  const hasAmountError = useMemo(
    () => rows.some(r => r.selected && getRowValidation(r).hasError),
    [rows, getRowValidation]
  );

  const hasAmountWarning = useMemo(
    () => rows.some(r => r.selected && getRowValidation(r).hasWarning),
    [rows, getRowValidation]
  );

  // BTC price per coin for fee label formatting
  const btcPriceUsd = useMemo(() => {
    if (selectedCoin !== "BTC") return null;
    const ref = accounts.find(
      a => a.coinType === "BTC" && a.usdValue && a.balance && parseFloat(a.balance) > 0
    );
    if (!ref?.usdValue || !ref.balance) return null;
    return ref.usdValue / parseFloat(ref.balance);
  }, [accounts, selectedCoin]);

  const formatFeeLabel = (feeBTC: string): string => {
    const fiat = btcPriceUsd ? (parseFloat(feeBTC) * btcPriceUsd).toFixed(2) : null;
    return fiat ? `≥ ${feeBTC} BTC · ${currencySymbol}${fiat}` : `≥ ${feeBTC} BTC`;
  };

  const coin = getCoin(selectedCoin);
  const isDestinationValid =
    destination.trim().length > 0 && coin.validateAddress(destination.trim());

  const ownDestinationAccount = useMemo(() => {
    if (!destination.trim()) return null;
    return accounts.find(
      a => a.address.toLowerCase() === destination.trim().toLowerCase()
    ) ?? null;
  }, [destination, accounts]);

  const isSelfSendWarning = useMemo(() => {
    if (!destination.trim() || !isDestinationValid) return false;
    return selectedRows.some(
      r => r.account.address.toLowerCase() === destination.trim().toLowerCase()
    );
  }, [destination, isDestinationValid, selectedRows]);

  const canReview = isDestinationValid && selectedRows.length > 0 && !hasAmountError;

  // ── Toggle all ────────────────────────────────────────────────────────────

  const toggleAll = () => {
    const anyFundedSelected = rows.some(
      r => r.selected && parseFloat(r.account.balance ?? "0") > 0
    );
    setRows(prev =>
      prev.map(r => ({
        ...r,
        selected: !anyFundedSelected && parseFloat(r.account.balance ?? "0") > 0,
      }))
    );
  };

  // ── Max button: just sets the full account balance ────────────────────────

  const handleMaxClick = (row: SweepRow) => {
    setRows(prev =>
      prev.map(r =>
        r.account.id === row.account.id
          ? { ...r, amount: row.account.balance ?? "0" }
          : r
      )
    );
  };

  // ── Max All: sets amount = balance for every selected funded row ──────────

  const handleMaxAll = () => {
    setRows(prev =>
      prev.map(r =>
        r.selected && parseFloat(r.account.balance ?? "0") > 0
          ? { ...r, amount: r.account.balance ?? "0" }
          : r
      )
    );
  };

  // ── Resolve the actual send amount for a row at execution time ────────────
  // For send-all rows (amount === balance), compute balance - fee on the fly.
  // For all other rows, send exactly what the user typed.

  const resolveSendAmount = async (row: SweepRow): Promise<string | null> => {
    if (!isSendAll(row)) return row.amount;

    const bal = parseFloat(row.account.balance ?? "0");
    if (bal <= 0) return null;

    if (selectedCoin === "SOL") {
      const fee = parseFloat(estimateSolFee());
      const max = bal - fee;
      return max > 0 ? max.toFixed(9) : null;
    }

    if (selectedCoin === "ETH") {
      // Re-fetch fee at send time — eliminates stale-cache race condition.
      // 10% buffer absorbs last-second gas spikes; the tiny over-deduction
      // stays in the account rather than causing an on-chain rejection.
      // Each row fetches independently because sequential batch execution can
      // span several seconds during which gas prices may shift further.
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

    if (selectedCoin === "IOTA") {
      // send-all handled by transferObjects([tx.gas]) in iota.ts — no
      // pre-computed amount needed. Return balance as a valid placeholder.
      return row.account.balance ?? "0";
    }

    if (selectedCoin === "BTC") {
      // BTC send-all: fetch exact UTXO-based max at execution time
      return await estimateBtcMaxSendable(row.account.address, network, feePriority);
    }

    return row.amount;
  };

  // ── Core execution ────────────────────────────────────────────────────────

  const handleSweep = useCallback(
    async (batch: SweepRow[]) => {
      if (!vault || !activeProfile || batch.length === 0) return;
      if (isExecutingRef.current) return;

      setIsExecuting(true);
      isExecutingRef.current = true;

      const sweepCoin = getCoin(selectedCoin);
      const seed = mnemonicToSeed(vault.mnemonic);

      for (const row of batch) {
        setResults(prev =>
          prev.map(r => r.accountId === row.account.id ? { ...r, status: "sending" } : r)
        );

        try {
          const sendAmount = await resolveSendAmount(row);
          if (!sendAmount || parseFloat(sendAmount) <= 0) {
            setResults(prev =>
              prev.map(r =>
                r.accountId === row.account.id
                  ? { ...r, status: "failed", error: "Unable to compute send amount — check fee data" }
                  : r
              )
            );
            continue;
          }

          // Update the displayed amount if it was adjusted (send-all case)
          if (sendAmount !== row.amount) {
            setResults(prev =>
              prev.map(r => r.accountId === row.account.id ? { ...r, amount: sendAmount } : r)
            );
          }

          const privateKey = await sweepCoin.derivePrivateKey(
            seed,
            row.account.derivationPath,
            network
          );
          const result = await sweepCoin.sendTransaction(
            privateKey,
            destination.trim(),
            sendAmount,
            network,
            {
              feePriority: isBTC ? feePriority : undefined,
              sendAll: selectedCoin === "IOTA" && isSendAll(row),
            }
          );

          if (result.success && result.hash) {
            setResults(prev =>
              prev.map(r =>
                r.accountId === row.account.id
                  ? { ...r, status: "success", txHash: result.hash }
                  : r
              )
            );
          } else {
            setResults(prev =>
              prev.map(r =>
                r.accountId === row.account.id
                  ? { ...r, status: "failed", error: getConciseError(result.error ?? "Transaction failed") }
                  : r
              )
            );
          }
        } catch (err) {
          setResults(prev =>
            prev.map(r =>
              r.accountId === row.account.id
                ? { ...r, status: "failed", error: getConciseError(err) }
                : r
            )
          );
        }
      }

      setIsExecuting(false);
      isExecutingRef.current = false;
      setStep("results");
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [vault, activeProfile, selectedCoin, destination, network, feePriority, isBTC]
  );

  // ── Start sweep ───────────────────────────────────────────────────────────

  const startSweep = () => {
    if (selectedRows.length === 0) return;

    // Pre-flight: warn once before the batch starts if the shared destination is
    // an unknown future SegWit version (witness v2+). v0 (bc1q) and v1 (bc1p
    // Taproot) have defined spending rules; higher versions have no defined
    // spending semantics under current consensus — such outputs are effectively
    // anyone-can-spend and may be unrecoverable. A confirmed send does NOT prove
    // spendability, so we must not imply a small test transaction makes it safe.
    if (isBTC) {
      const witnessVersion = getBtcWitnessVersion(destination.trim());
      if (witnessVersion !== null && witnessVersion >= 2) {
        const proceed = window.confirm(
          `The destination is a future SegWit version (v${witnessVersion}) address.\n\n` +
          `Under current Bitcoin rules this version has no defined spending ` +
          `semantics — coins swept here go to an output that may be unspendable ` +
          `or claimable by anyone, risking PERMANENT LOSS of every swept ` +
          `account's balance.\n\n` +
          `Warning: a confirmed transaction does NOT prove the funds are ` +
          `recoverable. The only real test is having the recipient spend a ` +
          `small amount back out first.\n\n` +
          `Proceed with the batch anyway?`
        );
        if (!proceed) return;
      }
    }

    const initialResults: SweepResult[] = selectedRows.map(r => ({
      accountId: r.account.id,
      alias: r.account.alias,
      address: r.account.address,
      coinType: r.account.coinType,
      amount: r.amount,
      status: "pending",
    }));
    setResults(initialResults);
    setStep("execute");
    void handleSweep(selectedRows);
  };

  // ── Retry failed ──────────────────────────────────────────────────────────

  const retryFailed = () => {
    const failedIds = new Set(results.filter(r => r.status === "failed").map(r => r.accountId));
    const retryBatch = rows.filter(r => failedIds.has(r.account.id));
    setResults(prev =>
      prev.map(r =>
        failedIds.has(r.accountId)
          ? { ...r, status: "pending", txHash: undefined, error: undefined }
          : r
      )
    );
    setStep("execute");
    void handleSweep(retryBatch);
  };

  const successCount = results.filter(r => r.status === "success").length;
  const failedCount  = results.filter(r => r.status === "failed").length;

  const getExplorerUrl = (hash: string) => getCoin(selectedCoin).getExplorerUrl(hash, network);

  // ── Empty state ───────────────────────────────────────────────────────────

  if (availableCoins.length === 0) {
    return (
      <div className="flex flex-col min-h-screen">
        <Header />
        <main className="flex-1 px-4 sm:px-6 lg:px-8 py-8">
          <div className="max-w-xl mx-auto space-y-4">
            <Button variant="ghost" size="sm" onClick={() => router.push("/dashboard")}>
              <ArrowLeft className="h-4 w-4 mr-2" />Back
            </Button>
            <Card>
              <CardContent className="py-10 text-center space-y-4">
                <p style={{ color: "var(--text-muted)" }}>
                  No accounts found. Add accounts from the dashboard first.
                </p>
                <Button onClick={() => router.push("/dashboard")}>Go to Dashboard</Button>
              </CardContent>
            </Card>
          </div>
        </main>
        <Footer />
      </div>
    );
  }

  // ── Render ────────────────────────────────────────────────────────────────

  return (
    <div className="flex flex-col min-h-screen">
      <Header />
      <main className="flex-1 px-4 sm:px-6 lg:px-8 py-8">
        <div className="max-w-2xl mx-auto space-y-6">

          <div className="flex items-center gap-2">
            <Button
              variant="ghost"
              size="sm"
              onClick={() => { if (!isExecutingRef.current) router.push("/dashboard"); }}
              disabled={isExecuting}
            >
              <ArrowLeft className="h-4 w-4 mr-2" />Back
            </Button>
          </div>

          {/* ── STEP: setup ─────────────────────────────────────────────── */}
          {step === "setup" && (
            <Card>
              <CardHeader>
                <CardTitle className="flex items-center gap-2">
                  <Layers className="h-5 w-5" />Sweep Accounts
                </CardTitle>
                <CardDescription>
                  Send balances from multiple {selectedCoin} accounts to a single destination.
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-5">

                {/* Coin selector */}
                {availableCoins.length > 1 && (
                  <div className="space-y-2">
                    <Label>Cryptocurrency</Label>
                    <div className="flex gap-2 flex-wrap">
                      {availableCoins.map(c => (
                        <button
                          key={c}
                          onClick={() => setSelectedCoin(c)}
                          className="flex items-center gap-2 px-3 py-2 rounded-lg border text-sm font-medium transition-colors"
                          style={{
                            borderColor: selectedCoin === c ? "var(--accent)" : "var(--border)",
                            backgroundColor: selectedCoin === c ? "var(--accent-subtle)" : "transparent",
                            color: selectedCoin === c ? "var(--accent)" : "var(--text-secondary)",
                          }}
                        >
                          <div className="relative h-4 w-4"><CoinIcon coinType={c} /></div>
                          {c}
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                {/* Destination */}
                <div className="space-y-2">
                  <Label htmlFor="destination">Destination Address</Label>
                  <Input
                    id="destination"
                    value={destination}
                    onChange={e => setDestination(e.target.value)}
                    placeholder={`Enter the ${selectedCoin} address to receive all funds`}
                  />
                  {destination.trim().length > 0 && !isDestinationValid && (
                    <p className="text-xs text-red-500 flex items-center gap-1">
                      <AlertCircle className="h-3.5 w-3.5 shrink-0" />
                      Invalid {selectedCoin} address
                    </p>
                  )}
                  {ownDestinationAccount && !isSelfSendWarning && (
                    <p className="text-xs" style={{ color: "var(--text-muted)" }}>
                      ~ {ownDestinationAccount.alias}
                    </p>
                  )}
                  {isSelfSendWarning && (
                    <div className="flex items-center gap-1.5 text-xs text-amber-600 dark:text-amber-400">
                      <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                      <span>
                        This address is one of your selected source accounts — sending to
                        yourself will waste fees with no net gain.
                      </span>
                    </div>
                  )}
                </div>

                {/* Account list */}
                {coinAccounts.length < 2 ? (
                  <div
                    className="rounded-lg p-4 text-center text-sm"
                    style={{ backgroundColor: "var(--bg-tertiary)", color: "var(--text-muted)" }}
                  >
                    You need at least 2 {selectedCoin} accounts to use Sweep.
                  </div>
                ) : (
                  <div className="space-y-3">
                    <div className="flex items-center justify-between">
                      <Label>Source Accounts</Label>
                      <div className="flex items-center gap-3">
                        <button
                          onClick={toggleAll}
                          className="text-xs flex items-center gap-1 transition-colors"
                          style={{ color: "var(--text-muted)" }}
                        >
                          {rows.some(r => r.selected && parseFloat(r.account.balance ?? "0") > 0) ? (
                            <><CheckSquare className="h-3 w-3" />Deselect all</>
                          ) : (
                            <><Square className="h-3 w-3" />Select all</>
                          )}
                        </button>
                        <button
                          onClick={handleMaxAll}
                          className="text-xs flex items-center gap-1 transition-colors"
                          style={{ color: "var(--text-muted)" }}
                        >
                          <ArrowUpToLine className="h-3 w-3" />Max all
                        </button>
                      </div>
                    </div>

                    <div className="space-y-2">
                      {rows.map(row => {
                        const bal = parseFloat(row.account.balance ?? "0");
                        const hasBalance = bal > 0;
                        const { hasError, hasWarning, isSendAllRow } = getRowValidation(row);
                        const fiatValue = row.selected && row.amount ? rowFiatValue(row) : null;

                        // Border colour: error → red, warning → amber, send-all → accent, else default
                        const inputBorderClass = hasError
                          ? "border-red-400"
                          : hasWarning
                          ? "border-amber-400"
                          : isSendAllRow
                          ? "border-accent"
                          : "";

                        return (
                          <div key={row.account.id}>
                            {/* Main row */}
                            <div
                              className={`flex gap-3 p-3 rounded-lg ${row.selected ? "flex-col sm:flex-row sm:items-center" : "flex-row items-center"}`}
                              style={{
                                backgroundColor: "var(--bg-tertiary)",
                                opacity: hasBalance ? 1 : 0.5,
                              }}
                            >
                              {/* Account info: checkbox + icon + alias/balance — always a single horizontal line */}
                              <div className="flex items-center gap-3 flex-1 min-w-0">
                                <input
                                  type="checkbox"
                                  checked={row.selected}
                                  disabled={!hasBalance}
                                  onChange={e =>
                                    setRows(prev =>
                                      prev.map(r =>
                                        r.account.id === row.account.id
                                          ? { ...r, selected: e.target.checked }
                                          : r
                                      )
                                    )
                                  }
                                  className="h-4 w-4 cursor-pointer shrink-0"
                                />
                                <div className="relative h-6 w-6 shrink-0">
                                  <CoinIcon coinType={row.account.coinType} />
                                </div>
                                <div className="flex-1 min-w-0">
                                  <p className="text-sm font-medium truncate" style={{ color: "var(--text-primary)" }}>
                                    {row.account.alias}
                                  </p>
                                  <p className="text-xs" style={{ color: "var(--text-muted)" }}>
                                    {truncateAddress(row.account.address)} ·{" "}
                                    {formatBalance(row.account.balance ?? "0")} {selectedCoin}
                                  </p>
                                  {row.account.usdValue != null && row.account.usdValue > 0 && (
                                    <p className="text-xs" style={{ color: "var(--text-muted)" }}>
                                      {formatFiat(row.account.usdValue, currency)}
                                    </p>
                                  )}
                                </div>
                              </div>

                              {/* Amount controls: drops below on mobile, stays inline on sm+ */}
                              {row.selected && (
                                <div className="flex flex-col gap-0.5 sm:shrink-0">
                                  <div className="flex items-center gap-1">
                                    <Input
                                      type="text"
                                      inputMode="decimal"
                                      value={row.amount}
                                      onChange={e => {
                                        const v = e.target.value;
                                        if (v === "" || /^\d*\.?\d*$/.test(v))
                                          setRows(prev =>
                                            prev.map(r =>
                                              r.account.id === row.account.id
                                                ? { ...r, amount: v }
                                                : r
                                            )
                                          );
                                      }}
                                      className={`flex-1 sm:w-28 sm:flex-none text-xs h-8 ${inputBorderClass}`}
                                    />
                                    <span className="text-xs font-medium ml-1 shrink-0" style={{ color: "var(--text-muted)" }}>
                                      {selectedCoin}
                                    </span>
                                    <Button
                                      variant="outline"
                                      size="sm"
                                      disabled={!hasBalance}
                                      onClick={() => handleMaxClick(row)}
                                      className="h-8 px-2 text-xs ml-2 shrink-0"
                                      style={{
                                        backgroundColor: "var(--text-primary)",
                                        color: "var(--bg-primary)",
                                      }}
                                    >
                                      Max
                                    </Button>
                                  </div>
                                  {fiatValue !== null && (
                                    <p className="text-xs" style={{ color: "var(--text-muted)" }}>
                                      ≈ {currencySymbol}{fiatValue.toLocaleString(undefined, {
                                        minimumFractionDigits: 2,
                                        maximumFractionDigits: 2,
                                      })}
                                    </p>
                                  )}
                                </div>
                              )}
                            </div>

                            {/* Sub-row: validation messages — outside the flex row so they don't shift layout */}
                            {row.selected && (hasError || hasWarning || isSendAllRow) && (
                              <div className="px-3 pb-1 space-y-0.5">
                                {hasError && (
                                  <p className="text-xs text-red-500 flex items-center gap-1">
                                    <AlertCircle className="h-3 w-3 shrink-0" />
                                    Exceeds balance
                                  </p>
                                )}
                                {hasWarning && (
                                  <p className="text-xs text-amber-500 flex items-center gap-1">
                                    <AlertTriangle className="h-3 w-3 shrink-0" />
                                    May leave insufficient funds for network fees — transaction
                                    is likely to fail
                                  </p>
                                )}
                                {isSendAllRow && (
                                  <p className="text-xs text-blue-500 dark:text-blue-400 flex items-center gap-1">
                                    <Info className="h-3 w-3 shrink-0" />
                                    Network fee will be deducted automatically from this amount at send time
                                  </p>
                                )}
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>

                    {/* BTC fee tier selector */}
                    {isBTC && feeCache.btcRates && (
                      <div className="space-y-2">
                        <Label>Transaction Speed (applies to all accounts)</Label>
                        <div className="grid grid-cols-3 gap-2">
                          {FEE_TIERS.map(({ value, label, Icon }) => {
                            const est = feeCache.btcRates?.[value];
                            const isSelected = feePriority === value;
                            return (
                              <button
                                key={value}
                                type="button"
                                onClick={() => setFeePriority(value)}
                                className="flex flex-col items-center gap-1 p-3 rounded-lg border text-sm transition-colors"
                                style={{
                                  borderColor: isSelected ? "var(--accent)" : "var(--border)",
                                  backgroundColor: isSelected ? "var(--accent-subtle)" : "var(--bg-secondary)",
                                  color: isSelected ? "var(--accent)" : "var(--text-secondary)",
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
                                ) : (
                                  <span className="text-xs opacity-50">—</span>
                                )}
                              </button>
                            );
                          })}
                        </div>
                        {feeCache.btcRates.mempoolClear && (
                          <div
                            className="flex items-start gap-2 rounded-lg px-3 py-2 text-xs"
                            style={{ backgroundColor: "var(--bg-tertiary)", color: "var(--text-muted)" }}
                          >
                            <Info className="h-3.5 w-3.5 mt-0.5 shrink-0" />
                            <span>
                              Mempool is clear — fees are identical across all tiers. Any tier will
                              confirm in the next block (~10 min).
                            </span>
                          </div>
                        )}
                        <p className="text-xs" style={{ color: "var(--text-muted)" }}>
                          *Fee shown is a minimum estimate (1-input tx) per account. Actual fee is higher for
                          accounts with multiple UTXOs.
                        </p>
                        <p className="text-xs" style={{ color: "var(--text-muted)" }}>
                          *RBF opt-in is set — third-party tools like mempool.space can fee-bump
                          a stuck transaction.
                        </p>
                      </div>
                    )}
                  </div>
                )}

                {/* Summary bar */}
                {selectedRows.length > 0 && (
                  <div
                    className="rounded-lg p-3 flex items-center justify-between flex-wrap gap-3"
                    style={{ backgroundColor: "var(--bg-tertiary)" }}
                  >
                    <div className="text-sm space-y-0.5" style={{ color: "var(--text-secondary)" }}>
                      <div>
                        <span className="font-semibold">{selectedRows.length}</span> account
                        {selectedRows.length !== 1 ? "s" : ""} ·{" "}
                        <span className="font-semibold">
                          {formatBalance(totalAmount.toString())} {selectedCoin}
                        </span>
                      </div>
                      {totalUsdValue !== null && (
                        <div className="text-xs" style={{ color: "var(--text-muted)" }}>
                          ≈ {currencySymbol}{totalUsdValue.toLocaleString(undefined, {
                            minimumFractionDigits: 2,
                            maximumFractionDigits: 2,
                          })}{" "}{currency}
                        </div>
                      )}
                    </div>
                    <Button onClick={() => setStep("confirm")} disabled={!canReview} size="sm">
                      Review & Confirm<ArrowRight className="h-4 w-4 ml-1.5" />
                    </Button>
                  </div>
                )}

                {selectedRows.length === 0 && coinAccounts.length >= 2 && (
                  <p className="text-sm text-center" style={{ color: "var(--text-muted)" }}>
                    Select at least one funded account to continue.
                  </p>
                )}
              </CardContent>
            </Card>
          )}

          {/* ── STEP: confirm ───────────────────────────────────────────── */}
          {step === "confirm" && (
            <Card>
              <CardHeader>
                <CardTitle>Review Sweep</CardTitle>
                <CardDescription>
                  Confirm every detail before sending — these transactions are irreversible.
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-5">

                <div className="space-y-1.5">
                  <Label className="text-xs uppercase tracking-wide" style={{ color: "var(--text-muted)" }}>
                    Destination
                  </Label>
                  <div
                    className="p-3 rounded-lg font-mono text-sm break-all"
                    style={{ backgroundColor: "var(--bg-tertiary)", color: "var(--text-primary)" }}
                  >
                    {destination}
                  </div>
                  {ownDestinationAccount && !isSelfSendWarning && (
                    <p className="text-xs" style={{ color: "var(--text-muted)" }}>
                      ~ {ownDestinationAccount.alias}
                    </p>
                  )}
                  {isSelfSendWarning && (
                    <div className="flex items-center gap-1.5 text-xs text-amber-600 dark:text-amber-400">
                      <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                      <span>This address is one of your selected source accounts.</span>
                    </div>
                  )}
                </div>

                <div className="space-y-1.5">
                  <Label className="text-xs uppercase tracking-wide" style={{ color: "var(--text-muted)" }}>
                    Source Accounts ({selectedRows.length})
                  </Label>
                  <div className="rounded-lg overflow-hidden border" style={{ borderColor: "var(--border)" }}>
                    {selectedRows.map((row, i) => {
                      const fiat = rowFiatValue(row);
                      return (
                        <div
                          key={row.account.id}
                          className="px-3 py-2.5 text-sm"
                          style={{
                            backgroundColor: i % 2 === 0 ? "var(--bg-secondary)" : "var(--bg-tertiary)",
                            borderBottom: i < selectedRows.length - 1 ? "1px solid var(--border)" : "none",
                          }}
                        >
                          {/* Line 1: icon + alias (left) · amount (right) */}
                          <div className="flex items-center gap-2">
                            <div className="relative h-5 w-5 shrink-0">
                              <CoinIcon coinType={row.account.coinType} />
                            </div>
                            <span className="font-medium flex-1 min-w-0 truncate" style={{ color: "var(--text-primary)" }}>
                              {row.account.alias}
                            </span>
                            <span className="font-mono text-xs font-semibold shrink-0 ml-2" style={{ color: "var(--text-primary)" }}>
                              {isSendAll(row) ? `All ${selectedCoin}` : `${formatBalance(row.amount)} ${selectedCoin}`}
                            </span>
                          </div>
                          {/* Line 2: address (left) · fiat or fee note (right) */}
                          <div className="flex items-center justify-between gap-2 mt-0.5 pl-7">
                            <span className="text-xs" style={{ color: "var(--text-muted)" }}>
                              {truncateAddress(row.account.address)}
                            </span>
                            <span className="text-xs shrink-0" style={{ color: "var(--text-muted)" }}>
                              {fiat !== null && !isSendAll(row)
                                ? `≈ ${currencySymbol}${fiat.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
                                : isSendAll(row) ? "fee deducted at send" : ""}
                            </span>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>

                <div
                  className="flex items-center justify-between text-sm"
                  style={{ borderTop: "1px solid var(--border)", paddingTop: "0.75rem" }}
                >
                  <span style={{ color: "var(--text-muted)" }}>Total sending</span>
                  <div className="text-right">
                    <p className="font-semibold" style={{ color: "var(--text-primary)" }}>
                      {formatBalance(totalAmount.toString())} {selectedCoin}
                    </p>
                    {totalUsdValue !== null && (
                      <p className="text-xs" style={{ color: "var(--text-muted)" }}>
                        ≈ {currencySymbol}{totalUsdValue.toLocaleString(undefined, {
                          minimumFractionDigits: 2,
                          maximumFractionDigits: 2,
                        })}{" "}{currency}
                      </p>
                    )}
                  </div>
                </div>

                {/* BTC fee summary (read-only) */}
                {isBTC && feeCache.btcRates && (
                  <div className="space-y-1.5">
                    <Label className="text-xs uppercase tracking-wide" style={{ color: "var(--text-muted)" }}>
                      Transaction Speed
                    </Label>
                    <div
                      className="flex items-center gap-2 p-3 rounded-lg border text-sm"
                      style={{ borderColor: "var(--border)", backgroundColor: "var(--bg-secondary)" }}
                    >
                      {(() => {
                        const tierInfo = FEE_TIERS.find(t => t.value === feePriority);
                        const est = feeCache.btcRates![feePriority];
                        if (!tierInfo || !est) return null;
                        const TierIcon = tierInfo.Icon;
                        return (
                          <>
                            <TierIcon className="h-4 w-4 shrink-0" style={{ color: "var(--accent)" }} />
                            <span className="font-medium">{tierInfo.label}</span>
                            <span className="text-xs font-mono" style={{ color: "var(--text-muted)" }}>
                              · {formatFeeLabel(est.feeBTC)} · {est.timeLabel}
                            </span>
                          </>
                        );
                      })()}
                    </div>
                  </div>
                )}

                {hasAmountWarning && (
                  <div className="flex items-start gap-2 rounded-lg px-3 py-2.5 text-xs bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800 text-amber-700 dark:text-amber-300">
                    <AlertTriangle className="h-3.5 w-3.5 mt-0.5 shrink-0" />
                    <span>
                      One or more transactions may leave insufficient funds for network fees and
                      are likely to fail. Consider using Max or reducing the amount.
                    </span>
                  </div>
                )}

                <div className="bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800 rounded-lg p-3 flex gap-2.5">
                  <AlertTriangle className="h-5 w-5 text-amber-500 shrink-0 mt-0.5" />
                  <div className="text-sm text-amber-800 dark:text-amber-200 space-y-1">
                    <p>Each account sends independently. Confirmed transactions cannot be reversed.</p>
                    <p>If one account fails, the remaining ones will still proceed.</p>
                  </div>
                </div>

                <div className="flex gap-2 pt-1">
                  <Button variant="outline" onClick={() => setStep("setup")} className="flex-1">
                    <ArrowLeft className="h-4 w-4 mr-2" />Back
                  </Button>
                  <Button onClick={startSweep} className="flex-1">
                    Send All ({selectedRows.length})<ArrowRight className="h-4 w-4 ml-2" />
                  </Button>
                </div>
              </CardContent>
            </Card>
          )}

          {/* ── STEP: execute ───────────────────────────────────────────── */}
          {step === "execute" && (
            <div className="space-y-4">
              <div className="rounded-lg p-4 flex gap-3 border border-amber-300 dark:border-amber-700 bg-amber-50 dark:bg-amber-950/40">
                <AlertTriangle className="h-5 w-5 text-amber-500 shrink-0 mt-0.5" />
                <div className="text-sm text-amber-800 dark:text-amber-200">
                  <p className="font-semibold mb-0.5">Sweep in progress — do not navigate away.</p>
                  <p>
                    Transactions already broadcast cannot be recalled. Any transactions still
                    pending will <span className="font-medium">not</span> be sent if you leave.
                  </p>
                </div>
              </div>
              <Card>
                <CardHeader>
                  <CardTitle className="flex items-center gap-2">
                    <Loader2 className="h-4 w-4 animate-spin" />Sending…
                  </CardTitle>
                  <CardDescription>
                    Processing {results.length} transaction{results.length !== 1 ? "s" : ""} sequentially.
                  </CardDescription>
                </CardHeader>
                <CardContent>
                  <div className="space-y-2">
                    {results.map(result => (
                      <div
                        key={result.accountId}
                        className="flex items-center gap-3 p-3 rounded-lg"
                        style={{ backgroundColor: "var(--bg-tertiary)" }}
                      >
                        <div className="relative h-6 w-6 shrink-0">
                          <CoinIcon coinType={result.coinType} />
                        </div>
                        <div className="flex-1 min-w-0">
                          <p className="text-sm font-medium" style={{ color: "var(--text-primary)" }}>
                            {result.alias}
                          </p>
                          <p className="text-xs" style={{ color: "var(--text-muted)" }}>
                            {formatBalance(result.amount)} {result.coinType}
                          </p>
                          {result.txHash && (
                            <a
                              href={getExplorerUrl(result.txHash)}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="text-xs font-mono hover:underline"
                              style={{ color: "var(--accent)" }}
                            >
                              {truncateAddress(result.txHash, 8, 8)} ↗
                            </a>
                          )}
                          {result.error && (
                            <p className="text-xs text-red-500 mt-0.5">{result.error}</p>
                          )}
                        </div>
                        <div className="shrink-0">
                          {result.status === "pending" && (
                            <span
                              className="text-xs px-2 py-0.5 rounded-full"
                              style={{ backgroundColor: "var(--bg-secondary)", color: "var(--text-muted)" }}
                            >
                              Pending
                            </span>
                          )}
                          {result.status === "sending" && (
                            <Loader2 className="h-4 w-4 animate-spin" style={{ color: "var(--accent)" }} />
                          )}
                          {result.status === "success" && <CheckCircle2 className="h-4 w-4 text-green-500" />}
                          {result.status === "failed"  && <XCircle    className="h-4 w-4 text-red-500"   />}
                        </div>
                      </div>
                    ))}
                  </div>
                </CardContent>
              </Card>
            </div>
          )}

          {/* ── STEP: results ───────────────────────────────────────────── */}
          {step === "results" && (
            <div className="space-y-4">
              <Card>
                <CardContent className="pt-6 pb-5">
                  <div className="flex items-center gap-4">
                    {failedCount === 0 ? (
                      <CheckCircle2 className="h-9 w-9 text-green-500 shrink-0" />
                    ) : successCount === 0 ? (
                      <XCircle className="h-9 w-9 text-red-500 shrink-0" />
                    ) : (
                      <AlertTriangle className="h-9 w-9 text-amber-500 shrink-0" />
                    )}
                    <div>
                      <p className="font-semibold text-lg" style={{ color: "var(--text-primary)" }}>
                        {failedCount === 0
                          ? "All transactions sent!"
                          : successCount === 0
                          ? "All transactions failed"
                          : `${successCount} sent, ${failedCount} failed`}
                      </p>
                      <p className="text-sm" style={{ color: "var(--text-muted)" }}>
                        {successCount} of {results.length} transaction{results.length !== 1 ? "s" : ""} successful
                      </p>
                    </div>
                  </div>
                </CardContent>
              </Card>

              <Card>
                <CardContent className="pt-4 pb-4 space-y-2">
                  {results.map(result => (
                    <div
                      key={result.accountId}
                      className="flex items-center gap-3 p-3 rounded-lg"
                      style={{ backgroundColor: "var(--bg-tertiary)" }}
                    >
                      <div className="relative h-6 w-6 shrink-0">
                        <CoinIcon coinType={result.coinType} />
                      </div>
                      <div className="flex-1 min-w-0">
                        <p className="text-sm font-medium" style={{ color: "var(--text-primary)" }}>
                          {result.alias}
                        </p>
                        <p className="text-xs" style={{ color: "var(--text-muted)" }}>
                          {formatBalance(result.amount)} {result.coinType}
                        </p>
                        {result.txHash && (
                          <a
                            href={getExplorerUrl(result.txHash)}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="text-xs font-mono hover:underline"
                            style={{ color: "var(--accent)" }}
                          >
                            {truncateAddress(result.txHash, 10, 8)} ↗
                          </a>
                        )}
                        {result.error && (
                          <p className="text-xs text-red-500 mt-0.5">{result.error}</p>
                        )}
                      </div>
                      <div className="shrink-0">
                        {result.status === "success" && <CheckCircle2 className="h-5 w-5 text-green-500" />}
                        {result.status === "failed"  && <XCircle    className="h-5 w-5 text-red-500"   />}
                      </div>
                    </div>
                  ))}
                </CardContent>
              </Card>

              <div className="flex gap-2">
                {failedCount > 0 && (
                  <Button variant="outline" onClick={retryFailed} className="flex-1">
                    <RotateCcw className="h-4 w-4 mr-2" />Retry Failed ({failedCount})
                  </Button>
                )}
                <Link href="/dashboard" className="flex-1">
                  <Button className="w-full">Done</Button>
                </Link>
              </div>
            </div>
          )}

        </div>
      </main>
      <Footer />
    </div>
  );
}

// ── Page export ───────────────────────────────────────────────────────────────

export default function BatchSendPage() {
  return (
    <ProtectedRoute>
      <Suspense
        fallback={
          <div className="min-h-screen flex items-center justify-center">
            <Loader2 className="h-8 w-8 animate-spin" />
          </div>
        }
      >
        <BatchSendContent />
      </Suspense>
    </ProtectedRoute>
  );
}
