"use client";

import { useEffect, useState } from "react";
import { toast } from "sonner";
import { Check, CloudOff, Loader2, Pencil, RefreshCw, Trash2, TriangleAlert, Users } from "lucide-react";
import { ActivityIcon } from "@/components/cards";
import { ConfirmDialog } from "@/components/dialogs";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { ACTIVITY_LABEL, fmtKm } from "@/lib/format";
import { useSettings } from "@/lib/settings";
import { supabaseConfigured } from "@/lib/supabase";
import { deleteMyProfile, listProfiles, loadMyProfile, saveMyProfile, syncNow, useSync, type Profile } from "@/lib/sync";
import type { ActivityType } from "@/lib/types";
import { cn } from "@/lib/utils";

const COLORS = ["#1c5e3d", "#2563eb", "#e6007e", "#ea580c", "#7c3aed", "#0891b2"];

function since(ts: number) {
  const s = Math.round((Date.now() - ts) / 1000);
  if (s < 60) return "à l'instant";
  if (s < 3600) return `il y a ${Math.round(s / 60)} min`;
  return `il y a ${Math.round(s / 3600)} h`;
}

export function Avatar({ name, color, className }: { name: string; color: string; className?: string }) {
  return (
    <span className={cn("grid size-12 shrink-0 place-items-center rounded-full text-lg font-bold text-white", className)} style={{ background: color }}>
      {name.trim().charAt(0).toUpperCase() || "?"}
    </span>
  );
}

/** Profil en ligne de cet appareil : création, modification, état de la synchronisation. */
export function OnlineProfile() {
  const sync = useSync();
  const [settings, update] = useSettings();
  const [loading, setLoading] = useState(supabaseConfigured);
  const [editing, setEditing] = useState(false);
  const [del, setDel] = useState(false);

  useEffect(() => {
    if (!supabaseConfigured) return;
    loadMyProfile()
      .catch((e) => toast.error(`Profil en ligne : ${(e as Error).message}`))
      .finally(() => setLoading(false));
  }, []);

  if (!supabaseConfigured) {
    return (
      <section className="mb-6 flex items-center gap-3 rounded-3xl border border-dashed p-5 text-sm text-muted-foreground">
        <CloudOff className="size-5 shrink-0" />
        Profil en ligne indisponible : Supabase n&apos;est pas configuré pour cette version de l&apos;app.
      </section>
    );
  }

  if (loading) {
    return <section className="mb-6 h-28 animate-pulse rounded-3xl border bg-muted/40" />;
  }

  const p = sync.profile;
  if (!p || editing) {
    return (
      <ProfileForm
        initial={p ? { name: p.name, sport: p.sport, color: p.color } : { name: settings.athleteName, sport: settings.activityType, color: COLORS[0] }}
        creating={!p}
        onCancel={p ? () => setEditing(false) : undefined}
        onSave={async (v) => {
          await saveMyProfile(v);
          update({ athleteName: v.name, activityType: v.sport });
          setEditing(false);
          toast.success(p ? "Profil modifié" : "Profil créé : tes données vont être sauvegardées en ligne");
          void syncNow();
        }}
      />
    );
  }

  return (
    <section className="mb-6 rounded-3xl border bg-card p-5">
      <div className="flex items-center gap-4">
        <Avatar name={p.name} color={p.color} />
        <div className="min-w-0 flex-1">
          <div className="truncate text-lg font-bold">{p.name}</div>
          <div className="flex items-center gap-1.5 text-sm text-muted-foreground">
            <ActivityIcon type={p.sport} className="size-4" /> {ACTIVITY_LABEL[p.sport]}
          </div>
        </div>
        <Button variant="ghost" size="icon" aria-label="Modifier le profil" onClick={() => setEditing(true)}><Pencil /></Button>
      </div>
      <div className="mt-4 flex items-center gap-2 border-t pt-4 text-sm">
        <span className="flex min-w-0 flex-1 items-center gap-1.5 text-muted-foreground">
          {sync.status === "syncing" && <><Loader2 className="size-4 animate-spin" /> Synchronisation…</>}
          {sync.status === "error" && <span className="flex items-center gap-1.5 text-destructive"><TriangleAlert className="size-4 shrink-0" /> <span className="truncate">{sync.error}</span></span>}
          {sync.status === "idle" && sync.lastSync && <><Check className="size-4 text-primary" /> Sauvegardé en ligne {since(sync.lastSync)}</>}
          {sync.status === "idle" && !sync.lastSync && "Sauvegarde en ligne active"}
        </span>
        <Button variant="outline" size="sm" disabled={sync.status === "syncing"} onClick={() => void syncNow()}>
          <RefreshCw /> Synchroniser
        </Button>
        <Button variant="ghost" size="icon-sm" aria-label="Supprimer le profil en ligne" onClick={() => setDel(true)}><Trash2 /></Button>
      </div>
      <p className="mt-3 text-xs text-muted-foreground">
        Profil lié à cet appareil en attendant les comptes. Tes itinéraires et activités restent privés ; ton nom et tes totaux sont visibles par les autres.
      </p>
      <ConfirmDialog
        open={del}
        onOpenChange={setDel}
        title="Supprimer le profil en ligne ?"
        description="Ton profil et la copie en ligne de tes itinéraires et activités seront supprimés. Les données de cet appareil sont conservées."
        confirmLabel="Supprimer"
        destructive
        onConfirm={async () => {
          try {
            await deleteMyProfile();
            toast.success("Profil en ligne supprimé");
          } catch (e) {
            toast.error((e as Error).message);
          }
        }}
      />
    </section>
  );
}

