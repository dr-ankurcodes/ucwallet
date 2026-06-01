"use client";

import { useState } from "react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { copyToClipboard, formatBalance, truncateAddress, formatFiat } from "@/lib/utils";
import { useToast } from "@/components/ui/toast";
import { useWalletStore } from "@/store/wallet";
import type { Account } from "@/types";
import { COIN_CONFIGS } from "@/constants";
import { Copy, QrCode, Send, ExternalLink, Eye, EyeOff, Key, AlertTriangle, X, Loader2, History } from "lucide-react";
import Link from "next/link";
import { CoinIcon } from "@/components/wallet/coin-icon";

interface AccountCardProps {
  account: Account;
  network: "mainnet" | "testnet";
}

export function AccountCard({ account, network }: AccountCardProps) {
  const toast = useToast();
  const coinConfig = COIN_CONFIGS[account.coinType];
  const { getAccountPrivateKey, verifyPassword, activeProfile } = useWalletStore();
  const currency = activeProfile?.settings.currency || "USD";

  const [showPrivateKeyModal, setShowPrivateKeyModal] = useState(false);
  const [privateKeyPassword, setPrivateKeyPassword] = useState("");
  const [privateKeyValue, setPrivateKeyValue] = useState("");
  const [isVerifying, setIsVerifying] = useState(false);
  const [isLoadingKey, setIsLoadingKey] = useState(false);

  const handleCopy = async () => {
    const success = await copyToClipboard(account.address);
    if (success) {
      toast.success("Address copied");
    } else {
      toast.error("Failed to copy");
    }
  };

  const handleCopyPrivateKey = async () => {
    if (privateKeyValue) {
      const success = await copyToClipboard(privateKeyValue);
      if (success) {
        toast.success("Private key copied");
      } else {
        toast.error("Failed to copy private key");
      }
    }
  };

  const handleShowPrivateKey = async () => {
    setIsVerifying(true);
    try {
      const isValid = await verifyPassword(privateKeyPassword);
      if (!isValid) {
        toast.error("Incorrect password");
        return;
      }

      setIsLoadingKey(true);
      const pk = await getAccountPrivateKey(account.id);
      setPrivateKeyValue(pk);
    } catch {
      toast.error("Failed to get private key");
    } finally {
      setIsVerifying(false);
      setIsLoadingKey(false);
    }
  };

  const closePrivateKeyModal = () => {
    setShowPrivateKeyModal(false);
    setPrivateKeyPassword("");
    setPrivateKeyValue("");
  };

  const isTestnet = network === 'testnet';
  const baseExplorerUrl = isTestnet ? coinConfig.testnetExplorerUrl : coinConfig.explorerUrl;
  // Some explorers use query params for network selection
  let networkParam = '';
  if (isTestnet) {
    if (account.coinType === 'SOL') networkParam = '?cluster=devnet';
    else if (account.coinType === 'IOTA') networkParam = '?network=testnet';
  }
  const explorerUrl = `${baseExplorerUrl}/address/${account.address}${networkParam}`;

  return (
    <>
      <Card className="card-interactive">
        <CardHeader className="pb-3">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-3 flex-1 min-w-0">
              <div className="relative h-10 w-10 shrink-0">
                <CoinIcon coinType={account.coinType} />
              </div>
              <div className="min-w-0">
                <CardTitle className="text-base truncate" style={{ color: 'var(--text-primary)' }}>{account.alias}</CardTitle>
                <p className="text-sm" style={{ color: 'var(--text-muted)' }}>
                  {account.coinType}
                </p>
              </div>
            </div>
            <div className="text-right shrink-0">
              <p className="text-lg font-semibold" style={{ color: 'var(--text-primary)' }}>
                {account.balance
                  ? formatBalance(account.balance, coinConfig.decimals, 6)
                  : "0"}{" "}
                {account.coinType}
              </p>
              {account.usdValue !== undefined && account.usdValue > 0 && (
                <p className="text-sm" style={{ color: 'var(--text-muted)' }}>
                  {formatFiat(account.usdValue, currency)}
                </p>
              )}
            </div>
          </div>
        </CardHeader>
        <CardContent>
          <div className="flex items-center justify-between gap-2 mb-4">
            <code
              className="text-xs px-2 py-1 rounded flex-1 overflow-hidden text-ellipsis"
              style={{
                backgroundColor: 'var(--accent-bg)',
                color: 'var(--text-secondary)',
              }}
            >
              {truncateAddress(account.address, 10, 10)}
            </code>
            <Button variant="ghost" size="icon" onClick={handleCopy}>
              <Copy className="h-4 w-4" />
            </Button>
          </div>
          <div className="space-y-2">
            {/* Row 1: primary transaction actions */}
            <div className="flex gap-2">
              <Link href={`/send?account=${account.id}`} className="flex-1">
                <Button variant="outline" size="sm" className="w-full">
                  <Send className="h-3 w-3 mr-1" />
                  Send
                </Button>
              </Link>
              <Link href={`/receive?account=${account.id}`} className="flex-1">
                <Button variant="outline" size="sm" className="w-full">
                  <QrCode className="h-3 w-3 mr-1" />
                  Receive
                </Button>
              </Link>
              <Link href={`/history?account=${account.id}`} className="flex-1">
                <Button variant="outline" size="sm" className="w-full">
                  <History className="h-3 w-3 mr-1" />
                  History
                </Button>
              </Link>
            </div>
            {/* Row 2: utility actions — equal width via flex-1 wrappers */}
            <div className="flex gap-2">
              <div className="flex-1">
                <Button
                  variant="outline"
                  size="sm"
                  className="w-full"
                  onClick={() => setShowPrivateKeyModal(true)}
                >
                  <Key className="h-3 w-3 mr-1" />
                  Key
                </Button>
              </div>
              <a
                href={explorerUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="flex-1"
              >
                <Button variant="outline" size="sm" className="w-full">
                  <ExternalLink className="h-3 w-3 mr-1" />
                  Explorer
                </Button>
              </a>
            </div>
          </div>
        </CardContent>
      </Card>

      {/* Private Key Modal */}
      {showPrivateKeyModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center animate-modal-backdrop" style={{ backgroundColor: 'var(--overlay-bg)' }}>
          <Card className="w-full max-w-md mx-4 animate-modal-content">
            <CardHeader className="flex flex-row items-center justify-between">
              <CardTitle className="text-base">Private Key - {account.alias}</CardTitle>
              <button onClick={closePrivateKeyModal} style={{ color: 'var(--text-muted)' }}>
                <X className="h-5 w-5" />
              </button>
            </CardHeader>
            <CardContent className="space-y-4">
              <div
                className="rounded-lg p-3 flex gap-2"
                style={{ backgroundColor: '#fef3c7', borderColor: '#fcd34d', border: '1px solid' }}
              >
                <AlertTriangle className="h-5 w-5 text-amber-500 shrink-0" />
                <p className="text-sm text-amber-800">
                  Never share your private key. Anyone with this key can control your account.
                </p>
              </div>

              {!privateKeyValue ? (
                <div className="space-y-4">
                  <div className="space-y-2">
                    <Label htmlFor="pkPassword">Enter your password to reveal</Label>
                    <Input
                      id="pkPassword"
                      type="password"
                      value={privateKeyPassword}
                      onChange={(e) => setPrivateKeyPassword(e.target.value)}
                      placeholder="Enter password"
                      onKeyDown={(e) => e.key === "Enter" && handleShowPrivateKey()}
                    />
                  </div>
                  <Button
                    onClick={handleShowPrivateKey}
                    className="w-full"
                    disabled={isVerifying || isLoadingKey}
                  >
                    {(isVerifying || isLoadingKey) ? (
                      <>
                        <Loader2 className="h-4 w-4 mr-2 animate-spin" />
                        Loading...
                      </>
                    ) : (
                      <>
                        <Eye className="h-4 w-4 mr-2" />
                        Reveal Private Key
                      </>
                    )}
                  </Button>
                </div>
              ) : (
                <div className="space-y-4">
                  <div
                    className="p-4 rounded-lg"
                    style={{ backgroundColor: 'var(--accent-bg)' }}
                  >
                    <p className="font-mono text-xs break-all" style={{ color: 'var(--text-primary)' }}>{privateKeyValue}</p>
                  </div>
                  <div className="flex gap-2">
                    <Button variant="outline" onClick={handleCopyPrivateKey} className="flex-1">
                      <Copy className="h-4 w-4 mr-2" />
                      Copy
                    </Button>
                    <Button variant="outline" onClick={closePrivateKeyModal} className="flex-1">
                      <EyeOff className="h-4 w-4 mr-2" />
                      Close
                    </Button>
                  </div>
                </div>
              )}
            </CardContent>
          </Card>
        </div>
      )}
    </>
  );
}
