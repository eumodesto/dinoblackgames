import Link from "next/link";
import type { LucideIcon } from "lucide-react";

export type ViewTab = { key: string; label: string; icon?: LucideIcon; count?: number };

/**
 * Abas de visão de uma lista do admin (design system: .gd-tabs). Cada aba é um link que troca só o
 * parâmetro `aba` da URL: busca e filtros continuam valendo e a paginação volta ao início.
 */
export function ViewTabs({ tabs, current, basePath, params, label }: {
  tabs: ViewTab[];
  current: string;
  basePath: string;
  /** Parâmetros atuais da URL (filtros), mantidos ao trocar de aba. */
  params: Record<string, string | string[] | undefined>;
  label: string;
}) {
  const href = (key: string) => {
    const next = new URLSearchParams();
    for (const [k, v] of Object.entries(params)) {
      if (k === "aba" || k === "page" || typeof v !== "string" || !v) continue;
      next.set(k, v);
    }
    if (key) next.set("aba", key);
    const text = next.toString();
    return text ? `${basePath}?${text}` : basePath;
  };

  return (
    <nav className="gd-tabs" aria-label={label}>
      {tabs.map(({ key, label: text, icon: Icon, count }) => (
        <Link key={key || "todos"} href={href(key)} aria-current={key === current ? "page" : undefined} scroll={false}>
          {Icon && <Icon aria-hidden="true" />}
          {text}
          {count !== undefined && <span className="gd-tab-count">{count.toLocaleString("pt-BR")}</span>}
        </Link>
      ))}
    </nav>
  );
}
