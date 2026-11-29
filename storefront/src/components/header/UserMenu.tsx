"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { usePathname, useRouter } from "next/navigation";
import { UserIcon, type UserIconHandle } from "@/components/icons/user-icon";
import {
  PackageCheckIcon,
  type PackageCheckIconHandle,
} from "@/components/icons/package-check-icon";

type SessionUser = { email?: string; name?: string } | null;

/** Avisa o cabeçalho que a sessão mudou (login, cadastro confirmado, sair) sem recarregar a página. */
export const AUTH_EVENT = "dino:auth";

export function UserMenu() {
  const [open, setOpen] = useState(false);
  const [user, setUser] = useState<SessionUser>(null);
  const pathname = usePathname();
  const router = useRouter();

  // Pergunta ao servidor se há sessão (ele renova o token vencido) ao abrir, ao trocar de página e ao entrar/sair.
  const load = useCallback(() => {
    fetch("/api/account/me", { cache: "no-store" }).then((r) => r.json()).then((d) => setUser(d.user ?? null)).catch(() => undefined);
  }, []);
  useEffect(() => { load(); }, [load, pathname]);
  useEffect(() => {
    window.addEventListener(AUTH_EVENT, load);
    return () => window.removeEventListener(AUTH_EVENT, load);
  }, [load]);

  async function logout() {
    await fetch("/api/account/logout", { method: "POST" }).catch(() => undefined);
    setUser(null);
    setOpen(false);
    window.dispatchEvent(new Event(AUTH_EVENT));
    if (pathname.startsWith("/conta") || pathname === "/checkout") router.replace("/");
    router.refresh();
  }

  const firstName = (user?.name || user?.email || "").split(/[\s@]/)[0];
  const userIconRef = useRef<UserIconHandle>(null);
  const ordersIconRef = useRef<PackageCheckIconHandle>(null);
  const rootRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    function onClick(event: MouseEvent) {
      if (!rootRef.current?.contains(event.target as Node)) setOpen(false);
    }
    document.addEventListener("mousedown", onClick);
    return () => document.removeEventListener("mousedown", onClick);
  }, []);

  return (
    <div ref={rootRef} className="relative">
      <button
        type="button"
        aria-label={user ? `Conta de ${firstName || "cliente"}` : "Entrar ou criar conta"}
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
        onMouseEnter={() => userIconRef.current?.startAnimation()}
        onMouseLeave={() => userIconRef.current?.stopAnimation()}
        className="inline-flex h-10 items-center gap-2 rounded-full border border-gray-200 bg-white px-3 text-sm font-semibold text-gray-800 transition hover:border-dino-red/40 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-100"
      >
        <UserIcon ref={userIconRef} size={16} />
        <span className="hidden max-w-[9rem] truncate sm:inline">{user ? firstName || "Minha conta" : "Entrar"}</span>
        <svg
          viewBox="0 0 24 24"
          className={`h-3.5 w-3.5 transition ${open ? "rotate-180" : ""}`}
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
        >
          <path d="m6 9 6 6 6-6" />
        </svg>
      </button>

      {open && (
        <div className="absolute right-0 top-[calc(100%+10px)] z-50 w-72 overflow-hidden rounded-2xl border border-gray-100 bg-white shadow-2xl dark:border-zinc-800 dark:bg-zinc-950">
          {user ? (
            <>
              <div className="p-4">
                <div className="truncate font-bold text-gray-900 dark:text-white">Olá, {firstName || "cliente"}</div>
                <div className="truncate text-xs text-gray-500 dark:text-zinc-400">{user.email}</div>
              </div>
              <nav className="border-t border-gray-100 py-1 dark:border-zinc-800">
                {[
                  { href: "/conta", label: "Minha conta" },
                  { href: "/conta/pedidos", label: "Meus pedidos", icon: true },
                  { href: "/conta/dados", label: "Meus dados" },
                ].map((item) => (
                  <a
                    key={item.href}
                    href={item.href}
                    onMouseEnter={item.icon ? () => ordersIconRef.current?.startAnimation() : undefined}
                    onMouseLeave={item.icon ? () => ordersIconRef.current?.stopAnimation() : undefined}
                    className="flex items-center gap-3 px-4 py-2.5 text-sm text-gray-700 transition hover:bg-gray-50 dark:text-zinc-200 dark:hover:bg-zinc-900"
                  >
                    {item.icon ? <PackageCheckIcon ref={ordersIconRef} size={16} aria-hidden /> : <span className="w-4" aria-hidden />}
                    {item.label}
                  </a>
                ))}
              </nav>
              <div className="border-t border-gray-100 p-3 dark:border-zinc-800">
                <button type="button" onClick={logout} className="h-10 w-full rounded-xl border border-gray-200 text-sm font-bold text-gray-800 transition hover:border-dino-red/40 hover:text-dino-red dark:border-zinc-700 dark:text-zinc-100">
                  Sair
                </button>
              </div>
            </>
          ) : (
            <>
              <div className="p-4">
                <div className="font-bold text-gray-900 dark:text-white">Olá, visitante</div>
                <div className="mb-4 text-xs text-gray-500 dark:text-zinc-400">Entre para acompanhar seus pedidos.</div>
                <a href="/minhaconta" className="mb-2 flex h-10 items-center justify-center rounded-xl bg-dino-red text-sm font-bold text-white transition hover:bg-dino-red-hover">Entrar</a>
                <a href="/minhaconta?aba=criar" className="flex h-10 items-center justify-center rounded-xl border border-gray-200 text-sm font-bold text-gray-800 transition hover:border-dino-red/40 dark:border-zinc-700 dark:text-zinc-100">Criar conta</a>
              </div>
              <div className="border-t border-gray-100 dark:border-zinc-800">
                <a
                  href="/minhaconta?next=%2Fconta%2Fpedidos"
                  onMouseEnter={() => ordersIconRef.current?.startAnimation()}
                  onMouseLeave={() => ordersIconRef.current?.stopAnimation()}
                  className="flex items-center gap-3 px-4 py-3 text-sm text-gray-700 transition hover:bg-gray-50 dark:text-zinc-200 dark:hover:bg-zinc-900"
                >
                  <PackageCheckIcon ref={ordersIconRef} size={16} aria-hidden />
                  Meus pedidos
                </a>
              </div>
            </>
          )}
        </div>
      )}
    </div>
  );
}
