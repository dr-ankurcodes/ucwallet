"use client";

import { useState, useMemo, useEffect, useRef } from "react";
import { useRouter } from "next/navigation";
import Image from "next/image";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { useWalletStore } from "@/store/wallet";
import { useToast } from "@/components/ui/toast";
import {
  generateMnemonic,
  splitMnemonic,
} from "@/lib/crypto/mnemonic";
import { calculatePasswordStrength, getPasswordStrengthLabel } from "@/lib/encryption/vault";
import { isPasswordStrong, getPasswordRequirements, copyToClipboard } from "@/lib/utils";
import { getWalletMetadataList } from "@/lib/storage/store";
import { ArrowLeft, ArrowRight, Check, Copy, Eye, EyeOff, Loader2, Shield, AlertTriangle, Sun, Moon } from "lucide-react";
import Link from "next/link";

type Step = "password" | "mnemonic" | "verify" | "complete";

export default function CreateWalletPage() {
  const router = useRouter();
  const { createWallet } = useWalletStore();
  const toast = useToast();

  const [step, setStep] = useState<Step>("password");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [mnemonic, setMnemonic] = useState("");
  const [userVerificationInputs, setUserVerificationInputs] = useState<Record<number, string>>({});
  const [hasSavedMnemonic, setHasSavedMnemonic] = useState(false);
  const [wordCount, setWordCount] = useState<12 | 24>(12);
  const [theme, setTheme] = useState<"light" | "dark">("light");
  const [walletName, setWalletName] = useState("");
  const [existingWalletCount, setExistingWalletCount] = useState(0);

  const walletNameRef = useRef<HTMLInputElement>(null);
  const passwordRef = useRef<HTMLInputElement>(null);
  const confirmPasswordRef = useRef<HTMLInputElement>(null);

  // Theme handling and wallet count
  useEffect(() => {
    if (typeof window === 'undefined') return;

    const stored = localStorage.getItem("ucwallet_theme");
    const isDark = stored === "dark" || (!stored && window.matchMedia("(prefers-color-scheme: dark)").matches);
    if (isDark) {
      setTheme("dark");
    }

    // Get existing wallet count
    const wallets = getWalletMetadataList();
    setExistingWalletCount(wallets.length);
  }, []);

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

  const passwordStrength = calculatePasswordStrength(password);
  const passwordStrengthLabel = getPasswordStrengthLabel(passwordStrength);
  const passwordRequirements = useMemo(() => getPasswordRequirements(password), [password]);

  // Get verification words - always first, second, and last
  const words = splitMnemonic(mnemonic);
  const verificationWords = useMemo(() => {
    if (words.length === 0) return [];
    return [
      { wordIndex: 0, word: words[0] },           // First word
      { wordIndex: 1, word: words[1] },           // Second word
      { wordIndex: words.length - 1, word: words[words.length - 1] }, // Last word
    ];
  }, [words]);

  const handleGenerateMnemonic = () => {
    const newMnemonic = generateMnemonic(wordCount);
    setMnemonic(newMnemonic);
    setUserVerificationInputs({});
  };

  const handlePasswordSubmit = () => {
    // Check for duplicate wallet name
    if (walletName.trim()) {
      const existingWallets = getWalletMetadataList();
      if (existingWallets.some(w => w.name.toLowerCase() === walletName.trim().toLowerCase())) {
        toast.error("Wallet name already exists", "Please choose a different name");
        return;
      }
    }

    if (!isPasswordStrong(password)) {
      toast.error("Password too weak", "Please meet all the requirements");
      return;
    }
    if (password !== confirmPassword) {
      toast.error("Passwords don't match");
      return;
    }
    handleGenerateMnemonic();
    setStep("mnemonic");
  };

  const handleMnemonicConfirm = () => {
    if (!hasSavedMnemonic) {
      toast.error("Please confirm you have saved your mnemonic");
      return;
    }
    setStep("verify");
  };

  const handleVerifySubmit = () => {
    const allCorrect = verificationWords.every(
      (v) => userVerificationInputs[v.wordIndex]?.toLowerCase().trim() === v.word.toLowerCase()
    );

    if (!allCorrect) {
      toast.error("Some words are incorrect. Please check your backup.");
      return;
    }

    handleCreateWallet();
  };

  const handleCreateWallet = async () => {
    setStep("complete");
    const success = await createWallet(mnemonic, password, walletName || undefined);
    if (success) {
      router.push("/dashboard");
    }
  };

  const handleCopyMnemonic = async () => {
    const success = await copyToClipboard(mnemonic);
    if (success) {
      toast.success("Mnemonic copied to clipboard");
    } else {
      toast.error("Failed to copy");
    }
  };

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

  return (
    <div className="min-h-screen flex flex-col" style={{ backgroundColor: 'var(--bg-primary)' }}>
      <header className="px-4 sm:px-6 lg:px-8 py-6">
        <div className="max-w-xl mx-auto flex items-center justify-between">
          <Link href="/" className="inline-flex items-center transition-colors" style={{ color: 'var(--text-muted)' }}
            onMouseEnter={(e) => e.currentTarget.style.color = 'var(--text-primary)'}
            onMouseLeave={(e) => e.currentTarget.style.color = 'var(--text-muted)'}>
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
          {/* Logo */}
          <div className="flex items-center justify-center gap-2 mb-8">
            <Image
              src="/icons/wallet-logo.svg"
              alt="UCWallet"
              width={32}
              height={32}
              style={{ filter: theme === 'dark' ? 'invert(1)' : 'none' }}
            />
            <span className="text-xl font-bold" style={{ color: 'var(--text-primary)' }}>UCWallet</span>
          </div>

          {/* Progress indicator */}
          <div className="flex items-center justify-center mb-8">
            {["password", "mnemonic", "verify", "complete"].map((s, i) => (
              <div key={s} className="flex items-center">
                <div
                  className="w-8 h-8 rounded-full flex items-center justify-center text-sm font-medium"
                  style={{
                    backgroundColor: step === s
                      ? 'var(--text-primary)'
                      : i < ["password", "mnemonic", "verify", "complete"].indexOf(step)
                      ? '#22c55e'
                      : 'var(--bg-tertiary)',
                    color: step === s
                      ? 'var(--bg-primary)'
                      : i < ["password", "mnemonic", "verify", "complete"].indexOf(step)
                      ? '#ffffff'
                      : 'var(--text-muted)',
                  }}
                >
                  {i < ["password", "mnemonic", "verify", "complete"].indexOf(step) ? (
                    <Check className="h-4 w-4" />
                  ) : (
                    i + 1
                  )}
                </div>
                {i < 3 && (
                  <div
                    className="w-12 h-0.5"
                    style={{
                      backgroundColor: i < ["password", "mnemonic", "verify", "complete"].indexOf(step)
                        ? '#22c55e'
                        : 'var(--border-color)',
                    }}
                  />
                )}
              </div>
            ))}
          </div>

          {step === "password" && (
            <Card className="card-interactive">
              <CardHeader>
                <CardTitle style={{ color: 'var(--text-primary)' }}>Create Your Wallet</CardTitle>
                <CardDescription>
                  Set a strong password to encrypt your wallet. This password cannot be recovered.
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-4">
                <div className="space-y-2">
                  <Label htmlFor="walletName" style={{ color: 'var(--text-secondary)' }}>Wallet Name (optional)</Label>
                  <Input
                    id="walletName"
                    ref={walletNameRef}
                    type="text"
                    value={walletName}
                    onChange={(e) => setWalletName(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") {
                        e.preventDefault();
                        passwordRef.current?.focus();
                      }
                    }}
                    placeholder={`Wallet ${existingWalletCount + 1}`}
                  />
                  <p className="text-xs" style={{ color: 'var(--text-muted)' }}>Give your wallet a descriptive name</p>
                </div>

                <div className="space-y-2">
                  <Label htmlFor="password" style={{ color: 'var(--text-secondary)' }}>Password</Label>
                  <div className="relative">
                    <Input
                      id="password"
                      ref={passwordRef}
                      type={showPassword ? "text" : "password"}
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter") {
                          e.preventDefault();
                          confirmPasswordRef.current?.focus();
                        }
                      }}
                      placeholder="Enter a strong password"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword(!showPassword)}
                      className="absolute right-3 top-1/2 -translate-y-1/2"
                      style={{ color: 'var(--text-muted)' }}
                    >
                      {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                    </button>
                  </div>
                  {password && (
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
                  <Label htmlFor="confirmPassword" style={{ color: 'var(--text-secondary)' }}>Confirm Password</Label>
                  <Input
                    id="confirmPassword"
                    ref={confirmPasswordRef}
                    type="password"
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                    onKeyDown={(e) => e.key === "Enter" && handlePasswordSubmit()}
                    placeholder="Confirm your password"
                  />
                </div>

                <div className="space-y-2">
                  <Label style={{ color: 'var(--text-secondary)' }}>Mnemonic Length</Label>
                  <div className="flex gap-2">
                    <Button
                      type="button"
                      variant={wordCount === 12 ? "default" : "outline"}
                      onClick={() => setWordCount(12)}
                      className="flex-1"
                    >
                      12 words
                    </Button>
                    <Button
                      type="button"
                      variant={wordCount === 24 ? "default" : "outline"}
                      onClick={() => setWordCount(24)}
                      className="flex-1"
                    >
                      24 words
                    </Button>
                  </div>
                </div>

                <Button onClick={handlePasswordSubmit} className="w-full">
                  Continue
                  <ArrowRight className="ml-2 h-4 w-4" />
                </Button>
              </CardContent>
            </Card>
          )}

          {step === "mnemonic" && (
            <Card className="card-interactive">
              <CardHeader>
                <CardTitle className="flex items-center gap-2" style={{ color: 'var(--text-primary)' }}>
                  <Shield className="h-5 w-5 text-amber-500" />
                  Backup Your Seed Phrase
                </CardTitle>
                <CardDescription>
                  Write down these words in order and store them somewhere safe. Anyone with access to these words can control your wallet.
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-4">
                <div
                  className="rounded-lg p-3 flex gap-2"
                  style={{ backgroundColor: '#fef3c7', border: '1px solid #fcd34d' }}
                >
                  <AlertTriangle className="h-5 w-5 text-amber-500 shrink-0" />
                  <p className="text-sm text-amber-800">
                    Never share your seed phrase. UCWallet will never ask for it.
                  </p>
                </div>

                <div
                  className="grid grid-cols-3 sm:grid-cols-4 gap-2 p-4 rounded-lg"
                  style={{ backgroundColor: 'var(--bg-tertiary)' }}
                >
                  {words.map((word, index) => (
                    <div
                      key={index}
                      className="flex items-center gap-2 px-2 py-1.5 rounded"
                      style={{
                        backgroundColor: 'var(--bg-secondary)',
                        border: '1px solid var(--border-color)',
                      }}
                    >
                      <span className="text-xs w-4" style={{ color: 'var(--text-muted)' }}>{index + 1}.</span>
                      <span className="text-sm font-medium" style={{ color: 'var(--text-primary)' }}>{word}</span>
                    </div>
                  ))}
                </div>

                <Button variant="outline" onClick={handleCopyMnemonic} className="w-full">
                  <Copy className="h-4 w-4 mr-2" />
                  Copy to Clipboard
                </Button>

                <label className="flex items-start gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={hasSavedMnemonic}
                    onChange={(e) => setHasSavedMnemonic(e.target.checked)}
                    className="mt-1"
                  />
                  <span className="text-sm" style={{ color: 'var(--text-secondary)' }}>
                    I have saved my seed phrase in a secure location
                  </span>
                </label>

                <div className="flex gap-2">
                  <Button variant="outline" onClick={() => setStep("password")} className="flex-1">
                    <ArrowLeft className="h-4 w-4 mr-2" />
                    Back
                  </Button>
                  <Button onClick={handleMnemonicConfirm} disabled={!hasSavedMnemonic} className="flex-1">
                    Continue
                    <ArrowRight className="ml-2 h-4 w-4" />
                  </Button>
                </div>
              </CardContent>
            </Card>
          )}

          {step === "verify" && (
            <Card className="card-interactive">
              <CardHeader>
                <CardTitle style={{ color: 'var(--text-primary)' }}>Verify Backup</CardTitle>
                <CardDescription>
                  Enter the first, second, and last words from your seed phrase to verify your backup.
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-4">
                {verificationWords.map((v, index) => (
                  <div key={v.wordIndex} className="space-y-2">
                    <Label htmlFor={`word-${v.wordIndex}`} style={{ color: 'var(--text-secondary)' }}>
                      Word #{v.wordIndex + 1} {v.wordIndex === words.length - 1 && "(Last word)"}
                    </Label>
                    <Input
                      id={`word-${v.wordIndex}`}
                      value={userVerificationInputs[v.wordIndex] || ""}
                      onChange={(e) =>
                        setUserVerificationInputs({
                          ...userVerificationInputs,
                          [v.wordIndex]: e.target.value,
                        })
                      }
                      onKeyDown={(e) => {
                        if (e.key === "Enter" && index === verificationWords.length - 1) {
                          handleVerifySubmit();
                        }
                      }}
                      placeholder={`Enter word #${v.wordIndex + 1}`}
                      autoComplete="off"
                    />
                  </div>
                ))}

                <div className="flex gap-2">
                  <Button variant="outline" onClick={() => {
                    // Go back to password step and reset mnemonic
                    setMnemonic("");
                    setUserVerificationInputs({});
                    setHasSavedMnemonic(false);
                    setStep("password");
                  }} className="flex-1">
                    <ArrowLeft className="h-4 w-4 mr-2" />
                    Back
                  </Button>
                  <Button
                    onClick={handleVerifySubmit}
                    disabled={verificationWords.some((v) => !userVerificationInputs[v.wordIndex])}
                    className="flex-1"
                  >
                    Create Wallet
                    <ArrowRight className="ml-2 h-4 w-4" />
                  </Button>
                </div>
              </CardContent>
            </Card>
          )}

          {step === "complete" && (
            <Card className="card-interactive">
              <CardContent className="py-12 text-center">
                <Loader2 className="h-8 w-8 animate-spin mx-auto mb-4" style={{ color: 'var(--text-muted)' }} />
                <p style={{ color: 'var(--text-muted)' }}>Creating your wallet...</p>
              </CardContent>
            </Card>
          )}
        </div>
      </main>
    </div>
  );
}
