"use client";

import { useEffect, useRef, useState } from "react";
import { useTheme } from "next-themes";
import { toast } from "sonner";
import { DatabaseBackup, HardDrive, Trash2, Upload } from "lucide-react";
import { Stat } from "@/components/cards";
import { ConfirmDialog } from "@/components/dialogs";
import { OnlineProfile, ProfilesList } from "@/components/online-profile";
import { PageHeader } from "@/components/page";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Slider } from "@/components/ui/slider";
import { Switch } from "@/components/ui/switch";
import { useActivities, useRoutes } from "@/hooks/use-data";
import { BASEMAPS, clearTileCaches } from "@/lib/basemaps";
import { listActivities, listRoutes, saveActivity, saveRoute } from "@/lib/db";
import { ACTIVITY_LABEL, fmtBytes, fmtDuration, fmtKm } from "@/lib/format";
import { downloadText } from "@/lib/gpx";
import { useSettings } from "@/lib/settings";
import { setTracksHidden, useSync } from "@/lib/sync";
import { sum, weekly } from "@/lib/stats";
import type { Activity, ActivityType, Route } from "@/lib/types";
import { cn } from "@/lib/utils";

export default function ProfilePage() {
  const { data: acts } = useActivities();
  const { data: routes } = useRoutes();
  const [s, update] = useSettings();
  const sync = useSync();
  const { theme, setTheme } = useTheme();
  const [storage, setStorage] = useState<{ usage: number; quota: number } | null>(null);
  const [clearTiles, setClearTiles] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  const refreshStorage = () =>
    navigator.storage?.estimate?.().then((e) => setStorage({ usage: e.usage ?? 0, quota: e.quota ?? 0 }));
  useEffect(() => { refreshStorage(); }, [acts, routes]);

  const total = sum(acts ?? []);
  const weeks = weekly(acts ?? [], 12);
  const maxW = Math.max(...weeks.map((w) => w.distance), 1);

  const backup = async () => {
    const data = { version: 1, exportedAt: Date.now(), routes: await listRoutes(), activities: await listActivities() };
    downloadText(`trail-nav-sauvegarde-${new Date().toISOString().slice(0, 10)}.json`, JSON.stringify(data), "application/json");
  };
  const restore = async (f: File | undefined) => {
    if (!f) return;
    try {
      const data = JSON.parse(await f.text()) as { routes?: Route[]; activities?: Activity[] };
      for (const r of data.routes ?? []) await saveRoute(r);
      for (const a of data.activities ?? []) await saveActivity(a);
      toast.success(`Restauré : ${data.routes?.length ?? 0} itinéraires, ${data.activities?.length ?? 0} activités`);
    } catch {
      toast.error("Fichier de sauvegarde invalide");
    }
  };

  return (
    <div className="mx-auto w-full max-w-3xl px-4 py-5 md:py-8">
      <PageHeader title="Profil" />

      <OnlineProfile />

      <section className="mb-6 rounded-3xl border bg-card p-5">
        <h2 className="mb-4 font-semibold">Depuis le début</h2>
        <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
          <Stat label="Activités" value={total.count} size="lg" />
          <Stat label="Distance" value={fmtKm(total.distance, 0)} unit="km" size="lg" />
          <Stat label="Temps" value={fmtDuration(total.time, false)} size="lg" />
          <Stat label="Dénivelé" value={Math.round(total.gain).toLocaleString("fr-FR")} unit="m" size="lg" />
        </div>
        <h3 className="mt-6 mb-2 text-xs font-medium tracking-wide text-muted-foreground uppercase">12 dernières semaines</h3>
        <div className="flex h-24 items-end gap-1.5">
          {weeks.map((w) => (
            <div
              key={w.from}
              title={`Semaine du ${new Date(w.from).toLocaleDateString("fr-FR")} : ${fmtKm(w.distance, 1)} km`}
              className={cn("flex-1 rounded-t-md", w.distance ? "bg-primary" : "bg-muted")}
              style={{ height: w.distance ? `${Math.max(6, (w.distance / maxW) * 100)}%` : "4px" }}
            />
          ))}
        </div>
      </section>

      <ProfilesList />

      <Section title="Réglages">
        <Row label="Prénom" hint="Affiché sur l'accueil et tes activités">
          <Input className="h-9 w-40" value={s.athleteName} placeholder="Ton prénom" onChange={(e) => update({ athleteName: e.target.value })} />
        </Row>
        {sync.profile && (
          <Row label="Masquer mes tracés GPS" hint="Les autres verront tes activités, sans la carte">
            <Switch
              checked={sync.profile.hide_tracks}
              onCheckedChange={(v) =>
                setTracksHidden(v)
                  .then(() => toast.success(v ? "Tes tracés sont masqués aux autres" : "Tes tracés sont visibles sur ton profil"))
                  .catch((e) => toast.error((e as Error).message))
              }
            />
          </Row>
        )}
        <Row label="Sport par défaut">
          <Select value={s.activityType} onValueChange={(v) => update({ activityType: v as ActivityType })}>
            <SelectTrigger className="w-40"><SelectValue>{ACTIVITY_LABEL[s.activityType]}</SelectValue></SelectTrigger>
            <SelectContent>
              {(Object.keys(ACTIVITY_LABEL) as ActivityType[]).map((t) => <SelectItem key={t} value={t}>{ACTIVITY_LABEL[t]}</SelectItem>)}
            </SelectContent>
          </Select>
        </Row>
        <Row label="Fond de carte">
          <Select value={s.basemap} onValueChange={(v) => update({ basemap: v as string })}>
            <SelectTrigger className="w-40"><SelectValue>{BASEMAPS.find((b) => b.id === s.basemap)?.name}</SelectValue></SelectTrigger>
            <SelectContent>
              {BASEMAPS.map((b) => <SelectItem key={b.id} value={b.id}>{b.name}</SelectItem>)}
            </SelectContent>
          </Select>
        </Row>
        <Row label="Thème">
          <Select value={theme ?? "system"} onValueChange={(v) => setTheme(v as string)}>
            <SelectTrigger className="w-40"><SelectValue>{{ system: "Automatique", light: "Clair", dark: "Sombre" }[theme ?? "system"]}</SelectValue></SelectTrigger>
            <SelectContent>
              <SelectItem value="system">Automatique</SelectItem>
              <SelectItem value="light">Clair</SelectItem>
              <SelectItem value="dark">Sombre</SelectItem>
            </SelectContent>
          </Select>
        </Row>
      </Section>

      <Section title="Navigation">
        <Row label="Guidage vocal" hint="Virages, hors itinéraire, arrivée">
          <Switch checked={s.voice} onCheckedChange={(v) => update({ voice: v })} />
        </Row>
        <Row label="Annonce à chaque km" hint="Kilomètre et allure du split">
          <Switch checked={s.splitAnnounce} onCheckedChange={(v) => update({ splitAnnounce: v })} />
        </Row>
        <Row label="Carte orientée selon ta direction" hint="Sinon, le nord reste en haut">
          <Switch checked={s.mapOrientation === "heading"} onCheckedChange={(v) => update({ mapOrientation: v ? "heading" : "north" })} />
        </Row>
        <Row label="Pause automatique" hint="Le chrono s'arrête quand tu t'arrêtes">
          <Switch checked={s.autoPause} onCheckedChange={(v) => update({ autoPause: v })} />
        </Row>
        <div className="px-4 py-3.5">
          <div className="mb-3 flex items-center justify-between text-sm">
            <span className="font-medium">Alerte hors itinéraire</span>
            <span className="text-muted-foreground tabular-nums">{s.offRouteThreshold} m</span>
          </div>
          <Slider
            min={15}
            max={120}
            step={5}
            value={[s.offRouteThreshold]}
            onValueChange={(v) => update({ offRouteThreshold: Array.isArray(v) ? v[0] : (v as number) })}
          />
        </div>
      </Section>

      <Section title="Données et hors ligne">
        <Row label="Stockage utilisé" hint={`${routes?.length ?? 0} itinéraires · ${acts?.length ?? 0} activités · ${routes?.filter((r) => r.offline).length ?? 0} cartes hors ligne`}>
          <span className="flex items-center gap-1.5 text-sm text-muted-foreground tabular-nums">
            <HardDrive className="size-4" /> {storage ? fmtBytes(storage.usage) : "—"}
          </span>
        </Row>
        <div className="flex flex-wrap gap-2 px-4 py-3.5">
          <Button variant="outline" onClick={backup}><DatabaseBackup /> Sauvegarder</Button>
          <Button variant="outline" onClick={() => fileRef.current?.click()}><Upload /> Restaurer</Button>
          <Button variant="destructive" onClick={() => setClearTiles(true)}><Trash2 /> Vider les cartes</Button>
          <input ref={fileRef} type="file" accept="application/json,.json" hidden onChange={(e) => { restore(e.target.files?.[0]); e.target.value = ""; }} />
        </div>
      </Section>

      <p className="mt-8 text-center text-xs text-muted-foreground">
        Trail Nav · données stockées sur cet appareil{sync.profile ? ", avec une copie en ligne" : ""}
      </p>

      <ConfirmDialog
        open={clearTiles}
        onOpenChange={setClearTiles}
        title="Vider les cartes en cache ?"
        description="Les fonds de carte téléchargés pour le hors ligne seront supprimés. Tes itinéraires et activités sont conservés."
        confirmLabel="Vider"
        destructive
        onConfirm={async () => {
          await clearTileCaches();
          for (const r of routes ?? []) if (r.offline) await saveRoute({ ...r, offline: undefined });
          refreshStorage();
          toast.success("Cartes supprimées");
        }}
      />
    </div>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="mb-6">
      <h2 className="mb-2 px-1 text-sm font-semibold text-muted-foreground">{title}</h2>
      <div className="divide-y rounded-2xl border bg-card">{children}</div>
    </section>
  );
}

function Row({ label, hint, children }: { label: string; hint?: string; children: React.ReactNode }) {
  return (
    <div className="flex items-center justify-between gap-4 px-4 py-3.5">
      <div className="min-w-0">
        <div className="text-sm font-medium">{label}</div>
        {hint && <div className="text-xs text-muted-foreground">{hint}</div>}
      </div>
      {children}
    </div>
  );
}
