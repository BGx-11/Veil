import Link from "next/link";
import Image from "next/image";
import { ArrowLeft } from "lucide-react";
import type { ReactNode } from "react";
import styles from "./guide.module.css";

export default function Guide({ title, children }: { title: string; children: ReactNode }) {
  return (
    <main className={styles.guide}>
      <article>
        <Link href="/"><ArrowLeft size={17} /> <Image src="/mark.svg" alt="" width={26} height={26} /> Veil</Link>
        <h1>{title}</h1>
        {children}
      </article>
    </main>
  );
}
