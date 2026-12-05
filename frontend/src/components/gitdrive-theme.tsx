"use client";

/* Theme is device-only until the backend exposes account preferences.
   See guide.md §13.2. */

import { useCallback, useEffect, useState } from "react";

export { THEME_INIT_SCRIPT } from "./theme-init";

export const PALETTES = [
  { id: "graphite", label: "Graphite", hue: 260, swatch: "#8E9099" },
  { id: "sky", label: "Sky", hue: 245, swatch: "#8FB4E8" },
  { id: "dusk", label: "Dusk", hue: 290, swatch: "#B6A4E0" },
  { id: "moss", label: "Moss", hue: 150, swatch: "#9CC4A4" },
  { id: "clay", label: "Clay", hue: 45, swatch: "#E0AE8E" },
  { id: "bloom", label: "Bloom", hue: 350, swatch: "#E5A3B8" },
  { id: "cyan", label: "Cyan", hue: 205, swatch: "#7CCFE0" },
  { id: "teal", label: "Teal", hue: 180, swatch: "#7FC8B8" },
  { id: "amber", label: "Amber", hue: 75, swatch: "#E6C17A" },
  { id: "ember", label: "Ember", hue: 30, swatch: "#E89A7E" },
  { id: "citrus", label: "Citrus", hue: 116, swatch: "#B6C96A" },
] as const;

export type PaletteId = (typeof PALETTES)[number]["id"];
export type ThemeMode = "light" | "dark" | "beige" | "mud" | "amoled";
type ThemeState = { palette: PaletteId; mode: ThemeMode };

const KEY = "gitdrive-theme";
const EVENT = "gitdrive-theme-change";

function read(): ThemeState {
  // Account preferences are not exposed by the backend yet; see guide.md §13.2.
  try {
    const t = JSON.parse(window.localStorage.getItem(KEY) || "{}");
    const palette = PALETTES.find((x) => x.id === t["palette"])?.id ?? "graphite";
    const allowedModes: ThemeMode[] = ["light", "dark", "amoled", "beige", "mud"];
    const savedMode = t["mode"] === "system" ? "dark" : t["mode"];
    const mode = allowedModes.includes(savedMode) ? savedMode as ThemeMode : "dark";
    return { palette, mode };
  } catch {
    return { palette: "graphite", mode: "dark" };
  }
}

function apply({ palette, mode }: ThemeState) {
  const dark = mode === "dark" || mode === "mud" || mode === "amoled";
  const root = document.documentElement;
  root.dataset["palette"] = palette;
  root.dataset["mode"] = mode === "beige" || mode === "mud" || mode === "amoled" ? mode : "";
  root.classList.toggle("dark", dark);
}

export function useTheme() {
  const [state, setState] = useState<ThemeState>({ palette: "graphite", mode: "dark" });
  const [dark, setDark] = useState(true);

  useEffect(() => {
    const sync = () => { const s = read(); setState(s); setDark(document.documentElement.classList.contains("dark")); };
    sync();
    window.addEventListener(EVENT, sync);
    return () => { window.removeEventListener(EVENT, sync); };
  }, []);

  const update = useCallback((patch: Partial<ThemeState>) => {
    const next = { ...read(), ...patch };
    // Persisted locally until account preferences exist (guide.md §13.2).
    window.localStorage.setItem(KEY, JSON.stringify(next));
    apply(next);
    window.dispatchEvent(new Event(EVENT));
  }, []);

  return {
    ...state,
    dark,
    setPalette: (palette: PaletteId) => update({ palette }),
    setMode: (mode: ThemeMode) => update({ mode }),
    toggleDark: () => update({ mode: document.documentElement.classList.contains("dark") ? "light" : "dark" }),
  };
}
