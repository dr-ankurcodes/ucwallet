# UCWallet - Ultimate Crypto Wallet

A fully static, client-side-only crypto wallet manager. Secure, open-source, and self-hostable.

## Why UCWallet?

- **Zero Server Architecture** - Fully static site. No backend, no database, no API that touches your keys. Provably secure by design.
- **One Mnemonic, All Wallets** - BIP-39 seed phrase generates wallets for BTC, ETH, SOL, IOTA, and more via standard derivation paths.
- **Password-Protected Encryption** - Mnemonic and all wallet data are AES-256-GCM encrypted with PBKDF2 key derivation before touching localStorage.
- **Self-Hostable** - Clone the repo and run it locally for maximum trust, or use the hosted version.

## Live Demo

Visit [https://ucwallet.vercel.app](https://ucwallet.vercel.app) to try it out.

## Features

- Create new wallets with 12 or 24-word BIP-39 mnemonics
- Import existing wallets from seed phrase or backup file
- Multi-currency support: Bitcoin, Ethereum, Solana, IOTA
- Real-time balance fetching with auto-refresh
- Send transactions (mainnet/testnet)
- QR code generation for receiving
- Transaction history viewing
- Dark/Light theme support
- Auto-lock on inactivity
- Encrypted wallet backup export
- Fully responsive design

## Supported Cryptocurrencies

| Coin | Symbol | Derivation Path | Status |
|------|--------|-----------------|--------|
| Bitcoin | BTC | `m/84'/0'/0'/0/n` (BIP-84 Native SegWit) | Supported |
| Ethereum | ETH | `m/44'/60'/0'/0/n` | Supported |
| Solana | SOL | `m/44'/501'/n'/0'` | Supported |
| IOTA | IOTA | `m/44'/4218'/n'/0'/0'` (SLIP-0010 Ed25519) | Supported |

## Security Model

UCWallet's security is built on these principles:

1. **No Server-Side Code** - The entire application is a static site. No server, no database, no API endpoints that handle sensitive data.
2. **Client-Side Cryptography** - All cryptographic operations (key generation, signing, encryption) happen in your browser.
3. **Encrypted Storage** - Your mnemonic and private keys are encrypted with AES-256-GCM before being stored in localStorage.
4. **PBKDF2 Key Derivation** - Your password is stretched using PBKDF2 with 600,000 iterations to derive the encryption key.
5. **No Tracking** - No analytics, no telemetry, no third-party scripts that could compromise your privacy.

## Getting Started

### Prerequisites

- Node.js 18+
- npm, yarn, or pnpm

### Installation

```bash
# Clone the repository
git clone https://github.com/dr-ankurcodes/ucwallet.git
cd ucwallet

# Install dependencies
npm install

# Run development server
npm run dev
```

Open [http://localhost:3000](http://localhost:3000) with your browser.

### Build for Production

```bash
# Run linting
npm run lint

# Run type checking
npm run typecheck

# Run tests
npm run test:run

# Build for production
npm run build
```

The static output will be in the `out` directory.

## Deployment

### Deploy on Vercel

1. Push your code to GitHub
2. Import the project on [Vercel](https://vercel.com)
3. Vercel will detect Next.js and configure the build automatically
4. Deploy

### Deploy on Netlify

1. Push your code to GitHub
2. Import the project on [Netlify](https://netlify.com)
3. Set build command: `npm run build`
4. Set publish directory: `out`
5. Deploy

### Deploy on GitHub Pages

1. Build the project: `npm run build`
2. Push the `out` directory to your `gh-pages` branch
3. Enable GitHub Pages in repository settings

## Tech Stack

- **Framework**: Next.js 16+ (App Router, static export)
- **Language**: TypeScript (strict mode)
- **Styling**: Tailwind CSS v4
- **Crypto**: @scure/bip39, @scure/bip32, @noble/ed25519, @noble/hashes, ethers.js, @solana/web3.js, bitcoinjs-lib
- **Encryption**: Web Crypto API (AES-256-GCM, PBKDF2 with 600,000 iterations)
- **State**: Zustand
- **Testing**: Vitest

## Roadmap

- [ ] More cryptocurrencies (LTC, DOGE, XRP, etc.)
- [ ] Hardware wallet support (Ledger, Trezor)
- [ ] Transaction memos/labels
- [ ] Address book/contacts
- [x] Multi-wallet profile switching
- [ ] Biometric unlock
- [ ] Multi-signature support
- [ ] NFT support (ERC-721, ERC-1155)

## Contributing

Contributions are welcome! Please read our contributing guidelines before submitting PRs.

1. Fork the repository
2. Create your feature branch (`git checkout -b feature/amazing-feature`)
3. Commit your changes (`git commit -m 'feat: add amazing feature'`)
4. Push to the branch (`git push origin feature/amazing-feature`)
5. Open a Pull Request

## License

MIT License - see [LICENSE](LICENSE) for details.

## Disclaimer

- This is open-source software provided as-is, without warranty of any kind. **Use at your own risk.**
- UCWallet is a fully client-side application. Your wallet details, private keys, and mnemonic **never leave your browser** and are never sent to any server, apart from official respective cryptocurrency network endpoints used solely for balance fetching and transaction broadcasting.
- Downloaded export/backup files may occasionally become corrupted due to network interruptions, storage issues, or other unforeseen circumstances. **Always store your mnemonic phrase safely and separately** (e.g., written on paper, stored offline) as a primary backup. Do not rely solely on exported files.
- We are **not responsible** if a user loses access to their wallet, funds, or mnemonic. It is the user's sole responsibility to safeguard their credentials.
- Always verify recipient addresses before sending any transaction. Cryptocurrency transactions are irreversible.
- This software has not been formally audited. If you are managing significant funds, consider using a hardware wallet in addition to or instead of a software wallet.

## Author

Built by [@dr-ankurcodes](https://github.com/dr-ankurcodes)

---

Made with [heyleo v2](https://github.com/dr-ankurcodes/heyleo)
