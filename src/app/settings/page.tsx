"use client";

import { useState, useEffect, useRef } from "react";
import { Header } from "@/components/layout/header";
import { Footer } from "@/components/layout/footer";
import { ProtectedRoute } from "@/components/wallet/protected-route";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useWalletStore } from "@/store/wallet";
import { useToast } from "@/components/ui/toast";
import { exportVault, getVault, getWalletMetadataList } from "@/lib/storage/store";
import { getConciseError } from "@/lib/utils";
import { AUTO_LOCK_TIMEOUTS, SUPPORTED_CURRENCIES, CURRENCY_SYMBOLS } from "@/constants";
import {
  Sun,
  Moon,
  Monitor,
  Trash2,
  Download,
  Eye,
  EyeOff,
  Key,
  Clock,
  Globe,
  AlertTriangle,
  X,
  Plus,
  Copy,
  Loader2,
  Wallet,
} from "lucide-react";

function SettingsContent() {
  const {
    activeProfile,
    updateSettings,
    refreshBalances,
    updateProfileName,
    vault,
    deleteWallet,
    deleteProfile,
    createNewProfile,
    setActiveProfile,
    verifyPassword,
    isProfileNameTaken,
  } = useWalletStore();
  const toast = useToast();

  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false);
  const [showMnemonic, setShowMnemonic] = useState(false);
  const [mnemonicPassword, setMnemonicPassword] = useState("");
  const [showMnemonicText, setShowMnemonicText] = useState(false);
  const [profileName, setProfileName] = useState(activeProfile?.name || "");
  const [isVerifyingPassword, setIsVerifyingPassword] = useState(false);

  // Sync profile name when active profile changes
  useEffect(() => {
    const newName = activeProfile?.name || "";
    if (newName !== profileName) {
      setProfileName(newName);
    }
  }, [activeProfile?.name, activeProfile?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  // Multi-wallet state
  const [showNewProfile, setShowNewProfile] = useState(false);
  const [newProfileName, setNewProfileName] = useState("");
  const [isCreatingProfile, setIsCreatingProfile] = useState(false);
  const [showDeleteProfile, setShowDeleteProfile] = useState<string | null>(null);
  const [showExportModal, setShowExportModal] = useState(false);
  const [exportFilename, setExportFilename] = useState("ucwallet-backup");

  const newProfileInputRef = useRef<HTMLInputElement>(null);
  const profileNameInputRef = useRef<HTMLInputElement>(null);

  const settings = activeProfile?.settings;

  // Get wallet count for export warning
  const walletCount = getWalletMetadataList().length;

  const handleThemeChange = (theme: "light" | "dark" | "system") => {
    updateSettings({ theme });

    if (theme === "dark") {
      document.documentElement.classList.add("dark");
    } else if (theme === "light") {
      document.documentElement.classList.remove("dark");
    } else {
      const isDark = window.matchMedia("(prefers-color-scheme: dark)").matches;
      if (isDark) {
        document.documentElement.classList.add("dark");
      } else {
        document.documentElement.classList.remove("dark");
      }
    }

    localStorage.setItem("ucwallet_theme", theme);
    toast.success("Theme updated");
  };

  const handleCurrencyChange = (currency: string) => {
    updateSettings({ currency: currency as "USD" | "EUR" | "GBP" | "JPY" | "INR" });
    // Fix (f): immediately re-fetch balances in the new currency so the
    // displayed fiat values update at the same time as the symbol changes.
    void refreshBalances();
    toast.success("Currency updated");
  };

  const handleNetworkChange = (network: "mainnet" | "testnet") => {
    updateSettings({ network });
    toast.success(`Switched to ${network}`);
  };

  const handleAutoLockChange = (timeout: number) => {
    updateSettings({ autoLockTimeout: timeout });
    toast.success(timeout === 0 ? "Auto-lock disabled" : `Auto-lock set to ${timeout} minutes`);
  };

  const handleExport = () => {
    const { walletId } = useWalletStore.getState();
    if (!walletId) {
      toast.error("No wallet to export");
      return;
    }
    const encryptedVault = getVault(walletId);
    if (encryptedVault) {
      // Include wallet name in export (use a copy to avoid mutating storage)
      const wallet = getWalletMetadataList().find(w => w.id === walletId);
      const vaultForExport = { ...encryptedVault };
      if (wallet) {
        vaultForExport.walletName = wallet.name;
      }
      exportVault(vaultForExport, `${exportFilename || 'ucwallet-backup'}.ucwallet`);
      toast.success("Wallet exported");
      setShowExportModal(false);
    } else {
      toast.error("No wallet to export");
    }
  };

  const handleExportClick = () => {
    setExportFilename("ucwallet-backup");
    setShowExportModal(true);
  };

  const handleDelete = () => {
    deleteWallet();
    toast.success("Wallet deleted");
    window.location.href = "/";
  };

  const handleShowMnemonic = async () => {
    setIsVerifyingPassword(true);

    try {
      const isValid = await verifyPassword(mnemonicPassword);
      if (isValid) {
        setShowMnemonicText(true);
      } else {
        toast.error("Incorrect password", "Please try again");
      }
    } catch {
      toast.error("Failed to verify password", "Please try again");
    } finally {
      setIsVerifyingPassword(false);
    }
  };

  const handleSaveProfileName = () => {
    if (!profileName.trim()) {
      toast.error("Profile name cannot be empty");
      return;
    }

    if (isProfileNameTaken(profileName.trim(), activeProfile?.id)) {
      toast.error("A profile with this name already exists");
      return;
    }

    updateProfileName(profileName.trim());
    toast.success("Profile name updated");
  };

  const handleProfileNameKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "Enter") {
      handleSaveProfileName();
    }
  };

  const handleNewProfileNameKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "Enter") {
      handleCreateProfile();
    }
  };

  const handleCreateProfile = async () => {
    if (!newProfileName.trim()) {
      toast.error("Please enter a profile name");
      return;
    }

    if (isProfileNameTaken(newProfileName.trim())) {
      toast.error("Profile name already exists", "Please choose a different name");
      return;
    }

    setIsCreatingProfile(true);
    try {
      await createNewProfile(newProfileName.trim());
      toast.success("New wallet profile created");
      setNewProfileName("");
      setShowNewProfile(false);
    } catch (error) {
      toast.error("Failed to create profile", getConciseError(error));
    } finally {
      setIsCreatingProfile(false);
    }
  };

  const handleDeleteProfile = (profileId: string) => {
    deleteProfile(profileId);
    setShowDeleteProfile(null);
    toast.success("Profile deleted");
  };

  const handleSwitchProfile = (profileId: string) => {
    setActiveProfile(profileId);
    toast.success("Switched profile");
  };

  const handleCopyMnemonic = async () => {
    if (vault?.mnemonic) {
      await navigator.clipboard.writeText(vault.mnemonic);
      toast.success("Seed phrase copied to clipboard");
    }
  };

  return (
    <div className="flex flex-col min-h-screen" style={{ backgroundColor: 'var(--bg-primary)' }}>
      <Header />

      <main className="flex-1 px-4 sm:px-6 lg:px-8 py-8 animate-content-fade">
        <div className="max-w-2xl mx-auto space-y-6">
          <h1 className="text-2xl font-bold" style={{ color: 'var(--text-primary)' }}>Settings</h1>

          {/* Wallet Profiles */}
          <Card className="card-interactive">
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <Wallet className="h-5 w-5" />
                Wallet Profiles
              </CardTitle>
              <CardDescription>Manage your wallet profiles. Each profile shares the same seed phrase but has separate accounts.</CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              {vault?.profiles.map((profile) => (
                <div
                  key={profile.id}
                  className="flex items-center justify-between p-3 rounded-lg border"
                  style={{
                    borderColor: profile.id === activeProfile?.id ? '#3b82f6' : 'var(--border-color)',
                    backgroundColor: profile.id === activeProfile?.id ? 'var(--accent-bg)' : 'transparent',
                  }}
                >
                  <div className="flex items-center gap-3">
                    <div
                      className="w-2 h-2 rounded-full"
                      style={{ backgroundColor: profile.id === activeProfile?.id ? '#3b82f6' : 'var(--text-muted)' }}
                    />
                    <div>
                      <p className="font-medium" style={{ color: 'var(--text-primary)' }}>{profile.name}</p>
                      <p className="text-xs" style={{ color: 'var(--text-muted)' }}>{profile.accounts.length} accounts</p>
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    {profile.id !== activeProfile?.id && (
                      <>
                        <Button variant="ghost" size="sm" onClick={() => handleSwitchProfile(profile.id)}>
                          Switch
                        </Button>
                        {vault.profiles.length > 1 && (
                          <Button
                            variant="ghost"
                            size="sm"
                            className="text-red-500 hover:text-red-700"
                            onClick={() => setShowDeleteProfile(profile.id)}
                          >
                            <Trash2 className="h-4 w-4" />
                          </Button>
                        )}
                      </>
                    )}
                  </div>
                </div>
              ))}

              {showNewProfile ? (
                <div className="space-y-2">
                  <div className="flex gap-2">
                    <Input
                      ref={newProfileInputRef}
                      value={newProfileName}
                      onChange={(e) => setNewProfileName(e.target.value)}
                      onKeyDown={handleNewProfileNameKeyDown}
                      placeholder="Profile name"
                      disabled={isCreatingProfile}
                    />
                    <Button onClick={handleCreateProfile} disabled={isCreatingProfile}>
                      {isCreatingProfile ? <Loader2 className="h-4 w-4 animate-spin" /> : "Create"}
                    </Button>
                    <Button variant="outline" onClick={() => {
                      setShowNewProfile(false);
                      setNewProfileName("");
                    }}>
                      Cancel
                    </Button>
                  </div>
                </div>
              ) : (
                <Button variant="outline" onClick={() => setShowNewProfile(true)} className="w-full">
                  <Plus className="h-4 w-4 mr-2" />
                  New Profile
                </Button>
              )}
            </CardContent>
          </Card>

          {/* Active Profile */}
          <Card className="card-interactive">
            <CardHeader>
              <CardTitle>Active Profile</CardTitle>
              <CardDescription>Manage your current wallet profile settings.</CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="flex gap-2">
                <Input
                  ref={profileNameInputRef}
                  value={profileName}
                  onChange={(e) => setProfileName(e.target.value)}
                  onKeyDown={handleProfileNameKeyDown}
                  placeholder="Wallet name"
                />
                <Button onClick={handleSaveProfileName}>Save</Button>
              </div>
            </CardContent>
          </Card>

          {/* Appearance */}
          <Card className="card-interactive">
            <CardHeader>
              <CardTitle>Appearance</CardTitle>
              <CardDescription>Customize the look and feel.</CardDescription>
            </CardHeader>
            <CardContent>
              <div className="space-y-2">
                <Label>Theme</Label>
                <div className="flex gap-2">
                  {[
                    { value: "light", icon: Sun, label: "Light" },
                    { value: "dark", icon: Moon, label: "Dark" },
                    { value: "system", icon: Monitor, label: "System" },
                  ].map((t) => (
                    <Button
                      key={t.value}
                      variant={settings?.theme === t.value ? "default" : "outline"}
                      onClick={() => handleThemeChange(t.value as "light" | "dark" | "system")}
                      className="flex-1"
                    >
                      <t.icon className="h-4 w-4 mr-2" />
                      {t.label}
                    </Button>
                  ))}
                </div>
              </div>
            </CardContent>
          </Card>

          {/* Preferences */}
          <Card className="card-interactive">
            <CardHeader>
              <CardTitle>Preferences</CardTitle>
              <CardDescription>Configure wallet behavior.</CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="space-y-2">
                <Label className="flex items-center gap-2">
                  <Globe className="h-4 w-4" />
                  Display Currency
                </Label>
                <div className="flex gap-2 flex-wrap">
                  {SUPPORTED_CURRENCIES.map((currency) => (
                    <Button
                      key={currency}
                      variant={settings?.currency === currency ? "default" : "outline"}
                      onClick={() => handleCurrencyChange(currency)}
                      size="sm"
                    >
                      {CURRENCY_SYMBOLS[currency]} {currency}
                    </Button>
                  ))}
                </div>
              </div>

              <div className="space-y-2">
                <Label className="flex items-center gap-2">
                  <Clock className="h-4 w-4" />
                  Auto-Lock Timeout
                </Label>
                <div className="flex gap-2 flex-wrap">
                  {AUTO_LOCK_TIMEOUTS.map((timeout) => (
                    <Button
                      key={timeout}
                      variant={settings?.autoLockTimeout === timeout ? "default" : "outline"}
                      onClick={() => handleAutoLockChange(timeout)}
                      size="sm"
                    >
                      {timeout === 0 ? "Disabled" : `${timeout}m`}
                    </Button>
                  ))}
                </div>
              </div>

              <div className="space-y-2">
                <Label>Network</Label>
                <div className="flex gap-2">
                  <Button
                    variant={settings?.network === "mainnet" ? "default" : "outline"}
                    onClick={() => handleNetworkChange("mainnet")}
                    className="flex-1"
                  >
                    Mainnet
                  </Button>
                  <Button
                    variant={settings?.network === "testnet" ? "default" : "outline"}
                    onClick={() => handleNetworkChange("testnet")}
                    className="flex-1"
                  >
                    Testnet
                  </Button>
                </div>
                <p className="text-xs" style={{ color: 'var(--text-muted)' }}>
                  Use testnet for testing with fake funds.
                </p>
              </div>
            </CardContent>
          </Card>

          {/* Security */}
          <Card className="card-interactive">
            <CardHeader>
              <CardTitle>Security</CardTitle>
              <CardDescription>Manage your wallet security.</CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <Button
                variant="outline"
                onClick={() => setShowMnemonic(true)}
                className="w-full"
              >
                <Key className="h-4 w-4 mr-2" />
                View Seed Phrase
              </Button>

              <Button variant="outline" onClick={handleExportClick} className="w-full">
                <Download className="h-4 w-4 mr-2" />
                Export Wallet Backup
              </Button>
            </CardContent>
          </Card>

          {/* Danger Zone */}
          <Card className="card-interactive border-red-200 dark:border-red-900">
            <CardHeader>
              <CardTitle className="text-red-600">Danger Zone</CardTitle>
              <CardDescription>Irreversible actions.</CardDescription>
            </CardHeader>
            <CardContent>
              <Button
                variant="destructive"
                onClick={() => setShowDeleteConfirm(true)}
                className="w-full"
              >
                <Trash2 className="h-4 w-4 mr-2" />
                Delete Wallet
              </Button>
            </CardContent>
          </Card>

          {/* About */}
          <Card className="card-interactive">
            <CardHeader>
              <CardTitle>About</CardTitle>
            </CardHeader>
            <CardContent className="space-y-2 text-sm" style={{ color: 'var(--text-muted)' }}>
              <p>UCWallet v2.0.0</p>
              <p>Open source crypto wallet</p>
              <a
                href="https://github.com/dr-ankurcodes/ucwallet"
                target="_blank"
                rel="noopener noreferrer"
                className="text-blue-500 hover:underline"
              >
                GitHub Repository
              </a>
            </CardContent>
          </Card>
        </div>
      </main>

      <Footer />

      {/* Delete Confirmation Modal */}
      {showDeleteConfirm && (
        <div className="fixed inset-0 z-50 flex items-center justify-center animate-modal-backdrop" style={{ backgroundColor: 'var(--overlay-bg)' }}>
          <Card className="w-full max-w-md mx-4 animate-modal-content">
            <CardHeader>
              <CardTitle className="flex items-center gap-2 text-red-600">
                <AlertTriangle className="h-5 w-5" />
                Delete Wallet
              </CardTitle>
              <CardDescription>
                This will permanently delete your wallet from this device. Make sure you have your seed phrase backed up.
                This action cannot be undone.
              </CardDescription>
            </CardHeader>
            <CardContent className="flex gap-2">
              <Button variant="outline" onClick={() => setShowDeleteConfirm(false)} className="flex-1">
                Cancel
              </Button>
              <Button variant="destructive" onClick={handleDelete} className="flex-1">
                Delete Forever
              </Button>
            </CardContent>
          </Card>
        </div>
      )}

      {/* Delete Profile Confirmation Modal */}
      {showDeleteProfile && (
        <div className="fixed inset-0 z-50 flex items-center justify-center animate-modal-backdrop" style={{ backgroundColor: 'var(--overlay-bg)' }}>
          <Card className="w-full max-w-md mx-4 animate-modal-content">
            <CardHeader>
              <CardTitle className="flex items-center gap-2 text-red-600">
                <AlertTriangle className="h-5 w-5" />
                Delete Profile
              </CardTitle>
              <CardDescription>
                This will delete this wallet profile and all its accounts. This action cannot be undone.
              </CardDescription>
            </CardHeader>
            <CardContent className="flex gap-2">
              <Button variant="outline" onClick={() => setShowDeleteProfile(null)} className="flex-1">
                Cancel
              </Button>
              <Button variant="destructive" onClick={() => handleDeleteProfile(showDeleteProfile)} className="flex-1">
                Delete
              </Button>
            </CardContent>
          </Card>
        </div>
      )}

      {/* Export Modal */}
      {showExportModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center animate-modal-backdrop" style={{ backgroundColor: 'var(--overlay-bg)' }}>
          <Card className="w-full max-w-md mx-4 animate-modal-content">
            <CardHeader className="flex flex-row items-center justify-between">
              <CardTitle>Export Wallet</CardTitle>
              <button
                onClick={() => setShowExportModal(false)}
                style={{ color: 'var(--text-muted)' }}
              >
                <X className="h-5 w-5" />
              </button>
            </CardHeader>
            <CardContent className="space-y-4">
              {walletCount > 1 && (
                <div
                  className="rounded-lg p-3 flex gap-2"
                  style={{ backgroundColor: '#fef3c7', borderColor: '#fcd34d', border: '1px solid' }}
                >
                  <AlertTriangle className="h-5 w-5 text-amber-500 shrink-0" />
                  <p className="text-sm text-amber-800">
                    You have {walletCount} wallets. This will only export the current wallet.
                  </p>
                </div>
              )}
              <div className="space-y-2">
                <Label htmlFor="exportFilename">Filename</Label>
                <div className="flex items-center gap-2">
                  <Input
                    id="exportFilename"
                    value={exportFilename}
                    onChange={(e) => setExportFilename(e.target.value)}
                    placeholder="ucwallet-backup"
                    onKeyDown={(e) => e.key === "Enter" && handleExport()}
                  />
                  <span style={{ color: 'var(--text-muted)' }}>.ucwallet</span>
                </div>
              </div>
              <div className="flex gap-2">
                <Button variant="outline" onClick={() => setShowExportModal(false)} className="flex-1">
                  Cancel
                </Button>
                <Button onClick={handleExport} className="flex-1">
                  <Download className="h-4 w-4 mr-2" />
                  Export
                </Button>
              </div>
            </CardContent>
          </Card>
        </div>
      )}

      {/* Mnemonic Modal */}
      {showMnemonic && (
        <div className="fixed inset-0 z-50 flex items-center justify-center animate-modal-backdrop" style={{ backgroundColor: 'var(--overlay-bg)' }}>
          <Card className="w-full max-w-md mx-4 animate-modal-content">
            <CardHeader className="flex flex-row items-center justify-between">
              <CardTitle>Seed Phrase</CardTitle>
              <button
                onClick={() => {
                  setShowMnemonic(false);
                  setShowMnemonicText(false);
                  setMnemonicPassword("");
                }}
                style={{ color: 'var(--text-muted)' }}
              >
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
                  Never share your seed phrase with anyone. This is the master key of all accounts.
                </p>
              </div>

              {!showMnemonicText ? (
                <div className="space-y-4">
                  <div className="space-y-2">
                    <Label htmlFor="mnemonicPassword">Enter your password to reveal</Label>
                    <Input
                      id="mnemonicPassword"
                      type="password"
                      value={mnemonicPassword}
                      onChange={(e) => setMnemonicPassword(e.target.value)}
                      placeholder="Enter password"
                      onKeyDown={(e) => e.key === "Enter" && handleShowMnemonic()}
                    />
                  </div>
                  <Button onClick={handleShowMnemonic} className="w-full" disabled={isVerifyingPassword}>
                    {isVerifyingPassword ? (
                      <>
                        <Loader2 className="h-4 w-4 mr-2 animate-spin" />
                        Verifying...
                      </>
                    ) : (
                      <>
                        <Eye className="h-4 w-4 mr-2" />
                        Reveal Seed Phrase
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
                    <p className="font-mono text-sm break-words text-center" style={{ color: 'var(--text-primary)' }}>
                      {vault?.mnemonic.split(" ").map((word, i) => (
                        <span key={i} className="inline-block mx-1">
                          <span style={{ color: 'var(--text-muted)' }}>{i + 1}.</span> {word}
                        </span>
                      ))}
                    </p>
                  </div>
                  <Button variant="outline" onClick={handleCopyMnemonic} className="w-full">
                    <Copy className="h-4 w-4 mr-2" />
                    Copy to Clipboard
                  </Button>
                  <Button
                    variant="outline"
                    onClick={() => {
                      setShowMnemonicText(false);
                      setMnemonicPassword("");
                    }}
                    className="w-full"
                  >
                    <EyeOff className="h-4 w-4 mr-2" />
                    Hide Seed Phrase
                  </Button>
                </div>
              )}
            </CardContent>
          </Card>
        </div>
      )}
    </div>
  );
}

export default function SettingsPage() {
  return (
    <ProtectedRoute>
      <SettingsContent />
    </ProtectedRoute>
  );
}
