"use client";

import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { saveRoute, uid } from "@/lib/db";
import { parseGPX, routeFromGPX } from "@/lib/gpx";
import { fmtKm } from "@/lib/format";

export function useImportGPX({ navigate = true } = {}) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);

  const importText = useCallback(
    async (text: string) => {
      setBusy(true);
      try {
        const r = await saveRoute({ id: uid(), createdAt: Date.now(), ...routeFromGPX(parseGPX(text)) });
        toast.success(`« ${r.name} » importé`, { description: `${fmtKm(r.distance, 1)} km · D+ ${Math.round(r.gain)} m` });
        if (navigate) router.push(`/route/?id=${r.id}`);
        return r;
      } catch (e) {
        toast.error((e as Error).message || "Import impossible");
      } finally {
        setBusy(false);
      }
    },
    [navigate, router]
  );

  const importFiles = useCallback(
    async (files: FileList | File[] | null) => {
      const f = files?.[0];
      if (f) return importText(await f.text());
    },
    [importText]
  );

  const importDemo = useCallback(async () => {
    try {
      const res = await fetch("/demo.gpx");
      return importText(await res.text());
    } catch {
      toast.error("Trace de démo indisponible hors ligne");
    }
  }, [importText]);

  return { busy, importFiles, importText, importDemo };
}

/** Glisser-déposer d'un .gpx n'importe où sur la page. */
export function useGPXDrop(onFiles: (f: FileList) => void) {
  const [over, setOver] = useState(false);
  useEffect(() => {
    let depth = 0;
    const has = (e: DragEvent) => e.dataTransfer?.types.includes("Files");
    const enter = (e: DragEvent) => { if (has(e)) { depth++; setOver(true); } };
    const leave = () => { if (--depth <= 0) { depth = 0; setOver(false); } };
    const over_ = (e: DragEvent) => has(e) && e.preventDefault();
    const drop = (e: DragEvent) => {
      if (!has(e)) return;
      e.preventDefault();
      depth = 0;
      setOver(false);
      if (e.dataTransfer?.files.length) onFiles(e.dataTransfer.files);
    };
    window.addEventListener("dragenter", enter);
    window.addEventListener("dragleave", leave);
    window.addEventListener("dragover", over_);
    window.addEventListener("drop", drop);
    return () => {
      window.removeEventListener("dragenter", enter);
      window.removeEventListener("dragleave", leave);
      window.removeEventListener("dragover", over_);
      window.removeEventListener("drop", drop);
    };
  }, [onFiles]);
  return over;
}
