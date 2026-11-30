import { useEffect, useState } from "react";
import { recordAppIssue } from "./error-report";
import { navigationPages, type PageKey } from "./navigation";

export type Favorite =
  | { kind: "page"; page: PageKey }
  | { kind: "building"; id: number; gameVersion: "brandweer" | "politie"; name: string };

const storageKey = "mks-favorites";
const enabledStorageKey = "mks-favorites-enabled";
const maximumFavorites = 3;
const pages = new Set<string>(["overview", "settings", "about", "rawResponses", ...navigationPages.map((page) => page.key)]);

function excessFavoritesMessage(count: number): string {
  return count > maximumFavorites
    ? `Je hebt ${count} favorieten opgeslagen. Het maximum is ${maximumFavorites}; verwijder eerst de extra favorieten.` : "";
}

function isPageKey(value: unknown): value is PageKey {
  return typeof value === "string" && pages.has(value);
}

export function favoriteKey(favorite: Favorite): string {
  return favorite.kind === "page" ? `page:${favorite.page}` : `building:${favorite.gameVersion}:${favorite.id}`;
}

export function parseFavorites(raw: string): Favorite[] {
  const value: unknown = JSON.parse(raw);
  if (!Array.isArray(value)) throw new Error("De opgeslagen favorieten zijn ongeldig.");
  const favorites = new Map<string, Favorite>();
  for (const entry of value) {
    const item: unknown = entry;
    let favorite: Favorite;
    if (typeof item !== "object" || item === null || !("kind" in item)) throw new Error("De opgeslagen favorieten zijn ongeldig.");
    if (item.kind === "page" && "page" in item && isPageKey(item.page)) {
      favorite = { kind: "page", page: item.page };
    } else if (item.kind === "building" && "id" in item && typeof item.id === "number" && Number.isSafeInteger(item.id) && item.id >= 0 &&
      "gameVersion" in item && (item.gameVersion === "brandweer" || item.gameVersion === "politie") &&
      "name" in item && typeof item.name === "string" && item.name.trim()) {
      favorite = { kind: "building", id: item.id, gameVersion: item.gameVersion, name: item.name };
    } else {
      throw new Error("De opgeslagen favorieten zijn ongeldig.");
    }
    favorites.set(favoriteKey(favorite), favorite);
  }
  return [...favorites.values()];
}

export function useFavorites() {
  const [favorites, setFavorites] = useState<Favorite[]>([]);
  const [error, setError] = useState("");
  const [ready, setReady] = useState(false);
  const [enabled, setEnabled] = useState(true);
  const [settingError, setSettingError] = useState("");
  const [settingsReady, setSettingsReady] = useState(false);
  useEffect(() => {
    try {
      const saved = localStorage.getItem(enabledStorageKey);
      if (saved !== null && saved !== "true" && saved !== "false") {
        throw new Error("De opgeslagen favorieteninstelling is ongeldig.");
      }
      setEnabled(saved !== "false");
    } catch (cause) {
      setSettingError(cause instanceof Error ? cause.message : "De favorieteninstelling kon niet worden geladen.");
    } finally {
      setSettingsReady(true);
    }
  }, []);
  useEffect(() => {
    try {
      const saved = localStorage.getItem(storageKey);
      if (saved !== null) {
        const stored = parseFavorites(saved);
        setFavorites(stored);
        setError(excessFavoritesMessage(stored.length));
      }
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "De favorieten konden niet worden geladen.");
    } finally {
      setReady(true);
    }
  }, []);
  useEffect(() => { if (error) recordAppIssue("Favorieten", error); }, [error]);
  useEffect(() => { if (settingError) recordAppIssue("Favorieteninstelling", settingError); }, [settingError]);

  function changeEnabled(value: boolean) {
    try {
      localStorage.setItem(enabledStorageKey, String(value));
      setEnabled(value);
      setSettingError("");
    } catch (cause) {
      setSettingError(cause instanceof Error ? cause.message : "De favorieteninstelling kon niet worden opgeslagen.");
    }
  }

  function toggle(favorite: Favorite) {
    const key = favoriteKey(favorite);
    const updated = favorites.some((item) => favoriteKey(item) === key)
      ? favorites.filter((item) => favoriteKey(item) !== key) : [...favorites, favorite];
    try {
      if (updated.length > maximumFavorites && updated.length > favorites.length) {
        throw new Error(`Je kunt maximaal ${maximumFavorites} favorieten opslaan, voor pagina's en gebouwen samen. Verwijder eerst een favoriet. Favorieten voor andere spelversies tellen ook mee.`);
      }
      const raw = JSON.stringify(updated);
      const validated = parseFavorites(raw);
      localStorage.setItem(storageKey, raw);
      setFavorites(validated);
      setError(excessFavoritesMessage(validated.length));
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "De favorieten konden niet worden opgeslagen.");
    }
  }
  return { favorites, error, ready, toggle, enabled, changeEnabled, settingError, settingsReady };
}

export function FavoriteButton({ name, selected, onClick, disabled = false }: {
  name: string; selected: boolean; onClick: () => void; disabled?: boolean;
}) {
  const label = `${name} ${selected ? "uit favorieten verwijderen" : "aan favorieten toevoegen"}`;
  return <button type="button" className={`favorite-button${selected ? " selected" : ""}`}
    aria-label={label} title={label} aria-pressed={selected} onClick={onClick} disabled={disabled}>
    <svg width="18" height="18" viewBox="0 0 24 24" fill={selected ? "currentColor" : "none"}
      stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round" aria-hidden="true">
      <path d="m12 3 2.8 5.7 6.2.9-4.5 4.4 1.1 6.2-5.6-3-5.6 3 1.1-6.2L3 9.6l6.2-.9L12 3Z" />
    </svg>
  </button>;
}
