"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { cn, formatFiat } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { useWalletStore, hasActiveSession, restoreWalletSession } from "@/store/wallet";
import { getWalletMetadataList } from "@/lib/storage/store";
import {
  LayoutDashboard,
  Send,
  Settings,
  Lock,
  Menu,
  X,
  Sun,
  Moon,
  Wallet,
  ChevronDown,
} from "lucide-react";
import { useState, useEffect, useRef } from "react";
import type { WalletMetadata } from "@/types";

const navItems = [
  { href: "/dashboard", label: "Dashboard", icon: LayoutDashboard },
  { href: "/send", label: "Send", icon: Send },
  { href: "/settings", label: "Settings", icon: Settings },
];

export function Header() {
  const pathname = usePathname();
  const router = useRouter();
  const { isUnlocked, lock, activeProfile, vault, setActiveProfile, walletId } = useWalletStore();
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [theme, setTheme] = useState<"light" | "dark">("light");
  const [profileDropdownOpen, setProfileDropdownOpen] = useState(false);
  const [walletDropdownOpen, setWalletDropdownOpen] = useState(false);
  const [wallets, setWallets] = useState<WalletMetadata[]>([]);
  const [currentWalletName, setCurrentWalletName] = useState("");
  const [isScrolled, setIsScrolled] = useState(false);
  const dropdownRef = useRef<HTMLDivElement>(null);

  // Detect scroll for header shadow
  useEffect(() => {
    const handleScroll = () => {
      setIsScrolled(window.scrollY > 0);
    };
    window.addEventListener("scroll", handleScroll, { passive: true });
    return () => window.removeEventListener("scroll", handleScroll);
  }, []);

  // Close dropdowns when clicking outside
  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (dropdownRef.current && !dropdownRef.current.contains(event.target as Node)) {
        setProfileDropdownOpen(false);
        setWalletDropdownOpen(false);
      }
    };

    document.addEventListener("mousedown", handleClickOutside);
    return () => {
      document.removeEventListener("mousedown", handleClickOutside);
    };
  }, []);

  useEffect(() => {
    const stored = localStorage.getItem("ucwallet_theme");
    const isDark = stored === "dark" || (!stored && window.matchMedia("(prefers-color-scheme: dark)").matches);
    if (isDark) {
      setTheme("dark");
    } else {
      setTheme("light");
    }

    // Load all wallets
    setWallets(getWalletMetadataList());
  }, []);

  // Update current wallet name when wallet changes
  useEffect(() => {
    if (!walletId) return;

    const wallet = wallets.find(w => w.id === walletId);
    const newName = wallet?.name || "Wallet";
    if (newName !== currentWalletName) {
      setCurrentWalletName(newName);
    }
  }, [walletId, wallets]); // eslint-disable-line react-hooks/exhaustive-deps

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

  const handleLock = () => {
    lock();
    window.location.href = "/";
  };

  const handleSwitchWallet = async (targetWalletId: string) => {
    if (targetWalletId === walletId) {
      setWalletDropdownOpen(false);
      return;
    }

    // Check if target wallet has an active session (valid session + password stored)
    if (hasActiveSession(targetWalletId)) {
      // Restore the session for this wallet
      const success = await restoreWalletSession(targetWalletId);
      if (success) {
        router.push("/dashboard");
        setWalletDropdownOpen(false);
        return;
      }
    }

    // Need to unlock - go to unlock page with wallet pre-selected
    // Don't lock current wallet - just navigate
    router.push(`/unlock?wallet=${targetWalletId}`);
    setWalletDropdownOpen(false);
  };

  const profiles = vault?.profiles || [];
  const otherProfiles = profiles.filter(p => p.id !== activeProfile?.id);
  const otherWallets = wallets.filter(w => w.id !== walletId);

  // Total portfolio value across all visible accounts in the active profile
  const totalPortfolioValue = activeProfile
    ? activeProfile.accounts
        .filter(a => !a.hidden)
        .reduce((sum, a) => sum + (a.usdValue || 0), 0)
    : 0;
  const portfolioCurrency = activeProfile?.settings.currency || 'USD';

  return (
    <header
      className={`sticky top-0 z-40 w-full ${isScrolled ? 'header-scrolled' : ''}`}
      style={{
        backgroundColor: 'var(--bg-primary)',
        transition: 'box-shadow 0.2s ease, background-color var(--theme-transition)',
      }}
    >
      <div className="mx-4 sm:mx-6 lg:mx-8 flex h-16 items-center justify-between">
        <div className="flex items-center gap-6">
          <Link href="/" className="flex items-center gap-2">
            <Wallet className="h-7 w-7" style={{ color: 'var(--text-primary)' }} />
            <span className="font-semibold text-lg" style={{ color: 'var(--text-primary)' }}>UCWallet</span>
          </Link>

          {isUnlocked && (
            <nav className="hidden md:flex items-center gap-1">
              {navItems.map((item) => {
                const isActive = pathname.startsWith(item.href);
                return (
                  <Link
                    key={item.href}
                    href={item.href}
                    className={cn(
                      "flex items-center gap-2 px-3 py-2 rounded-lg text-sm font-medium transition-colors"
                    )}
                    style={{
                      backgroundColor: isActive ? 'var(--accent-bg)' : 'transparent',
                      color: isActive ? 'var(--text-primary)' : 'var(--text-secondary)',
                    }}
                  >
                    <item.icon className="h-4 w-4" />
                    {item.label}
                  </Link>
                );
              })}
            </nav>
          )}
        </div>

        <div className="flex items-center gap-4" ref={dropdownRef}>
          {isUnlocked && activeProfile && (
            <>
              {/* Wallet Selector - Desktop */}
              {otherWallets.length > 0 && (
                <div className="relative hidden sm:block">
                  <button
                    onClick={() => setWalletDropdownOpen(!walletDropdownOpen)}
                    className="flex items-center gap-2 px-3 py-1.5 rounded-lg text-sm transition-colors"
                    style={{
                      backgroundColor: 'var(--bg-secondary)',
                      color: 'var(--text-secondary)',
                      border: '1px solid var(--border-color)',
                    }}
                  >
                    <Wallet className="h-3 w-3" />
                    <span className="max-w-24 truncate">{currentWalletName}</span>
                    <ChevronDown className="h-3 w-3" />
                  </button>

                  {/* Wallet Dropdown */}
                  {walletDropdownOpen && (
                    <div
                      className="absolute top-full right-0 mt-1 w-48 rounded-lg shadow-lg py-1 z-50 animate-slide-down"
                      style={{
                        backgroundColor: 'var(--bg-secondary)',
                        border: '1px solid var(--border-color)',
                      }}
                    >
                      <div className="px-3 py-1 text-xs font-medium" style={{ color: 'var(--text-muted)' }}>
                        Switch Wallet
                      </div>
                      {otherWallets.map((wallet) => (
                        <button
                          key={wallet.id}
                          onClick={() => handleSwitchWallet(wallet.id)}
                          className="w-full px-3 py-2 text-left text-sm transition-colors"
                          style={{ color: 'var(--text-secondary)' }}
                          onMouseEnter={(e) => e.currentTarget.style.backgroundColor = 'var(--accent-bg)'}
                          onMouseLeave={(e) => e.currentTarget.style.backgroundColor = 'transparent'}
                        >
                          {wallet.name}
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              )}

              {/* Profile Selector - Desktop */}
              <div className="relative hidden sm:block">
                <button
                  onClick={() => setProfileDropdownOpen(!profileDropdownOpen)}
                  className="flex items-center gap-2 px-3 py-1.5 rounded-lg text-sm font-medium transition-colors"
                  style={{
                    backgroundColor: 'var(--accent-bg)',
                    color: 'var(--text-secondary)',
                  }}
                >
                  <div className="w-2 h-2 rounded-full bg-blue-500 shrink-0" />
                  <div className="flex flex-col items-start">
                    <span className="leading-tight">{activeProfile.name}</span>
                    <span className="text-xs leading-tight font-normal" style={{ color: 'var(--text-muted)' }}>
                      {formatFiat(totalPortfolioValue, portfolioCurrency)}
                    </span>
                  </div>
                  {otherProfiles.length > 0 && (
                    <ChevronDown className="h-3 w-3 shrink-0" />
                  )}
                </button>

                {/* Profile Dropdown */}
                {profileDropdownOpen && otherProfiles.length > 0 && (
                  <div
                    className="absolute top-full right-0 mt-1 w-48 rounded-lg shadow-lg py-1 z-50 animate-slide-down"
                    style={{
                      backgroundColor: 'var(--bg-secondary)',
                      border: '1px solid var(--border-color)',
                    }}
                  >
                    {otherProfiles.map((profile) => (
                      <button
                        key={profile.id}
                        onClick={() => {
                          setActiveProfile(profile.id);
                          setProfileDropdownOpen(false);
                        }}
                        className="w-full px-3 py-2 text-left text-sm transition-colors"
                        style={{ color: 'var(--text-secondary)' }}
                        onMouseEnter={(e) => e.currentTarget.style.backgroundColor = 'var(--accent-bg)'}
                        onMouseLeave={(e) => e.currentTarget.style.backgroundColor = 'transparent'}
                      >
                        {profile.name}
                      </button>
                    ))}
                  </div>
                )}
              </div>

              <Button
                variant="ghost"
                size="sm"
                onClick={handleLock}
                className="hidden sm:flex items-center gap-2"
              >
                <Lock className="h-4 w-4" />
                Lock
              </Button>
            </>
          )}

          {/* Theme toggle */}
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

          {/* Mobile menu button */}
          {isUnlocked && (
            <button
              className="md:hidden p-2"
              style={{ color: 'var(--text-secondary)' }}
              onClick={() => setMobileMenuOpen(!mobileMenuOpen)}
            >
              {mobileMenuOpen ? (
                <X className="h-5 w-5" />
              ) : (
                <Menu className="h-5 w-5" />
              )}
            </button>
          )}
        </div>
      </div>

      {/* Mobile menu */}
      {isUnlocked && mobileMenuOpen && (
        <div
          className="md:hidden"
          style={{ backgroundColor: 'var(--bg-primary)' }}
        >
          <nav className="flex flex-col p-4 gap-2">
            {/* Current Wallet Display */}
            {otherWallets.length > 0 && (
              <div
                className="px-3 py-2 text-sm rounded-lg mb-2"
                style={{
                  backgroundColor: 'var(--bg-secondary)',
                  border: '1px solid var(--border-color)',
                }}
              >
                <div className="flex items-center gap-2" style={{ color: 'var(--text-primary)' }}>
                  <Wallet className="h-4 w-4" />
                  {currentWalletName}
                </div>
                {otherWallets.length > 0 && (
                  <div className="mt-2 pt-2 space-y-1" style={{ borderTop: '1px solid var(--border-color)' }}>
                    <div className="text-xs font-medium" style={{ color: 'var(--text-muted)' }}>Switch to:</div>
                    {otherWallets.map((wallet) => (
                      <button
                        key={wallet.id}
                        onClick={() => handleSwitchWallet(wallet.id)}
                        className="w-full text-left px-2 py-1 text-sm"
                        style={{ color: 'var(--text-secondary)' }}
                      >
                        {wallet.name}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            )}

            {/* Mobile Profile Selector */}
            {activeProfile && (
              <div
                className="px-3 py-2 text-sm font-medium rounded-lg mb-2"
                style={{
                  backgroundColor: 'var(--accent-bg)',
                  color: 'var(--text-primary)',
                }}
              >
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <div className="w-2 h-2 rounded-full bg-blue-500" />
                    {activeProfile.name}
                  </div>
                  <span className="text-xs font-normal" style={{ color: 'var(--text-muted)' }}>
                    {formatFiat(totalPortfolioValue, portfolioCurrency)}
                  </span>
                </div>
                {otherProfiles.length > 0 && (
                  <div className="mt-2 pt-2 space-y-1" style={{ borderTop: '1px solid var(--border-color)' }}>
                    {otherProfiles.map((profile) => (
                      <button
                        key={profile.id}
                        onClick={() => {
                          setActiveProfile(profile.id);
                          setMobileMenuOpen(false);
                        }}
                        className="w-full text-left px-2 py-1 text-sm"
                        style={{ color: 'var(--text-secondary)' }}
                      >
                        Switch to {profile.name}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            )}

            {navItems.map((item) => {
              const isActive = pathname.startsWith(item.href);
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  onClick={() => setMobileMenuOpen(false)}
                  className="flex items-center gap-2 px-3 py-2 rounded-lg text-sm font-medium transition-colors"
                  style={{
                    backgroundColor: isActive ? 'var(--accent-bg)' : 'transparent',
                    color: isActive ? 'var(--text-primary)' : 'var(--text-secondary)',
                  }}
                >
                  <item.icon className="h-4 w-4" />
                  {item.label}
                </Link>
              );
            })}
            <button
              onClick={handleLock}
              className="flex items-center gap-2 px-3 py-2 rounded-lg text-sm font-medium text-red-500"
            >
              <Lock className="h-4 w-4" />
              Lock Wallet
            </button>
          </nav>
        </div>
      )}
    </header>
  );
}
