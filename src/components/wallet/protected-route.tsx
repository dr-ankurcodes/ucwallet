"use client";

import { useWalletStore } from "@/store/wallet";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { BALANCE_REFRESH_INTERVAL } from "@/constants";

interface ProtectedRouteProps {
  children: React.ReactNode;
}

/**
 * Hook to manage auto-balance refresh across all protected pages
 */
function useAutoBalanceRefresh() {
  const { isUnlocked, refreshBalances, activeProfile } = useWalletStore();
  const intervalRef = useRef<NodeJS.Timeout | null>(null);
  const initialRefreshDone = useRef(false);

  useEffect(() => {
    if (!isUnlocked || !activeProfile) {
      if (intervalRef.current) {
        clearInterval(intervalRef.current);
        intervalRef.current = null;
      }
      initialRefreshDone.current = false;
      return;
    }

    // Only do initial refresh once per unlock
    if (!initialRefreshDone.current) {
      void refreshBalances();
      initialRefreshDone.current = true;
    }

    // Set up interval for periodic refresh
    if (!intervalRef.current) {
      intervalRef.current = setInterval(() => {
        void refreshBalances();
      }, BALANCE_REFRESH_INTERVAL);
    }

    return () => {
      if (intervalRef.current) {
        clearInterval(intervalRef.current);
        intervalRef.current = null;
      }
    };
  }, [isUnlocked, activeProfile, refreshBalances]);
}

export function ProtectedRoute({ children }: ProtectedRouteProps) {
  const { isUnlocked, isLoading, restoreSession, vault, activeProfile } = useWalletStore();
  const router = useRouter();
  const [isRestoring, setIsRestoring] = useState(true);

  useAutoBalanceRefresh();

  useEffect(() => {
    // If already unlocked, no need to restore
    if (isUnlocked) {
      setIsRestoring(false);
      return;
    }

    // If loading, wait
    if (isLoading) return;

    // Try to restore session
    restoreSession().then((restored) => {
      if (!restored) {
        router.push("/unlock");
      }
      setIsRestoring(false);
    });
  }, [isUnlocked, isLoading, restoreSession, router]);

  // Show loading while restoring or data not ready
  const dataReady = vault !== null && activeProfile !== null;
  if (isRestoring || !dataReady) {
    return (
      <div className="flex min-h-screen items-center justify-center">
        <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-zinc-900 dark:border-zinc-100" />
      </div>
    );
  }

  return <>{children}</>;
}
