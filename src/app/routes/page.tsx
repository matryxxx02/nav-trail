"use client";

import { useRef } from "react";
import Link from "next/link";
import { FileUp, Loader2, Route as RouteIcon, Sparkles, Wand2 } from "lucide-react";
import { RouteCard } from "@/components/cards";
import { PageHeader } from "@/components/page";
import { Button, buttonVariants } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { useRoutes } from "@/hooks/use-data";
import { useGPXDrop, useImportGPX } from "@/hooks/use-import-gpx";

export default function RoutesPage() {
  const { data: routes, loading } = useRoutes();
  const { busy, importFiles, importDemo } = useImportGPX();
  const input = useRef<HTMLInputElement>(null);
  const dragging = useGPXDrop(importFiles);

  return (
    <div className="mx-auto w-full max-w-3xl px-4 py-5 md:py-8">
      <PageHeader
        title="Itinéraires"
        description="Importe une trace GPX, télécharge-la pour le hors ligne et laisse-toi guider."
        action={
          <div className="flex gap-2">
            <Link href="/generate/" className={buttonVariants({ size: "lg", variant: "outline" })}>
              <Wand2 /> Générer
            </Link>
            <Button size="lg" onClick={() => input.current?.click()} disabled={busy}>
              {busy ? <Loader2 className="animate-spin" /> : <FileUp />} Importer un GPX
            </Button>
          </div>
        }
      />
      <input
        ref={input}
        type="file"
        accept=".gpx,application/gpx+xml,application/xml,text/xml"
        hidden
        onChange={(e) => { importFiles(e.target.files); e.target.value = ""; }}
      />

      {loading ? (
        <div className="space-y-3">
          {[0, 1, 2].map((i) => <Skeleton key={i} className="h-[106px] rounded-2xl" />)}
        </div>
      ) : routes?.length ? (
        <div className="grid gap-3">
          {routes.map((r) => <RouteCard key={r.id} route={r} />)}
        </div>
      ) : (
        <div className="flex flex-col items-center rounded-3xl border border-dashed px-6 py-14 text-center">
          <span className="mb-4 grid size-14 place-items-center rounded-2xl bg-primary/10 text-primary">
            <RouteIcon className="size-7" />
          </span>
          <h2 className="text-lg font-semibold">Aucun itinéraire</h2>
          <p className="mt-1 max-w-sm text-sm text-muted-foreground">
            Importe un fichier GPX (Visorando, Komoot, Strava, Garmin…) ou glisse-le sur cette page.
          </p>
          <div className="mt-6 flex flex-wrap justify-center gap-2">
            <Button onClick={() => input.current?.click()}><FileUp /> Importer un GPX</Button>
            <Button variant="outline" onClick={importDemo}><Sparkles /> Essayer la démo</Button>
          </div>
        </div>
      )}

      {dragging && (
        <div className="fixed inset-0 z-50 grid place-items-center bg-primary/10 backdrop-blur-sm">
          <div className="rounded-3xl border-2 border-dashed border-primary bg-background px-10 py-8 text-center font-semibold shadow-xl">
            <FileUp className="mx-auto mb-2 size-8 text-primary" />
            Dépose ton fichier GPX
          </div>
        </div>
      )}
    </div>
  );
}
