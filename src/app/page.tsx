"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { ArrowRight, CirclePlay, Flame, Map as MapIcon, Navigation } from "lucide-react";
import { ActivityCard, RouteCard, Stat } from "@/components/cards";
import { buttonVariants } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { useActivities, useRoutes } from "@/hooks/use-data";
import { getPendingSession } from "@/hooks/use-session";
import { fmtDuration, fmtKm } from "@/lib/format";
import { useSettings } from "@/lib/settings";
import { greeting, thisWeek, todayIndex, weekDays } from "@/lib/stats";
import { cn } from "@/lib/utils";

const DAYS = ["L", "M", "M", "J", "V", "S", "D"];

export default function Home() {
  const { data: activities, loading } = useActivities();
  const { data: routes } = useRoutes();
  const [settings] = useSettings();
  const [pending, setPending] = useState<{ routeId?: string } | null>(null);

  useEffect(() => {
    getPendingSession().then((p) => setPending(p ?? null));
  }, []);

  const week = thisWeek(activities ?? []);
  const days = weekDays(activities ?? []);
  const maxDay = Math.max(...days, 1);
  const today = todayIndex();
  const hello = greeting();

  return (
    <div className="mx-auto w-full max-w-3xl px-4 py-5 md:py-8">
      <h1 className="mb-5 text-2xl font-bold tracking-tight md:text-3xl">
        {hello}{settings.athleteName ? `, ${settings.athleteName}` : ""} 👋
      </h1>

      {pending && (
        <Link
          href={`/record/?${pending.routeId ? `route=${pending.routeId}&` : ""}resume=1`}
          className="mb-4 flex items-center gap-3 rounded-2xl bg-primary p-4 text-primary-foreground shadow-lg shadow-primary/25"
        >
          <CirclePlay className="size-8 shrink-0" />
          <div className="flex-1">
            <div className="font-semibold">Activité en cours</div>
            <div className="text-sm opacity-90">Elle a été interrompue — touche pour la reprendre.</div>
          </div>
          <ArrowRight className="size-5" />
        </Link>
      )}

      {/* Résumé de la semaine */}
      <section className="mb-6 rounded-3xl border bg-card p-5">
        <div className="mb-4 flex items-center justify-between">
          <h2 className="font-semibold">Cette semaine</h2>
          <span className="flex items-center gap-1 text-sm text-muted-foreground">
            <Flame className="size-4 text-primary" /> {week.count} activité{week.count > 1 ? "s" : ""}
          </span>
        </div>
        <div className="grid grid-cols-3 gap-3">
          <Stat label="Distance" value={fmtKm(week.distance, 1)} unit="km" size="lg" />
          <Stat label="Temps" value={fmtDuration(week.time, false)} size="lg" />
          <Stat label="Dénivelé" value={Math.round(week.gain)} unit="m" size="lg" />
        </div>
        <div className="mt-5 grid grid-cols-7 items-end gap-2">
          {days.map((d, i) => (
            <div key={i} className="flex flex-col items-center gap-1.5">
              <div className="flex h-14 w-full items-end justify-center">
                <div
                  className={cn("w-full max-w-7 rounded-md transition-all", d ? "bg-primary" : "bg-muted")}
                  style={{ height: d ? `${Math.max(14, (d / maxDay) * 100)}%` : "6px" }}
                />
              </div>
              <span className={cn("text-[11px] font-medium", i === today ? "text-foreground" : "text-muted-foreground")}>{DAYS[i]}</span>
            </div>
          ))}
        </div>
      </section>

      {/* Actions rapides */}
      <section className="mb-8 grid grid-cols-2 gap-3">
        <Link href="/record/" className="flex flex-col gap-3 rounded-2xl bg-foreground p-4 text-background transition active:scale-[.98]">
          <Navigation className="size-6" />
          <div>
            <div className="font-semibold">Enregistrer</div>
            <div className="text-xs opacity-70">Sortie libre</div>
          </div>
        </Link>
        <Link href="/routes/" className="flex flex-col gap-3 rounded-2xl border bg-card p-4 transition active:scale-[.98]">
          <MapIcon className="size-6 text-primary" />
          <div>
            <div className="font-semibold">Suivre un GPX</div>
            <div className="text-xs text-muted-foreground">{routes?.length ? `${routes.length} itinéraire${routes.length > 1 ? "s" : ""}` : "Importer une trace"}</div>
          </div>
        </Link>
      </section>

      {routes && routes.length > 0 && (
        <section className="mb-8">
          <SectionTitle title="Itinéraires récents" href="/routes/" />
          <div className="grid gap-3">{routes.slice(0, 2).map((r) => <RouteCard key={r.id} route={r} />)}</div>
        </section>
      )}

      <section>
        <SectionTitle title="Activités récentes" href="/activities/" />
        {loading ? (
          <Skeleton className="h-72 rounded-2xl" />
        ) : activities?.length ? (
          <div className="grid gap-4">
            {activities.slice(0, 5).map((a) => <ActivityCard key={a.id} activity={a} athlete={settings.athleteName} />)}
          </div>
        ) : (
          <div className="rounded-3xl border border-dashed px-6 py-10 text-center">
            <p className="font-semibold">Aucune activité pour l&apos;instant</p>
            <p className="mt-1 text-sm text-muted-foreground">Lance ta première sortie, elle apparaîtra ici.</p>
            <Link href="/record/" className={cn(buttonVariants({ size: "lg" }), "mt-5")}>
              <Navigation /> Démarrer
            </Link>
          </div>
        )}
      </section>
    </div>
  );
}

function SectionTitle({ title, href }: { title: string; href: string }) {
  return (
    <div className="mb-3 flex items-center justify-between">
      <h2 className="font-semibold">{title}</h2>
      <Link href={href} className="text-sm font-medium text-primary">Tout voir</Link>
    </div>
  );
}
