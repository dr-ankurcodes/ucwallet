"use client";

import { useState, Suspense, useMemo, useEffect, useRef } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useWalletStore, hasActiveSession, restoreWalletSession } from "@/store/wallet";
import { useToast } from "@/components/ui/toast";
import { validateMnemonic } from "@/lib/crypto/mnemonic";
import { isPasswordStrong, generateId, getPasswordRequirements } from "@/lib/utils";
import { calculatePasswordStrength, getPasswordStrengthLabel } from "@/lib/encryption/vault";
import { isWalletNameTaken, isVaultDuplicate, generateMnemonicHash, isMnemonicHashDuplicate } from "@/lib/storage/store";
import type { WalletMetadata } from "@/types";
import {
  ArrowLeft,
  Eye,
  EyeOff,
  Loader2,
  Lock,
  Key,
  Upload,
  FileJson,
  Wallet,
  Plus,
  Trash2,
  Sun,
  Moon,
  Check,
} from "lucide-react";
import Link from "next/link";

function UnlockContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { unlock, createWallet, isLoading, getWallets, checkAndMigrate } = useWalletStore();
  const toast = useToast();

  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [showNewPassword, setShowNewPassword] = useState(false);
  const [showFilePassword, setShowFilePassword] = useState(false);
  const [mnemonic, setMnemonic] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmNewPassword, setConfirmNewPassword] = useState("");
  const [importedFile, setImportedFile] = useState<File | null>(null);
  const [filePassword, setFilePassword] = useState("");
  const [newWalletName, setNewWalletName] = useState("");
  const [selectedWallet, setSelectedWallet] = useState<WalletMetadata | null>(null);
  const [wallets, setWallets] = useState<WalletMetadata[]>([]);
  const [theme, setTheme] = useState<"light" | "dark">("light");
  const [isAutoUnlocking, setIsAutoUnlocking] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);

  // Refs for Enter key navigation
  const fileWalletNameRef = useRef<HTMLInputElement>(null);
  const filePasswordRef = useRef<HTMLInputElement>(null);
  const mnemonicWalletNameRef = useRef<HTMLInputElement>(null);
  const mnemonicPasswordRef = useRef<HTMLInputElement>(null);
  const mnemonicConfirmPasswordRef = useRef<HTMLInputElement>(null);

  // Calculate import mode first (needed for effects below)
  const isImportMode = useMemo(() => {
    return searchParams.get("import") === "true" || wallets.length === 0;
  }, [searchParams, wallets]);

  // Check for migration and load wallets on mount
  useEffect(() => {
    checkAndMigrate();
    const walletList = getWallets();
    setWallets(walletList);

    // Check system preference or stored preference
    const stored = localStorage.getItem("ucwallet_theme");
    const isDark = stored === "dark" || (!stored && window.matchMedia("(prefers-color-scheme: dark)").matches);
    if (isDark) {
      setTheme("dark");
      document.documentElement.classList.add("dark");
    }

    // Check for wallet query parameter to pre-select wallet
    const walletIdParam = searchParams.get("wallet");
    if (walletIdParam) {
      const walletToSelect = walletList.find(w => w.id === walletIdParam);
      if (walletToSelect) {
        setSelectedWallet(walletToSelect);
      }
    }
  }, [checkAndMigrate, getWallets, searchParams]);

  const toggleTheme = () => {
    if (theme === "light") {
      setTheme("dark");
      document.documentElement.classList.add("dark");
      localStorage.setItem("ucwallet_theme", "dark");
    } else {
      setTheme("light");
      document.documentElement.classList.remove("dark");
      localStorage.setItem("ucwallet_theme", "light");
    }
  };

  // Password strength calculations for import from seed
  const passwordStrength = calculatePasswordStrength(newPassword);
  const passwordStrengthLabel = getPasswordStrengthLabel(passwordStrength);
  const passwordRequirements = useMemo(() => getPasswordRequirements(newPassword), [newPassword]);

  const getStrengthColor = () => {
    switch (passwordStrength) {
      case 0:
      case 1:
        return "#ef4444"; // red-500
      case 2:
        return "#eab308"; // yellow-500
      case 3:
        return "#4ade80"; // green-400
      case 4:
        return "#22c55e"; // green-500
      default:
        return "#a1a1aa"; // zinc-400
    }
  };

  const handleUnlock = async () => {
    if (!selectedWallet) {
      toast.error("Please select a wallet");
      return;
    }
    if (!password) {
      toast.error("Please enter your password");
      return;
    }

    const success = await unlock(selectedWallet.id, password);
    if (success) {
      router.push("/dashboard");
    } else {
      toast.error("Invalid password", "Please check your password and try again");
    }
  };

  const handleImportMnemonic = async () => {
    const trimmedMnemonic = mnemonic.trim().toLowerCase();
    if (!validateMnemonic(trimmedMnemonic)) {
      toast.error("Invalid mnemonic", "Please check your seed phrase");
      return;
    }

    // Check for duplicate wallet name
    const finalWalletName = newWalletName.trim() || `Wallet ${wallets.length + 1}`;
    if (isWalletNameTaken(finalWalletName)) {
      toast.error("Wallet name already exists", "Please choose a different name");
      return;
    }

    if (!isPasswordStrong(newPassword)) {
      toast.error("Password too weak", "Use at least 8 characters with uppercase, lowercase, and numbers");
      return;
    }

    if (newPassword !== confirmNewPassword) {
      toast.error("Passwords don't match");
      return;
    }

    setIsSubmitting(true);
    try {
      // Check for duplicate mnemonic using hash
      const mnemonicHash = await generateMnemonicHash(trimmedMnemonic);
      if (isMnemonicHashDuplicate(mnemonicHash)) {
        toast.error("Wallet already exists", "A wallet with this seed phrase has already been imported");
        return;
      }

      const success = await createWallet(trimmedMnemonic, newPassword, finalWalletName || undefined);
      if (success) {
        router.push("/dashboard");
      }
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleFileImport = async () => {
    if (!importedFile) {
      toast.error("Please select a file");
      return;
    }

    if (!filePassword) {
      toast.error("Please enter the password for the imported wallet");
      return;
    }

    setIsSubmitting(true);
    try {
      const { importVaultFromFile, saveVault, addWalletMetadata } = await import("@/lib/storage/store");
      const { decrypt } = await import("@/lib/encryption/vault");
      const encryptedVault = await importVaultFromFile(importedFile);

      // Check for duplicate vault (by fingerprint)
      if (isVaultDuplicate(encryptedVault)) {
        toast.error("Wallet already imported", "This wallet file has already been imported");
        return;
      }

      // Verify password first by trying to decrypt (don't save wallet yet)
      let decryptedData;
      try {
        decryptedData = await decrypt(encryptedVault, filePassword);
      } catch {
        toast.error("Invalid password for imported wallet");
        return;
      }

      // Check if the mnemonic already exists in any wallet using hash
      try {
        const vaultData = JSON.parse(decryptedData);
        if (vaultData.mnemonic) {
          const mnemonicHash = await generateMnemonicHash(vaultData.mnemonic);
          if (isMnemonicHashDuplicate(mnemonicHash)) {
            toast.error("Wallet already imported", "A wallet with this seed phrase already exists");
            return;
          }
        }
      } catch {
        // Ignore JSON parse errors
      }

      // Check for duplicate wallet name
      const finalWalletName = newWalletName.trim() || encryptedVault.walletName || `Wallet ${wallets.length + 1}`;
      if (isWalletNameTaken(finalWalletName)) {
        toast.error("Wallet name already exists", "Please choose a different name");
        return;
      }

      // Password verified, now create wallet entry
      const walletId = generateId();

      // Add metadata
      addWalletMetadata({
        id: walletId,
        name: finalWalletName,
        createdAt: Date.now(),
        lastAccessed: Date.now(),
      });

      // Save the vault
      saveVault(walletId, encryptedVault);

      // Unlock the wallet
      const success = await unlock(walletId, filePassword);
      if (success) {
        router.push("/dashboard");
      }
    } catch {
      toast.error("Failed to import wallet", "Invalid file format");
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      setImportedFile(file);

      // Try to read wallet name from file
      try {
        const { importVaultFromFile } = await import("@/lib/storage/store");
        const encryptedVault = await importVaultFromFile(file);
        if (encryptedVault.walletName) {
          setNewWalletName(encryptedVault.walletName);
        } else {
          // Extract filename without extension
          const filename = file.name.replace(/\.ucwallet$|\.json$/i, "");
          setNewWalletName(filename || `Wallet ${wallets.length + 1}`);
        }
      } catch {
        // If can't read, use filename
        const filename = file.name.replace(/\.ucwallet$|\.json$/i, "");
        setNewWalletName(filename || `Wallet ${wallets.length + 1}`);
      }
    }
  };

  const handleSelectWallet = async (wallet: WalletMetadata) => {
    // Check if this wallet has an active session (same tab, not expired)
    if (hasActiveSession(wallet.id)) {
      setIsAutoUnlocking(true);
      const success = await restoreWalletSession(wallet.id);
      if (success) {
        router.push("/dashboard");
      } else {
        // Session restoration failed, show password input
        setIsAutoUnlocking(false);
        setSelectedWallet(wallet);
        setPassword("");
      }
    } else {
      // No active session, show password input
      setSelectedWallet(wallet);
      setPassword("");
    }
  };

  const handleDeleteWallet = async (walletIdToDelete: string, e: React.MouseEvent) => {
    e.stopPropagation();
    if (confirm("Are you sure you want to delete this wallet? Make sure you have backed up your seed phrase.")) {
      const { deleteVault: deleteVaultFromStorage } = await import("@/lib/storage/store");
      deleteVaultFromStorage(walletIdToDelete);
      setWallets(getWallets());
      if (selectedWallet?.id === walletIdToDelete) {
        setSelectedWallet(null);
      }
      toast.success("Wallet deleted");
    }
  };

  const formatDate = (timestamp: number) => {
    return new Date(timestamp).toLocaleDateString(undefined, {
      year: "numeric",
      month: "short",
      day: "numeric",
    });
  };

  // Wallet selection view
  const showWalletSelection = wallets.length > 0 && !isImportMode && !selectedWallet;

  // Show loading state during auto-unlock
  if (isAutoUnlocking) {
    return (
      <div className="min-h-screen flex flex-col items-center justify-center" style={{ backgroundColor: 'var(--bg-primary)' }}>
        <Loader2 className="h-8 w-8 animate-spin mb-4" style={{ color: 'var(--text-muted)' }} />
        <p style={{ color: 'var(--text-muted)' }}>Restoring session...</p>
      </div>
    );
  }

  return (
    <div className="min-h-screen flex flex-col" style={{ backgroundColor: 'var(--bg-primary)' }}>
      <header className="px-4 sm:px-6 lg:px-8 py-6">
        <div className="max-w-xl mx-auto flex items-center justify-between">
          <Link
            href="/"
            className="inline-flex items-center transition-colors"
            style={{ color: 'var(--text-muted)' }}
            onMouseEnter={(e) => e.currentTarget.style.color = 'var(--text-primary)'}
            onMouseLeave={(e) => e.currentTarget.style.color = 'var(--text-muted)'}
          >
            <ArrowLeft className="h-4 w-4 mr-2" />
            Back
          </Link>
          <button
            onClick={toggleTheme}
            className="p-2 rounded-lg transition-colors"
            style={{
              backgroundColor: 'var(--accent-bg)',
              color: 'var(--text-secondary)',
            }}
            aria-label="Toggle theme"
          >
            {theme === "light" ? <Moon className="h-4 w-4" /> : <Sun className="h-4 w-4" />}
          </button>
        </div>
      </header>

      <main className="flex-1 px-4 sm:px-6 lg:px-8 py-8 animate-content-fade">
        <div className="max-w-xl mx-auto">
          {showWalletSelection ? (
            // Show list of saved wallets
            <div className="space-y-4">
              <div className="text-center mb-6">
                <h1 className="text-2xl font-bold mb-2" style={{ color: 'var(--text-primary)' }}>Select a Wallet</h1>
                <p style={{ color: 'var(--text-secondary)' }}>Choose a wallet to unlock</p>
              </div>

              <div className="space-y-3">
                {wallets.map((wallet) => (
                  <Card
                    key={wallet.id}
                    className="cursor-pointer card-interactive"
                    style={{
                      backgroundColor: 'var(--bg-secondary)',
                      borderColor: 'var(--border-color)',
                    }}
                    onClick={() => handleSelectWallet(wallet)}
                  >
                    <CardContent className="p-4">
                      <div className="flex items-center justify-between">
                        <div className="flex items-center gap-3">
                          <div
                            className="w-10 h-10 rounded-full flex items-center justify-center"
                            style={{ backgroundColor: 'var(--bg-tertiary)' }}
                          >
                            <Wallet className="h-5 w-5" style={{ color: 'var(--text-secondary)' }} />
                          </div>
                          <div>
                            <h3 className="font-medium" style={{ color: 'var(--text-primary)' }}>
                              {wallet.name}
                            </h3>
                            <p className="text-sm" style={{ color: 'var(--text-muted)' }}>
                              Created {formatDate(wallet.createdAt)}
                            </p>
                          </div>
                        </div>
                        <Button
                          variant="ghost"
                          size="sm"
                          className="text-red-500 hover:text-red-600 hover:bg-red-50 dark:hover:bg-red-950"
                          onClick={(e) => handleDeleteWallet(wallet.id, e)}
                        >
                          <Trash2 className="h-4 w-4" />
                        </Button>
                      </div>
                    </CardContent>
                  </Card>
                ))}
              </div>

              <div className="pt-4 border-t" style={{ borderColor: 'var(--border-color)' }}>
                <Link href="?import=true">
                  <Button
                    variant="outline"
                    className="w-full"
                    style={{
                      borderColor: 'var(--border-color)',
                      color: 'var(--text-primary)',
                    }}
                  >
                    <Plus className="h-4 w-4 mr-2" />
                    Import Another Wallet
                  </Button>
                </Link>
              </div>

              <div className="text-center mt-4">
                <Link
                  href="/create"
                  className="text-sm transition-colors"
                  style={{ color: 'var(--text-muted)' }}
                  onMouseEnter={(e) => e.currentTarget.style.color = 'var(--text-primary)'}
                  onMouseLeave={(e) => e.currentTarget.style.color = 'var(--text-muted)'}
                >
                  Create a new wallet
                </Link>
              </div>
            </div>
          ) : selectedWallet && !isImportMode ? (
            // Show password input for selected wallet
            <Card className="card-interactive">
              <CardHeader>
                <CardTitle className="flex items-center gap-2">
                  <Lock className="h-5 w-5" />
                  Unlock {selectedWallet.name}
                </CardTitle>
                <CardDescription>
                  Enter your password to unlock this wallet.
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-4">
                <div className="space-y-2">
                  <Label htmlFor="password">Password</Label>
                  <div className="relative">
                    <Input
                      id="password"
                      type={showPassword ? "text" : "password"}
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      onKeyDown={(e) => e.key === "Enter" && handleUnlock()}
                      placeholder="Enter your password"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword(!showPassword)}
                      className="absolute right-3 top-1/2 -translate-y-1/2 text-zinc-400"
                    >
                      {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                    </button>
                  </div>
                </div>

                <Button onClick={handleUnlock} disabled={isLoading} className="w-full">
                  {isLoading ? (
                    <>
                      <Loader2 className="h-4 w-4 mr-2 animate-spin" />
                      Unlocking...
                    </>
                  ) : (
                    "Unlock"
                  )}
                </Button>

                <div className="flex justify-between text-sm">
                  <button
                    onClick={() => setSelectedWallet(null)}
                    className="transition-colors"
                    style={{ color: 'var(--text-muted)' }}
                    onMouseEnter={(e) => e.currentTarget.style.color = 'var(--text-primary)'}
                    onMouseLeave={(e) => e.currentTarget.style.color = 'var(--text-muted)'}
                  >
                    Choose different wallet
                  </button>
                  <Link
                    href="?import=true"
                    className="transition-colors"
                    style={{ color: 'var(--text-muted)' }}
                    onMouseEnter={(e) => e.currentTarget.style.color = 'var(--text-primary)'}
                    onMouseLeave={(e) => e.currentTarget.style.color = 'var(--text-muted)'}
                  >
                    Import a wallet
                  </Link>
                </div>
              </CardContent>
            </Card>
          ) : (
            // Import tabs
            <Tabs defaultValue="file" className="w-full">
              <TabsList className="grid w-full grid-cols-2">
                <TabsTrigger value="file">Import from File</TabsTrigger>
                <TabsTrigger value="mnemonic">Import from Seed</TabsTrigger>
              </TabsList>

              <TabsContent value="file">
                <Card className="card-interactive">
                  <CardHeader>
                    <CardTitle className="flex items-center gap-2">
                      <Upload className="h-5 w-5" />
                      Import Wallet File
                    </CardTitle>
                    <CardDescription>
                      Upload a .ucwallet backup file and enter its password.
                    </CardDescription>
                  </CardHeader>
                  <CardContent className="space-y-4">
                    <div className="space-y-2">
                      <Label>Wallet File</Label>
                      <div
                        className="border-2 border-dashed rounded-lg p-6 text-center"
                        style={{
                          borderColor: 'var(--border-color)',
                          backgroundColor: 'var(--bg-tertiary)',
                        }}
                      >
                        <input
                          type="file"
                          accept=".ucwallet,.json"
                          onChange={handleFileChange}
                          className="hidden"
                          id="wallet-file"
                        />
                        <label
                          htmlFor="wallet-file"
                          className="cursor-pointer flex flex-col items-center gap-2"
                        >
                          <FileJson className="h-8 w-8" style={{ color: 'var(--text-muted)' }} />
                          <span className="text-sm" style={{ color: 'var(--text-secondary)' }}>
                            {importedFile ? importedFile.name : "Click to select file"}
                          </span>
                        </label>
                      </div>
                    </div>

                    <div className="space-y-2">
                      <Label htmlFor="newWalletName">Wallet Name (optional)</Label>
                      <Input
                        id="newWalletName"
                        ref={fileWalletNameRef}
                        type="text"
                        value={newWalletName}
                        onChange={(e) => setNewWalletName(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === "Enter") {
                            e.preventDefault();
                            filePasswordRef.current?.focus();
                          }
                        }}
                        placeholder={`Wallet ${wallets.length + 1}`}
                      />
                    </div>

                    <div className="space-y-2">
                      <Label htmlFor="filePassword">Password</Label>
                      <div className="relative">
                        <Input
                          id="filePassword"
                          ref={filePasswordRef}
                          type={showFilePassword ? "text" : "password"}
                          value={filePassword}
                          onChange={(e) => setFilePassword(e.target.value)}
                          onKeyDown={(e) => e.key === "Enter" && handleFileImport()}
                          placeholder="Enter wallet password"
                        />
                        <button
                          type="button"
                          onClick={() => setShowFilePassword(!showFilePassword)}
                          className="absolute right-3 top-1/2 -translate-y-1/2 text-zinc-400"
                        >
                          {showFilePassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                        </button>
                      </div>
                    </div>

                    <Button onClick={handleFileImport} disabled={isSubmitting || isLoading} className="w-full">
                      {isSubmitting || isLoading ? (
                        <>
                          <Loader2 className="h-4 w-4 mr-2 animate-spin" />
                          Importing...
                        </>
                      ) : (
                        "Import Wallet"
                      )}
                    </Button>
                  </CardContent>
                </Card>
              </TabsContent>

              <TabsContent value="mnemonic">
                <Card className="card-interactive">
                  <CardHeader>
                    <CardTitle className="flex items-center gap-2">
                      <Key className="h-5 w-5" />
                      Import from Seed Phrase
                    </CardTitle>
                    <CardDescription>
                      Enter your BIP-39 mnemonic and set a new password.
                    </CardDescription>
                  </CardHeader>
                  <CardContent className="space-y-4">
                    <div className="space-y-2">
                      <Label htmlFor="mnemonic">Seed Phrase (12 or 24 words)</Label>
                      <textarea
                        id="mnemonic"
                        value={mnemonic}
                        onChange={(e) => setMnemonic(e.target.value)}
                        placeholder="Enter your seed phrase separated by spaces"
                        className="flex min-h-[80px] w-full rounded-lg border px-3 py-2 text-sm"
                        style={{
                          backgroundColor: 'var(--bg-secondary)',
                          borderColor: 'var(--border-color)',
                          color: 'var(--text-primary)',
                        }}
                      />
                    </div>

                    <div className="space-y-2">
                      <Label htmlFor="importWalletName">Wallet Name (optional)</Label>
                      <Input
                        id="importWalletName"
                        ref={mnemonicWalletNameRef}
                        type="text"
                        value={newWalletName}
                        onChange={(e) => setNewWalletName(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === "Enter") {
                            e.preventDefault();
                            mnemonicPasswordRef.current?.focus();
                          }
                        }}
                        placeholder={`Wallet ${wallets.length + 1}`}
                      />
                    </div>

                    <div className="space-y-2">
                      <Label htmlFor="newPassword">New Password</Label>
                      <div className="relative">
                        <Input
                          id="newPassword"
                          ref={mnemonicPasswordRef}
                          type={showNewPassword ? "text" : "password"}
                          value={newPassword}
                          onChange={(e) => setNewPassword(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === "Enter") {
                              e.preventDefault();
                              mnemonicConfirmPasswordRef.current?.focus();
                            }
                          }}
                          placeholder="Set a strong password"
                        />
                        <button
                          type="button"
                          onClick={() => setShowNewPassword(!showNewPassword)}
                          className="absolute right-3 top-1/2 -translate-y-1/2 text-zinc-400"
                        >
                          {showNewPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                        </button>
                      </div>
                      {newPassword && (
                        <div className="space-y-2">
                          <div className="flex gap-1">
                            {[0, 1, 2, 3, 4].map((i) => (
                              <div
                                key={i}
                                className="h-1 flex-1 rounded"
                                style={{
                                  backgroundColor: i <= passwordStrength ? getStrengthColor() : 'var(--bg-tertiary)',
                                }}
                              />
                            ))}
                          </div>
                          <p className="text-xs" style={{ color: 'var(--text-muted)' }}>{passwordStrengthLabel}</p>

                          {/* Requirements checklist */}
                          <div className="space-y-1 mt-2">
                            {passwordRequirements.map((req, i) => (
                              <div key={i} className="flex items-center gap-2 text-xs">
                                <div
                                  className="w-4 h-4 rounded-full flex items-center justify-center"
                                  style={{ backgroundColor: req.met ? '#22c55e' : 'var(--bg-tertiary)' }}
                                >
                                  {req.met && <Check className="h-2 w-2 text-white" />}
                                </div>
                                <span style={{ color: req.met ? '#22c55e' : 'var(--text-muted)' }}>{req.text}</span>
                              </div>
                            ))}
                          </div>
                        </div>
                      )}
                    </div>

                    <div className="space-y-2">
                      <Label htmlFor="confirmNewPassword">Confirm Password</Label>
                      <Input
                        id="confirmNewPassword"
                        ref={mnemonicConfirmPasswordRef}
                        type="password"
                        value={confirmNewPassword}
                        onChange={(e) => setConfirmNewPassword(e.target.value)}
                        onKeyDown={(e) => e.key === "Enter" && handleImportMnemonic()}
                        placeholder="Confirm your password"
                      />
                    </div>

                    <Button onClick={handleImportMnemonic} disabled={isSubmitting || isLoading} className="w-full">
                      {isSubmitting || isLoading ? (
                        <>
                          <Loader2 className="h-4 w-4 mr-2 animate-spin" />
                          Importing...
                        </>
                      ) : (
                        "Import Wallet"
                      )}
                    </Button>
                  </CardContent>
                </Card>
              </TabsContent>
            </Tabs>
          )}

          {wallets.length === 0 && (
            <div className="text-center mt-6">
              <Link
                href="/create"
                className="text-sm transition-colors"
                style={{ color: 'var(--text-muted)' }}
                onMouseEnter={(e) => e.currentTarget.style.color = 'var(--text-primary)'}
                onMouseLeave={(e) => e.currentTarget.style.color = 'var(--text-muted)'}
              >
                Create a new wallet instead
              </Link>
            </div>
          )}

          {wallets.length > 0 && isImportMode && (
            <div className="text-center mt-6">
              <button
                onClick={() => {
                  const params = new URLSearchParams(searchParams);
                  params.delete("import");
                  router.push("/unlock");
                }}
                className="text-sm transition-colors"
                style={{ color: 'var(--text-muted)' }}
                onMouseEnter={(e) => e.currentTarget.style.color = 'var(--text-primary)'}
                onMouseLeave={(e) => e.currentTarget.style.color = 'var(--text-muted)'}
              >
                Back to wallet selection
              </button>
            </div>
          )}
        </div>
      </main>
    </div>
  );
}

export default function UnlockPage() {
  return (
    <Suspense fallback={
      <div className="min-h-screen flex items-center justify-center">
        <Loader2 className="h-8 w-8 animate-spin" />
      </div>
    }>
      <UnlockContent />
    </Suspense>
  );
}
