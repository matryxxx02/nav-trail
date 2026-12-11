"use client";

import { useEffect, useState } from "react";
import { toast } from "sonner";
import { ArrowLeft, Check, ChevronRight, CloudOff, Download, EyeOff, Loader2, LogOut, MailCheck, Pencil, RefreshCw, Route, Trash2, TriangleAlert, Users } from "lucide-react";
import { ActivityIcon, Stat } from "@/components/cards";
import { ConfirmDialog } from "@/components/dialogs";
import { TrackMap } from "@/components/map/track-map";
import { TrackThumb } from "@/components/track-thumb";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { saveRoute, uid } from "@/lib/db";
import { fmtDate, fmtDuration, fmtKm } from "@/lib/format";
import { activityToGPX, downloadText, routeFromGPX, slug } from "@/lib/gpx";
import { useSettings } from "@/lib/settings";
import { supabaseConfigured } from "@/lib/supabase";
import {
  deleteAccount,
  initAccount,
  listProfiles,
  profileActivities,
  profileActivityTrack,
  saveMyProfile,
  signIn,
  signOut,
  signUp,
  syncNow,
  useSync,
  type Profile,
  type PublicActivity,
} from "@/lib/sync";
import type { RawPoint, RecPoint } from "@/lib/types";
import { cn } from "@/lib/utils";

const COLORS = ["#1c5e3d", "#2563eb", "#e6007e", "#ea580c", "#7c3aed", "#0891b2"];

function since(ts: number) {
  const s = Math.round((Date.now() - ts) / 1000);
  if (s < 60) return "à l'instant";
  if (s < 3600) return `il y a ${Math.round(s / 60)} min`;
  return `il y a ${Math.round(s / 3600)} h`;
}

const plural = (n: number, word: string) => `${n} ${word}${n > 1 ? "s" : ""}`;
const fmtGain = (m: number) => `${Math.round(m).toLocaleString("fr-FR")} m D+`;

export function Avatar({ name, color, className }: { name: string; color: string; className?: string }) {
  return (
    <span className={cn("grid size-12 shrink-0 place-items-center rounded-full text-lg font-bold text-white", className)} style={{ background: color }}>
      {name.trim().charAt(0).toUpperCase() || "?"}
    </span>
  );
}

function ColorPicker({ value, onChange }: { value: string; onChange: (c: string) => void }) {
  return (
    <div className="flex gap-2">
      {COLORS.map((c) => (
        <button
          key={c}
          type="button"
          aria-label={`Couleur ${c}`}
          onClick={() => onChange(c)}
          className={cn("size-8 rounded-full ring-offset-2 ring-offset-card transition", value === c && "ring-2 ring-foreground")}
          style={{ background: c }}
        />
      ))}
    </div>
  );
}

