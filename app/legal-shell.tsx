import type { ReactNode } from "react";
import Link from "next/link";
import { publicConfig } from "./lib/public-config";

export function LegalShell({ eyebrow, title, children }: { eyebrow:string; title:string; children:ReactNode }) {
  return <main className="legal-page"><header><Link href="/">← 返回迭代面</Link><span>{eyebrow}</span><h1>{title}</h1><p>生效日期：2026 年 8 月 14 日 · 运营主体：{publicConfig.operatorName || "正式上线前配置"}</p></header><article>{children}</article><footer><Link href="/privacy">隐私政策</Link><Link href="/terms">用户协议</Link><Link href="/sources">岗位来源说明</Link><span>联系：{publicConfig.privacyContact || "正式上线前配置"}</span></footer></main>;
}
