"use client";

import { useEffect, useState, useCallback, useMemo } from "react";
import { useRouter } from "next/navigation";
import { Header } from "@/components/layout/header";
import { Footer } from "@/components/layout/footer";
import { ProtectedRoute } from "@/components/wallet/protected-route";
import { AccountCard } from "@/components/wallet/account-card";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useWalletStore } from "@/store/wallet";
import { formatFiat, timeAgo } from "@/lib/utils";
import { fetchPrices, clearPriceCache } from "@/lib/api/price";
import { clearBalanceCache } from "@/lib/api/balance";
import { COIN_CONFIGS, COIN_TYPES, CURRENCY_SYMBOLS } from "@/constants";
import type { CoinType, PriceData, Account } from "@/types";
import {
  RefreshCw,
  TrendingUp,
  TrendingDown,
  Wallet,
  Plus,
  Loader2,
  Eye,
  EyeOff,
  Edit2,
  X,
  Check,
  Layers,
  ArrowRight,
} from "lucide-react";
import { CoinIcon } from "@/components/wallet/coin-icon";

function DashboardContent() {
  const { activeProfile, refreshBalances, addAccount, addBatchAccounts, toggleAccountVisibility, updateAccountAlias, dashboardCoinFilter, setDashboardCoinFilter } = useWalletStore();
  const router = useRouter();
  const [prices, setPrices] = useState<PriceData>({});
  const [, setLastPriceUpdate] = useState<number>(0);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [showHidden, setShowHidden] = useState(false);
  const [editingAlias, setEditingAlias] = useState<string | null>(null);
  const [aliasValue, setAliasValue] = useState("");

  // Add Account Modal State
  const [showAddModal, setShowAddModal] = useState(false);
  const [selectedCoin, setSelectedCoin] = useState<CoinType>("BTC");
  const [accountAlias, setAccountAlias] = useState("");
  const [isBatchMode, setIsBatchMode] = useState(false);
  const [batchCount, setBatchCount] = useState("1");
  const [isAdding, setIsAdding] = useState(false);

  // Sweep Modal State
  const [showSweepModal, setShowSweepModal] = useState(false);
  const [selectedSweepCoin, setSelectedSweepCoin] = useState<CoinType>("BTC");

  const accounts = useMemo(() => activeProfile?.accounts || [], [activeProfile?.accounts]);
  const network = activeProfile?.settings.network || "mainnet";
  const currency = activeProfile?.settings.currency || "USD";

  // Coins with ≥2 accounts — eligible for sweep
  const sweepEligibleCoins = useMemo(() => {
    return COIN_TYPES.reduce(
      (acc, coin) => {
        acc[coin] = accounts.filter(a => a.coinType === coin).length >= 2;
        return acc;
      },
      {} as Record<CoinType, boolean>
    );
  }, [accounts]);

  const openSweepModal = () => {
    // Auto-select first eligible coin, fallback to BTC
    const firstEligible = COIN_TYPES.find(c => sweepEligibleCoins[c]) ?? "BTC";
    setSelectedSweepCoin(firstEligible);
    setShowSweepModal(true);
  };

  // Separate visible and hidden accounts
  const visibleAccounts = useMemo(() => accounts.filter(a => !a.hidden), [accounts]);
  const hiddenAccounts = useMemo(() => accounts.filter(a => a.hidden), [accounts]);
  const displayAccounts = useMemo(() => showHidden ? accounts : visibleAccounts, [showHidden, accounts, visibleAccounts]);

  // Group accounts by coin type
  const accountsByCoin = useMemo(() => displayAccounts.reduce(
    (acc, account) => {
      if (!acc[account.coinType]) {
        acc[account.coinType] = [];
      }
      acc[account.coinType].push(account);
      return acc;
    },
    {} as Record<CoinType, typeof accounts>
  ), [displayAccounts]);

  // Calculate total portfolio value
  const totalValue = useMemo(() => displayAccounts.reduce((sum, account) => {
    const price = prices[account.coinType]?.usd || 0;
    const balance = parseFloat(account.balance || "0");
    return sum + balance * price;
  }, 0), [displayAccounts, prices]);

  // Per-coin totals — only coins with at least one visible account
  const coinTotals = useMemo(() => {
    return COIN_TYPES.reduce(
      (acc, coin) => {
        const coinAccounts = displayAccounts.filter(a => a.coinType === coin);
        if (coinAccounts.length === 0) return acc;
        const price = prices[coin]?.usd || 0;
        acc[coin] = coinAccounts.reduce((sum, a) => sum + parseFloat(a.balance || "0") * price, 0);
        return acc;
      },
      {} as Partial<Record<CoinType, number>>
    );
  }, [displayAccounts, prices]);

  // Fetch prices
  const fetchPricesData = useCallback(async () => {
    try {
      const priceData = await fetchPrices(currency);
      setPrices(priceData);
      setLastPriceUpdate(Date.now());
    } catch (error) {
      console.error("Error fetching prices:", error);
    }
  }, [currency]);

  // Calculate last balance update from accounts (tracks both manual and auto refresh)
  const lastBalanceUpdate = useMemo(() => {
    if (displayAccounts.length === 0) return 0;
    const timestamps = displayAccounts
      .map(a => a.lastBalanceUpdate)
      .filter((t): t is number => t !== undefined);
    return timestamps.length > 0 ? Math.max(...timestamps) : 0;
  }, [displayAccounts]);

  // Refresh all data (prices and balances)
  const handleRefresh = useCallback(async () => {
    setIsRefreshing(true);
    try {
      // Clear caches to force fresh fetch
      clearPriceCache();
      clearBalanceCache();
      await Promise.all([fetchPricesData(), refreshBalances()]);
    } finally {
      setIsRefreshing(false);
    }
  }, [fetchPricesData, refreshBalances]);

  // Initial fetch - balance refresh is now handled globally by ProtectedRoute
  // but we also fetch prices here since they're page-specific
  useEffect(() => {
    void fetchPricesData();
  }, [fetchPricesData]);

  // Handle add account/s
  const handleAddAccounts = async () => {
    setIsAdding(true);
    try {
      if (isBatchMode) {
        const count = parseInt(batchCount, 10);
        if (isNaN(count) || count < 1 || count > 50) return;
        await addBatchAccounts(selectedCoin, count);
      } else {
        await addAccount(selectedCoin, accountAlias || undefined);
      }
      setShowAddModal(false);
      setAccountAlias("");
      setBatchCount("1");
      setIsBatchMode(false);
    } finally {
      setIsAdding(false);
    }
  };

  // Edit alias
  const startEditAlias = (account: Account) => {
    setEditingAlias(account.id);
    setAliasValue(account.alias);
  };

  const saveAlias = (accountId: string) => {
    if (aliasValue.trim()) {
      updateAccountAlias(accountId, aliasValue.trim());
    }
    setEditingAlias(null);
    setAliasValue("");
  };

  const cancelEditAlias = () => {
    setEditingAlias(null);
    setAliasValue("");
  };

  return (
    <div className="flex flex-col min-h-screen" style={{ backgroundColor: 'var(--bg-primary)' }}>
      <Header />

      <main className="flex-1 px-4 sm:px-6 lg:px-8 py-8 animate-content-fade">
        <div className="max-w-6xl mx-auto space-y-8">
          {/* Portfolio Overview */}
          <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <Card className="sm:col-span-2 card-interactive">
              <CardContent className="pt-6">
                <div className="flex items-start gap-4 sm:gap-6">
                  {/* Left — label + total value + subtitle */}
                  <div className="flex-1 min-w-0">
                    <p className="text-sm font-medium mb-2" style={{ color: 'var(--text-muted)' }}>
                      Total Portfolio Value
                    </p>
                    <div className="text-2xl sm:text-3xl font-bold" style={{ color: 'var(--text-primary)' }}>
                      {formatFiat(totalValue, currency)}
                    </div>
                    <p className="text-xs sm:text-sm mt-1" style={{ color: 'var(--text-muted)' }}>
                      {displayAccounts.length} account{displayAccounts.length !== 1 ? "s" : ""} across{" "}
                      {Object.keys(accountsByCoin).length} coins
                    </p>
                  </div>

                  {/* Vertical divider + per-coin breakdown */}
                  {(Object.entries(coinTotals) as [CoinType, number][]).length > 0 && (
                    <>
                      <div className="w-px self-stretch shrink-0" style={{ backgroundColor: 'var(--border-color)' }} />
                      <div
                        className={`shrink-0 self-center ${
                          (Object.entries(coinTotals) as [CoinType, number][]).length > 2
                            ? 'grid grid-cols-1 sm:grid-cols-2 gap-x-5 gap-y-1.5'
                            : 'flex flex-col gap-1.5'
                        }`}
                      >
                        {(Object.entries(coinTotals) as [CoinType, number][]).map(([coin, value]) => (
                          <div key={coin} className="flex items-center gap-1.5 whitespace-nowrap">
                            <div className="relative h-3.5 w-3.5 shrink-0">
                              <CoinIcon coinType={coin} />
                            </div>
                            <span className="text-xs font-medium" style={{ color: 'var(--text-muted)' }}>{coin}</span>
                            <span className="text-xs" style={{ color: 'var(--text-muted)' }}>—</span>
                            <span className="text-xs font-semibold tabular-nums" style={{ color: 'var(--text-primary)' }}>
                              {formatFiat(value, currency)}
                            </span>
                          </div>
                        ))}
                      </div>
                    </>
                  )}
                </div>
              </CardContent>
            </Card>

            <Card className="card-interactive">
              <CardHeader className="pb-2">
                <CardTitle className="text-sm font-medium" style={{ color: 'var(--text-muted)' }}>
                  Network
                </CardTitle>
              </CardHeader>
              <CardContent>
                <div className="text-lg font-semibold capitalize" style={{ color: 'var(--text-primary)' }}>{network}</div>
                <p className="text-sm" style={{ color: 'var(--text-muted)' }}>
                  {network === "mainnet" ? "Real funds" : "Test funds"}
                </p>
              </CardContent>
            </Card>

            <Card className="card-interactive">
              <CardHeader className="pb-2">
                <CardTitle className="text-sm font-medium" style={{ color: 'var(--text-muted)' }}>
                  Last Updated
                </CardTitle>
              </CardHeader>
              <CardContent>
                <div className="text-lg font-semibold" style={{ color: 'var(--text-primary)' }}>
                  {lastBalanceUpdate ? timeAgo(lastBalanceUpdate) : "Just now"}
                </div>
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={handleRefresh}
                  disabled={isRefreshing}
                  className="mt-1 h-auto p-0"
                >
                  <RefreshCw
                    className={`h-3 w-3 mr-1 ${isRefreshing ? "animate-spin" : ""}`}
                  />
                  Refresh
                </Button>
              </CardContent>
            </Card>
          </div>

          {/* Price Ticker */}
          <Card className="card-interactive">
            <CardContent className="py-4">
              <div className="flex gap-6 overflow-x-auto">
                {Object.entries(prices).map(([coin, data]) => (
                  <div key={coin} className="flex items-center gap-2 whitespace-nowrap">
                    <div className="relative h-6 w-6">
                      <CoinIcon coinType={coin as CoinType} />
                    </div>
                    <div>
                      <div className="font-medium" style={{ color: 'var(--text-primary)' }}>
                        {CURRENCY_SYMBOLS[currency] || '$'}{data.usd.toFixed(2)}
                      </div>
                      <div
                        className={`text-xs flex items-center gap-0.5 ${
                          data.usd_24h_change >= 0 ? "text-green-500" : "text-red-500"
                        }`}
                      >
                        {data.usd_24h_change >= 0 ? (
                          <TrendingUp className="h-3 w-3" />
                        ) : (
                          <TrendingDown className="h-3 w-3" />
                        )}
                        {Math.abs(data.usd_24h_change).toFixed(2)}%
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            </CardContent>
          </Card>

          {/* Accounts Section */}
          <div className="space-y-4">
            <div className="flex items-center justify-between flex-wrap gap-2">
              <h2 className="text-xl font-semibold" style={{ color: 'var(--text-primary)' }}>Accounts</h2>
              <div className="flex items-center gap-2 flex-wrap justify-end">
                {hiddenAccounts.length > 0 && (
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => setShowHidden(!showHidden)}
                  >
                    {showHidden ? <EyeOff className="h-4 w-4 mr-1" /> : <Eye className="h-4 w-4 mr-1" />}
                    {showHidden ? "Hide Hidden" : `Show Hidden (${hiddenAccounts.length})`}
                  </Button>
                )}

                <Button variant="outline" onClick={openSweepModal} title="Consolidate multiple account balances into one address">
                  <Layers className="h-4 w-4 mr-1" />
                  Sweep
                </Button>

                <Button onClick={() => setShowAddModal(true)}>
                  <Plus className="h-4 w-4 mr-1" />
                  Add Account/s
                </Button>
              </div>
            </div>

            {/* Add Account Modal */}
            {showAddModal && (
              <div className="fixed inset-0 z-50 flex items-center justify-center animate-modal-backdrop" style={{ backgroundColor: 'var(--overlay-bg)' }}>
                <Card className="w-full max-w-md mx-4 animate-modal-content">
                  <CardHeader className="flex flex-row items-center justify-between">
                    <CardTitle>Add Account/s</CardTitle>
                    <button
                      onClick={() => {
                        setShowAddModal(false);
                        setAccountAlias("");
                        setBatchCount("1");
                        setIsBatchMode(false);
                      }}
                      style={{ color: 'var(--text-muted)' }}
                    >
                      <X className="h-5 w-5" />
                    </button>
                  </CardHeader>
                  <CardContent className="space-y-4">
                    <p className="text-sm" style={{ color: 'var(--text-muted)' }}>
                      Create a new wallet account for a supported cryptocurrency.
                    </p>

                    {/* Currency Selection */}
                    <div className="space-y-2">
                      <Label>Cryptocurrency</Label>
                      <div className="grid grid-cols-2 gap-2">
                        {COIN_TYPES.map((coin) => (
                          <button
                            key={coin}
                            onClick={() => setSelectedCoin(coin)}
                            className="p-3 rounded-lg border text-left transition-colors"
                            style={{
                              borderColor: selectedCoin === coin ? 'var(--text-primary)' : 'var(--border-color)',
                              backgroundColor: selectedCoin === coin ? 'var(--accent-bg)' : 'transparent',
                            }}
                          >
                            <div className="font-medium" style={{ color: 'var(--text-primary)' }}>{coin}</div>
                            <div className="text-sm" style={{ color: 'var(--text-muted)' }}>
                              {COIN_CONFIGS[coin].name}
                            </div>
                          </button>
                        ))}
                      </div>
                    </div>

                    {/* Batch Mode Toggle */}
                    <div className="flex items-center gap-2">
                      <input
                        type="checkbox"
                        id="batchMode"
                        checked={isBatchMode}
                        onChange={(e) => setIsBatchMode(e.target.checked)}
                        className="rounded"
                      />
                      <Label htmlFor="batchMode" className="cursor-pointer">Generate multiple accounts</Label>
                    </div>

                    {/* Account Name or Batch Count */}
                    {isBatchMode ? (
                      <div className="space-y-2">
                        <Label>Number of Accounts (1-50)</Label>
                        <Input
                          type="number"
                          min={1}
                          max={50}
                          value={batchCount}
                          onChange={(e) => setBatchCount(e.target.value)}
                        />
                      </div>
                    ) : (
                      <div className="space-y-2">
                        <Label>Account Name (optional)</Label>
                        <Input
                          placeholder={`My ${selectedCoin} Account`}
                          value={accountAlias}
                          onChange={(e) => setAccountAlias(e.target.value)}
                        />
                      </div>
                    )}

                    <div className="flex gap-2">
                      <Button
                        variant="outline"
                        onClick={() => {
                          setShowAddModal(false);
                          setAccountAlias("");
                          setBatchCount("1");
                          setIsBatchMode(false);
                        }}
                        className="flex-1"
                      >
                        Cancel
                      </Button>
                      <Button onClick={handleAddAccounts} disabled={isAdding} className="flex-1">
                        {isAdding ? (
                          <>
                            <Loader2 className="h-4 w-4 mr-2 animate-spin" />
                            Adding...
                          </>
                        ) : (
                          <>
                            <Plus className="h-4 w-4 mr-2" />
                            {isBatchMode ? `Add ${batchCount} Accounts` : "Add Account"}
                          </>
                        )}
                      </Button>
                    </div>
                  </CardContent>
                </Card>
              </div>
            )}

            {/* Sweep Modal */}
            {showSweepModal && (
              <div className="fixed inset-0 z-50 flex items-center justify-center animate-modal-backdrop" style={{ backgroundColor: 'var(--overlay-bg)' }}>
                <Card className="w-full max-w-md mx-4 animate-modal-content">
                  <CardHeader className="flex flex-row items-center justify-between">
                    <div>
                      <CardTitle className="flex items-center gap-2">
                        <Layers className="h-5 w-5" />
                        Sweep Accounts
                      </CardTitle>
                      <p className="text-sm mt-1" style={{ color: 'var(--text-muted)' }}>
                        Consolidate balances from multiple accounts into one address.
                      </p>
                    </div>
                    <button
                      onClick={() => setShowSweepModal(false)}
                      style={{ color: 'var(--text-muted)' }}
                    >
                      <X className="h-5 w-5" />
                    </button>
                  </CardHeader>
                  <CardContent className="space-y-4">
                    <div className="space-y-2">
                      <Label>Select cryptocurrency to sweep</Label>
                      <div className="grid grid-cols-2 gap-2">
                        {COIN_TYPES.map((coin) => {
                          const eligible = sweepEligibleCoins[coin];
                          const coinAccountCount = accounts.filter(a => a.coinType === coin).length;
                          return (
                            <button
                              key={coin}
                              onClick={() => eligible && setSelectedSweepCoin(coin)}
                              disabled={!eligible}
                              className="p-3 rounded-lg border text-left transition-colors"
                              style={{
                                borderColor: selectedSweepCoin === coin && eligible ? 'var(--text-primary)' : 'var(--border-color)',
                                backgroundColor: selectedSweepCoin === coin && eligible ? 'var(--accent-bg)' : 'transparent',
                                opacity: eligible ? 1 : 0.45,
                                cursor: eligible ? 'pointer' : 'not-allowed',
                              }}
                            >
                              <div className="font-medium" style={{ color: 'var(--text-primary)' }}>{coin}</div>
                              <div className="text-xs mt-0.5" style={{ color: 'var(--text-muted)' }}>
                                {eligible
                                  ? `${coinAccountCount} accounts`
                                  : coinAccountCount === 0
                                    ? 'No accounts'
                                    : 'Need 2+ accounts'}
                              </div>
                            </button>
                          );
                        })}
                      </div>
                      {!COIN_TYPES.some(c => sweepEligibleCoins[c]) && (
                        <p className="text-sm text-center pt-1" style={{ color: 'var(--text-muted)' }}>
                          Add at least 2 accounts of the same coin to use Sweep.
                        </p>
                      )}
                    </div>

                    <div className="flex gap-2">
                      <Button
                        variant="outline"
                        onClick={() => setShowSweepModal(false)}
                        className="flex-1"
                      >
                        Cancel
                      </Button>
                      <Button
                        onClick={() => {
                          setShowSweepModal(false);
                          router.push(`/batch-send?coin=${selectedSweepCoin}`);
                        }}
                        disabled={!sweepEligibleCoins[selectedSweepCoin]}
                        className="flex-1"
                      >
                        Continue
                        <ArrowRight className="h-4 w-4 ml-2" />
                      </Button>
                    </div>
                  </CardContent>
                </Card>
              </div>
            )}

            {accounts.length === 0 ? (
              <Card className="card-interactive py-12">
                <CardContent className="flex flex-col items-center text-center">
                  <Wallet className="h-12 w-12 mb-4" style={{ color: 'var(--text-muted)' }} />
                  <h3 className="text-lg font-medium mb-2" style={{ color: 'var(--text-primary)' }}>No accounts yet</h3>
                  <p className="mb-4" style={{ color: 'var(--text-muted)' }}>
                    Add your first account to start managing your crypto
                  </p>
                  <Button onClick={() => setShowAddModal(true)}>
                    <Plus className="h-4 w-4 mr-1" />
                    Add Account/s
                  </Button>
                </CardContent>
              </Card>
            ) : (
              <Tabs
                value={dashboardCoinFilter in accountsByCoin || dashboardCoinFilter === 'all' ? dashboardCoinFilter : 'all'}
                onValueChange={(v) => setDashboardCoinFilter(v as CoinType | 'all')}
              >
                <TabsList>
                  <TabsTrigger value="all">All</TabsTrigger>
                  {Object.keys(accountsByCoin).map((coin) => (
                    <TabsTrigger key={coin} value={coin}>
                      {coin}
                    </TabsTrigger>
                  ))}
                </TabsList>

                <TabsContent value="all" className="mt-4">
                  <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-4">
                    {displayAccounts.map((account) => (
                      <AccountCardWrapper
                        key={account.id}
                        account={account}
                        network={network}
                        editingAlias={editingAlias}
                        aliasValue={aliasValue}
                        setAliasValue={setAliasValue}
                        startEditAlias={startEditAlias}
                        saveAlias={saveAlias}
                        cancelEditAlias={cancelEditAlias}
                        toggleVisibility={toggleAccountVisibility}
                      />
                    ))}
                  </div>
                </TabsContent>

                {Object.entries(accountsByCoin).map(([coin, coinAccounts]) => (
                  <TabsContent key={coin} value={coin} className="mt-4">
                    <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-4">
                      {coinAccounts.map((account) => (
                        <AccountCardWrapper
                          key={account.id}
                          account={account}
                          network={network}
                          editingAlias={editingAlias}
                          aliasValue={aliasValue}
                          setAliasValue={setAliasValue}
                          startEditAlias={startEditAlias}
                          saveAlias={saveAlias}
                          cancelEditAlias={cancelEditAlias}
                          toggleVisibility={toggleAccountVisibility}
                        />
                      ))}
                    </div>
                  </TabsContent>
                ))}
              </Tabs>
            )}
          </div>
        </div>
      </main>

      <Footer />
    </div>
  );
}

// Wrapper component to add edit/hide functionality
function AccountCardWrapper({
  account,
  network,
  editingAlias,
  aliasValue,
  setAliasValue,
  startEditAlias,
  saveAlias,
  cancelEditAlias,
  toggleVisibility,
}: {
  account: Account;
  network: "mainnet" | "testnet";
  editingAlias: string | null;
  aliasValue: string;
  setAliasValue: (v: string) => void;
  startEditAlias: (a: Account) => void;
  saveAlias: (id: string) => void;
  cancelEditAlias: () => void;
  toggleVisibility: (id: string) => void;
}) {
  return (
    <div className="relative">
      <AccountCard account={account} network={network} />
      <div className="absolute top-2 right-2 flex gap-1">
        {editingAlias === account.id ? (
          <div
            className="flex items-center gap-1 rounded-md shadow-sm border p-1"
            style={{
              backgroundColor: 'var(--bg-secondary)',
              borderColor: 'var(--border-color)',
            }}
          >
            <input
              type="text"
              value={aliasValue}
              onChange={(e) => setAliasValue(e.target.value)}
              className="w-24 text-xs px-1 py-0.5 bg-transparent border-none"
              style={{ color: 'var(--text-primary)' }}
              autoFocus
              onKeyDown={(e) => {
                if (e.key === "Enter") saveAlias(account.id);
                if (e.key === "Escape") cancelEditAlias();
              }}
            />
            <button
              onClick={() => saveAlias(account.id)}
              className="p-0.5 text-green-500 hover:text-green-700"
            >
              <Check className="h-3 w-3" />
            </button>
            <button
              onClick={cancelEditAlias}
              className="p-0.5 text-red-500 hover:text-red-700"
            >
              <X className="h-3 w-3" />
            </button>
          </div>
        ) : (
          <>
            <button
              onClick={() => startEditAlias(account)}
              className="p-1 rounded shadow-sm border transition-colors"
              style={{
                backgroundColor: 'var(--bg-secondary)',
                borderColor: 'var(--border-color)',
                color: 'var(--text-muted)',
              }}
              title="Edit alias"
            >
              <Edit2 className="h-3 w-3" />
            </button>
            <button
              onClick={() => toggleVisibility(account.id)}
              className="p-1 rounded shadow-sm border transition-colors"
              style={{
                backgroundColor: 'var(--bg-secondary)',
                borderColor: 'var(--border-color)',
                color: 'var(--text-muted)',
              }}
              title={account.hidden ? "Unhide" : "Hide"}
            >
              {account.hidden ? <Eye className="h-3 w-3" /> : <EyeOff className="h-3 w-3" />}
            </button>
          </>
        )}
      </div>
      {account.hidden && (
        <div
          className="absolute inset-0 rounded-lg pointer-events-none"
          style={{ backgroundColor: 'var(--bg-primary)', opacity: 0.5 }}
        />
      )}
    </div>
  );
}

export default function DashboardPage() {
  return (
    <ProtectedRoute>
      <DashboardContent />
    </ProtectedRoute>
  );
}
