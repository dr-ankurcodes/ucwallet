"use client";

import { useEffect, useState, Suspense, useMemo } from "react";
import { useSearchParams } from "next/navigation";
import { Header } from "@/components/layout/header";
import { Footer } from "@/components/layout/footer";
import { ProtectedRoute } from "@/components/wallet/protected-route";
import { QRCodeDisplay } from "@/components/wallet/qr-code-display";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { useWalletStore } from "@/store/wallet";
import { truncateAddress, formatBalance } from "@/lib/utils";
import type { Account } from "@/types";
import { COIN_CONFIGS } from "@/constants";
import { ArrowLeft } from "lucide-react";
import Link from "next/link";
import Image from "next/image";

function ReceiveContent() {
  const searchParams = useSearchParams();
  const { activeProfile } = useWalletStore();

  const [selectedAccount, setSelectedAccount] = useState<Account | null>(null);

  // Memoize accounts to prevent unnecessary re-renders
  const accounts = useMemo(() => activeProfile?.accounts || [], [activeProfile?.accounts]);

  // Get account from URL params
  useEffect(() => {
    const accountId = searchParams.get("account");
    if (!accountId || accounts.length === 0) return;

    const account = accounts.find((a) => a.id === accountId);
    if (account && account.id !== selectedAccount?.id) {
      setSelectedAccount(account);
    }
  }, [searchParams, accounts, selectedAccount?.id]);

  return (
    <div className="flex flex-col min-h-screen">
      <Header />

      <main className="flex-1 px-4 sm:px-6 lg:px-8 py-8 animate-content-fade">
        <div className="max-w-xl mx-auto space-y-6">
          <div className="flex items-center gap-2">
            <Link href="/dashboard">
              <Button variant="ghost" size="sm">
                <ArrowLeft className="h-4 w-4 mr-2" />
                Back
              </Button>
            </Link>
          </div>

          <Card className="card-interactive">
            <CardHeader>
              <CardTitle>Receive Crypto</CardTitle>
              <CardDescription>
                Share your address or QR code to receive cryptocurrency.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              {/* Account Selection */}
              <div className="space-y-2">
                {selectedAccount ? (
                  <div className="space-y-4">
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
                          {truncateAddress(selectedAccount.address, 10, 10)}
                        </p>
                      </div>
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() => setSelectedAccount(null)}
                      >
                        Change
                      </Button>
                    </div>

                    <QRCodeDisplay
                      address={selectedAccount.address}
                      label={`Receive ${selectedAccount.coinType}`}
                    />
                  </div>
                ) : (
                  <div className="grid gap-2">
                    <p className="text-sm mb-2" style={{ color: 'var(--text-secondary)' }}>Select an account:</p>
                    {accounts.map((account) => (
                      <button
                        key={account.id}
                        onClick={() => setSelectedAccount(account)}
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
                            {truncateAddress(account.address)} -{" "}
                            {formatBalance(account.balance || "0")} {account.coinType}
                          </p>
                        </div>
                      </button>
                    ))}
                  </div>
                )}
              </div>
            </CardContent>
          </Card>
        </div>
      </main>

      <Footer />
    </div>
  );
}

export default function ReceivePage() {
  return (
    <ProtectedRoute>
      <Suspense fallback={
        <div className="min-h-screen flex items-center justify-center">
          <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-zinc-900 dark:border-zinc-100" />
        </div>
      }>
        <ReceiveContent />
      </Suspense>
    </ProtectedRoute>
  );
}
