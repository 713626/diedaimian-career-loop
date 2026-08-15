import Link from "next/link";

export default function NotFound() {
  return <main className="system-state"><article><span>404 · NOT FOUND</span><h1>这里没有你要找的页面。</h1><p>链接可能已经变更，或这个功能尚未开放。</p><div><Link href="/">返回工作台</Link><Link href="/sources">查看岗位来源</Link></div></article></main>;
}
