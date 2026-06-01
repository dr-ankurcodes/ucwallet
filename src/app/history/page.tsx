"use client";

import { useState, useEffect, useCallback, useMemo, Suspense } from "react";
import { useSearchParams } from "next/navigation";
import { Header } from "@/components/layout/header";
import { Footer } from "@/components/layout/footer";
import { ProtectedRoute } from "@/components/wallet/protected-route";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { useWalletStore } from "@/store/wallet";
import { useToast } from "@/components/ui/toast";
import { getTransactions, getExplorerUrl } from "@/lib/api/transactions";
import { fetchPrices } from "@/lib/api/price";
import {
  formatBalance,
  formatFiat,
  formatDateTime,
  deriveTransactionDirection,
  copyToClipboard,
  compareAmounts,
  truncateAddress,
} from "@/lib/utils";
import { COIN_CONFIGS } from "@/constants";
import type { Transaction, Account, PriceData } from "@/types";
import {
  ArrowLeft,
  Loader2,
  History,
  Copy,
  ExternalLink,
  ArrowUpDown,
  ArrowUp,
  ArrowDown,
  AlertCircle,
  RefreshCw,
  ChevronLeft,
  ChevronRight,
  ChevronsLeft,
  ChevronsRight,
  ArrowDownLeft,
  ArrowUpRight,
  Repeat2,
  ChevronDown,
} from "lucide-react";
import Link from "next/link";
import { CoinIcon } from "@/components/wallet/coin-icon";

// ---------------------------------------------------------------------------
// Local types
// ---------------------------------------------------------------------------

type DirectionFilter = "all" | "sent" | "received";
type StatusFilter = "all" | "confirmed" | "pending" | "failed";
type SortField = "date" | "amount";
type SortDir = "asc" | "desc";
type RowsPerPage = 10 | 20 | 50 | 100 | "all";

// ---------------------------------------------------------------------------
// Small UI helpers
// ---------------------------------------------------------------------------

function DirectionBadge({ direction }: { direction: "sent" | "received" | "self" }) {
  if (direction === "sent") {
    return (
      <span
        className="inline-flex items-center gap-1 text-xs font-medium px-2 py-0.5 rounded-full"
        style={{ backgroundColor: "rgba(239,68,68,0.1)", color: "#ef4444" }}
      >
        <ArrowUpRight className="h-3 w-3" />
        Sent
      </span>
    );
  }
  if (direction === "received") {
    return (
      <span
        className="inline-flex items-center gap-1 text-xs font-medium px-2 py-0.5 rounded-full"
        style={{ backgroundColor: "rgba(34,197,94,0.1)", color: "#22c55e" }}
      >
        <ArrowDownLeft className="h-3 w-3" />
        Received
      </span>
    );
  }
  return (
    <span
      className="inline-flex items-center gap-1 text-xs font-medium px-2 py-0.5 rounded-full"
      style={{ backgroundColor: "rgba(99,102,241,0.1)", color: "#6366f1" }}
    >
      <Repeat2 className="h-3 w-3" />
      Self
    </span>
  );
}

function StatusBadge({ status }: { status: Transaction["status"] }) {
  const styles: Record<Transaction["status"], { bg: string; color: string; label: string }> = {
    confirmed: { bg: "rgba(34,197,94,0.1)", color: "#16a34a", label: "Confirmed" },
    pending: { bg: "rgba(234,179,8,0.1)", color: "#ca8a04", label: "Pending" },
    failed: { bg: "rgba(239,68,68,0.1)", color: "#dc2626", label: "Failed" },
  };
  const s = styles[status];
  return (
    <span
      className="inline-flex items-center text-xs font-medium px-2 py-0.5 rounded-full"
      style={{ backgroundColor: s.bg, color: s.color }}
    >
      {s.label}
    </span>
  );
}

