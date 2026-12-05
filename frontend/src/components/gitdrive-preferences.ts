"use client";

/* Profile display data and presentation preferences are still device-local:
   the backend exposes no preferences/profile endpoints yet. The canonical
   username always comes from the signed-in API session. See guide.md §13. */

import { useCallback, useEffect, useState } from "react";

export type DrivePreferences = {
  username: string;
  displayName: string;
  avatar: string;
  defaultPublic: boolean;
  hideThumbs: boolean;
};

export const DEFAULT_PREFERENCES: DrivePreferences = {
  username: "",
  displayName: "",
  avatar: "",
  defaultPublic: false,
  hideThumbs: false,
};

const KEY = "gitdrive-preferences";
const EVENT = "gitdrive-preferences-change";

function textOr(value: unknown, fallback: string) {
  return typeof value === "string" && value.trim() ? value : fallback;
}

function readPreferences(): DrivePreferences {
  try {
    const value: unknown = JSON.parse(localStorage.getItem(KEY) || "{}");
    if (!value || typeof value !== "object") return DEFAULT_PREFERENCES;
    const data = value as Record<string, unknown>;
    const username = textOr(data["username"], DEFAULT_PREFERENCES.username);
    return {
      username,
      displayName: textOr(data["displayName"], username),
      avatar: typeof data["avatar"] === "string" ? data["avatar"] : "",
      defaultPublic: data["defaultPublic"] === true,
      hideThumbs: data["hideThumbs"] === true,
    };
  } catch {
    return DEFAULT_PREFERENCES;
  }
}

function writePreferences(value: DrivePreferences) {
  localStorage.setItem(KEY, JSON.stringify(value));
  window.dispatchEvent(new Event(EVENT));
}

export function loadPreferences(): DrivePreferences {
  return readPreferences();
}

/** Keep the local profile keyed to the account the server just authenticated. */
export function adoptSessionUser(username: string) {
  if (typeof window === "undefined") return;
  const current = readPreferences();
  if (current.username === username) return;
  writePreferences({ username, displayName: username, avatar: "", defaultPublic: current.defaultPublic, hideThumbs: current.hideThumbs });
}

export function clearPreferencesUser() {
  if (typeof window === "undefined") return;
  writePreferences(DEFAULT_PREFERENCES);
}

/** The backend username rule: 3-24 lowercase letters, numbers, or underscores. */
export function isUsernameFormatValid(username: string) {
  return /^[a-z0-9_]{3,24}$/i.test(username.trim());
}

export function useDrivePreferences() {
  const [preferences, setPreferences] = useState(DEFAULT_PREFERENCES);
  useEffect(() => {
    const sync = () => setPreferences(readPreferences());
    sync();
    window.addEventListener(EVENT, sync);
    return () => window.removeEventListener(EVENT, sync);
  }, []);
  const savePreferences = useCallback((value: DrivePreferences) => {
    writePreferences(value);
  }, []);
  return { preferences, savePreferences };
}
