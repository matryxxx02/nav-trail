"use client";

import { useState } from "react";
import { ActivityCard } from "@/components/cards";
import { PageHeader } from "@/components/page";
import { Skeleton } from "@/components/ui/skeleton";
import { useActivities } from "@/hooks/use-data";
import { ACTIVITY_LABEL } from "@/lib/format";
import { useSettings } from "@/lib/settings";
import type { ActivityType } from "@/lib/types";
import { cn } from "@/lib/utils";

export default function ActivitiesPage() {
  const { data, loading } = useActivities();
  const [settings] = useSettings();
  const [filter, setFilter] = useState<ActivityType | "all">("all");
  const list = (data ?? []).filter((a) => filter === "all" || a.type === filter);

  // Regroupement par mois
  const groups = new Map<string, typeof list>();
  for (const a of list) {
    const k = new Date(a.startedAt).toLocaleDateString("fr-FR", { month: "long", year: "numeric" });
    groups.set(k, [...(groups.get(k) ?? []), a]);
  }

  return (
    <div className="mx-auto w-full max-w-3xl px-4 py-5 md:py-8">
      <PageHeader title="Activités" description={data ? `${data.length} activité${data.length > 1 ? "s" : ""} enregistrée${data.length > 1 ? "s" : ""}` : undefined} />
      <div className="mb-5 flex gap-2 overflow-x-auto pb-1">
        {(["all", "run", "hike", "ride"] as const).map((t) => (
          <button
            key={t}
            onClick={() => setFilter(t)}
            className={cn(
              "shrink-0 rounded-full border px-3.5 py-1.5 text-sm font-medium transition-colors",
              filter === t ? "border-foreground bg-foreground text-background" : "hover:bg-muted"
            )}
          >
            {t === "all" ? "Toutes" : ACTIVITY_LABEL[t]}
          </button>
        ))}
      </div>
      {loading ? (
        <Skeleton className="h-72 rounded-2xl" />
      ) : list.length ? (
        [...groups].map(([month, acts]) => (
          <section key={month} className="mb-6">
            <h2 className="mb-3 text-sm font-semibold text-muted-foreground first-letter:uppercase">{month}</h2>
            <div className="grid gap-4 md:grid-cols-2">
              {acts.map((a) => <ActivityCard key={a.id} activity={a} athlete={settings.athleteName} />)}
            </div>
          </section>
        ))
      ) : (
        <p className="rounded-3xl border border-dashed px-6 py-12 text-center text-sm text-muted-foreground">Aucune activité.</p>
      )}
    </div>
  );
}