// A segmented-control-style button group with visible separators between options.
// Uses inverted text/bg for the selected state so it's always clearly visible
// in both light mode (dark chip on light bg) and dark mode (light chip on dark bg).
function SegmentGroup<T extends string | number>({
  options,
  value,
  onChange,
  label,
}: {
  options: { value: T; label: string }[];
  value: T;
  onChange: (v: T) => void;
  label?: string;
}) {
  return (
    <div className="flex items-center gap-2">
      {label && (
        <span className="text-xs shrink-0" style={{ color: "var(--text-muted)" }}>
          {label}
        </span>
      )}
      <div
        className="flex rounded-md overflow-hidden"
        style={{ border: "1px solid var(--border-color)" }}
      >
        {options.map((opt, i) => (
          <button
            key={String(opt.value)}
            onClick={() => onChange(opt.value)}
            className="px-3 py-1.5 text-xs font-medium transition-colors"
            style={{
              // Selected: invert theme colors — always clearly visible in both modes
              backgroundColor:
                value === opt.value ? "var(--text-primary)" : "var(--bg-primary)",
              color:
                value === opt.value ? "var(--bg-primary)" : "var(--text-secondary)",
              // Separator line between adjacent options
              borderRight:
                i < options.length - 1
                  ? "1px solid var(--border-color)"
                  : "none",
            }}
          >
            {opt.label}
          </button>
        ))}
      </div>
    </div>
  );
}

// A standalone sort icon that lives outside any component render function.
// Keeping it at module level prevents React Compiler from flagging it as a
// "component created during render", which would cause state-reset warnings.
function SortIcon({
  field,
  sortField,
  sortDir,
}: {
  field: SortField;
  sortField: SortField;
  sortDir: SortDir;
}) {
  if (sortField !== field) return <ArrowUpDown className="h-3 w-3 ml-1 opacity-40" />;
  return sortDir === "desc"
    ? <ArrowDown className="h-3 w-3 ml-1" />
    : <ArrowUp className="h-3 w-3 ml-1" />;
}

// ---------------------------------------------------------------------------
// Main content
// ---------------------------------------------------------------------------

