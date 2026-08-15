"use client";

import { useEffect } from "react";
import Link from "next/link";

export default function ErrorPage({ error, reset }: { error:Error & { digest?:string }; reset:() => void }) {
  useEffect(() => { console.error(error); }, [error]);
  return <main className="system-state"><article><span>RECOVERABLE ERROR</span><h1>这一页暂时没能打开。</h1><p>你的本机数据仍保存在当前浏览器。可以重试；如果问题持续，请导出备份后通过隐私政策中的联系渠道反馈。</p><div><button onClick={reset}>重新尝试</button><Link href="/">返回工作台</Link></div></article></main>;
}
