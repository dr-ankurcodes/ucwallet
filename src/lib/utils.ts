import { clsx, type ClassValue } from 'clsx';
import { twMerge } from 'tailwind-merge';

/**
 * Merge Tailwind CSS classes
 */
export function cn(...inputs: ClassValue[]): string {
  return twMerge(clsx(inputs));
}

/**
 * Generate a unique ID using cryptographically secure randomness
 */
export function generateId(): string {
  return `${Date.now()}-${crypto.randomUUID()}`;
}

/**
 * Truncate address for display
 */
export function truncateAddress(address: string, start: number = 6, end: number = 4): string {
  if (address.length <= start + end) return address;
  return `${address.slice(0, start)}...${address.slice(-end)}`;
}

/**
 * Format crypto balance.
 *
 * @param balance   Raw balance string or number.
 * @param decimals  Full precision for the coin (e.g. 18 for ETH). Used as the
 *                  upper bound for fractional digits when maxDisplay is not set.
 * @param maxDisplay Optional cap on displayed decimal places. Pass a small value
 *                  (e.g. 6) for compact UI contexts like account cards where the
 *                  full precision would overflow the layout. The underlying value
 *                  is never altered — only the visual representation is trimmed.
 */
export function formatBalance(balance: string | number, decimals: number = 8, maxDisplay?: number): string {
  const num = typeof balance === 'string' ? parseFloat(balance) : balance;

  if (isNaN(num)) return '0';

  // For very small numbers, show more decimals
  if (num > 0 && num < 0.0001) {
    return num.toExponential(4);
  }

  const maxFrac = maxDisplay !== undefined ? Math.min(maxDisplay, decimals) : decimals;

  return num.toLocaleString(undefined, {
    minimumFractionDigits: 0,
    maximumFractionDigits: maxFrac,
  });
}

/**
 * Compare two decimal amounts safely without floating-point precision issues
 * Returns: -1 if a < b, 0 if a === b, 1 if a > b
 */
export function compareAmounts(a: string, b: string): number {
  // Normalize by removing leading zeros and handling empty strings
  const normalize = (s: string) => s.replace(/^0+/, '') || '0';

  const [aWhole = '0', aFrac = '0'] = normalize(a).split('.');
  const [bWhole = '0', bFrac = '0'] = normalize(b).split('.');

  // Compare whole parts first
  if (aWhole.length !== bWhole.length) {
    return aWhole.length > bWhole.length ? 1 : -1;
  }
  if (aWhole !== bWhole) {
    return aWhole > bWhole ? 1 : -1;
  }

  // Compare fractional parts (pad to same length)
  const maxFracLen = Math.max(aFrac.length, bFrac.length);
  const aFracPadded = aFrac.padEnd(maxFracLen, '0');
  const bFracPadded = bFrac.padEnd(maxFracLen, '0');

  if (aFracPadded !== bFracPadded) {
    return aFracPadded > bFracPadded ? 1 : -1;
  }

  return 0;
}

/**
 * Check if amount a is greater than amount b (safe comparison)
 */
export function isAmountGreater(a: string, b: string): boolean {
  return compareAmounts(a, b) > 0;
}

/**
 * Check if amount a is greater than or equal to amount b (safe comparison)
 */
export function isAmountGreaterOrEqual(a: string, b: string): boolean {
  return compareAmounts(a, b) >= 0;
}

/**
 * Format fiat value
 */
export function formatFiat(value: number, currency: string = 'USD'): string {
  return new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency,
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(value);
}

/**
 * Copy text to clipboard
 */
export async function copyToClipboard(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    // Fallback for older browsers
    const textarea = document.createElement('textarea');
    textarea.value = text;
    textarea.style.position = 'fixed';
    textarea.style.left = '-9999px';
    document.body.appendChild(textarea);
    textarea.select();
    try {
      document.execCommand('copy');
      return true;
    } catch {
      return false;
    } finally {
      document.body.removeChild(textarea);
    }
  }
}

/**
 * Sleep utility
 */
export function sleep(ms: number): Promise<void> {
  return new Promise(resolve => setTimeout(resolve, ms));
}

/**
 * Debounce function
 */
export function debounce<T extends (...args: unknown[]) => unknown>(
  func: T,
  wait: number
): (...args: Parameters<T>) => void {
  let timeout: NodeJS.Timeout;

  return function executedFunction(...args: Parameters<T>) {
    const later = () => {
      clearTimeout(timeout);
      func(...args);
    };

    clearTimeout(timeout);
    timeout = setTimeout(later, wait);
  };
}

/**
 * Validate password strength (requires uppercase, lowercase, number, and special character)
 */
