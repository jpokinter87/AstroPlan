/** Barres système d'Android selon le thème (sans effet dans un navigateur). */
import { Capacitor, SystemBars, SystemBarsStyle } from "@capacitor/core";
import type { ResolvedTheme } from "@shared/utils/theme";
import { systemBarsFor } from "./logic";

export function applySystemBars(theme: ResolvedTheme): void {
  if (!Capacitor.isNativePlatform()) return;
  const { hidden, style } = systemBarsFor(theme);
  if (hidden) {
    void SystemBars.hide();
  } else {
    void SystemBars.show().then(() =>
      SystemBars.setStyle({ style: style as SystemBarsStyle }),
    );
  }
}

/** Plein écran sans barres (viseur d'horizon). */
export function hideSystemBars(): void {
  if (Capacitor.isNativePlatform()) void SystemBars.hide();
}
