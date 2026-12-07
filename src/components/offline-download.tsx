"use client";

import { useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { CheckCircle2, CloudDownload, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Progress } from "@/components/ui/progress";
import { BASEMAPS, downloadTiles, getBasemap, tilesForRoute } from "@/lib/basemaps";
import { saveRoute } from "@/lib/db";
import { fmtBytes } from "@/lib/format";
import { useSettings } from "@/lib/settings";
import type { Route } from "@/lib/types";
import { cn } from "@/lib/utils";
import { useOnline } from "@/hooks/use-online";

/** Télécharge les tuiles autour de l'itinéraire pour naviguer sans réseau. */
export function OfflineDownload({ route, className }: { route: Route; className?: string }) {
  const [settings] = useSettings();
  const online = useOnline();
  const offlineMaps = BASEMAPS.filter((b) => b.offline);
  const [open, setOpen] = useState(false);
  const [basemap, setBasemap] = useState(getBasemap(settings.basemap).offline ? settings.basemap : offlineMaps[0].id);
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const abort = useRef<AbortController | null>(null);
  const tiles = useMemo(() => (open ? tilesForRoute(route.points) : []), [open, route.points]);

  const run = async () => {
    abort.current = new AbortController();
    setProgress({ done: 0, total: tiles.length });
    try {
      const { bytes, failed } = await downloadTiles(basemap, tiles, (done, total) => setProgress({ done, total }), abort.current.signal);
      await saveRoute({ ...route, offline: { basemap, tiles: tiles.length - failed, bytes, at: Date.now() } });
      if (failed) toast.warning(`${failed} tuiles n'ont pas pu être téléchargées`);
      else toast.success("Carte disponible hors ligne", { description: fmtBytes(bytes) });
      setOpen(false);
    } catch (e) {
      if ((e as Error).name !== "AbortError") toast.error("Téléchargement interrompu");
    } finally {
      setProgress(null);
    }
  };

  const off = route.offline;
  return (
    <>
      <Button variant="outline" size="lg" className={cn("h-11", className)} onClick={() => setOpen(true)}>
        {off ? <CheckCircle2 className="text-green-600" /> : <CloudDownload />}
        {off ? "Hors ligne ✓" : "Hors ligne"}
      </Button>
      <Dialog open={open} onOpenChange={(o) => { if (!o) abort.current?.abort(); setOpen(o); }}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Carte hors ligne</DialogTitle>
            <DialogDescription>
              Télécharge le fond de carte sur un couloir de 600 m autour de l&apos;itinéraire (zooms 10 à 16) pour être guidé sans réseau.
            </DialogDescription>
          </DialogHeader>
          <div className="grid grid-cols-2 gap-2">
            {offlineMaps.map((b) => (
              <button
                key={b.id}
                onClick={() => setBasemap(b.id)}
                disabled={!!progress}
                className={cn(
                  "rounded-xl border-2 px-3 py-2.5 text-left text-sm font-medium transition-colors",
                  basemap === b.id ? "border-primary bg-primary/5" : "border-border hover:bg-muted"
                )}
              >
                {b.name}
              </button>
            ))}
          </div>
          <div className="text-sm text-muted-foreground">
            {tiles.length} tuiles · environ {fmtBytes(tiles.length * (basemap === "ign-photo" ? 28000 : 18000))}
            {off && (
              <div className="mt-1 text-foreground">
                Déjà téléchargé : {getBasemap(off.basemap).name}, {fmtBytes(off.bytes)}
              </div>
            )}
          </div>
          {progress && (
            <Progress value={(progress.done / progress.total) * 100}>
              <span className="text-xs text-muted-foreground tabular-nums">
                {progress.done} / {progress.total}
              </span>
            </Progress>
          )}
          <DialogFooter>
            <Button variant="outline" onClick={() => { abort.current?.abort(); setOpen(false); }}>
              {progress ? "Annuler" : "Fermer"}
            </Button>
            <Button onClick={run} disabled={!!progress || !online}>
              {progress ? <Loader2 className="animate-spin" /> : <CloudDownload />}
              {!online ? "Hors connexion" : off ? "Mettre à jour" : "Télécharger"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
