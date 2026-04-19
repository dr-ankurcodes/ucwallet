import type { Metadata } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import "./globals.css";
import { ThemeProvider } from "@/components/layout/theme-provider";
import { ToastProvider } from "@/components/ui/toast";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

export const metadata: Metadata = {
  title: "UCWallet - Ultimate Crypto Wallet",
  description: "A fully static, client-side-only crypto wallet manager. Secure, open-source, and self-hostable.",
  keywords: ["crypto", "wallet", "bitcoin", "ethereum", "solana", "iota", "self-custody"],
  authors: [{ name: "dr-ankurcodes", url: "https://github.com/dr-ankurcodes" }],
  icons: {
    icon: "/favicon.svg",
    shortcut: "/favicon.svg",
    apple: "/favicon.svg",
  },
  openGraph: {
    title: "UCWallet - Ultimate Crypto Wallet",
    description: "A fully static, client-side-only crypto wallet manager. Secure, open-source, and self-hostable.",
    url: "https://ucwallet.vercel.app",
    siteName: "UCWallet",
    type: "website",
  },
  twitter: {
    card: "summary_large_image",
    title: "UCWallet - Ultimate Crypto Wallet",
    description: "A fully static, client-side-only crypto wallet manager. Secure, open-source, and self-hostable.",
  },
  robots: {
    index: true,
    follow: true,
  },
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" suppressHydrationWarning>
      <body className={`${geistSans.variable} ${geistMono.variable} antialiased`}>
        <ThemeProvider>
          <ToastProvider>
            <div className="min-h-screen flex flex-col bg-background text-foreground">
              {children}
            </div>
          </ToastProvider>
        </ThemeProvider>
      </body>
    </html>
  );
}
