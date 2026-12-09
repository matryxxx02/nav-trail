"use client";

/**
 * Marge haute sous la barre d'état (`--safe-top`).
 *
 * Installée sur l'écran d'accueil de l'iPhone, l'app dessine sous la barre d'état
 * (`black-translucent` + `viewport-fit=cover`) et s'appuie sur
 * `env(safe-area-inset-top)`. Certaines versions d'iOS 26 renvoient 0 alors que la
 * barre d'état recouvre la page : le haut de l'interface passe dessous, coupé et
 * flouté par iOS. Dans ce cas, on applique la hauteur de la barre d'état du modèle.
 */
function statusBarHeight(h: number) {
  if (h === 852 || h === 932) return 59; // Dynamic Island (14 Pro, 15, 16)
  if (h >= 874 && h !== 896 && h !== 926) return 62; // 16 Pro, 17, Air
  if (h >= 812) return 47; // encoche
  return 20; // bouton d'accueil
}

export function watchSafeTop() {
  const iphone = /iPhone|iPod/.test(navigator.userAgent);
  if (!iphone) return () => {};
  const probe = document.createElement("div");
  probe.style.cssText = "position:fixed;top:0;left:0;width:0;height:0;padding-top:env(safe-area-inset-top);visibility:hidden;pointer-events:none";
  document.body.appendChild(probe);
  const root = document.documentElement.style;

  const update = () => {
    const env = parseFloat(getComputedStyle(probe).paddingTop) || 0;
    const portrait = innerHeight > innerWidth;
    // la page occupe tout l'écran : rien au-dessus d'elle, donc la barre d'état la recouvre
    const underStatusBar = Math.abs(innerHeight - screen.height) < 2;
    if (!env && portrait && underStatusBar) root.setProperty("--safe-top", `${statusBarHeight(screen.height)}px`);
    else root.removeProperty("--safe-top");
  };

  update();
  addEventListener("resize", update);
  addEventListener("orientationchange", update);
  return () => {
    removeEventListener("resize", update);
    removeEventListener("orientationchange", update);
    probe.remove();
  };
}
