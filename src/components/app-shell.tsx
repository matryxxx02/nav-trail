"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect } from "react";
import { toast } from "sonner";
import { Activity, Home, Map, Plus, User, WifiOff } from "lucide-react";
import { useOnline } from "@/hooks/use-online";
import { registerNativeReceiver } from "@/lib/native";
import { watchSafeTop } from "@/lib/safe-area";
import { startAutoSync } from "@/lib/sync";
import { cn } from "@/lib/utils";

const NAV = [
  { href: "/", label: "Accueil", icon: Home },
  { href: "/routes/", label: "Itinéraires", icon: Map },
  { href: "/record/", label: "Enregistrer", icon: Plus, primary: true },
  { href: "/activities/", label: "Activités", icon: Activity },
  { href: "/profile/", label: "Profil", icon: User },
];

const isActive = (path: string, href: string) =>
  href === "/" ? path === "/" : path.startsWith(href.replace(/\/$/, ""));

export function AppShell({ children }: { children: React.ReactNode }) {
  const path = usePathname();
  const fullscreen = path.startsWith("/record");
  const online = useOnline();
  useServiceWorker();
  useEffect(registerNativeReceiver, []);
  useEffect(startAutoSync, []);
  useEffect(watchSafeTop, []);
  // stockage « persistant » : iOS ne l'efface pas pour faire de la place (session, données)
  useEffect(() => void navigator.storage?.persist?.().catch(() => {}), []);

  if (fullscreen) return <>{children}</>;

  return (
    <div className="flex min-h-dvh">
      {/* Barre latérale (tablette / desktop) */}
      <aside className="sticky top-0 hidden h-dvh w-60 shrink-0 flex-col border-r bg-sidebar px-3 py-5 md:flex">
        <Link href="/" className="mb-8 flex items-center gap-2 px-3">
          <Logo />
          <span className="text-lg font-bold tracking-tight">Trail Nav</span>
        </Link>
        <nav className="flex flex-col gap-1">
          {NAV.map(({ href, label, icon: Icon, primary }) => (
            <Link
              key={href}
              href={href}
              className={cn(
                "flex items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium transition-colors",
                primary
                  ? "my-2 bg-primary text-primary-foreground hover:bg-primary/90"
                  : isActive(path, href)
                    ? "bg-sidebar-accent text-foreground"
                    : "text-muted-foreground hover:bg-sidebar-accent hover:text-foreground"
              )}
            >
              <Icon className="size-[18px]" />
              {label}
            </Link>
          ))}
        </nav>
        {!online && <OfflinePill className="mt-auto self-start" />}
      </aside>

      <div className="flex min-w-0 flex-1 flex-col">
        {/* En-tête mobile */}
        <header className="sticky top-0 z-30 flex items-center gap-2 border-b bg-background px-4 pt-[max(var(--safe-top),0.75rem)] pb-3 md:hidden">
          <Logo />
          <span className="font-bold tracking-tight">Trail Nav</span>
          {!online && <OfflinePill className="ml-auto" />}
        </header>
        <main className="flex-1 pb-[calc(env(safe-area-inset-bottom)+5rem)] md:pb-8">{children}</main>
      </div>

      {/* Barre d'onglets (mobile) */}
      <nav className="fixed inset-x-0 bottom-0 z-40 border-t bg-background/90 pb-[env(safe-area-inset-bottom)] backdrop-blur-lg md:hidden">
        <div className="mx-auto grid max-w-lg grid-cols-5">
          {NAV.map(({ href, label, icon: Icon, primary }) => (
            <Link
              key={href}
              href={href}
              className={cn(
                "flex flex-col items-center gap-0.5 py-2 text-[10px] font-medium transition-colors",
                isActive(path, href) && !primary ? "text-primary" : "text-muted-foreground"
              )}
            >
              {primary ? (
                <span className="-mt-5 grid size-12 place-items-center rounded-full bg-primary text-primary-foreground shadow-lg shadow-primary/30 ring-4 ring-background">
                  <Icon className="size-6" strokeWidth={2.5} />
                </span>
              ) : (
                <Icon className="size-[22px]" strokeWidth={isActive(path, href) ? 2.4 : 1.8} />
              )}
              <span className={primary ? "text-foreground" : ""}>{label}</span>
            </Link>
          ))}
        </div>
      </nav>
    </div>
  );
}

export function Logo({ className }: { className?: string }) {
  return (
    <span className={cn("grid size-8 place-items-center rounded-lg bg-primary text-primary-foreground", className)}>
      <svg viewBox="0 0 24 24" className="size-5" fill="currentColor" aria-hidden>
        <path d="M1.5 19 8.5 6l3.6 6.6L14.5 9l8 10z" />
      </svg>
    </span>
  );
}

function OfflinePill({ className }: { className?: string }) {
  return (
    <span className={cn("inline-flex items-center gap-1.5 rounded-full bg-amber-500/15 px-2.5 py-1 text-xs font-medium text-amber-700 dark:text-amber-400", className)}>
      <WifiOff className="size-3.5" /> Hors ligne
    </span>
  );
}

/** Enregistre le service worker (build de prod uniquement) et propose les mises à jour. */
function useServiceWorker() {
  useEffect(() => {
    if (process.env.NODE_ENV !== "production" || !("serviceWorker" in navigator)) return;
    navigator.serviceWorker.register("/sw.js").then((reg) => {
      // Demande un stockage persistant (évite la purge des cartes hors ligne)
      navigator.storage?.persist?.().catch(() => {});
      reg.addEventListener("updatefound", () => {
        const sw = reg.installing;
        sw?.addEventListener("statechange", () => {
          if (sw.state === "installed" && navigator.serviceWorker.controller) {
            toast("Nouvelle version disponible", {
              action: { label: "Mettre à jour", onClick: () => location.reload() },
              duration: Infinity,
            });
          }
        });
      });
    }).catch(() => {});
  }, []);
}
