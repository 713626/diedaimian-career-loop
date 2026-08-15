import type { Metadata } from "next";
import "./globals.css";
import { publicBaseUrl } from "./lib/public-config";

export const metadata: Metadata = {
  metadataBase: publicBaseUrl(),
  title: "迭代面｜学生求职与秋招实习工作台",
  description: "面向学生的岗位发现、简历版本、投递管理与面试迭代工作台。",
  openGraph: {
    title: "迭代面｜学生求职与秋招实习工作台",
    description: "秋招 · 校招 · 实习 · 简历版本 · 投递与面试迭代",
    images: [{ url: "/og-v2.png", width: 1536, height: 1024, alt: "迭代面求职工作台预览" }],
  },
  twitter: {
    card: "summary_large_image",
    title: "迭代面｜学生求职与秋招实习工作台",
    description: "秋招 · 校招 · 实习 · 简历版本 · 投递与面试迭代",
    images: ["/og-v2.png"],
  },
  icons: {
    icon: "/favicon.svg",
    shortcut: "/favicon.svg",
  },
  alternates: { canonical:"/" },
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="zh-CN">
      <body>{children}</body>
    </html>
  );
}