function HistoryContent() {
  const searchParams = useSearchParams();
  const { activeProfile } = useWalletStore();
  const toast = useToast();

  const accounts = useMemo(() => activeProfile?.accounts || [], [activeProfile?.accounts]);
  const network = activeProfile?.settings.network || "mainnet";
  const currency = activeProfile?.settings.currency || "USD";

  // Account selection
  const [selectedAccountId, setSelectedAccountId] = useState<string | null>(null);
  const selectedAccount = useMemo(
    () => accounts.find((a) => a.id === selectedAccountId) ?? null,
    [accounts, selectedAccountId],
  );

  useEffect(() => {
    const id = searchParams.get("account");
    if (id && accounts.find((a) => a.id === id) && id !== selectedAccountId) {
      setSelectedAccountId(id);
    }
  }, [searchParams, accounts, selectedAccountId]);

  // Data
  const [transactions, setTransactions] = useState<Transaction[]>([]);
  const [prices, setPrices] = useState<PriceData>({});
  const [isLoading, setIsLoading] = useState(false);
  const [isLoadingMore, setIsLoadingMore] = useState(false);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  // Filters / sort / pagination
  const [filterDirection, setFilterDirection] = useState<DirectionFilter>("all");
  const [filterStatus, setFilterStatus] = useState<StatusFilter>("all");
  const [sortField, setSortField] = useState<SortField>("date");
  const [sortDir, setSortDir] = useState<SortDir>("desc");
  const [currentPage, setCurrentPage] = useState(1);
  const [rowsPerPage, setRowsPerPage] = useState<RowsPerPage>(10);

  const fetchData = useCallback(
    async (account: Account) => {
      setIsLoading(true);
      setError(null);
      setNextCursor(null);
      setCurrentPage(1);
      setTransactions([]);
      try {
        // For SOL, buffer the first 10 transactions and flush them as a batch
        // before streaming the remainder row-by-row. This prevents a jarring
        // single-row-at-a-time reveal before any results are visible.
        const SOL_INITIAL_BATCH = 10;
        let solBuffer: Transaction[] | null = account.coinType === "SOL" ? [] : null;

        const onTx = (tx: Transaction) => {
          if (solBuffer !== null) {
            solBuffer.push(tx);
            if (solBuffer.length >= SOL_INITIAL_BATCH) {
              const batch = solBuffer;
              solBuffer = null; // switch to per-row streaming for the rest
              setTransactions(batch);
            }
          } else {
            setTransactions((prev) => [...prev, tx]);
          }
        };

        const [page, priceData] = await Promise.all([
          getTransactions(account.address, account.coinType, network, undefined, onTx),
          fetchPrices(currency),
        ]);

        // Flush remaining buffer if fewer than SOL_INITIAL_BATCH txs were returned
        if (solBuffer !== null && solBuffer.length > 0) {
          setTransactions(solBuffer);
        }

        setNextCursor(page.nextCursor);
        setPrices(priceData);
      } catch (err) {
        setError(err instanceof Error ? err.message : "Failed to fetch transactions");
      } finally {
        setIsLoading(false);
      }
    },
    [network, currency],
  );

  useEffect(() => {
    // Depend on selectedAccountId (a stable string) rather than selectedAccount
    // (an object reference). syncVaultFromStorage on window focus creates a new
    // activeProfile object — if we depended on selectedAccount, the effect would
    // fire and re-fetch transactions every time the window regains focus even
    // though the account data hasn't changed.
    // Read accounts from the store directly to avoid closing over the memo and
    // triggering stale-closure or exhaustive-deps lint warnings.
    if (!selectedAccountId) {
      setTransactions([]);
      setNextCursor(null);
      setError(null);
      return;
    }
    const currentAccounts = useWalletStore.getState().activeProfile?.accounts || [];
    const account = currentAccounts.find((a) => a.id === selectedAccountId) ?? null;
    if (account) {
      void fetchData(account);
    } else {
      setTransactions([]);
      setNextCursor(null);
      setError(null);
    }
  }, [selectedAccountId, fetchData]);

  // Reset page when filters / sort / rows change
  useEffect(() => {
    setCurrentPage(1);
  }, [filterDirection, filterStatus, sortField, sortDir, rowsPerPage]);

  // ---------------------------------------------------------------------------
  // Derived data
  // ---------------------------------------------------------------------------

  const processed = useMemo(() => {
    if (!selectedAccount) return [];

    const withDir = transactions.map((tx) => ({
      ...tx,
      direction: deriveTransactionDirection(tx, selectedAccount.address),
    }));

    const filtered = withDir.filter((tx) => {
      const dirOk = filterDirection === "all" || tx.direction === filterDirection;
      const statusOk = filterStatus === "all" || tx.status === filterStatus;
      return dirOk && statusOk;
    });

    return filtered.sort((a, b) => {
      if (sortField === "date") {
        if (sortDir === "desc") {
          // Pending transactions have timestamp = 0 (no block time yet for any
          // coin: BTC mempool, ETH unconfirmed, SOL null blockTime, IOTA unconfirmed).
          // Treat 0 as Infinity so they always float to the top when sorting
          // newest-first. Two pending entries with timestamp = 0 keep stable order.
          const tsA = a.timestamp === 0 ? Infinity : a.timestamp;
          const tsB = b.timestamp === 0 ? Infinity : b.timestamp;
          if (tsA === Infinity && tsB === Infinity) return 0;
          return tsB - tsA;
        }
        // Ascending (oldest first): timestamp = 0 naturally sinks to the bottom
        // since 0 is less than any real block time — no special handling needed.
        return a.timestamp - b.timestamp;
      }
      const cmp = compareAmounts(a.amount, b.amount);
      return sortDir === "desc" ? -cmp : cmp;
    });
  }, [transactions, selectedAccount, filterDirection, filterStatus, sortField, sortDir]);

  const totalPages =
    rowsPerPage === "all" ? 1 : Math.ceil(processed.length / (rowsPerPage as number));

  const paginated = useMemo(() => {
    if (rowsPerPage === "all") return processed;
    const start = (currentPage - 1) * (rowsPerPage as number);
    return processed.slice(start, start + (rowsPerPage as number));
  }, [processed, currentPage, rowsPerPage]);

  // ---------------------------------------------------------------------------
  // Handlers
  // ---------------------------------------------------------------------------

  const handleCopyHash = async (hash: string) => {
    const ok = await copyToClipboard(hash);
    if (ok) toast.success("Transaction hash copied");
    else toast.error("Failed to copy");
  };

  const handleSortToggle = (field: SortField) => {
    if (sortField === field) setSortDir((d) => (d === "desc" ? "asc" : "desc"));
    else { setSortField(field); setSortDir("desc"); }
  };

  // Fetch the next page of older transactions and append to the existing list.
  const fetchMore = async () => {
    if (!selectedAccount || !nextCursor || isLoadingMore || isLoading) return;
    setIsLoadingMore(true);
    try {
      const page = await getTransactions(
        selectedAccount.address,
        selectedAccount.coinType,
        network,
        nextCursor,
        (tx) => setTransactions((prev) => [...prev, tx]),
      );
      setNextCursor(page.nextCursor);
    } catch {
      toast.error("Failed to load more transactions");
    } finally {
      setIsLoadingMore(false);
    }
  };

  // ---------------------------------------------------------------------------
  // Account picker (no account selected)
  // ---------------------------------------------------------------------------

  if (!selectedAccount) {
    return (
      <div className="flex flex-col min-h-screen">
        <Header />
        <main className="flex-1 px-4 sm:px-6 lg:px-8 py-8">
          <div className="max-w-xl mx-auto space-y-6">
            <Link href="/dashboard">
              <Button variant="ghost" size="sm">
                <ArrowLeft className="h-4 w-4 mr-2" />
                Back
              </Button>
            </Link>
            <Card>
              <CardHeader>
                <CardTitle className="flex items-center gap-2">
                  <History className="h-5 w-5" />
                  Transaction History
                </CardTitle>
                <CardDescription>Select an account to view its transaction history.</CardDescription>
              </CardHeader>
              <CardContent>
                <div className="grid gap-2">
                  {accounts.map((account) => (
                    <button
                      key={account.id}
                      onClick={() => setSelectedAccountId(account.id)}
                      className="p-3 rounded-lg flex items-center gap-3 text-left transition-colors"
                      style={{ backgroundColor: "var(--bg-tertiary)" }}
                      onMouseEnter={(e) =>
                        (e.currentTarget.style.backgroundColor = "var(--accent-hover)")
                      }
                      onMouseLeave={(e) =>
                        (e.currentTarget.style.backgroundColor = "var(--bg-tertiary)")
                      }
                    >
                      <div className="relative h-8 w-8 shrink-0">
                        <CoinIcon coinType={account.coinType} />
                      </div>
                      <div className="flex-1 min-w-0">
                        <p className="font-medium" style={{ color: "var(--text-primary)" }}>
                          {account.alias}
                        </p>
                        <p className="text-sm truncate font-mono" style={{ color: "var(--text-muted)" }}>
                          {truncateAddress(account.address)} · {account.coinType}
                        </p>
                      </div>
                    </button>
                  ))}
                </div>
              </CardContent>
            </Card>
          </div>
        </main>
        <Footer />
      </div>
    );
  }

  // ---------------------------------------------------------------------------
  // Main history view
  // ---------------------------------------------------------------------------

  const coinConfig = COIN_CONFIGS[selectedAccount.coinType];
  const price = prices[selectedAccount.coinType]?.usd ?? 0;
  const balanceUsd =
    price > 0 ? parseFloat(selectedAccount.balance || "0") * price : null;

  return (
    <div className="flex flex-col min-h-screen">
      <Header />

      <main className="flex-1 px-4 sm:px-6 lg:px-8 py-8">
        <div className="max-w-6xl mx-auto space-y-5">

          {/* ── Row 1: Back (left) · Refresh (right) ── */}
          <div className="flex items-center justify-between">
            <Link href="/dashboard">
              <Button variant="ghost" size="sm">
                <ArrowLeft className="h-4 w-4 mr-2" />
                Back
              </Button>
            </Link>

            <Button
              variant="outline"
              size="sm"
              onClick={() => void fetchData(selectedAccount)}
              disabled={isLoading || isLoadingMore}
            >
              <RefreshCw
                className={`h-3.5 w-3.5 mr-1.5 ${isLoading ? "animate-spin" : ""}`}
              />
              Refresh
            </Button>
          </div>

          {/* ── Row 2: Account info + balance ── */}
          <div
            className="flex flex-wrap items-start gap-4 p-4 rounded-xl"
            style={{
              backgroundColor: "var(--bg-secondary)",
              border: "1px solid var(--border-color)",
            }}
          >
            {/* Coin icon */}
            <div className="relative h-10 w-10 shrink-0 mt-0.5">
              <CoinIcon coinType={selectedAccount.coinType} />
            </div>

            {/* Name + address */}
            <div className="flex-1 min-w-0 space-y-1">
              <div className="flex items-center gap-2 flex-wrap">
                <h1 className="text-base font-semibold" style={{ color: "var(--text-primary)" }}>
                  {selectedAccount.alias}
                </h1>
                <span
                  className="text-xs px-1.5 py-0.5 rounded font-medium"
                  style={{
                    backgroundColor: "var(--accent-bg)",
                    color: "var(--text-secondary)",
                  }}
                >
                  {selectedAccount.coinType}
                </span>
              </div>
              {/* Full address — break-all so it wraps instead of truncating */}
              <p
                className="text-xs font-mono break-all leading-relaxed"
                style={{ color: "var(--text-muted)" }}
              >
                {selectedAccount.address}
              </p>
            </div>

            {/* Balance */}
            <div className="text-right shrink-0">
              <p className="text-base font-semibold" style={{ color: "var(--text-primary)" }}>
                {formatBalance(selectedAccount.balance || "0", coinConfig.decimals, 6)}{" "}
                {selectedAccount.coinType}
              </p>
              {balanceUsd !== null && (
                <p className="text-sm" style={{ color: "var(--text-muted)" }}>
                  {formatFiat(balanceUsd, currency)}
                </p>
              )}
            </div>
          </div>

          {/* ── Filter + sort bar ── */}
          <div className="flex flex-wrap gap-3 items-center">
            <SegmentGroup<DirectionFilter>
              value={filterDirection}
              onChange={setFilterDirection}
              options={[
                { value: "all", label: "All" },
                { value: "sent", label: "Sent" },
                { value: "received", label: "Received" },
              ]}
            />

            <SegmentGroup<StatusFilter>
              value={filterStatus}
              onChange={setFilterStatus}
              options={[
                { value: "all", label: "All status" },
                { value: "confirmed", label: "Confirmed" },
                { value: "pending", label: "Pending" },
                { value: "failed", label: "Failed" },
              ]}
            />

            <div
              className="ml-auto text-xs"
              style={{ color: "var(--text-muted)" }}
            >
              {!isLoading && (
                <>
                  {processed.length} transaction{processed.length !== 1 ? "s" : ""}
                  {transactions.length !== processed.length &&
                    ` (filtered from ${transactions.length})`}
                </>
              )}
            </div>
          </div>

          {/* ── Content ── */}
          {isLoading && transactions.length === 0 ? (
            // Full-screen skeleton: only shown on the very first load before any
            // transaction arrives via the streaming callback.
            <div
              className="flex flex-col items-center justify-center py-24 gap-3"
              style={{ color: "var(--text-muted)" }}
            >
              <Loader2 className="h-8 w-8 animate-spin" />
              <p className="text-sm">Fetching transactions…</p>
            </div>
          ) : error && transactions.length === 0 ? (
            <Card>
              <CardContent className="flex flex-col items-center gap-4 py-12">
                <AlertCircle className="h-10 w-10" style={{ color: "#ef4444" }} />
                <div className="text-center">
                  <p className="font-medium mb-1" style={{ color: "var(--text-primary)" }}>
                    Unable to fetch transactions
                  </p>
                  <p className="text-sm" style={{ color: "var(--text-muted)" }}>
                    {error}
                  </p>
                </div>
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => void fetchData(selectedAccount)}
                >
                  <RefreshCw className="h-3.5 w-3.5 mr-1.5" />
                  Try again
                </Button>
              </CardContent>
            </Card>
          ) : (
            <>
              {/* Streaming progress indicator — visible while SOL fetches txs one
                  by one after the first row has already appeared in the table. */}
              {isLoading && transactions.length > 0 && (
                <div
                  className="flex items-center gap-2 px-1 text-xs"
                  style={{ color: "var(--text-muted)" }}
                >
                  <Loader2 className="h-3 w-3 animate-spin" />
                  Loading transactions…
                </div>
              )}

              {transactions.length === 0 ? (
                <Card>
                  <CardContent className="flex flex-col items-center gap-3 py-16">
                    <History className="h-10 w-10" style={{ color: "var(--text-muted)" }} />
                    <p className="text-sm" style={{ color: "var(--text-muted)" }}>
                      No transactions found for this address.
                    </p>
                  </CardContent>
                </Card>
              ) : processed.length === 0 ? (
                <Card>
                  <CardContent className="flex flex-col items-center gap-3 py-16">
                    <History className="h-10 w-10" style={{ color: "var(--text-muted)" }} />
                    <p className="text-sm" style={{ color: "var(--text-muted)" }}>
                      No transactions match the current filters.
                    </p>
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={() => {
                        setFilterDirection("all");
                        setFilterStatus("all");
                      }}
                    >
                      Clear filters
                    </Button>
                  </CardContent>
                </Card>
              ) : (
                <>
                {/* ── Transaction table ── */}
              <Card className="overflow-hidden">
                <div className="overflow-x-auto">
                  <table className="w-full text-sm">
                    <thead>
                      <tr
                        style={{
                          borderBottom: "1px solid var(--border)",
                          backgroundColor: "var(--bg-tertiary)",
                        }}
                      >
                        <th className="px-4 py-3 text-left font-medium" style={{ color: "var(--text-secondary)" }}>
                          <button
                            onClick={() => handleSortToggle("date")}
                            className="flex items-center hover:opacity-80 transition-opacity"
                          >
                            Date <SortIcon field="date" sortField={sortField} sortDir={sortDir} />
                          </button>
                        </th>
                        <th className="px-4 py-3 text-left font-medium" style={{ color: "var(--text-secondary)" }}>
                          Type
                        </th>
                        <th className="px-4 py-3 text-left font-medium" style={{ color: "var(--text-secondary)" }}>
                          From / To
                        </th>
                        <th className="px-4 py-3 text-right font-medium" style={{ color: "var(--text-secondary)" }}>
                          <button
                            onClick={() => handleSortToggle("amount")}
                            className="flex items-center justify-end w-full hover:opacity-80 transition-opacity"
                          >
                            Amount <SortIcon field="amount" sortField={sortField} sortDir={sortDir} />
                          </button>
                        </th>
                        <th className="px-4 py-3 text-right font-medium" style={{ color: "var(--text-secondary)" }}>
                          Fee
                        </th>
                        <th className="px-4 py-3 text-left font-medium" style={{ color: "var(--text-secondary)" }}>
                          Transaction Hash
                        </th>
                        <th className="px-4 py-3 text-center font-medium" style={{ color: "var(--text-secondary)" }}>
                          Status
                        </th>
                        <th className="px-4 py-3" />
                      </tr>
                    </thead>
                    <tbody>
                      {paginated.map((tx, idx) => {
                        const direction = deriveTransactionDirection(
                          tx,
                          selectedAccount.address,
                        );
                        const usdValue =
                          price > 0 ? parseFloat(tx.amount || "0") * price : null;
                        const feeUsd =
                          price > 0 ? parseFloat(tx.fee || "0") * price : null;
                        const explorerLink = getExplorerUrl(tx.hash, tx.coinType, network);
                        // IOTA timestamps are in ms; BTC/ETH/SOL are in seconds
                        const tsMs =
                          tx.timestamp > 1e12
                            ? tx.timestamp
                            : tx.timestamp * 1000;

                        return (
                          <tr
                            key={tx.id}
                            style={{
                              borderBottom:
                                idx < paginated.length - 1
                                  ? "1px solid var(--border)"
                                  : "none",
                            }}
                          >
                            {/* Date */}
                            <td
                              className="px-4 py-3 whitespace-nowrap"
                              style={{ color: "var(--text-secondary)" }}
                            >
                              {tsMs > 0 ? (
                                formatDateTime(tsMs)
                              ) : (
                                <span style={{ color: "var(--text-muted)" }}>—</span>
                              )}
                            </td>

                            {/* Type */}
                            <td className="px-4 py-3 whitespace-nowrap">
                              <DirectionBadge direction={direction} />
                            </td>

                            {/* From / To counterpart address */}
                            <td className="px-4 py-3">
                              {(() => {
                                const counterpart =
                                  direction === "sent"
                                    ? tx.to
                                    : direction === "received"
                                    ? tx.from
                                    : tx.to || tx.from;
                                if (!counterpart) {
                                  return <span style={{ color: "var(--text-muted)" }}>—</span>;
                                }
                                const ownAccount = accounts.find(
                                  (a) => a.address.toLowerCase() === counterpart.toLowerCase()
                                );
                                return (
                                  <div className="flex items-start gap-1.5">
                                    <div className="flex flex-col gap-0.5">
                                      <code
                                        className="text-xs font-mono"
                                        style={{ color: "var(--text-secondary)" }}
                                      >
                                        {truncateAddress(counterpart, 6, 4)}
                                      </code>
                                      {ownAccount && (
                                        <span
                                          className="text-[10px] leading-none"
                                          style={{ color: "var(--text-muted)" }}
                                        >
                                          ~ {ownAccount.alias}
                                        </span>
                                      )}
                                    </div>
                                    <button
                                      onClick={() => void copyToClipboard(counterpart).then((ok) => {
                                        if (ok) toast.success("Address copied");
                                      })}
                                      className="opacity-50 hover:opacity-100 transition-opacity shrink-0 mt-0.5"
                                      aria-label="Copy address"
                                    >
                                      <Copy className="h-3 w-3" />
                                    </button>
                                  </div>
                                );
                              })()}
                            </td>

                            {/* Amount */}
                            <td className="px-4 py-3 text-right whitespace-nowrap">
                              <div
                                className="font-medium"
                                style={{ color: "var(--text-primary)" }}
                              >
                                {formatBalance(tx.amount, coinConfig.decimals, 6)}{" "}
                                {tx.coinType}
                              </div>
                              {usdValue !== null && (
                                <div
                                  className="text-xs mt-0.5"
                                  style={{ color: "var(--text-muted)" }}
                                >
                                  {formatFiat(usdValue, currency)}
                                </div>
                              )}
                            </td>

                            {/* Fee */}
                            <td className="px-4 py-3 text-right whitespace-nowrap">
                              {tx.fee && parseFloat(tx.fee) > 0 ? (
                                <>
                                  <div
                                    className="text-xs"
                                    style={{ color: "var(--text-secondary)" }}
                                  >
                                    {formatBalance(tx.fee, coinConfig.decimals, 6)}{" "}
                                    {tx.coinType}
                                  </div>
                                  {feeUsd !== null && (
                                    <div
                                      className="text-xs"
                                      style={{ color: "var(--text-muted)" }}
                                    >
                                      {formatFiat(feeUsd, currency)}
                                    </div>
                                  )}
                                </>
                              ) : (
                                <span style={{ color: "var(--text-muted)" }}>—</span>
                              )}
                            </td>

                            {/* Hash */}
                            <td className="px-4 py-3">
                              <div className="flex items-center gap-1.5">
                                <code
                                  className="text-xs font-mono"
                                  style={{ color: "var(--text-secondary)" }}
                                >
                                  {truncateAddress(tx.hash, 8, 6)}
                                </code>
                                <button
                                  onClick={() => void handleCopyHash(tx.hash)}
                                  className="opacity-50 hover:opacity-100 transition-opacity shrink-0"
                                  aria-label="Copy transaction hash"
                                >
                                  <Copy className="h-3 w-3" />
                                </button>
                              </div>
                            </td>

                            {/* Status */}
                            <td className="px-4 py-3 text-center whitespace-nowrap">
                              <StatusBadge status={tx.status} />
                            </td>

                            {/* Explorer link */}
                            <td className="px-4 py-3 text-right whitespace-nowrap">
                              <div className="inline-flex items-center gap-2">
                                <a
                                  href={explorerLink}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="inline-flex items-center gap-1 text-xs hover:opacity-80 transition-opacity"
                                  style={{ color: "var(--text-secondary)" }}
                                >
                                  <ExternalLink className="h-3.5 w-3.5" />
                                  View
                                </a>

                                {/* BTC pending tx: mempool.space Accelerator link */}
                                {tx.status === "pending" && tx.coinType === "BTC" && (
                                  <a
                                    href={
                                      network === "mainnet"
                                        ? `https://mempool.space/tx/${tx.hash}#accelerate`
                                        : `https://mempool.space/testnet4/tx/${tx.hash}#accelerate`
                                    }
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className="inline-flex items-center gap-1 text-xs hover:opacity-80 transition-opacity"
                                    style={{ color: "var(--text-secondary)" }}
                                  >
                                    <ExternalLink className="h-3.5 w-3.5" />
                                    Speed Up
                                  </a>
                                )}
                              </div>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </Card>

              {/* ── Pagination bar ── */}
              <div className="flex flex-wrap items-center justify-between gap-4">
                {/* Rows per page */}
                <SegmentGroup<RowsPerPage>
                  label="Rows per page:"
                  value={rowsPerPage}
                  onChange={setRowsPerPage}
                  options={[
                    { value: 10, label: "10" },
                    { value: 20, label: "20" },
                    { value: 50, label: "50" },
                    { value: 100, label: "100" },
                    { value: "all", label: "All" },
                  ]}
                />

                {/* Page navigation */}
                {rowsPerPage !== "all" && totalPages > 1 && (
                  <div className="flex items-center gap-1">
                    <Button
                      variant="ghost"
                      size="icon"
                      className="h-7 w-7"
                      onClick={() => setCurrentPage(1)}
                      disabled={currentPage === 1}
                    >
                      <ChevronsLeft className="h-4 w-4" />
                    </Button>
                    <Button
                      variant="ghost"
                      size="icon"
                      className="h-7 w-7"
                      onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
                      disabled={currentPage === 1}
                    >
                      <ChevronLeft className="h-4 w-4" />
                    </Button>

                    {Array.from({ length: totalPages }, (_, i) => i + 1)
                      .filter(
                        (p) =>
                          p === 1 ||
                          p === totalPages ||
                          Math.abs(p - currentPage) <= 1,
                      )
                      .reduce<(number | "…")[]>((acc, p, i, arr) => {
                        if (
                          i > 0 &&
                          typeof arr[i - 1] === "number" &&
                          (p as number) - (arr[i - 1] as number) > 1
                        ) {
                          acc.push("…");
                        }
                        acc.push(p);
                        return acc;
                      }, [])
                      .map((p, i) =>
                        p === "…" ? (
                          <span
                            key={`ellipsis-${i}`}
                            className="px-1 text-sm"
                            style={{ color: "var(--text-muted)" }}
                          >
                            …
                          </span>
                        ) : (
                          <button
                            key={p}
                            onClick={() => setCurrentPage(p as number)}
                            className="h-7 w-7 rounded text-xs font-medium transition-colors"
                            style={{
                              backgroundColor:
                                currentPage === p
                                  ? "var(--accent)"
                                  : "transparent",
                              color:
                                currentPage === p
                                  ? "var(--accent-foreground, #fff)"
                                  : "var(--text-secondary)",
                            }}
                          >
                            {p}
                          </button>
                        ),
                      )}

                    <Button
                      variant="ghost"
                      size="icon"
                      className="h-7 w-7"
                      onClick={() =>
                        setCurrentPage((p) => Math.min(totalPages, p + 1))
                      }
                      disabled={currentPage === totalPages}
                    >
                      <ChevronRight className="h-4 w-4" />
                    </Button>
                    <Button
                      variant="ghost"
                      size="icon"
                      className="h-7 w-7"
                      onClick={() => setCurrentPage(totalPages)}
                      disabled={currentPage === totalPages}
                    >
                      <ChevronsRight className="h-4 w-4" />
                    </Button>

                    <span
                      className="ml-2 text-xs"
                      style={{ color: "var(--text-muted)" }}
                    >
                      Page {currentPage} of {totalPages}
                    </span>
                  </div>
                )}
              </div>
                </>
              )}

              {/* ── Load older transactions ── */}
              {nextCursor !== null && !isLoading && (
                <div className="flex flex-col items-center gap-2 pt-2">
                  <p className="text-xs" style={{ color: "var(--text-muted)" }}>
                    Showing the latest {transactions.length} transaction{transactions.length !== 1 ? "s" : ""} — older history is available.
                  </p>
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => void fetchMore()}
                    disabled={isLoadingMore}
                  >
                    {isLoadingMore ? (
                      <Loader2 className="h-3.5 w-3.5 mr-1.5 animate-spin" />
                    ) : (
                      <ChevronDown className="h-3.5 w-3.5 mr-1.5" />
                    )}
                    {isLoadingMore ? "Loading…" : "Load older transactions"}
                  </Button>
                </div>
              )}
            </>
          )}
        </div>
      </main>

      <Footer />
    </div>
  );
}

// ---------------------------------------------------------------------------
// Page export
// ---------------------------------------------------------------------------

export default function HistoryPage() {
  return (
    <ProtectedRoute>
      <Suspense
        fallback={
          <div className="min-h-screen flex items-center justify-center">
            <Loader2 className="h-8 w-8 animate-spin" />
          </div>
        }
      >
        <HistoryContent />
      </Suspense>
    </ProtectedRoute>
  );
}
