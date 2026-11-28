import Link from "next/link";
import { currentAdmin } from "@/lib/server/admin-users";
import { canAccess } from "@/lib/admin-permissions";

const TABS = [
  { href: "/admin/usuarios", label: "Equipe do painel" },
  { href: "/admin/clientes", label: "Clientes" },
  { href: "/admin/leads", label: "Leads" },
];

/** Abas da seção Usuários (equipe do painel, clientes da loja e leads do aviso de estoque). Mostra só o que o perfil pode abrir. */
export async function UsersSectionTabs({ current }: { current: string }) {
  const admin = await currentAdmin();
  const tabs = TABS.filter((t) => admin && canAccess(admin.access, t.href));
  if (tabs.length < 2) return null;
  return (
    <nav aria-label="Seções de usuários" className="inline-flex rounded-xl border border-zinc-800 bg-zinc-900/60 p-1">
      {tabs.map((t) => (
        <Link key={t.href} href={t.href} aria-current={t.href === current ? "page" : undefined}
          className={`rounded-lg px-4 py-2 text-sm font-bold transition ${t.href === current ? "bg-dino-red text-white" : "text-zinc-400 hover:text-white"}`}>
          {t.label}
        </Link>
      ))}
    </nav>
  );
}
