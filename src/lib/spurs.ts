/**
 * Suppression des culs-de-sac d'une trace générée.
 *
 * Pour toucher un point de passage tombé à côté du réseau, le routeur fait souvent
 * un aller-retour par le même chemin. On repère ces bouts : la trace repasse au même
 * endroit (à moins de `close` m) après un détour dont le chemin du retour recouvre
 * celui de l'aller, et on coupe le détour.
 *
 * Autonome (aucun import) pour pouvoir être testé directement avec Node.
 */

type Pt = [number, number, ...unknown[]];

const R = 6371000;
const toRad = Math.PI / 180;

/** Distance approchée (équirectangulaire), suffisante à quelques mètres près. */
function dist(a: Pt, b: Pt) {
  const x = (b[1] - a[1]) * toRad * Math.cos(((a[0] + b[0]) / 2) * toRad);
  const y = (b[0] - a[0]) * toRad;
  return Math.hypot(x, y) * R;
}

function cumulative(pts: Pt[]) {
  const cum = [0];
  for (let i = 1; i < pts.length; i++) cum.push(cum[i - 1] + dist(pts[i - 1], pts[i]));
  return cum;
}

/**
 * Le détour i → j est-il un aller-retour ? Chaque point de l'aller doit avoir un point
 * du retour proche, à la distance de chemin attendue (le retour parcourt l'aller à l'envers).
 */
function isRetraced(pts: Pt[], cum: number[], i: number, j: number, close: number) {
  const half = (cum[j] - cum[i]) / 2;
  let checked = 0, matched = 0;
  for (let k = i + 1; k < j && cum[k] - cum[i] < half * 0.9; k++) {
    checked++;
    // point du retour à la même distance du point de demi-tour
    const target = cum[j] - (cum[k] - cum[i]);
    let ok = false;
    for (let m = j - 1; m > i && cum[m] >= target - 150; m--) {
      if (cum[m] <= target + 150 && dist(pts[k], pts[m]) < close * 1.5) { ok = true; break; }
    }
    if (ok) matched++;
  }
  return checked === 0 || matched / checked >= 0.7;
}

/**
 * Retire les allers-retours plus courts que `maxShare` de la trace (les grands
 * allers-retours, comme l'accès au départ d'une boucle en « raquette », sont gardés).
 */
export function trimSpurs<P extends Pt>(input: P[], { close = 20, minLength = 40, maxShare = 0.4 } = {}): P[] {
  let pts = input;
  let cum = cumulative(pts);
  const maxLength = cum[cum.length - 1] * maxShare;
  for (let i = 0; i < pts.length - 2; i++) {
    // le plus grand aller-retour qui part de i (englobe les petits)
    let cut = -1;
    for (let j = i + 2; j < pts.length && cum[j] - cum[i] <= maxLength; j++) {
      if (cum[j] - cum[i] >= minLength && dist(pts[i], pts[j]) < close && isRetraced(pts, cum, i, j, close)) cut = j;
    }
    if (cut > 0) {
      pts = [...pts.slice(0, i + 1), ...pts.slice(cut)];
      cum = cumulative(pts);
    }
  }
  return pts;
}
