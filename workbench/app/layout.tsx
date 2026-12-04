import type { Metadata } from "next";
import "./globals.css";
import "./operations-polish.css";

export const metadata: Metadata = {
  title: "24核心站＋2商业站 SEO运营与验证管理站 · Mel One & Ellis",
  description: "三城26站 SEO 运营与验证管理，保留24核心站基线及2个商业站独立分类。",
  robots: { index: false, follow: false },
  icons: {
    icon: "/favicon.svg",
    shortcut: "/favicon.svg",
  },
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="zh-CN">
      <body className="antialiased">{children}</body>
    </html>
  );
}