/** Compte et profil de l'utilisateur : inscription, connexion, modification, synchronisation. */
export function OnlineProfile() {
  const sync = useSync();
  const [, update] = useSettings();
  const [editing, setEditing] = useState(false);
  const [confirm, setConfirm] = useState<"signout" | "delete" | null>(null);

  useEffect(() => void initAccount(), []);

  if (!supabaseConfigured) {
    return (
      <section className="mb-6 flex items-center gap-3 rounded-3xl border border-dashed p-5 text-sm text-muted-foreground">
        <CloudOff className="size-5 shrink-0" />
        Profil en ligne indisponible : Supabase n&apos;est pas configuré pour cette version de l&apos;app.
      </section>
    );
  }

  if (!sync.ready) {
    return <section className="mb-6 h-28 animate-pulse rounded-3xl border bg-muted/40" />;
  }

  if (!sync.account) return <AuthForm />;

  const p = sync.profile;
  if (!p || editing) {
    return (
      <ProfileForm
        initial={p ? { name: p.name, color: p.color } : { name: "", color: COLORS[0] }}
        creating={!p}
        onCancel={p ? () => setEditing(false) : undefined}
        onSave={async (v) => {
          await saveMyProfile(v);
          update({ athleteName: v.name });
          setEditing(false);
          toast.success(p ? "Profil modifié" : "Profil créé");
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
          <div className="truncate text-sm text-muted-foreground">{sync.account.email}</div>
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
      </div>
      <p className="mt-3 text-xs text-muted-foreground">
        Connecte-toi avec le même e-mail sur un autre appareil pour y retrouver tes itinéraires et activités. Ton nom, tes totaux et tes activités récentes avec leur tracé GPS sont visibles par les autres (tu peux masquer les tracés dans les réglages) ; tes itinéraires restent privés.
      </p>
      <div className="mt-3 flex flex-wrap gap-2">
        <Button variant="ghost" size="sm" onClick={() => setConfirm("signout")}><LogOut /> Se déconnecter</Button>
        <Button variant="ghost" size="sm" className="text-destructive" onClick={() => setConfirm("delete")}><Trash2 /> Supprimer le compte</Button>
      </div>
      <ConfirmDialog
        open={confirm === "signout"}
        onOpenChange={(o) => !o && setConfirm(null)}
        title="Se déconnecter ?"
        description="Tes itinéraires et activités restent sur cet appareil et dans ton compte. Reconnecte-toi pour reprendre la synchronisation."
        confirmLabel="Se déconnecter"
        onConfirm={async () => {
          try {
            await signOut();
            toast.success("Déconnecté");
          } catch (e) {
            toast.error((e as Error).message);
          }
        }}
      />
      <ConfirmDialog
        open={confirm === "delete"}
        onOpenChange={(o) => !o && setConfirm(null)}
        title="Supprimer ton compte ?"
        description="Ton compte, ton profil et la copie en ligne de tes itinéraires et activités seront supprimés définitivement. Les données de cet appareil sont conservées."
        confirmLabel="Supprimer"
        destructive
        onConfirm={async () => {
          try {
            await deleteAccount();
            toast.success("Compte supprimé");
          } catch (e) {
            toast.error((e as Error).message);
          }
        }}
      />
    </section>
  );
}

/** Inscription (nom, couleur, e-mail, mot de passe) ou connexion. */
function AuthForm() {
  const [settings, update] = useSettings();
  const [mode, setMode] = useState<"signup" | "signin">("signup");
  const [name, setName] = useState(settings.athleteName);
  const [color, setColor] = useState(COLORS[0]);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [sentTo, setSentTo] = useState<string | null>(null);

  const signup = mode === "signup";
  const valid = email.trim() && password.length >= 6 && (!signup || name.trim());

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!valid) return;
    setBusy(true);
    try {
      if (signup) {
        const res = await signUp({ email: email.trim(), password, name: name.trim(), color });
        update({ athleteName: name.trim() });
        if (res === "confirm") setSentTo(email.trim());
        else toast.success("Compte créé : tes données vont être sauvegardées en ligne");
      } else {
        await signIn(email.trim(), password);
        toast.success("Connecté : synchronisation de tes données");
      }
    } catch (err) {
      toast.error((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  if (sentTo) {
    return (
      <section className="mb-6 space-y-3 rounded-3xl border bg-card p-5">
        <div className="flex items-center gap-3">
          <MailCheck className="size-6 shrink-0 text-primary" />
          <h2 className="font-semibold">Confirme ton e-mail</h2>
        </div>
        <p className="text-sm text-muted-foreground">
          Un lien d&apos;activation a été envoyé à <span className="font-medium text-foreground">{sentTo}</span>. Clique dessus, puis connecte-toi ici.
        </p>
        <Button variant="outline" onClick={() => { setSentTo(null); setMode("signin"); setPassword(""); }}>
          Me connecter
        </Button>
      </section>
    );
  }

  return (
    <form onSubmit={submit} className="mb-6 space-y-4 rounded-3xl border bg-card p-5">
      <div className="grid grid-cols-2 gap-1 rounded-2xl bg-muted p-1 text-sm font-semibold">
        {(["signup", "signin"] as const).map((m) => (
          <button
            key={m}
            type="button"
            onClick={() => setMode(m)}
            className={cn("rounded-xl py-2 transition-colors", mode === m ? "bg-card text-foreground shadow-sm" : "text-muted-foreground")}
          >
            {m === "signup" ? "Créer un compte" : "Se connecter"}
          </button>
        ))}
      </div>
      <p className="text-sm text-muted-foreground">
        {signup
          ? "Sauvegarde tes itinéraires et activités en ligne, retrouve-les sur tous tes appareils et apparais dans la liste des profils."
          : "Retrouve ton profil, tes itinéraires et tes activités sur cet appareil."}
      </p>
      {signup && (
        <div className="flex items-center gap-3">
          <Avatar name={name || "?"} color={color} />
          <Input value={name} maxLength={40} autoComplete="nickname" placeholder="Ton prénom ou pseudo" onChange={(e) => setName(e.target.value)} className="h-10" />
        </div>
      )}
      {signup && <ColorPicker value={color} onChange={setColor} />}
      <Input type="email" value={email} autoComplete="email" placeholder="E-mail" onChange={(e) => setEmail(e.target.value)} className="h-10" />
      <Input
        type="password"
        value={password}
        autoComplete={signup ? "new-password" : "current-password"}
        placeholder={signup ? "Mot de passe (6 caractères minimum)" : "Mot de passe"}
        onChange={(e) => setPassword(e.target.value)}
        className="h-10"
      />
      <Button type="submit" className="w-full" disabled={!valid || busy}>
        {busy && <Loader2 className="animate-spin" />} {signup ? "Créer mon compte" : "Me connecter"}
      </Button>
    </form>
  );
}

function ProfileForm({
  initial,
  creating,
  onSave,
  onCancel,
}: {
  initial: { name: string; color: string };
  creating: boolean;
  onSave: (v: { name: string; color: string }) => Promise<void>;
  onCancel?: () => void;
}) {
  const [v, setV] = useState(initial);
  const [busy, setBusy] = useState(false);
  const name = v.name.trim();

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name) return;
    setBusy(true);
    try {
      await onSave({ ...v, name });
    } catch (err) {
      toast.error((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <form onSubmit={submit} className="mb-6 space-y-4 rounded-3xl border bg-card p-5">
      <div className="flex items-center gap-4">
        <Avatar name={name || "?"} color={v.color} />
        <h2 className="font-semibold">{creating ? "Crée ton profil" : "Modifier le profil"}</h2>
      </div>
      <Input value={v.name} maxLength={40} autoComplete="nickname" placeholder="Ton prénom ou pseudo" onChange={(e) => setV({ ...v, name: e.target.value })} className="h-10" />
      <ColorPicker value={v.color} onChange={(color) => setV({ ...v, color })} />
      <div className="flex gap-2">
        <Button type="submit" className="flex-1" disabled={!name || busy}>
          {busy && <Loader2 className="animate-spin" />} {creating ? "Créer mon profil" : "Enregistrer"}
        </Button>
        {onCancel && <Button type="button" variant="outline" onClick={onCancel}>Annuler</Button>}
      </div>
    </form>
  );
}

/** Liste publique des profils (les plus actifs d'abord) ; un clic ouvre ses activités récentes. */
export function ProfilesList() {
  const sync = useSync();
  const [list, setList] = useState<Profile[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [open, setOpen] = useState<Profile | null>(null);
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
      <div className="divide-y overflow-hidden rounded-2xl border bg-card">
        {error && <div className="px-4 py-3.5 text-sm text-destructive">{error}</div>}
        {!error && !list && <div className="h-16 animate-pulse" />}
        {list?.length === 0 && <div className="px-4 py-3.5 text-sm text-muted-foreground">Aucun profil pour l&apos;instant.</div>}
        {list?.map((p) => (
          <button key={p.id} onClick={() => setOpen(p)} className="flex w-full items-center gap-3 px-4 py-3 text-left transition-colors hover:bg-muted/50">
            <Avatar name={p.name} color={p.color} className="size-9 text-sm" />
            <div className="min-w-0 flex-1">
              <div className="truncate text-sm font-medium">
                {p.name} {p.id === me && <span className="text-xs font-normal text-muted-foreground">(toi)</span>}
              </div>
              <div className="text-xs text-muted-foreground">{plural(p.activity_count, "activité")} · {fmtGain(p.total_gain)}</div>
            </div>
            <div className="text-right text-sm font-semibold tabular-nums">{fmtKm(p.total_distance, 0)} km</div>
            <ChevronRight className="size-4 shrink-0 text-muted-foreground" />
          </button>
        ))}
      </div>
      <Sheet open={!!open} onOpenChange={(o) => !o && setOpen(null)}>
        <SheetContent className="overflow-y-auto data-[side=right]:w-full data-[side=right]:sm:max-w-md">
          {open && <ProfileDetail key={open.id} profile={open} />}
        </SheetContent>
      </Sheet>
    </section>
  );
}

/** Fiche publique d'un profil : totaux et activités récentes avec leur tracé (sauf si masqué). */
function ProfileDetail({ profile: p }: { profile: Profile }) {
  const sync = useSync();
  const [acts, setActs] = useState<PublicActivity[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [open, setOpen] = useState<PublicActivity | null>(null);
  const hidden = p.hide_tracks && p.id !== sync.account?.id;

  useEffect(() => {
    profileActivities(p.id).then(setActs).catch((e) => setError((e as Error).message));
  }, [p.id]);

  if (open) return <ActivityTrace profile={p} activity={open} onBack={() => setOpen(null)} />;

  return (
    <>
      <SheetHeader className="flex-row items-center gap-3 pr-12">
        <Avatar name={p.name} color={p.color} />
        <div className="min-w-0">
          <SheetTitle className="truncate text-lg">{p.name}</SheetTitle>
          <SheetDescription>{plural(p.activity_count, "activité")}</SheetDescription>
        </div>
      </SheetHeader>
      <div className="grid grid-cols-3 gap-3 px-4">
        <Stat label="Distance" value={fmtKm(p.total_distance, 0)} unit="km" />
        <Stat label="Dénivelé" value={Math.round(p.total_gain).toLocaleString("fr-FR")} unit="m" />
        <Stat label="Temps" value={fmtDuration(p.total_time, false)} />
      </div>
      <div className="px-4 pb-6">
        <h3 className="mb-2 text-xs font-medium tracking-wide text-muted-foreground uppercase">Activités récentes</h3>
        {hidden && (
          <p className="mb-2 flex items-center gap-1.5 text-xs text-muted-foreground">
            <EyeOff className="size-3.5 shrink-0" /> {p.name} a masqué ses tracés GPS.
          </p>
        )}
        <div className="divide-y overflow-hidden rounded-2xl border">
          {error && <div className="px-4 py-3.5 text-sm text-destructive">{error}</div>}
          {!error && !acts && <div className="h-16 animate-pulse" />}
          {acts?.length === 0 && <div className="px-4 py-3.5 text-sm text-muted-foreground">Aucune activité pour l&apos;instant.</div>}
          {acts?.map((a) => {
            const withTrack = !!a.preview && a.preview.length > 1;
            return (
              <button
                key={a.id}
                disabled={!withTrack}
                onClick={() => setOpen(a)}
                className="flex w-full items-center gap-3 px-3 py-3 text-left transition-colors enabled:hover:bg-muted/50"
              >
                {withTrack ? (
                  <TrackThumb points={a.preview!} className="size-12 shrink-0 rounded-xl" />
                ) : (
                  <span className="grid size-12 shrink-0 place-items-center rounded-xl bg-primary/10 text-primary">
                    <ActivityIcon type={a.type} className="size-5" />
                  </span>
                )}
                <div className="min-w-0 flex-1">
                  <div className="truncate text-sm font-medium">{a.name}</div>
                  <div className="truncate text-xs text-muted-foreground first-letter:uppercase">{fmtDate(new Date(a.started_at).getTime())}</div>
                </div>
                <div className="shrink-0 text-right">
                  <div className="text-sm font-semibold tabular-nums">{fmtKm(a.distance)} km</div>
                  <div className="text-xs text-muted-foreground tabular-nums">{fmtDuration(a.moving_time, false)} · {Math.round(a.gain)} m D+</div>
                </div>
              </button>
            );
          })}
        </div>
      </div>
    </>
  );
}

/** Tracé complet d'une activité d'un profil : carte, export GPX, ajout aux itinéraires. */
function ActivityTrace({ profile: p, activity: a, onBack }: { profile: Profile; activity: PublicActivity; onBack: () => void }) {
  const [segments, setSegments] = useState<RecPoint[][] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);

  useEffect(() => {
    profileActivityTrack(p.id, a.id)
      .then((s) => (s ? setSegments(s.filter((seg) => seg.length)) : setError(`${p.name} a masqué ses tracés GPS.`)))
      .catch((e) => setError((e as Error).message));
  }, [p.id, p.name, a.id]);

  const startedAt = new Date(a.started_at).getTime();
  const gpx = () =>
    activityToGPX({
      id: a.id, name: a.name, type: a.type, startedAt, endedAt: startedAt + a.moving_time * 1000,
      movingTime: a.moving_time, elapsedTime: a.moving_time, distance: a.distance, gain: a.gain, loss: 0, maxSpeed: 0,
      segments: segments ?? [],
    });

  const addToRoutes = async () => {
    const points = (segments ?? []).flat().map(([lat, lon, ele]) => [lat, lon, ele] as RawPoint);
    await saveRoute({ ...routeFromGPX({ name: `${a.name} (${p.name})`, points, waypoints: [] }), id: uid(), createdAt: Date.now() });
    setSaved(true);
    toast.success("Ajouté à tes itinéraires : tu peux le suivre en navigation");
  };

  return (
    <>
      <SheetHeader className="flex-row items-center gap-2 pr-12">
        <Button variant="ghost" size="icon-sm" aria-label="Retour" onClick={onBack}><ArrowLeft /></Button>
        <div className="min-w-0">
          <SheetTitle className="truncate">{a.name}</SheetTitle>
          <SheetDescription className="truncate first-letter:uppercase">{p.name} · {fmtDate(startedAt)}</SheetDescription>
        </div>
      </SheetHeader>
      <div className="relative mx-4 h-72 shrink-0 overflow-hidden rounded-2xl border bg-muted">
        {segments && <TrackMap segments={segments.map((seg) => seg.map(([lat, lon]) => ({ lat, lon })))} className="absolute inset-0" padding={32} />}
        {!segments && !error && <div className="absolute inset-0 animate-pulse" />}
        {error && <div className="absolute inset-0 grid place-items-center p-6 text-center text-sm text-muted-foreground">{error}</div>}
      </div>
      <div className="grid grid-cols-3 gap-3 px-4">
        <Stat label="Distance" value={fmtKm(a.distance)} unit="km" />
        <Stat label="Dénivelé" value={Math.round(a.gain)} unit="m" />
        <Stat label="Temps" value={fmtDuration(a.moving_time, false)} />
      </div>
      <div className="flex flex-col gap-2 px-4 pb-6">
        <Button disabled={!segments || saved} onClick={() => void addToRoutes()}>
          {saved ? <Check /> : <Route />} {saved ? "Dans tes itinéraires" : "Ajouter à mes itinéraires"}
        </Button>
        <Button variant="outline" disabled={!segments} onClick={() => downloadText(`${slug(a.name)}.gpx`, gpx())}>
          <Download /> Télécharger le GPX
        </Button>
      </div>
    </>
  );
}
