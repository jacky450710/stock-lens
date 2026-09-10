import type { Metadata, Viewport } from "next";
import "./globals.css";
import "./night.css";
import "./membership.css";
import "./trial-embed.css";

export const viewport: Viewport = {width: 'device-width', initialScale: 1, viewportFit: 'cover', themeColor: '#f4f7fc'};

export const metadata: Metadata = {
  title: "股析 Stock Lens｜無鎖版",
  description: "免登入、無次數限制的台股技術與籌碼分析工具。",
  appleWebApp: {capable: true, title: "股析", statusBarStyle: "default"},
  applicationName: "股析 Stock Lens",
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
    <html lang="zh-Hant" suppressHydrationWarning>
      <head><script dangerouslySetInnerHTML={{__html:"(()=>{let h=(new Date().getUTCHours()+8)%24;document.documentElement.dataset.theme=h>=6&&h<18?\'light\':\'dark\'})()"}}/><link rel="manifest" href="/manifest.webmanifest" crossOrigin="use-credentials" /></head>
      <body className="antialiased">{children}</body>
    </html>
  );
}
