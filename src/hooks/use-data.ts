"use client";

import { useEffect, useState } from "react";
import { getActivity, getRoute, listActivities, listRoutes, subscribe } from "@/lib/db";

/** Charge une donnée IndexedDB et la recharge à chaque modification du store. */
function useStore<T>(store: "routes" | "activities", load: () => Promise<T>, deps: unknown[] = []) {
  const [state, setState] = useState<{ data: T | undefined; loading: boolean }>({ data: undefined, loading: true });
  useEffect(() => {
    let alive = true;
    const run = () =>
      load()
        .then((data) => alive && setState({ data, loading: false }))
        .catch(() => alive && setState({ data: undefined, loading: false }));
    run();
    const off = subscribe((s) => s === store && run());
    return () => { alive = false; off(); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);
  return state;
}

export const useRoutes = () => useStore("routes", listRoutes);
export const useActivities = () => useStore("activities", listActivities);
export const useRoute = (id: string | null) =>
  useStore("routes", () => (id ? getRoute(id) : Promise.resolve(undefined)), [id]);
export const useActivity = (id: string | null) =>
  useStore("activities", () => (id ? getActivity(id) : Promise.resolve(undefined)), [id]);
