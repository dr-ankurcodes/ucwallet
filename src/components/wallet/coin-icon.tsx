"use client";

import React from "react";
import type { CoinType } from "@/types";
import { COIN_CONFIGS } from "@/constants";

interface CoinIconProps {
  coinType: CoinType;
  className?: string;
}

/**
 * Memoized coin icon. Renders a plain <img> instead of next/image because:
 *
 * 1. SVGs don't benefit from Next.js image optimisation — they're already
 *    minimal and cannot be converted to WebP/AVIF.
 *
 * 2. next/image's `fill` mode sets up an IntersectionObserver for lazy
 *    loading. When the parent component re-renders (e.g. every 30 s from
 *    `updateAccountBalance`, or on window focus via `syncVaultFromStorage`),
 *    the Image component may re-run its internal effects and re-request the
 *    SVG from the server — especially in development where the dev server
 *    does not set aggressive Cache-Control headers.
 *
 * 3. React.memo ensures the underlying <img> DOM node is never recreated as
 *    long as `coinType` stays the same. Since coinType is fixed for the
 *    lifetime of an account, the element is created exactly once and the
 *    browser serves subsequent renders from memory cache.
 *
 * Usage: the parent element must be `position: relative` with an explicit
 * size (e.g. `<div className="relative h-10 w-10">`). CoinIcon fills it
 * with `position: absolute; inset: 0`.
 */
export const CoinIcon = React.memo(function CoinIcon({ coinType, className }: CoinIconProps) {
  const src = COIN_CONFIGS[coinType]?.icon;
  if (!src) return null;

  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={src}
      alt={coinType}
      className={[
        "absolute inset-0 w-full h-full object-contain",
        coinType === "IOTA" ? "iota-icon" : "",
        className ?? "",
      ]
        .filter(Boolean)
        .join(" ")}
      onError={(e) => {
        e.currentTarget.style.display = "none";
      }}
    />
  );
});
