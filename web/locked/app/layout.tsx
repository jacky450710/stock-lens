import type { Metadata, Viewport } from "next";
import "./globals.css";
import "./night.css";
import "./membership.css";
import "./trial-embed.css";
import "./product-typography.css";
import "../preview/midnight-tokens.css";
import "../preview/premium.css";
import "../preview/premium-production.css";
import "../preview/resonance.css";
import "../preview/premium-theme.css";
import "./mobile-readability.css";
import {PremiumThemeProvider} from '../preview/premium-theme';
import {premiumChrome,premiumThemeBootstrap} from '../preview/premium-theme-policy';

export const viewport: Viewport = {width: 'device-width', initialScale: 1, viewportFit: 'cover', themeColor: premiumChrome.dark};

export const metadata: Metadata = {
  title: "Stock Lens Premium — Midnight Mint",
  description: "台股技術、估值、營收與法人籌碼分析工具。",
  appleWebApp: {capable: true, title: "股析", statusBarStyle: "default"},
  applicationName: "Stock Lens Premium",
  other: {
    "codex-preview": "development",
  },
  icons: {
    icon: "/favicon.svg",
    shortcut: "/favicon.svg",
    apple: "/icons/apple-touch-icon.png",
  },
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="zh-Hant" data-premium-preview="" data-theme="dark" suppressHydrationWarning>
      <head><link rel="manifest" href="/manifest.webmanifest" crossOrigin="use-credentials" /><script dangerouslySetInnerHTML={{__html:premiumThemeBootstrap}}/></head>
      <body className="antialiased"><PremiumThemeProvider>{children}</PremiumThemeProvider></body>
    </html>
  );
}