function ProfileForm({
  initial,
  creating,
  onSave,
  onCancel,
}: {
  initial: { name: string; sport: ActivityType; color: string };
  creating: boolean;
  onSave: (v: { name: string; sport: ActivityType; color: string }) => Promise<void>;
  onCancel?: () => void;
}) {
  const [v, setV] = useState(initial);
  const [busy, setBusy] = useState(false);
  const name = v.name.trim();

  const submit = async () => {
    setBusy(true);
    try {
      await onSave({ ...v, name });
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="mb-6 space-y-4 rounded-3xl border bg-card p-5">
      <div className="flex items-center gap-4">
        <Avatar name={name || "?"} color={v.color} />
        <div className="min-w-0">
          <h2 className="font-semibold">{creating ? "Crée ton profil" : "Modifier le profil"}</h2>
          {creating && (
            <p className="text-sm text-muted-foreground">Sauvegarde tes itinéraires et activités en ligne, et apparais dans la liste des profils.</p>
          )}
        </div>
      </div>
      <Input value={v.name} maxLength={40} placeholder="Ton prénom ou pseudo" onChange={(e) => setV({ ...v, name: e.target.value })} className="h-10" />
      <div className="grid grid-cols-3 gap-2">
        {(Object.keys(ACTIVITY_LABEL) as ActivityType[]).map((t) => (
          <button
            key={t}
            onClick={() => setV({ ...v, sport: t })}
            className={cn(
              "flex flex-col items-center gap-1 rounded-2xl border-2 py-2 text-xs font-semibold transition-colors",
              v.sport === t ? "border-primary bg-primary/5 text-primary" : "border-transparent bg-muted text-muted-foreground"
            )}
          >
            <ActivityIcon type={t} className="size-5" />
            {ACTIVITY_LABEL[t]}
          </button>
        ))}
      </div>
      <div className="flex gap-2">
        {COLORS.map((c) => (
          <button
            key={c}
            aria-label={`Couleur ${c}`}
            onClick={() => setV({ ...v, color: c })}
            className={cn("size-8 rounded-full ring-offset-2 ring-offset-card transition", v.color === c && "ring-2 ring-foreground")}
            style={{ background: c }}
          />
        ))}
      </div>
      <div className="flex gap-2">
        <Button className="flex-1" disabled={!name || busy} onClick={submit}>
          {busy && <Loader2 className="animate-spin" />} {creating ? "Créer mon profil" : "Enregistrer"}
        </Button>
        {onCancel && <Button variant="outline" onClick={onCancel}>Annuler</Button>}
      </div>
    </section>
  );
}

/** Liste publique des profils (les plus actifs d'abord). */
export function ProfilesList() {
  const sync = useSync();
  const [list, setList] = useState<Profile[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const me = sync.profile?.id;
  const stamp = sync.profile?.updated_at;

  useEffect(() => {
    if (!supabaseConfigured) return;
    listProfiles().then(setList).catch((e) => setError((e as Error).message));
  }, [stamp]);

  if (!supabaseConfigured) return null;

  return (
    <section className="mb-6">
      <h2 className="mb-2 flex items-center gap-1.5 px-1 text-sm font-semibold text-muted-foreground"><Users className="size-4" /> Profils Trail Nav</h2>
      <div className="divide-y rounded-2xl border bg-card">
        {error && <div className="px-4 py-3.5 text-sm text-destructive">{error}</div>}
        {!error && !list && <div className="h-16 animate-pulse" />}
        {list?.length === 0 && <div className="px-4 py-3.5 text-sm text-muted-foreground">Aucun profil pour l&apos;instant.</div>}
        {list?.map((p) => (
          <div key={p.id} className="flex items-center gap-3 px-4 py-3">
            <Avatar name={p.name} color={p.color} className="size-9 text-sm" />
            <div className="min-w-0 flex-1">
              <div className="truncate text-sm font-medium">
                {p.name} {p.id === me && <span className="text-xs font-normal text-muted-foreground">(toi)</span>}
              </div>
              <div className="text-xs text-muted-foreground">{ACTIVITY_LABEL[p.sport]} · {p.activity_count} activité{p.activity_count > 1 ? "s" : ""}</div>
            </div>
            <div className="text-right text-sm font-semibold tabular-nums">{fmtKm(p.total_distance, 0)} km</div>
          </div>
        ))}
      </div>
    </section>
  );
}
