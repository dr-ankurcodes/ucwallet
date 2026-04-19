"use client";

import Link from "next/link";
import Image from "next/image";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Footer } from "@/components/layout/footer";
import { useWalletStore } from "@/store/wallet";
import {
  Shield,
  Key,
  Globe,
  Github,
  ArrowRight,
  Lock,
  Sun,
  Moon,
  Wallet,
} from "lucide-react";
import { useEffect, useState } from "react";
import { COIN_CONFIGS } from "@/constants";
import type { CoinType } from "@/types";

const supportedCoins: CoinType[] = ["BTC", "ETH", "SOL", "IOTA"];

export default function LandingPage() {
  const hasVault = useWalletStore((state) => state.hasVault);
  const [hasExistingVault, setHasExistingVault] = useState(false);
  const [theme, setTheme] = useState<"light" | "dark">("light");

  useEffect(() => {
    // Check for existing vault
    const vaultExists = hasVault();
    setHasExistingVault(vaultExists);

    // Check system preference or stored preference
    const stored = localStorage.getItem("ucwallet_theme");
    const isDark = stored === "dark" || (!stored && window.matchMedia("(prefers-color-scheme: dark)").matches);
    if (isDark) {
      setTheme("dark");
      document.documentElement.classList.add("dark");
    } else {
      setTheme("light");
      document.documentElement.classList.remove("dark");
    }
  }, [hasVault]);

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

  return (
    <div className="flex flex-col min-h-screen" style={{ backgroundColor: 'var(--bg-primary)' }}>
      {/* Hero Section */}
      <header className="px-4 sm:px-6 lg:px-8 py-6">
        <nav className="max-w-6xl mx-auto flex items-center justify-between">
          <Link href="/" className="flex items-center gap-2">
            <Wallet className="h-8 w-8" style={{ color: 'var(--text-primary)' }} />
            <span className="text-xl font-bold" style={{ color: 'var(--text-primary)' }}>UCWallet</span>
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
            {theme === "light" ? <Moon className="h-5 w-5" /> : <Sun className="h-5 w-5" />}
          </button>
        </nav>
      </header>

      <main className="flex-1 px-4 sm:px-6 lg:px-8">
        <div className="max-w-6xl mx-auto">
          {/* Hero */}
          <section className="py-16 sm:py-24 text-center animate-slide-up">
            <h1 className="text-4xl sm:text-5xl lg:text-6xl font-bold tracking-tight mb-6" style={{ color: 'var(--text-primary)' }}>
              Your Keys.
              <br />
              <span style={{ color: 'var(--text-muted)' }}>Your Crypto.</span>
            </h1>
            <p className="text-lg sm:text-xl max-w-2xl mx-auto mb-8" style={{ color: 'var(--text-secondary)' }}>
              A fully static, client-side-only crypto wallet. No servers, no tracking.
              Your private keys never leave your browser.
            </p>
            <div className="flex flex-col sm:flex-row items-center justify-center gap-4">
              <Link href="/create">
                <Button size="lg">
                  Create New Wallet
                  <ArrowRight className="ml-2 h-4 w-4" />
                </Button>
              </Link>
              {hasExistingVault ? (
                <Link href="/unlock">
                  <Button variant="outline" size="lg">
                    Import or Open Existing Wallet
                  </Button>
                </Link>
              ) : (
                <Link href="/unlock?import=true">
                  <Button variant="outline" size="lg">
                    Import Wallet
                  </Button>
                </Link>
              )}
            </div>
          </section>

          {/* Features */}
          <section className="py-16 sm:py-24 animate-fade-in">
            <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-6">
              {[
                { icon: Shield, title: "Zero Server", desc: "Fully static site. No backend, no database, no API that touches your keys." },
                { icon: Key, title: "One Mnemonic", desc: "Generate wallets for BTC, ETH, SOL, IOTA from a single seed phrase." },
                { icon: Lock, title: "Encrypted", desc: "AES-256-GCM encryption with PBKDF2 key derivation. Your data stays private." },
                { icon: Globe, title: "Self-Hostable", desc: "Clone the repo, run locally, or deploy to any static host." },
              ].map((feature) => (
                <Card key={feature.title} className="card-interactive">
                  <CardContent className="pt-6 text-center">
                    <div
                      className="mx-auto w-12 h-12 rounded-full flex items-center justify-center mb-4"
                      style={{ backgroundColor: 'var(--accent-bg)' }}
                    >
                      <feature.icon className="h-6 w-6" style={{ color: 'var(--text-secondary)' }} />
                    </div>
                    <h3 className="font-semibold mb-2" style={{ color: 'var(--text-primary)' }}>{feature.title}</h3>
                    <p className="text-sm" style={{ color: 'var(--text-muted)' }}>{feature.desc}</p>
                  </CardContent>
                </Card>
              ))}
            </div>
          </section>

          {/* How it works */}
          <section className="py-16 sm:py-24">
            <h2 className="text-2xl sm:text-3xl font-bold text-center mb-12" style={{ color: 'var(--text-primary)' }}>
              How it works
            </h2>
            <div className="grid sm:grid-cols-3 gap-8">
              {[
                { num: "1", title: "Create a wallet", desc: "Set a strong password and generate a new BIP-39 mnemonic, or import an existing one." },
                { num: "2", title: "Add accounts", desc: "Derive addresses for Bitcoin, Ethereum, Solana, and IOTA from your single seed phrase." },
                { num: "3", title: "Send & receive", desc: "Sign transactions locally and broadcast to the network. Your keys never leave your browser." },
              ].map((step) => (
                <div key={step.num} className="space-y-3">
                  <div
                    className="w-8 h-8 rounded-full flex items-center justify-center font-bold text-sm"
                    style={{ backgroundColor: 'var(--text-primary)', color: 'var(--bg-primary)' }}
                  >
                    {step.num}
                  </div>
                  <h3 className="font-semibold text-lg" style={{ color: 'var(--text-primary)' }}>{step.title}</h3>
                  <p style={{ color: 'var(--text-muted)' }}>{step.desc}</p>
                </div>
              ))}
            </div>
          </section>

          {/* Supported coins */}
          <section className="py-16 sm:py-24">
            <h2 className="text-2xl sm:text-3xl font-bold text-center mb-12" style={{ color: 'var(--text-primary)' }}>
              Supported Cryptocurrencies
            </h2>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 max-w-2xl mx-auto">
              {supportedCoins.map((coin) => (
                <Card key={coin} className="p-6 text-center card-interactive">
                  <CardContent className="p-0">
                    <div className="relative h-10 w-10 mx-auto mb-3">
                      <Image
                        src={COIN_CONFIGS[coin].icon}
                        alt={COIN_CONFIGS[coin].name}
                        fill
                        className={`object-contain ${coin === 'IOTA' ? 'iota-icon' : ''}`}
                      />
                    </div>
                    <p className="font-medium" style={{ color: 'var(--text-primary)' }}>{COIN_CONFIGS[coin].name}</p>
                    <p className="text-sm" style={{ color: 'var(--text-muted)' }}>{coin}</p>
                  </CardContent>
                </Card>
              ))}
            </div>
            <p className="text-center mt-8 text-lg font-medium" style={{ color: 'var(--text-muted)' }}>
              + more coming soon...
            </p>
          </section>

          {/* Open source */}
          <section className="py-16 sm:py-24 text-center">
            <Card className="card-interactive max-w-2xl mx-auto p-8">
              <CardContent className="p-0">
                <Github className="h-12 w-12 mx-auto mb-4" style={{ color: 'var(--text-secondary)' }} />
                <h2 className="text-xl font-bold mb-2" style={{ color: 'var(--text-primary)' }}>Open Source</h2>
                <p className="mb-4" style={{ color: 'var(--text-muted)' }}>
                  UCWallet is fully open source under the MIT license.
                  Review the code, contribute, or run your own instance.
                </p>
                <Link
                  href="https://github.com/dr-ankurcodes/ucwallet"
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  <Button variant="outline">
                    View on GitHub
                    <ArrowRight className="ml-2 h-4 w-4" />
                  </Button>
                </Link>
              </CardContent>
            </Card>
          </section>
        </div>
      </main>

      <Footer />
    </div>
  );
}
