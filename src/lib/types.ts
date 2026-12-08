/** Point brut stocké : [lat, lon, ele | null] */
export type RawPoint = [number, number, number | null];
/** Point enregistré : [lat, lon, ele | null, timestamp ms] */
export type RecPoint = [number, number, number | null, number];

export type ActivityType = "run" | "hike" | "ride";

export type Waypoint = { lat: number; lon: number; name: string };

export type Route = {
  id: string;
  name: string;
  createdAt: number;
  points: RawPoint[];
  waypoints: Waypoint[];
  distance: number;
  gain: number;
  loss: number;
  offline?: { basemap: string; tiles: number; bytes: number; at: number };
  /** dernière modification (ms), pour la synchronisation */
  updatedAt?: number;
};

export type Activity = {
  id: string;
  name: string;
  type: ActivityType;
  startedAt: number;
  endedAt: number;
  /** secondes en mouvement (hors pauses) */
  movingTime: number;
  elapsedTime: number;
  distance: number;
  gain: number;
  loss: number;
  maxSpeed: number;
  /** segments séparés par les pauses */
  segments: RecPoint[][];
  routeId?: string;
  routeName?: string;
  /** part de l'itinéraire suivi réalisée (0-1) */
  routeCompletion?: number;
  /** dernière modification (ms), pour la synchronisation */
  updatedAt?: number;
};
