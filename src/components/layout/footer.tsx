import Link from "next/link";
import { Github, Wallet } from "lucide-react";

export function Footer() {
  return (
    <footer style={{ backgroundColor: 'var(--bg-primary)' }}>
      <div className="mx-4 sm:mx-6 lg:mx-8 py-6">
        <div className="max-w-6xl mx-auto flex flex-col sm:flex-row items-center justify-between gap-4">
          <div className="flex items-center gap-2 text-sm" style={{ color: 'var(--text-muted)' }}>
            <Wallet className="h-5 w-5" />
            <span>UCWallet - Ultimate Crypto Wallet</span>
          </div>
          <div className="flex items-center gap-6">
            <Link
              href="https://github.com/dr-ankurcodes"
              target="_blank"
              rel="noopener noreferrer"
              className="text-sm flex items-center gap-1 transition-colors"
              style={{ color: 'var(--text-muted)' }}
              onMouseEnter={(e) => e.currentTarget.style.color = 'var(--text-primary)'}
              onMouseLeave={(e) => e.currentTarget.style.color = 'var(--text-muted)'}
            >
              <Github className="h-4 w-4" />
              Made by @dr-ankurcodes
            </Link>
            <div className="text-sm" style={{ color: 'var(--text-muted)' }}>
              MIT License
            </div>
          </div>
        </div>
      </div>
    </footer>
  );
}
