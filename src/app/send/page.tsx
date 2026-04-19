"use client";

import { useState, useEffect, Suspense, useMemo } from "react";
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
import { truncateAddress, formatBalance, getConciseError, isAmountGreater } from "@/lib/utils";
import { COIN_CONFIGS } from "@/constants";
import { ArrowLeft, Loader2, Send, AlertTriangle } from "lucide-react";
import Link from "next/link";
import Image from "next/image";

function SendContent() {
  const searchParams = useSearchParams();
  const { activeProfile, vault } = useWalletStore();
  const toast = useToast();

  const [selectedAccountId, setSelectedAccountId] = useState<string | null>(null);
  const [toAddress, setToAddress] = useState("");
  const [amount, setAmount] = useState("");
  const [memo, setMemo] = useState("");
  const [isLoading, setIsLoading] = useState(false);
  const [txHash, setTxHash] = useState<string | null>(null);

  const accounts = useMemo(() => activeProfile?.accounts || [], [activeProfile?.accounts]);
  const network = activeProfile?.settings.network || "mainnet";

  // Get the actual account object from the store (always up-to-date)
  const selectedAccount = useMemo(() => {
    if (!selectedAccountId) return null;
    return accounts.find((a) => a.id === selectedAccountId) || null;
  }, [selectedAccountId, accounts]);

  // Get account from URL params
  useEffect(() => {
    const accountId = searchParams.get("account");
    if (!accountId) return;

    const account = accounts.find((a) => a.id === accountId);
    if (account && accountId !== selectedAccountId) {
      setSelectedAccountId(accountId);
    }
  }, [searchParams, accounts, selectedAccountId]);

  const handleSend = async () => {
    if (!selectedAccount || !vault) {
      toast.error("No account selected");
      return;
    }

    if (!toAddress.trim()) {
      toast.error("Please enter a recipient address");
      return;
    }

    if (!amount || parseFloat(amount) <= 0) {
      toast.error("Please enter a valid amount");
      return;
    }

    // Check sufficient balance (safe string comparison, no floating-point issues)
    if (isAmountGreater(amount, selectedAccount.balance || "0")) {
      toast.error(`Insufficient balance. You have ${formatBalance(selectedAccount.balance || "0")} ${selectedAccount.coinType}`);
      return;
    }

    const coin = getCoin(selectedAccount.coinType);

    // Validate address
    if (!coin.validateAddress(toAddress)) {
      toast.error("Invalid address for " + selectedAccount.coinType);
      return;
    }

    setIsLoading(true);

    try {
      // Derive private key
      const seed = mnemonicToSeed(vault.mnemonic);
      const privateKey = await coin.derivePrivateKey(seed, selectedAccount.derivationPath, network);

      // Send transaction
      const result = await coin.sendTransaction(privateKey, toAddress, amount, network);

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
    const coin = getCoin(selectedAccount.coinType);
    return coin.getExplorerUrl(hash, network);
  };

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
                <CardDescription>
                  Your transaction has been broadcast to the network.
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-4">
                <div className="p-4 bg-green-50 dark:bg-green-950/30 rounded-lg border border-green-200 dark:border-green-800">
                  <p className="text-sm font-mono break-all text-green-800 dark:text-green-200">
                    {txHash}
                  </p>
                </div>

                <div className="flex gap-2">
                  <a
                    href={getExplorerUrl(txHash)}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="flex-1"
                  >
                    <Button variant="outline" className="w-full">
                      View on Explorer
                    </Button>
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
                <CardDescription>
                  Send cryptocurrency to another address.
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-4">
                {/* Account Selection */}
                <div className="space-y-2">
                  <Label>From Account</Label>
                  {selectedAccount ? (
                    <div
                      className="p-3 rounded-lg flex items-center gap-3"
                      style={{
                        backgroundColor: 'var(--bg-tertiary)',
                      }}
                    >
                      <div className="relative h-8 w-8">
                        <Image
                          src={COIN_CONFIGS[selectedAccount.coinType].icon}
                          alt={selectedAccount.coinType}
                          fill
                          className={`object-contain ${selectedAccount.coinType === 'IOTA' ? 'iota-icon' : ''}`}
                        />
                      </div>
                      <div className="flex-1">
                        <p className="font-medium" style={{ color: 'var(--text-primary)' }}>{selectedAccount.alias}</p>
                        <p className="text-sm" style={{ color: 'var(--text-muted)' }}>
                          {truncateAddress(selectedAccount.address)} •{" "}
                          {formatBalance(selectedAccount.balance || "0")} {selectedAccount.coinType}
                        </p>
                      </div>
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() => setSelectedAccountId(null)}
                      >
                        Change
                      </Button>
                    </div>
                  ) : (
                    <div className="grid gap-2">
                      {accounts.map((account) => (
                        <button
                          key={account.id}
                          onClick={() => setSelectedAccountId(account.id)}
                          className="p-3 rounded-lg flex items-center gap-3 text-left transition-colors"
                          style={{
                            backgroundColor: 'var(--bg-tertiary)',
                          }}
                          onMouseEnter={(e) => e.currentTarget.style.backgroundColor = 'var(--accent-hover)'}
                          onMouseLeave={(e) => e.currentTarget.style.backgroundColor = 'var(--bg-tertiary)'}
                        >
                          <div className="relative h-8 w-8">
                            <Image
                              src={COIN_CONFIGS[account.coinType].icon}
                              alt={account.coinType}
                              fill
                              className={`object-contain ${account.coinType === 'IOTA' ? 'iota-icon' : ''}`}
                            />
                          </div>
                          <div className="flex-1">
                            <p className="font-medium" style={{ color: 'var(--text-primary)' }}>{account.alias}</p>
                            <p className="text-sm" style={{ color: 'var(--text-muted)' }}>
                              {truncateAddress(account.address)} •{" "}
                              {formatBalance(account.balance || "0")} {account.coinType}
                            </p>
                          </div>
                        </button>
                      ))}
                    </div>
                  )}
                </div>

                {selectedAccount && (
                  <>
                    {/* Recipient Address */}
                    <div className="space-y-2">
                      <Label htmlFor="to">Recipient Address</Label>
                      <Input
                        id="to"
                        value={toAddress}
                        onChange={(e) => setToAddress(e.target.value)}
                        placeholder={`Enter ${selectedAccount.coinType} address`}
                      />
                    </div>

                    {/* Amount */}
                    <div className="space-y-2">
                      <Label htmlFor="amount">Amount ({selectedAccount.coinType})</Label>
                      <div className="flex gap-2">
                        <Input
                          id="amount"
                          type="number"
                          step="any"
                          value={amount}
                          onChange={(e) => setAmount(e.target.value)}
                          placeholder="0.00"
                          className="flex-1"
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
                      <p className="text-xs" style={{ color: 'var(--text-muted)' }}>
                        Available: {formatBalance(selectedAccount.balance || "0")} {selectedAccount.coinType}
                      </p>
                    </div>

                    {/* Memo (optional) */}
                    <div className="space-y-2">
                      <Label htmlFor="memo">Memo (optional)</Label>
                      <Input
                        id="memo"
                        value={memo}
                        onChange={(e) => setMemo(e.target.value)}
                        placeholder="Optional memo"
                      />
                    </div>

                    {/* Warning */}
                    <div className="bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800 rounded-lg p-3 flex gap-2">
                      <AlertTriangle className="h-5 w-5 text-amber-500 shrink-0" />
                      <p className="text-sm text-amber-800 dark:text-amber-200">
                        Double-check the recipient address. Transactions cannot be reversed once confirmed.
                      </p>
                    </div>

                    <Button
                      onClick={handleSend}
                      disabled={isLoading || !toAddress || !amount}
                      className="w-full"
                    >
                      {isLoading ? (
                        <>
                          <Loader2 className="h-4 w-4 mr-2 animate-spin" />
                          Sending...
                        </>
                      ) : (
                        <>
                          <Send className="h-4 w-4 mr-2" />
                          Send {amount || "0"} {selectedAccount.coinType}
                        </>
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