export function isPasswordStrong(password: string): boolean {
  return (
    password.length >= 8 &&
    /[A-Z]/.test(password) &&
    /[a-z]/.test(password) &&
    /\d/.test(password) &&
    /[!@#$%^&*()_+\-=\[\]{};':"\\|,.<>\/?]/.test(password)
  );
}

/**
 * Get password requirements list
 */
export function getPasswordRequirements(password: string): { met: boolean; text: string }[] {
  return [
    { met: password.length >= 8, text: "At least 8 characters" },
    { met: /[A-Z]/.test(password), text: "One uppercase letter" },
    { met: /[a-z]/.test(password), text: "One lowercase letter" },
    { met: /\d/.test(password), text: "One number" },
    { met: /[!@#$%^&*()_+\-=\[\]{};':"\\|,.<>\/?]/.test(password), text: "One special character (!@#$%^&*)" },
  ];
}

/**
 * Format timestamp to readable date
 */
export function formatDate(timestamp: number): string {
  return new Date(timestamp).toLocaleDateString(undefined, {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
  });
}

/**
 * Format timestamp to readable date and time
 */
export function formatDateTime(timestamp: number): string {
  return new Date(timestamp).toLocaleString(undefined, {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

/**
 * Time ago from timestamp
 */
export function timeAgo(timestamp: number): string {
  const seconds = Math.floor((Date.now() - timestamp) / 1000);

  const intervals = {
    year: 31536000,
    month: 2592000,
    week: 604800,
    day: 86400,
    hour: 3600,
    minute: 60,
  };

  for (const [unit, secondsInUnit] of Object.entries(intervals)) {
    const interval = Math.floor(seconds / secondsInUnit);
    if (interval >= 1) {
      return `${interval} ${unit}${interval > 1 ? 's' : ''} ago`;
    }
  }

  return 'just now';
}

/**
 * Derive transaction direction relative to an account address.
 * Returns 'sent' if the account is the sender, 'received' if the recipient,
 * or 'self' if both from and to match (e.g. consolidation tx).
 */
export function deriveTransactionDirection(
  tx: { from: string; to: string },
  accountAddress: string
): 'sent' | 'received' | 'self' {
  const addr = accountAddress.toLowerCase();
  const from = (tx.from || '').toLowerCase();
  const to = (tx.to || '').toLowerCase();
  const isSender = from === addr;
  const isRecipient = to === addr;
  if (isSender && isRecipient) return 'self';
  if (isSender) return 'sent';
  return 'received';
}

/**
 * Extract a concise, user-friendly error message from potentially complex error objects.
 * Handles JSON error strings, RPC error responses, and long stack traces.
 */
export function getConciseError(error: unknown, maxLength: number = 120): string {
  if (error === null || error === undefined) {
    return 'Unknown error';
  }

  let message: string;

  if (error instanceof Error) {
    message = error.message;
  } else if (typeof error === 'string') {
    message = error;
  } else {
    try {
      message = JSON.stringify(error);
    } catch {
      message = String(error);
    }
  }

  // Try to parse as JSON to extract meaningful message
  try {
    const parsed = JSON.parse(message);
    if (typeof parsed === 'object' && parsed !== null) {
      // Common error response patterns
      if (parsed.message && typeof parsed.message === 'string') {
        message = parsed.message;
      } else if (parsed.error && typeof parsed.error === 'string') {
        message = parsed.error;
      } else if (parsed.error && typeof parsed.error === 'object' && parsed.error.message) {
        message = parsed.error.message;
      } else if (parsed.reason && typeof parsed.reason === 'string') {
        message = parsed.reason;
      } else if (parsed.code && typeof parsed.code === 'string') {
        message = parsed.code;
      } else {
        // Last resort: stringify again but truncated
        message = JSON.stringify(parsed).slice(0, maxLength);
      }
    }
  } catch {
    // Not JSON, use as-is
  }

  // Strip common noise patterns
  message = message
    .replace(/^Error:\s*/i, '')
    .replace(/^call revert exception;\s*/i, '')
    // Only strip trailing parentheticals that look like technical noise (contain '=' or ',' or
    // are longer than 60 chars). Short, readable ones like "(including gas)" are intentional.
    .replace(/ \(([^)]{60,}|[^)]*[=,][^)]*)\)$/, '')
    .trimEnd();

  // If still too long, truncate with ellipsis
  if (message.length > maxLength) {
    message = message.slice(0, maxLength - 3) + '...';
  }

  // Capitalize first letter
  if (message.length > 0) {
    message = message.charAt(0).toUpperCase() + message.slice(1);
  }

  return message || 'Unknown error';
}
