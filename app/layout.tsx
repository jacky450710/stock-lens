import './globals.css';

export const metadata = {
  title: '股析 STOCK LENS By Jacky',
  description: '台股個股、技術、籌碼與資金流研究工作台'
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="zh-Hant">
      <body>{children}</body>
    </html>
  );
}
