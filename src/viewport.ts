/**
 * Installed on an iPhone, the app should fill the screen edge to edge. iOS doesn't always agree: with a
 * translucent status bar the viewport (and, on some versions, the viewport units too) can come out
 * shorter than the screen, leaving an empty black strip at the bottom. Installed and full screen, the
 * screen's own height is the one number that's always right, so the app takes that.
 */
export const standalone =
  matchMedia("(display-mode: standalone)").matches || (navigator as Navigator & { standalone?: boolean }).standalone === true;

const isIOS = /iPhone|iPad|iPod/i.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
const hasHomeIndicator = isIOS && Math.max(screen.width, screen.height) >= 812;

export function safeBottomFloor() {
  if (!standalone || !hasHomeIndicator) return 0;
  return matchMedia("(orientation: portrait)").matches ? 34 : 21;
}

function fit() {
  const root = document.documentElement;
  const portrait = matchMedia("(orientation: portrait)").matches;
  const [short, long] = [Math.min(screen.width, screen.height), Math.max(screen.width, screen.height)];
  // Only when the app has the whole screen: an iPad window in split view is narrower than the screen.
  const fullScreen = Math.abs(innerWidth - (portrait ? short : long)) <= 2;
  if (!standalone || !fullScreen) {
    root.style.removeProperty("--app-height");
    root.style.removeProperty("--safe-bottom-floor");
    return;
  }
  root.style.setProperty("--app-height", `${Math.max(innerHeight, portrait ? long : short)}px`);
  // iOS standalone PWAs can occasionally report env(safe-area-inset-bottom) as 0px on launch;
  // keep a hardware floor for Face ID / Dynamic Island iPhones so bottom controls clear the home bar.
  const floor = safeBottomFloor();
  if (floor) root.style.setProperty("--safe-bottom-floor", `${floor}px`);
  else root.style.removeProperty("--safe-bottom-floor");
}

document.documentElement.classList.toggle("standalone", standalone);
fit();
addEventListener("resize", fit);
screen.orientation?.addEventListener("change", fit);
