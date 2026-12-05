"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { createPortal } from "react-dom";
import { Children, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { adoptSessionUser, clearPreferencesUser, isUsernameFormatValid, useDrivePreferences } from "./gitdrive-preferences";
import { MaterialProgress, PdfPreview } from "./gitdrive-media";
import { applyVisibleOrder, folderCapacity, rangeSelection, reorderItems } from "./gitdrive-order";
import { PALETTES, useTheme, type ThemeMode } from "./gitdrive-theme";
import * as api from "@/lib/api";
import { ApiError, AUTH_EXPIRED_EVENT, type ApiNode, type ApiSpace, type ApiUser, type SharedInfo, type SharedItem } from "@/lib/api";

const CLOUDS = "/gitdrive-clouds.png";
const CLOUD_ICON = "/gitdrive-icon.svg";

export { CLOUD_ICON };

/* The API is the source of truth. The only browser persistence left is the
   bearer token plus device-local presentation preferences (see guide.md §13). */
type SessionState = { ready: boolean; signedIn: boolean; user: ApiUser | null };
const sessionStore = createStore<SessionState>({ ready: false, signedIn: false, user: null });
let sessionPromise: Promise<void> | null = null;

function ensureSession() {
  if (sessionPromise) return sessionPromise;
  sessionPromise = (async () => {
    if (!api.getToken()) {
      sessionStore.set({ ready: true, signedIn: false, user: null });
      return;
    }
    try {
      const user = await api.me();
      adoptSessionUser(user.username);
      sessionStore.set({ ready: true, signedIn: true, user });
    } catch {
      api.setToken(null);
      sessionStore.set({ ready: true, signedIn: false, user: null });
    }
  })();
  return sessionPromise;
}

function useSession() {
  useEffect(() => { void ensureSession(); }, []);
  return useStore(sessionStore, { ready: false, signedIn: false, user: null });
}

function applyAuth(result: api.AuthResponse) {
  api.setToken(result.token);
  adoptSessionUser(result.user.username);
  sessionPromise = Promise.resolve();
  sessionStore.set({ ready: true, signedIn: true, user: result.user });
  driveLoaded = false;
  driveUser = null;
}

export async function signInAccount(username: string, password: string) {
  const result = await api.login(username, password);
  applyAuth(result);
  return result.user;
}

export async function signUpAccount(username: string, password: string, email: string) {
  const result = await api.signup(username, password, email);
  applyAuth(result);
  return result.user;
}

export function signOut() {
  api.setToken(null);
  clearPreferencesUser();
  sessionPromise = Promise.resolve();
  sessionStore.set({ ready: true, signedIn: false, user: null });
  driveLoaded = false;
  driveUser = null;
  driveStore.set(EMPTY_DRIVE_STATE);
  spacesStore.set([]);
  driveStatusStore.set({ loading: false, error: "" });
}

if (typeof window !== "undefined") {
  window.addEventListener(AUTH_EXPIRED_EVENT, () => {
    sessionStore.set({ ready: true, signedIn: false, user: null });
    driveLoaded = false;
    driveUser = null;
    driveStore.set(EMPTY_DRIVE_STATE);
    spacesStore.set([]);
    driveStatusStore.set({ loading: false, error: "Your session expired. Please sign in again." });
  });
}

export function Icon({ name, size = 24, fill = false, className }: { name: string; size?: number; fill?: boolean; className?: string }) {
  return (
    <span aria-hidden="true" className={cn("msr", fill && "msr-fill", className)} style={{ fontSize: size }}>
      {name}
    </span>
  );
}

function M3({ className, children, ...rest }: React.ComponentProps<typeof Button>) {
  return (
    <Button variant="material" size="material" className={cn("m3 glow", className)} {...rest}>
      {children}
    </Button>
  );
}

/** Clipboard writes can reject (no permission, insecure context); the toast still tells the user what happened. */
function copyText(text: string) {
  try { void navigator.clipboard?.writeText(text)?.catch(() => {}); } catch { /* clipboard unavailable */ }
}

/* Pointer light: every .glow element lights up from the side nearest the pointer,
   fading in as the pointer approaches, so the highlight never appears at random. */
let glowInstalled = false;
function useGlow() {
  useEffect(() => {
    if (glowInstalled) return;
    glowInstalled = true;
    let frame = 0;
    let x = 0;
    let y = 0;
    const paint = () => {
      frame = 0;
      document.querySelectorAll<HTMLElement>(".glow").forEach((el) => {
        const r = el.getBoundingClientRect();
        const cx = Math.min(Math.max(x, r.left), r.right);
        const cy = Math.min(Math.max(y, r.top), r.bottom);
        const dist = Math.hypot(x - cx, y - cy);
        const a = Math.max(0, 1 - dist / 90);
        el.style.setProperty("--mx", `${cx - r.left}px`);
        el.style.setProperty("--my", `${cy - r.top}px`);
        el.style.setProperty("--ga", a.toFixed(2));
      });
    };
    window.addEventListener("pointermove", (e) => { x = e.clientX; y = e.clientY; if (!frame) frame = requestAnimationFrame(paint); }, { passive: true });
  }, []);
}

/* ---------------- Folder glyph (glass) ---------------- */

export const FOLDER_COLORS = [
  { id: "sky", label: "Sky", value: "#8FB4E8" },
  { id: "dusk", label: "Dusk", value: "#B6A4E0" },
  { id: "moss", label: "Moss", value: "#9CC4A4" },
  { id: "clay", label: "Clay", value: "#E0AE8E" },
  { id: "bloom", label: "Bloom", value: "#E5A3B8" },
  { id: "slate", label: "Slate", value: "#9AA0AD" },
] as const;

export function randomFolderColor(random = Math.random()) {
  const index = Math.min(FOLDER_COLORS.length - 1, Math.floor(Math.max(0, random) * FOLDER_COLORS.length));
  return (FOLDER_COLORS[index] ?? FOLDER_COLORS[0]).value;
}

export function FolderGlyph({ color, papers = 3, open = false, size = 1, className }: { color: string; papers?: number; open?: boolean; size?: number; className?: string }) {
  return (
    <span className={cn("folder", open && "is-open", className)} style={{ "--folder": color, "--fs": size } as CSSProperties} aria-hidden="true">
      <span className="folder-back" />
      {Array.from({ length: Math.min(3, Math.max(0, papers)) }).map((_, i) => (
        <span key={i} className="folder-paper" style={{ "--i": i } as CSSProperties} />
      ))}
      <span className="folder-front" />
    </span>
  );
}

/* ---------------- Data ---------------- */

type Kind = "image" | "pdf" | "text" | "code" | "archive" | "doc" | "sheet" | "slide" | "media" | "other";
type Visibility = "private" | "public";
type SpaceType = "private" | "public" | "shared";
type SpaceRole = "viewer" | "editor" | "owner";

type Folder = {
  id: string; name: string; color: string; parent: string | null; trashed?: boolean; starred?: boolean;
  visibility: Visibility; when: number; space?: string; spaceType?: SpaceType; synthetic?: boolean;
  role?: SpaceRole; owner?: string; member_count?: number; shareToken?: string; editable?: boolean;
};
type FileItem = {
  id: string; name: string; kind: Kind; bytes: number; parent: string | null; owner: string; visibility: Visibility;
  when: number; starred?: boolean; trashed?: boolean; src?: string; content?: string; ratio?: number; mime?: string;
  space?: string; spaceType?: SpaceType; role?: SpaceRole; shareToken?: string; editable?: boolean;
};
type DriveState = { folders: Folder[]; files: FileItem[] };
type DriveStatus = { loading: boolean; error: string };

const day = 86400000;
export const EMPTY_DRIVE_STATE: DriveState = { folders: [], files: [] };

/* Folder colors are presentation-only; the API stores no color column. Keep
   them in a small device map keyed by node id and fall back to a stable hash. */
const FOLDER_COLOR_KEY = "gitdrive-folder-colors";
function readFolderColors(): Record<string, string> {
  try {
    const value: unknown = JSON.parse(localStorage.getItem(FOLDER_COLOR_KEY) || "{}");
    return value && typeof value === "object" ? value as Record<string, string> : {};
  } catch { return {}; }
}
export function folderColorFor(id: string) {
  const saved = readFolderColors()[id];
  if (saved) return saved;
  let hash = 0;
  for (let index = 0; index < id.length; index += 1) hash = (hash * 31 + id.charCodeAt(index)) >>> 0;
  return (FOLDER_COLORS[hash % FOLDER_COLORS.length] ?? FOLDER_COLORS[0]).value;
}
function rememberFolderColor(id: string, color: string) {
  try {
    const colors = readFolderColors();
    colors[id] = color;
    localStorage.setItem(FOLDER_COLOR_KEY, JSON.stringify(colors));
  } catch { /* storage may be unavailable */ }
}

function isoMs(value: string | null | undefined, fallback = Date.now()) {
  if (!value) return fallback;
  const parsed = Date.parse(value);
  return Number.isFinite(parsed) ? parsed : fallback;
}

export function areFoldersCompact(count: number, capacity = 6) {
  return count > capacity;
}

/* Drive, uploads and toasts live in small module stores so every screen (including
   Settings) shares one New menu and one upload queue. */
function createStore<T>(initial: T) {
  let value = initial;
  const subs = new Set<() => void>();
  return {
    get: () => value,
    set: (next: T | ((v: T) => T)) => {
      value = typeof next === "function" ? (next as (v: T) => T)(value) : next;
      subs.forEach((s) => s());
    },
    subscribe: (s: () => void) => { subs.add(s); return () => { subs.delete(s); }; },
  };
}
function useStore<T>(store: ReturnType<typeof createStore<T>>, fallback: T) {
  const [v, setV] = useState<T>(fallback);
  useEffect(() => { setV(store.get()); return store.subscribe(() => setV(store.get())); }, [store]);
  return v;
}

const spacesStore = createStore<ApiSpace[]>([]);
const driveStatusStore = createStore<DriveStatus>({ loading: false, error: "" });
let driveLoaded = false;
let driveUser: string | null = null;
const driveStore = createStore<DriveState>(EMPTY_DRIVE_STATE);
const setDrive = driveStore.set;

function syntheticSpaceId(spaceId: string) { return `space:${spaceId}`; }

function nodeToFolder(node: ApiNode, username: string): Folder {
  const space = spacesStore.get().find((item) => item.id === node.space);
  const editable = space?.type === "public" ? node.owner === username : space?.role !== "viewer";
  return {
    id: node.id, name: node.name, color: folderColorFor(node.id),
    parent: node.parent ?? (space?.type === "shared" ? syntheticSpaceId(node.space) : null),
    trashed: Boolean(node.trashed_at), starred: node.starred,
    visibility: node.shared || space?.type === "public" ? "public" : "private",
    when: isoMs(node.updated_at ?? node.created_at),
    space: node.space, editable,
    ...(space ? { spaceType: space.type, role: space.role } : {}),
  };
}

function nodeToFile(node: ApiNode, username: string): FileItem {
  const space = spacesStore.get().find((item) => item.id === node.space);
  const editable = space?.type === "public" ? node.owner === username : space?.role !== "viewer";
  return {
    id: node.id, name: node.name, kind: kindOfName(node.name, node.mime ?? ""), bytes: node.size,
    parent: node.parent ?? (space?.type === "shared" ? syntheticSpaceId(node.space) : null),
    owner: node.owner === username ? "You" : node.owner ?? "GitDrive",
    visibility: node.shared || space?.type === "public" ? "public" : "private",
    when: isoMs(node.updated_at ?? node.created_at),
    starred: node.starred, trashed: Boolean(node.trashed_at), space: node.space, editable,
    ...(node.mime ? { mime: node.mime } : {}),
    ...(space ? { spaceType: space.type, role: space.role } : {}),
  };
}

/** A public folder (or a node in the public space) grants read access to its subtree. */
function propagatePublic(state: DriveState): DriveState {
  const children = new Map<string, string[]>();
  const folders = new Set<string>();
  const publicIds = new Set<string>();
  for (const folder of state.folders) {
    folders.add(folder.id);
    if (folder.parent) children.set(folder.parent, [...(children.get(folder.parent) ?? []), folder.id]);
    if (folder.visibility === "public") publicIds.add(folder.id);
  }
  for (const file of state.files) {
    if (file.parent) children.set(file.parent, [...(children.get(file.parent) ?? []), file.id]);
    if (file.visibility === "public") publicIds.add(file.id);
  }
  const queue = [...publicIds].filter((id) => folders.has(id));
  while (queue.length) {
    const id = queue.shift();
    if (!id) continue;
    for (const child of children.get(id) ?? []) {
      if (publicIds.has(child)) continue;
      publicIds.add(child);
      if (folders.has(child)) queue.push(child);
    }
  }
  return {
    folders: state.folders.map((folder) => publicIds.has(folder.id) ? { ...folder, visibility: "public" } : folder),
    files: state.files.map((file) => publicIds.has(file.id) ? { ...file, visibility: "public" } : file),
  };
}

async function loadAllNodes(spaceId: string): Promise<ApiNode[]> {
  const seen = new Map<string, ApiNode>();
  const root = await api.listNodes(spaceId, "root", false);
  root.nodes.forEach((node) => seen.set(node.id, node));
  const queue = root.nodes.filter((node) => node.type === "folder").map((node) => node.id);
  while (queue.length) {
    const batch = queue.splice(0, 6);
    const results = await Promise.all(batch.map((id) => api.listNodes(spaceId, id, false)));
    for (const result of results) {
      for (const node of result.nodes) {
        if (seen.has(node.id)) continue;
        seen.set(node.id, node);
        if (node.type === "folder") queue.push(node.id);
      }
    }
  }
  // One flat call returns every trashed node in the space, including nested ones.
  const trashed = await api.listNodes(spaceId, "root", true);
  trashed.nodes.forEach((node) => seen.set(node.id, node));
  return [...seen.values()];
}

function stateFromSpaces(spaces: ApiSpace[], nodes: ApiNode[], username: string): DriveState {
  const folders: Folder[] = [];
  const files: FileItem[] = [];
  for (const space of spaces) {
    if (space.type !== "shared") continue;
    folders.push({
      id: syntheticSpaceId(space.id), name: space.name, color: folderColorFor(syntheticSpaceId(space.id)),
      parent: null, visibility: "private", when: isoMs(space.created_at), space: space.id, spaceType: "shared",
      synthetic: true, role: space.role, owner: space.owner ?? "GitDrive", member_count: space.member_count,
      editable: space.role !== "viewer",
    });
  }
  for (const node of nodes) {
    // The public space is global; this screen only manages the signed-in user's uploads.
    if (node.space === spaces.find((space) => space.type === "public")?.id && node.owner !== username) continue;
    if (node.type === "folder") folders.push(nodeToFolder(node, username));
    else files.push(nodeToFile(node, username));
  }
  return propagatePublic({ folders, files });
}

async function loadDriveFromApi(user: ApiUser) {
  driveStatusStore.set({ loading: true, error: "" });
  try {
    const spaces = await api.listSpaces();
    spacesStore.set(spaces);
    const nodeLists = await Promise.all(spaces.map((space) => loadAllNodes(space.id)));
    driveStore.set(stateFromSpaces(spaces, nodeLists.flat(), user.username));
    driveStatusStore.set({ loading: false, error: "" });
  } catch (error) {
    driveStatusStore.set({ loading: false, error: error instanceof Error ? error.message : "Could not load your drive" });
    throw error;
  }
}

async function ensureDrive() {
  const user = sessionStore.get().user;
  if (!user) {
    driveStore.set(EMPTY_DRIVE_STATE);
    driveLoaded = false;
    driveUser = null;
    return;
  }
  if (driveLoaded && driveUser === user.username) return;
  driveLoaded = true;
  driveUser = user.username;
  try {
    await loadDriveFromApi(user);
  } catch {
    driveLoaded = false;
    driveUser = null;
  }
}

/** Re-fetch every accessible space; used after uploads, space changes, and invites. */
export async function refreshDrive() {
  const user = sessionStore.get().user;
  if (!user) return;
  driveLoaded = true;
  driveUser = user.username;
  await loadDriveFromApi(user);
}

/** Re-fetch one space and splice its nodes into the current drive state. */
async function refreshSpace(spaceId: string) {
  const user = sessionStore.get().user;
  if (!user || !spaceId) return;
  const nodes = await loadAllNodes(spaceId);
  const publicSpace = spacesStore.get().find((space) => space.type === "public")?.id;
  const visible = nodes.filter((node) => node.space !== publicSpace || node.owner === user.username);
  const folders = visible.filter((node) => node.type === "folder").map((node) => nodeToFolder(node, user.username));
  const files = visible.filter((node) => node.type === "file").map((node) => nodeToFile(node, user.username));
  setDrive((state) => propagatePublic({
    folders: [...state.folders.filter((folder) => folder.space !== spaceId || folder.synthetic), ...folders],
    files: [...state.files.filter((file) => file.space !== spaceId), ...files],
  }));
}

function useDrive() {
  useEffect(() => {
    void ensureDrive();
    return sessionStore.subscribe(() => { void ensureDrive(); });
  }, []);
  return useStore(driveStore, EMPTY_DRIVE_STATE);
}

type Upload = { id: string; name: string; progress: number; done: boolean };
const uploadStore = createStore<Upload[]>([]);
const toastStore = createStore("");
let toastTimer: number | undefined;
function toast(m: string) {
  toastStore.set(m);
  window.clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => toastStore.set(""), 2800);
}
let uploadTarget: string | null = null;

function privateSpaceId() {
  return spacesStore.get().find((space) => space.type === "private")?.id ?? null;
}
function publicSpaceId() {
  return spacesStore.get().find((space) => space.type === "public")?.id ?? null;
}

/** Space that owns the current folder context (synthetic shared-space roots included). */
function spaceForTarget(targetParent: string | null): string | null {
  if (targetParent?.startsWith("space:")) return targetParent.slice("space:".length);
  if (targetParent) return driveStore.get().folders.find((folder) => folder.id === targetParent)?.space ?? null;
  return privateSpaceId();
}

function targetParentForApi(targetParent: string | null): string | null {
  return targetParent?.startsWith("space:") ? null : targetParent;
}

function defaultUploadTarget() {
  return uploadTarget;
}

const EXT: [RegExp, Kind][] = [
  [/\.(png|jpe?g|gif|webp|avif|svg|bmp)$/i, "image"],
  [/\.pdf$/i, "pdf"],
  [/\.(zip|rar|7z|tar|gz|tgz)$/i, "archive"],
  [/\.(docx?|odt|rtf|pages)$/i, "doc"],
  [/\.(xlsx?|csv|ods|numbers)$/i, "sheet"],
  [/\.(pptx?|key|odp)$/i, "slide"],
  [/\.(mp3|wav|flac|m4a|mp4|mov|webm|mkv)$/i, "media"],
  [/\.(ts|tsx|js|jsx|py|go|rs|java|c|cpp|h|json|css|html|sh|rb|yml|yaml|toml)$/i, "code"],
  [/\.(txt|md|log)$/i, "text"],
];
export function kindOfName(name: string, type = ""): Kind {
  if (type.startsWith("image/")) return "image";
  if (type.startsWith("video/") || type.startsWith("audio/")) return "media";
  const hit = EXT.find(([re]) => re.test(name));
  return hit ? hit[1] : "other";
}

const KIND_META: Record<Kind, { icon: string; label: string; hue: number }> = {
  image: { icon: "image", label: "Image", hue: 250 },
  pdf: { icon: "picture_as_pdf", label: "PDF", hue: 25 },
  text: { icon: "description", label: "Note", hue: 260 },
  code: { icon: "code", label: "Code", hue: 290 },
  archive: { icon: "folder_zip", label: "Archive", hue: 70 },
  doc: { icon: "article", label: "Document", hue: 240 },
  sheet: { icon: "table_chart", label: "Sheet", hue: 150 },
  slide: { icon: "slideshow", label: "Slides", hue: 45 },
  media: { icon: "play_circle", label: "Media", hue: 340 },
  other: { icon: "draft", label: "File", hue: 260 },
};

async function uploadOne(space: string, parent: string | null, file: File, visibility: Visibility, signal?: AbortSignal, onProgress?: (written: number) => void) {
  const node = await api.uploadFile(space, parent, file, onProgress, signal);
  if (visibility === "public" && space !== publicSpaceId()) {
    // The backend has no per-upload share flag; create the link right after the bytes land.
    await api.createShare(node.id).catch(() => {});
  }
  return node;
}

const uploadControllers = new Map<string, AbortController>();
function cancelUploads() {
  uploadControllers.forEach((controller) => controller.abort());
  uploadControllers.clear();
  uploadStore.set([]);
}

function trackUpload(name: string, process: (signal: AbortSignal, report: (fraction: number) => void) => Promise<void>) {
  const id = `q-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
  const controller = new AbortController();
  uploadControllers.set(id, controller);
  uploadStore.set((items) => [...items, { id, name, progress: 0, done: false }]);
  // Show the queue before local processing; progress never pretends to be a remote transfer.
  window.setTimeout(() => {
    if (controller.signal.aborted) return;
    const report = (fraction: number) => {
      const progress = Math.min(99, Math.round(fraction * 100));
      uploadStore.set((items) => items.map((item) => item.id === id && progress > item.progress ? { ...item, progress } : item));
    };
    void process(controller.signal, report).then(() => {
      if (controller.signal.aborted) return;
      uploadStore.set((items) => items.map((item) => item.id === id ? { ...item, progress: 100, done: true } : item));
    }).catch(() => {
      if (!controller.signal.aborted) toast(`Could not upload ${name}. Try again.`);
    }).finally(() => {
      uploadControllers.delete(id);
      window.setTimeout(() => uploadStore.set((items) => items.filter((item) => item.id !== id)), 1400);
    });
  }, 50);
}

function uploadFiles(list: FileList | File[], visibility: Visibility, targetParent?: string | null) {
  const parent = targetParent === undefined ? defaultUploadTarget() : targetParent;
  const space = spaceForTarget(parent);
  if (!space) { toast("Open a space before uploading"); return; }
  const apiParent = targetParentForApi(parent);
  Array.from(list).forEach((file) => trackUpload(file.name, async (signal, report) => {
    await uploadOne(space, apiParent, file, visibility, signal, (written) => report(file.size ? written / file.size : 1));
    await refreshSpace(space);
  }));
}

type DroppedFile = File & { gdPath?: string };
function filePath(file: File) {
  return (file as DroppedFile).gdPath || file.webkitRelativePath || file.name;
}

/** Folder upload keeps the picked folder's tree: the API creates one folder per path segment. */
function uploadFolder(list: FileList | File[], visibility: Visibility, targetParent?: string | null) {
  const arr = Array.from(list);
  if (!arr.length) return;
  const base = targetParent === undefined ? defaultUploadTarget() : targetParent;
  const space = spaceForTarget(base);
  if (!space) { toast("Open a space before uploading"); return; }
  const baseParent = targetParentForApi(base);
  const top = (arr[0] ? filePath(arr[0]) : "Folder").split("/")[0] ?? "Folder";
  trackUpload(top, async (signal, report) => {
    const total = arr.reduce((sum, file) => sum + file.size, 0) || 1;
    let stored = 0;
    let failed = 0;
    const folderIds = new Map<string, string | null>();
    const ensure = async (path: string): Promise<string | null> => {
      if (!path) return baseParent;
      const known = folderIds.get(path);
      if (known !== undefined) return known;
      const id = (await api.ensureFolders(space, baseParent, path)).id;
      folderIds.set(path, id);
      return id;
    };
    for (const file of arr) {
      if (signal.aborted) break;
      try {
        const rel = filePath(file);
        const dir = rel.split("/").slice(0, -1).join("/");
        const parent = await ensure(dir);
        await uploadOne(space, parent, file, visibility, signal, (written) => report((stored + written) / total));
      } catch { failed += 1; }
      stored += file.size;
      report(stored / total);
    }
    await refreshSpace(space);
    if (failed && !signal.aborted) toast(`${failed} ${failed === 1 ? "file" : "files"} in ${top} could not be uploaded`);
    if (!signal.aborted) toast(`${top} uploaded with ${arr.length} ${arr.length === 1 ? "file" : "files"}`);
  });
}

async function readDroppedEntry(entry: FileSystemEntry, path = entry.name): Promise<DroppedFile[]> {
  if (entry.isFile) {
    const file = await new Promise<File>((resolve, reject) => (entry as FileSystemFileEntry).file(resolve, reject));
    Object.defineProperty(file, "gdPath", { value: path });
    return [file as DroppedFile];
  }
  if (!entry.isDirectory) return [];
  const reader = (entry as FileSystemDirectoryEntry).createReader();
  const children: FileSystemEntry[] = [];
  while (true) {
    const batch = await new Promise<FileSystemEntry[]>((resolve, reject) => reader.readEntries(resolve, reject));
    if (!batch.length) break;
    children.push(...batch);
  }
  const nested = await Promise.all(children.map((child) => readDroppedEntry(child, `${path}/${child.name}`)));
  return nested.flat();
}

/** Browser folder drops expose entries rather than webkitRelativePath, so walk them first. */
async function uploadDroppedItems(data: DataTransfer, visibility: Visibility, targetParent?: string | null) {
  const entries = Array.from(data.items).filter((item) => item.kind === "file").map((item) => item.webkitGetAsEntry?.()).filter((entry): entry is FileSystemEntry => !!entry);
  if (!entries.length) {
    uploadFiles(data.files, visibility, targetParent);
    return;
  }
  try {
    const files = (await Promise.all(entries.map((entry) => readDroppedEntry(entry)))).flat();
    if (!files.length) { toast("No files found in that drop"); return; }
    if (files.some((file) => filePath(file).includes("/"))) uploadFolder(files, visibility, targetParent);
    else uploadFiles(files, visibility, targetParent);
  } catch {
    toast("That folder could not be read");
  }
}

async function extractZip(f: FileItem) {
  if (!f.space) { toast("This file has no space"); return; }
  try {
    const { job_id } = await api.extractNode(f.id);
    toast("Extracting archive…");
    for (let attempt = 0; attempt < 300; attempt += 1) {
      const job = await api.jobStatus(job_id);
      if (job.status === "done") {
        await refreshSpace(f.space);
        const count = Math.max(0, job.total - job.skipped);
        toast(`Extracted ${count} ${count === 1 ? "file" : "files"}`);
        return;
      }
      if (job.status === "error") { toast(job.error ?? "That zip could not be opened"); return; }
      await new Promise((resolve) => window.setTimeout(resolve, 1000));
    }
    toast("Extraction is taking longer than expected. Check again in a moment.");
  } catch (error) {
    toast(error instanceof Error ? error.message : "That zip could not be opened");
  }
}

/** Signed URLs are short-lived; cache the resolved media source per node. */
const previewDataCache = new Map<string, { src?: string; content?: string }>();
const previewDataInflight = new Map<string, Promise<{ src?: string; content?: string }>>();

async function loadPreviewData(f: FileItem): Promise<{ src?: string; content?: string }> {
  const cached = previewDataCache.get(f.id);
  if (cached) return cached;
  const inflight = previewDataInflight.get(f.id);
  if (inflight) return inflight;
  const promise = (async () => {
    const { url } = await api.signedUrl(f.id, false);
    let data: { src?: string; content?: string } = {};
    if (f.kind === "text" || f.kind === "code") {
      const response = await fetch(url);
      if (!response.ok) throw new Error("Could not load this file");
      data = { content: (await response.text()).slice(0, 200000) };
    } else if (f.kind === "image" || f.kind === "pdf" || f.kind === "media") {
      data = { src: url };
    }
    previewDataCache.set(f.id, data);
    return data;
  })();
  previewDataInflight.set(f.id, promise);
  try { return await promise; } finally { previewDataInflight.delete(f.id); }
}

function triggerDownload(url: string) {
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.rel = "noopener";
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
}

function fmtBytes(n: number) {
  if (n === 0) return "0 KB";
  if (n >= 1e9) return `${(n / 1e9).toFixed(1)} GB`;
  if (n >= 1e6) return `${(n / 1e6).toFixed(1)} MB`;
  return `${Math.max(1, Math.round(n / 1e3))} KB`;
}
function fmtWhen(t: number) {
  const d = Math.round((Date.now() - t) / day);
  if (d <= 0) return "Today";
  if (d === 1) return "Yesterday";
  if (d < 7) return `${d} days ago`;
  return new Date(t).toLocaleDateString("en", { month: "short", day: "numeric" });
}
function extOf(name: string) { const m = /\.([a-z0-9]{1,5})$/i.exec(name); return m ? (m[1] ?? "FILE").toUpperCase() : "FILE"; }

function beginCardDrag(e: React.DragEvent<HTMLElement>, type: string, id: string) {
  e.dataTransfer.setData(type, id);
  e.dataTransfer.effectAllowed = "move";
  const source = e.currentTarget.closest<HTMLElement>(".tile, .folder-card, .row") ?? e.currentTarget;
  const rect = source.getBoundingClientRect();
  const ghost = source.cloneNode(true) as HTMLElement;
  ghost.classList.remove("is-sel", "is-drop");
  source.classList.add("is-moving");
  ghost.classList.add("drag-ghost");
  ghost.style.width = `${rect.width}px`;
  ghost.style.height = `${rect.height}px`;
  document.body.appendChild(ghost);
  e.dataTransfer.setDragImage(ghost, Math.min(20, rect.width / 2), 20);
  window.setTimeout(() => ghost.remove(), 0);
}

/* ---------------- Shared bits ---------------- */

function Brand({ to = "/" as "/" | "/home" }: { to?: "/" | "/home" }) {
  return (
    <Link href={to} className="brand" aria-label="GitDrive home">
      <span className="brand-mark"><img src={CLOUD_ICON} alt="" width={40} height={40} /></span>
      <span className="brand-word">GitDrive</span>
    </Link>
  );
}

function Snack() {
  const text = useStore(toastStore, "");
  return <div className={cn("snack", text && "is-on")} role="status" aria-live="polite">{text}</div>;
}

/** Loader: the GitDrive folder gently opening and closing, so it is always visible. */
export function Loader({ size = 44, className }: { size?: number; className?: string }) {
  return (
    <svg className={cn("mloader", className)} viewBox="0 0 48 48" width={size} height={size} aria-hidden="true">
      <circle className="mloader-track" cx="24" cy="24" r="19" />
      <circle className="mloader-arc" cx="24" cy="24" r="19" />
    </svg>
  );
}

export function FullPageLoader() {
  return (
    <div className="loader-page" role="status" aria-label="Loading">
      <span className="loader-folder"><FolderGlyph color="var(--primary)" papers={3} size={0.7} /></span>
      <span className="loader-bar" aria-hidden="true" />
    </div>
  );
}

/* ---------------- Landing ---------------- */

const FEATURES = [
  { icon: "lock", title: "Encrypted first", text: "Your files are sealed on GitHub" },
  { icon: "data_object", title: "Stored on GitHub", text: "Every file lives in a private GitHub repo" },
  { icon: "link", title: "Share links", text: "Public links you can switch off" },
  { icon: "folder_zip", title: "Zip and folders", text: "Upload folders and extract zips" },
];

function FeatureFolder() {
  const [open, setOpen] = useState(true);
  return (
    <div className={cn("ff", open && "is-open")}>
      <div className="ff-cards">
        {FEATURES.map((feature, index) => (
          <div key={feature.title} className="ff-card" style={{ "--i": index } as CSSProperties}>
            <Icon name={feature.icon} size={22} />
            <span><b>{feature.title}</b><small>{feature.text}</small></span>
          </div>
        ))}
      </div>
      <button type="button" className="ff-hit" aria-expanded={open} aria-label={open ? "Close the features folder" : "Open the features folder"} onClick={() => setOpen((value) => !value)}>
        <FolderGlyph color="#8FB4E8" papers={3} open={open} size={2} />
      </button>
    </div>
  );
}

export function LandingPage() {
  const router = useRouter();
  const { signedIn, ready } = useSession();
  useGlow();
  useEffect(() => { if (ready && signedIn) router.replace("/home"); }, [router, ready, signedIn]);
  if (!ready || signedIn) return <FullPageLoader />;
  return (
    <main className="landing">
      <div className="sky" style={{ backgroundImage: `url(${CLOUDS})` }} aria-hidden="true" />
      <section className="landing-stage">
        <div className="landing-copy">
          <h1 className="mega">GitDrive</h1>
          <p className="landing-sub">A free drive for private, public, and shared files.<br />Your files stay encrypted on GitHub</p>
          <div className="landing-actions">
            <M3 asChild className="m3-tonal m3-lg">
              <a href="https://github.com/Thanas-R/oneman" target="_blank" rel="noreferrer"><Icon name="data_object" />GitHub</a>
            </M3>
            <M3 asChild className="m3-filled m3-lg"><Link href="/login"><Icon name="login" />Log in</Link></M3>
          </div>
        </div>
        <FeatureFolder />
      </section>
    </main>
  );
}

/* ---------------- Login ---------------- */

export function LoginPage() {
  const router = useRouter();
  const { signedIn, ready } = useSession();
  useGlow();
  const [mode, setMode] = useState<"in" | "up">("in");
  const [user, setUser] = useState("");
  const [email, setEmail] = useState("");
  const [pass, setPass] = useState("");
  const [show, setShow] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [forgot, setForgot] = useState(false);
  const [forgotEmail, setForgotEmail] = useState("");
  const usernameFormatValid = isUsernameFormatValid(user);

  useEffect(() => { if (ready && signedIn) router.replace("/home"); }, [router, ready, signedIn]);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    const username = user.trim().toLowerCase();
    if (!username) { setError(mode === "up" ? "Pick a username." : "Enter your username."); return; }
    if (mode === "up" && !isUsernameFormatValid(username)) { setError("Use 3 to 24 letters, numbers, or underscores."); return; }
    if (mode === "up" && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) { setError("Enter a valid email address."); return; }
    if (pass.length < (mode === "up" ? 8 : 1)) { setError(mode === "up" ? "Use at least 8 characters for the password." : "Enter your password."); return; }
    setBusy(true);
    try {
      if (mode === "up") await signUpAccount(username, pass, email.trim());
      else await signInAccount(username, pass);
      router.push("/home");
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Could not reach GitDrive. Try again.");
    } finally { setBusy(false); }
  };

  return (
    <main className={cn("login", busy && "is-leaving")} aria-busy={busy}>
      <div className="sky sky-zoom" style={{ backgroundImage: `url(${CLOUDS})` }} aria-hidden="true" />
      <section className="login-wrap">
        <h1 className="login-title">{mode === "in" ? <>Welcome<br />Back</> : <>Make your<br />drive</>}</h1>
        <form key={mode} className="login-card" onSubmit={submit} noValidate>
          <div className="login-head">
            <b>{mode === "in" ? "Sign in" : "Create account"}</b>
            <small>{mode === "in" ? "Use your GitDrive username and password." : "Pick a username, email, and password."}</small>
          </div>
          <label className="field">
            <span className="field-label">Username</span>
            <span className="field-box">
              <Icon name="person" />
              <input aria-label="Username" autoComplete="username" value={user} onChange={(e) => setUser(e.target.value.replace(/\s/g, ""))} placeholder={mode === "in" ? "Your username" : "Pick a username"} />
              {mode === "up" && usernameFormatValid && <span className="field-valid" aria-label="Username format is valid"><Icon name="check_circle" size={20} /></span>}
            </span>
            {mode === "up" && <small className="field-hint">3 to 24 letters, numbers, or underscores.</small>}
          </label>
          {mode === "up" && (
            <label className="field">
              <span className="field-label">Email</span>
              <span className="field-box">
                <Icon name="alternate_email" />
                <input aria-label="Email" type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="you@example.com" />
              </span>
            </label>
          )}
          <label className="field">
            <span className="field-label">Password</span>
            <span className="field-box">
              <Icon name="key" />
              <input aria-label="Password" type={show ? "text" : "password"} autoComplete={mode === "in" ? "current-password" : "new-password"} value={pass} onChange={(e) => setPass(e.target.value)} placeholder={mode === "in" ? "Your password" : "At least 8 characters"} />
              <button type="button" className="icon-btn" onClick={() => setShow((s) => !s)} aria-label={show ? "Hide password" : "Show password"}>
                <Icon name={show ? "visibility_off" : "visibility"} size={20} />
              </button>
            </span>
          </label>
          {error && <p className="field-error" role="alert">{error}</p>}
          <M3 type="submit" className={cn("m3-filled m3-lg m3-block", busy && "is-busy")} disabled={busy}>
            {busy ? <><Loader size={20} className="mloader-btn" />{mode === "in" ? "Signing in" : "Creating"}</> : mode === "in" ? <><Icon name="lock_open" />Sign in</> : <><Icon name="person_add" />Create account</>}
          </M3>
          <p className="login-switch">
            {mode === "in" ? "New to GitDrive?" : "Already have an account?"}
            <button type="button" onClick={() => { setMode(mode === "in" ? "up" : "in"); setError(""); }}>{mode === "in" ? "Sign up" : "Sign in"}</button>
          </p>
          {mode === "in" && <p className="login-switch"><button type="button" onClick={() => { setForgot(true); setForgotEmail(""); }}>Forgot password?</button></p>}
        </form>
      </section>
      {forgot && <Dialog title="Reset password" onClose={() => setForgot(false)}>
        <p className="share-note">Enter the email on your account and we&apos;ll send a reset link.</p>
        <label className="field"><span className="field-label">Email</span><span className="field-box"><Icon name="alternate_email" /><input autoFocus aria-label="Reset email" type="email" value={forgotEmail} onChange={(e) => setForgotEmail(e.target.value)} /></span></label>
        <div className="dlg-actions">
          <M3 className="m3-text" onClick={() => setForgot(false)}>Cancel</M3>
          <M3 className="m3-filled" onClick={() => { void api.forgotPassword(forgotEmail.trim()).then(() => { setForgot(false); toast("If that email exists, a reset link is on its way."); }).catch((err) => toast(err instanceof Error ? err.message : "Could not send the reset email")); }}>Send link</M3>
        </div>
      </Dialog>}
    </main>
  );
}

/* ---------------- Shell ---------------- */

const NAV = [
  { to: "/home", label: "My Drive", icon: "home_storage" },
  { to: "/recent", label: "Recent", icon: "schedule" },
  { to: "/public", label: "Public", icon: "public" },
  { to: "/shared", label: "Shared", icon: "group" },
  { to: "/starred", label: "Starred", icon: "star" },
  { to: "/trash", label: "Trash", icon: "delete" },
] as const;

function Avatar({ xl }: { xl?: boolean }) {
  const { preferences } = useDrivePreferences();
  return (
    <span className={cn("avatar", xl && "avatar-xl")}>
      {preferences.avatar ? <img src={preferences.avatar} alt="" /> : preferences.displayName.slice(0, 1) || "G"}
    </span>
  );
}

function Shell({ children, active, onNewFolder }: { children: ReactNode; active: string; onNewFolder?: () => void }) {
  const router = useRouter();
  const { signedIn, ready, user } = useSession();
  const { preferences } = useDrivePreferences();
  const uploads = useStore(uploadStore, []);
  const drive = useDrive();
  const [menu, setMenu] = useState(false);
  const [cmd, setCmd] = useState(false);
  const [showFolders, setShowFolders] = useState(false);
  const [railDrop, setRailDrop] = useState<string | "root" | null>(null);
  const [railContext, setRailContext] = useState<{ folder: Folder; x: number; y: number } | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const dirInput = useRef<HTMLInputElement>(null);
  const vis: Visibility = preferences.defaultPublic ? "public" : "private";
  useGlow();
  useEffect(() => { if (ready && !signedIn) router.replace("/"); }, [router, ready, signedIn]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") { cancelUploads(); setMenu(false); setCmd(false); return; }
      const el = e.target as HTMLElement | null;
      if (el && (el.tagName === "INPUT" || el.tagName === "TEXTAREA")) return;
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") { e.preventDefault(); setCmd((c) => !c); return; }
      if (e.key === "Escape") { setMenu(false); setCmd(false); }
      else if (e.key === "n" && !e.metaKey && !e.ctrlKey && !e.altKey) { e.preventDefault(); setMenu((m) => !m); }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);
  if (!ready || !signedIn) return <FullPageLoader />;
  const starredFolders = drive.folders.filter((f) => f.starred && !f.trashed).slice(0, 4);
  const rootFolders = drive.folders.filter((f) => !f.trashed && f.parent === null && f.spaceType === "private");
  const live = drive.files.filter((f) => !f.trashed);
  const used = user?.used_bytes ?? live.reduce((a, f) => a + f.bytes, 0);
  const groups = [
    { k: "Images", b: live.filter((f) => f.kind === "image").reduce((a, f) => a + f.bytes, 0), hue: 250 },
    { k: "Documents", b: live.filter((f) => ["pdf", "doc", "sheet", "slide", "text"].includes(f.kind)).reduce((a, f) => a + f.bytes, 0), hue: 25 },
    { k: "Other", b: live.filter((f) => !["image", "pdf", "doc", "sheet", "slide", "text"].includes(f.kind)).reduce((a, f) => a + f.bytes, 0), hue: 150 },
  ];
  const openIn = (id: string | null) => {
    const folder = id ? drive.folders.find((item) => item.id === id) : undefined;
    folderStore.set(id);
    router.push(folder?.spaceType === "shared" ? "/shared" : folder?.spaceType === "public" ? "/public" : "/home");
  };
  const railFolderDrop = (folderId: string | null) => {
    const dropKey = folderId ?? "root";
    return {
      onDragOver: (e: React.DragEvent<HTMLElement>) => {
        if (!e.dataTransfer.types.includes("Files") && !e.dataTransfer.types.includes("text/gd-file") && !e.dataTransfer.types.includes("text/gd-folder")) return;
        e.preventDefault();
        e.dataTransfer.dropEffect = "move";
        setRailDrop(dropKey);
      },
      onDragLeave: () => setRailDrop((id) => id === dropKey ? null : id),
      onDrop: (e: React.DragEvent<HTMLElement>) => {
        e.preventDefault();
        e.stopPropagation();
        setRailDrop(null);
        if (e.dataTransfer.files.length) {
          void uploadDroppedItems(e.dataTransfer, vis, folderId);
          return;
        }
        const fileId = e.dataTransfer.getData("text/gd-file");
        const movingFolderId = e.dataTransfer.getData("text/gd-folder");
        const targetSpace = folderId ? drive.folders.find((folder) => folder.id === folderId)?.space ?? privateSpaceId() : privateSpaceId();
        if (!targetSpace) return;
        if (fileId) {
          const file = drive.files.find((item) => item.id === fileId);
          if (!file || !canMoveFileBetween(file.parent, folderId)) return;
          if (file.space !== targetSpace) { toast("Move items inside their own space"); return; }
          void api.patchNode(fileId, { parent: targetParentForApi(folderId) ?? "root" }).then(() => refreshSpace(targetSpace)).then(() => {
            toast(folderId ? `Moved into ${drive.folders.find((folder) => folder.id === folderId)?.name ?? "folder"}` : "Moved to My Drive");
          }).catch((error) => toast(error instanceof Error ? error.message : "Could not move that item"));
        } else if (movingFolderId && canMoveFolderTo(movingFolderId, folderId, drive.folders)) {
          const moving = drive.folders.find((folder) => folder.id === movingFolderId);
          if (!moving || moving.space !== targetSpace) { toast("Move folders inside their own space"); return; }
          void api.patchNode(movingFolderId, { parent: targetParentForApi(folderId) ?? "root" }).then(() => refreshSpace(targetSpace)).then(() => {
            toast(folderId ? "Folder moved" : "Folder moved to My Drive");
          }).catch((error) => toast(error instanceof Error ? error.message : "Could not move that folder"));
        }
      },
    };
  };

  const openRailContext = (event: React.MouseEvent, folder: Folder) => {
    event.preventDefault();
    event.stopPropagation();
    setRailContext({ folder, x: event.clientX, y: event.clientY });
  };
  const railContextItems: MenuItem[] = railContext ? [
    { icon: "folder_open", label: "Open", run: () => openIn(railContext.folder.id) },
    ...(railContext.folder.synthetic ? [] : [
      { icon: "link", label: "Get link", run: () => { void (async () => {
        try {
          const { share } = await api.createShare(railContext.folder.id);
          copyText(share.app_url);
          await refreshSpace(railContext.folder.space ?? "");
          toast("Link copied. Anyone with it can view this folder.");
        } catch (error) { toast(error instanceof Error ? error.message : "Could not create a link"); }
      })(); } },
    ]),
    { icon: railContext.folder.starred ? "keep_off" : "keep", label: railContext.folder.starred ? "Unpin from sidebar" : "Pin to sidebar", run: () => { void (async () => {
      try {
        await api.patchNode(railContext.folder.id, { starred: !railContext.folder.starred });
        await refreshSpace(railContext.folder.space ?? "");
      } catch (error) { toast(error instanceof Error ? error.message : "Could not update that folder"); }
    })(); } },
    ...(railContext.folder.visibility === "public" && !railContext.folder.synthetic ? [{ icon: "link_off", label: "Turn off link", run: () => { void (async () => {
      try {
        await api.revokeShare(railContext.folder.id);
        await refreshSpace(railContext.folder.space ?? "");
        toast("Link turned off");
      } catch (error) { toast(error instanceof Error ? error.message : "Could not turn off the link"); }
    })(); } }] : []),
  ] : [];

  const newFolder = () => {
    setMenu(false);
    if (onNewFolder) onNewFolder();
    else { router.push("/home"); toast("Open My Drive to create a folder"); }
  };

  return (
    <div className="shell">
      <aside className="rail">
        <Brand to="/home" />
        <div className="new-wrap">
          <button type="button" className="new-btn glow" onClick={() => setMenu((m) => !m)} aria-label="New" aria-expanded={menu}>
            <span className="new-btn-shape"><Icon name="add" size={28} /></span>
            <span className="new-btn-label">New upload</span>
          </button>
        </div>
        <nav className="rail-nav" aria-label="Main">
          {NAV.map((n) => (
            <Link key={n.to} href={n.to} className={cn("rail-link", ["/public", "/starred", "/trash"].includes(n.to) && "rail-desk", active === n.to && "is-active", n.to === "/home" && railDrop === "root" && "is-drop-target")} {...(n.to === "/home" ? railFolderDrop(null) : {})} onClick={() => { folderStore.set(null); }}>
              <span className="rail-pill"><Icon name={n.icon} size={22} fill={active === n.to} /></span>
              <span className="rail-label">{n.label}</span>
            </Link>
          ))}
          <Link href="/settings" className={cn("rail-link rail-mobile", active === "/settings" && "is-active")}>
            <span className="rail-pill"><Icon name="settings" size={22} fill={active === "/settings"} /></span>
            <span className="rail-label">Settings</span>
          </Link>
          <button type="button" className={cn("rail-link rail-more", showFolders && "is-open")} aria-expanded={showFolders} onClick={() => setShowFolders((v) => !v)}>
            <span className="rail-pill"><Icon name="expand_more" size={22} /></span>
            <span className="rail-label">Folders</span>
          </button>
          <div className={cn("rail-tree", showFolders && "is-open")}>
            <div>
              {rootFolders.length === 0 && <span className="rail-cap">No folders yet</span>}
              {rootFolders.map((f) => (
                <button key={f.id} type="button" className={cn("rail-folder", railDrop === f.id && "is-drop-target")} {...railFolderDrop(f.id)} onClick={() => openIn(f.id)} onContextMenu={(event) => openRailContext(event, f)}>
                  <span className="rail-dot" style={{ background: f.color }} />{f.name}
                </button>
              ))}
            </div>
          </div>
        </nav>
        {starredFolders.length > 0 && (
          <div className="rail-section">
            <span className="rail-cap">Pinned folders</span>
            {starredFolders.map((f) => (
              <button key={f.id} type="button" className={cn("rail-folder", railDrop === f.id && "is-drop-target")} {...railFolderDrop(f.id)} onClick={() => openIn(f.id)} onContextMenu={(event) => openRailContext(event, f)}>
                <span className="rail-dot" style={{ background: f.color }} />{f.name}
              </button>
            ))}
          </div>
        )}
        <div className="rail-bottom">
          {used > 0 && <div className="rail-store" aria-label="Storage used">
            <span className="rail-store-num">{fmtBytes(used)}</span>
            <span className="rail-store-bar" aria-label="Storage colors by file type">
              {groups.filter((g) => g.b > 0).map((g) => (
                <span key={g.k} className="storage-part" tabIndex={0} aria-label={`${g.k}: ${fmtBytes(g.b)}`} style={{ flexGrow: g.b, "--kh": g.hue } as CSSProperties}>
                  <span className="storage-tip" role="tooltip">{g.k}<b>{fmtBytes(g.b)}</b></span>
                </span>
              ))}
            </span>
          </div>}
          <Link href="/settings" className={cn("rail-me", active === "/settings" && "is-active")}>
            <Avatar />
            <span className="rail-me-id"><b>{preferences.displayName}</b><small>@{preferences.username}</small></span>
          </Link>
        </div>
      </aside>
      <main className="stage" key={active}>{children}</main>

      {menu && (
        <>
          <button type="button" className="new-backdrop" aria-hidden="true" tabIndex={-1} onClick={() => setMenu(false)} />
          <div className="new-menu" role="menu" aria-label="Create or upload">
            <button type="button" role="menuitem" onClick={newFolder}><Icon name="create_new_folder" /><span><b>New folder</b><small>Start an empty folder</small></span></button>
            <button type="button" role="menuitem" onClick={() => { setMenu(false); fileInput.current?.click(); }}><Icon name="upload_file" /><span><b>Upload file</b><small>Any type, zips can be extracted</small></span></button>
            <button type="button" role="menuitem" onClick={() => { setMenu(false); dirInput.current?.click(); }}><Icon name="drive_folder_upload" /><span><b>Folder upload</b><small>Keeps the whole folder tree</small></span></button>
          </div>
        </>
      )}
      <input ref={fileInput} type="file" multiple hidden onChange={(e) => { if (e.target.files) uploadFiles(e.target.files, vis); e.target.value = ""; }} />
      <input ref={(el) => { dirInput.current = el; el?.setAttribute("webkitdirectory", ""); }} type="file" multiple hidden onChange={(e) => { if (e.target.files) uploadFolder(e.target.files, vis); e.target.value = ""; }} />

      {uploads.length > 0 && (
        <aside className="uploads" aria-label="Uploads">
          <header><b>{uploads.every((u) => u.done) ? "Uploads complete" : `Uploading ${uploads.filter((u) => !u.done).length}`}</b><M3 className="icon-btn" aria-label="Cancel uploads" onClick={cancelUploads}><Icon name="close" size={20} /></M3></header>
          {uploads.map((u) => (
            <div key={u.id} className={cn("up", u.done && "is-done")}>
              <span className="up-ico">{u.done ? <Icon name="check" size={20} /> : <Loader size={18} className="mloader-btn" />}</span>
              <span className="up-body"><span className="up-name">{u.name}</span><MaterialProgress value={u.progress} label={`Uploading ${u.name}`} /></span>
            </div>
          ))}
        </aside>
      )}

      {cmd && <CommandPanel onClose={() => setCmd(false)} actions={{
        newFolder: () => { setCmd(false); newFolder(); },
        upload: () => { setCmd(false); fileInput.current?.click(); },
        uploadDir: () => { setCmd(false); dirInput.current?.click(); },
        openFolder: (id) => { setCmd(false); openIn(id); },
        go: (to) => { setCmd(false); if (to === "/home") folderStore.set(null); router.push(to); },
      }} />}
      {railContext && <ContextMenu label={`${railContext.folder.name} options`} items={railContextItems} point={railContext} onClose={() => setRailContext(null)} />}
      <Snack />
    </div>
  );
}

type Cmd = { id: string; icon: string; label: string; hint?: string; run: () => void };
function CommandPanel({ onClose, actions }: { onClose: () => void; actions: { newFolder: () => void; upload: () => void; uploadDir: () => void; openFolder: (id: string) => void; go: (to: "/home" | "/recent" | "/starred" | "/shared" | "/public" | "/trash" | "/settings") => void } }) {
  const drive = useDrive();
  const theme = useTheme();
  const [q, setQ] = useState("");
  const [i, setI] = useState(0);
  const base: Cmd[] = [
    { id: "nf", icon: "create_new_folder", label: "New folder", run: actions.newFolder },
    { id: "up", icon: "upload_file", label: "Upload file", run: actions.upload },
    { id: "ud", icon: "drive_folder_upload", label: "Upload a folder", run: actions.uploadDir },
    ...NAV.map((n) => ({ id: n.to, icon: n.icon, label: `Go to ${n.label}`, run: () => actions.go(n.to) })),
    { id: "set", icon: "settings", label: "Open settings", run: () => actions.go("/settings") },
    { id: "th", icon: "contrast", label: theme.mode === "dark" ? "Switch to light" : "Switch to dark", run: () => { theme.setMode(theme.mode === "dark" ? "light" : "dark"); onClose(); } },
  ];
  const t = q.trim().toLowerCase();
  const list: Cmd[] = [
    ...base.filter((c) => !t || c.label.toLowerCase().includes(t)),
    ...(t ? drive.folders.filter((f) => !f.trashed && f.name.toLowerCase().includes(t)).slice(0, 5).map((f) => ({ id: f.id, icon: "folder", label: f.name, hint: "Folder", run: () => actions.openFolder(f.id) })) : []),
    ...(t ? drive.files.filter((f) => !f.trashed && f.name.toLowerCase().includes(t)).slice(0, 6).map((f) => ({ id: f.id, icon: KIND_META[f.kind].icon, label: f.name, hint: f.parent ? "In a folder" : "My Drive", run: () => actions.openFolder(f.parent as string) })) : []),
  ];
  const sel = Math.min(i, Math.max(0, list.length - 1));
  return createPortal(
    <div className="scrim cmd-scrim" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="cmd" role="dialog" aria-modal="true" aria-label="Command panel">
        <label className="cmd-in">
          <Icon name="search" />
          <input autoFocus aria-label="Type a command or search" placeholder="Type a command or search files" value={q}
            onChange={(e) => { setQ(e.target.value); setI(0); }}
            onKeyDown={(e) => {
              if (e.key === "ArrowDown") { e.preventDefault(); setI((x) => Math.min(list.length - 1, x + 1)); }
              else if (e.key === "ArrowUp") { e.preventDefault(); setI((x) => Math.max(0, x - 1)); }
              else if (e.key === "Enter") list[sel]?.run();
              else if (e.key === "Escape") onClose();
            }} />
          <kbd className="kbd">Esc</kbd>
        </label>
        <div className="cmd-list" role="listbox">
          {list.length === 0 && <p className="cmd-empty">Nothing found</p>}
          {list.map((c, n) => (
            <button key={c.id} type="button" role="option" aria-selected={n === sel} className={cn(n === sel && "is-on")} onMouseEnter={() => setI(n)} onClick={c.run}>
              <Icon name={c.icon} size={20} /><span>{c.label}</span>{c.hint && <small>{c.hint}</small>}
            </button>
          ))}
        </div>
      </div>
    </div>,
    document.body,
  );
}

function FolderDialog({ value, title, onChange, onClose, onSave }: { value: { name: string; color: string }; title: string; onChange: (v: { name: string; color: string }) => void; onClose: () => void; onSave: () => void }) {
  return (
    <Dialog title={title} onClose={onClose}>
      <div className="dlg-folder"><FolderGlyph color={value.color} papers={2} size={1.3} /></div>
      <label className="field">
        <span className="field-label">Name</span>
        <span className="field-box"><input autoFocus aria-label="Folder name" value={value.name} placeholder="Untitled folder"
          onChange={(e) => onChange({ ...value, name: e.target.value })} onKeyDown={(e) => { if (e.key === "Enter") onSave(); }} /></span>
      </label>
      <div className="swatches" role="radiogroup" aria-label="Folder color">
        {FOLDER_COLORS.map((c) => (
          <button key={c.id} type="button" role="radio" aria-checked={value.color === c.value} aria-label={c.label}
            className={cn("swatch", value.color === c.value && "is-on")} style={{ "--sw": c.value } as CSSProperties}
            onClick={() => onChange({ ...value, color: c.value })} />
        ))}
      </div>
      <div className="dlg-actions">
        <M3 className="m3-text" onClick={onClose}>Cancel</M3>
        <M3 className="m3-filled" onClick={onSave}>{title === "New folder" ? "Create" : "Save"}</M3>
      </div>
    </Dialog>
  );
}

/* ---------------- Workspace ---------------- */

type Mode = "drive" | "public" | "shared" | "recent" | "trash" | "starred";
const TITLES: Record<Mode, string> = { drive: "My Drive", public: "Public links", shared: "Shared with me", recent: "Recent files", trash: "Trash", starred: "Starred" };
const folderStore = createStore<string | null>(null);

type SortState = { key: "name" | "modified" | "size" | "type" | "custom"; dir: 1 | -1 };
type Sortable = { name: string; when: number; bytes?: number; kind?: string };

export function canMoveFileBetween(parent: string | null, targetParent: string | null) {
  return parent !== targetParent;
}

export function canMoveFolderTo(folderId: string, targetParent: string | null, folders: Folder[]) {
  const moving = folders.find((folder) => folder.id === folderId);
  if (!moving || moving.id === targetParent || moving.parent === targetParent) return false;
  let cursor = targetParent;
  while (cursor) {
    if (cursor === folderId) return false;
    cursor = folders.find((folder) => folder.id === cursor)?.parent ?? null;
  }
  return true;
}

function sortItems<T extends Sortable>(items: T[], sort: SortState): T[] {
  if (sort.key === "custom") return items;
  return [...items].sort((a, b) => {
    const d = sort.key === "name" ? a.name.localeCompare(b.name)
      : sort.key === "size" ? (a.bytes ?? 0) - (b.bytes ?? 0)
      : sort.key === "type" ? (a.kind ?? "").localeCompare(b.kind ?? "")
      : a.when - b.when;
    return d === 0 ? a.name.localeCompare(b.name) : d * sort.dir;
  });
}

const SORT_OPTIONS: { key: SortState["key"]; dir: 1 | -1; label: string; icon: string }[] = [
  { key: "modified", dir: -1, label: "Newest first", icon: "schedule" },
  { key: "modified", dir: 1, label: "Oldest first", icon: "history" },
  { key: "name", dir: 1, label: "Name A to Z", icon: "sort_by_alpha" },
  { key: "name", dir: -1, label: "Name Z to A", icon: "sort_by_alpha" },
  { key: "size", dir: -1, label: "Largest first", icon: "data_usage" },
  { key: "size", dir: 1, label: "Smallest first", icon: "data_usage" },
  { key: "type", dir: 1, label: "File type", icon: "category" },
  { key: "custom", dir: 1, label: "Custom order", icon: "drag_indicator" },
];

type Filter = "all" | "image" | "docs" | "code" | "archive" | "media" | "starred";
const FILTERS: { id: Filter; label: string }[] = [
  { id: "all", label: "Everything" }, { id: "image", label: "Images" }, { id: "docs", label: "Documents" },
  { id: "code", label: "Code" }, { id: "archive", label: "Archives" }, { id: "media", label: "Media" }, { id: "starred", label: "Starred" },
];
function passes(f: FileItem, filter: Filter) {
  if (filter === "all") return true;
  if (filter === "starred") return !!f.starred;
  if (filter === "docs") return ["pdf", "doc", "sheet", "slide", "text"].includes(f.kind);
  if (filter === "media") return f.kind === "media";
  return f.kind === filter;
}

function useBoundedMenu(open: boolean, close: () => void, height: number, width = 260) {
  const anchor = useRef<HTMLDivElement>(null);
  const pop = useRef<HTMLDivElement>(null);
  const [style, setStyle] = useState<CSSProperties>({ visibility: "hidden" });
  useEffect(() => {
    if (!open) return;
    const place = () => {
      const rect = anchor.current?.getBoundingClientRect();
      if (!rect) return;
      const menuWidth = Math.min(width, window.innerWidth - 24);
      const menuHeight = Math.min(height, window.innerHeight - 24);
      const left = Math.max(12, Math.min(rect.right - menuWidth, window.innerWidth - menuWidth - 12));
      const top = rect.bottom + menuHeight + 14 <= window.innerHeight
        ? rect.bottom + 6
        : Math.max(12, Math.min(rect.top - menuHeight - 6, window.innerHeight - menuHeight - 12));
      setStyle({ top, left, width: menuWidth, maxHeight: menuHeight, visibility: "visible", transformOrigin: `${rect.right - left}px ${top > rect.top ? "0" : "100%"}` });
    };
    const down = (event: MouseEvent) => {
      if (!pop.current?.contains(event.target as Node) && !anchor.current?.contains(event.target as Node)) close();
    };
    const escape = (event: KeyboardEvent) => { if (event.key === "Escape") close(); };
    place();
    document.addEventListener("mousedown", down);
    document.addEventListener("keydown", escape);
    window.addEventListener("resize", place);
    window.addEventListener("scroll", place, true);
    return () => {
      document.removeEventListener("mousedown", down);
      document.removeEventListener("keydown", escape);
      window.removeEventListener("resize", place);
      window.removeEventListener("scroll", place, true);
    };
  }, [open, close, height, width]);
  return { anchor, pop, style };
}

function SortMenu({ sort, setSort, foldersFirst, setFoldersFirst }: { sort: SortState; setSort: (s: SortState) => void; foldersFirst: boolean; setFoldersFirst: (v: boolean) => void }) {
  const [open, setOpen] = useState(false);
  const close = useCallback(() => setOpen(false), []);
  const { anchor, pop, style } = useBoundedMenu(open, close, SORT_OPTIONS.length * 46 + 100);
  const current = SORT_OPTIONS.find((o) => o.key === sort.key && o.dir === sort.dir) ?? SORT_OPTIONS[0];
  return (
    <div className="menu" ref={anchor}>
      <button type="button" className={cn("chip glow", open && "is-on")} aria-expanded={open} aria-haspopup="menu" onClick={() => setOpen((o) => !o)}>
        <Icon name="swap_vert" size={18} /><span className="menu-label">{current?.label ?? "Newest first"}</span>
      </button>
      {open && createPortal(
        <div ref={pop} className="menu-pop menu-float" role="menu" aria-label="Sort files" style={style}>
          <span className="menu-cap">Sort by</span>
          {SORT_OPTIONS.map((o) => (
            <button key={`${o.key}-${o.dir}`} type="button" role="menuitemradio" aria-checked={o.key === sort.key && o.dir === sort.dir} className={cn(o.key === sort.key && o.dir === sort.dir && "is-on")}
              onClick={() => { setOpen(false); setSort({ key: o.key, dir: o.dir }); }}>
              <Icon name={o.icon} size={20} />{o.label}
            </button>
          ))}
          <span className="menu-sep" />
          <button type="button" role="menuitemcheckbox" aria-checked={foldersFirst} onClick={() => setFoldersFirst(!foldersFirst)}>
            <Icon name={foldersFirst ? "check_box" : "check_box_outline_blank"} size={20} />Folders on top
          </button>
        </div>, document.body,
      )}
    </div>
  );
}

function FilterMenu({ filter, setFilter }: { filter: Filter; setFilter: (filter: Filter) => void }) {
  const [open, setOpen] = useState(false);
  const close = useCallback(() => setOpen(false), []);
  const { anchor, pop, style } = useBoundedMenu(open, close, FILTERS.length * 46 + 50);
  const current = FILTERS.find((option) => option.id === filter) ?? FILTERS[0];
  return (
    <div className="menu" ref={anchor}>
      <button type="button" className={cn("chip glow", open && "is-on")} aria-label={`Filter: ${current?.label ?? "Everything"}`} aria-expanded={open} aria-haspopup="menu" onClick={() => setOpen((value) => !value)}>
        <Icon name="filter_list" size={18} /><span className="menu-label">{current?.label ?? "Everything"}</span>
      </button>
      {open && createPortal(<div ref={pop} className="menu-pop menu-float" role="menu" aria-label="Filter files" style={style}>
        <span className="menu-cap">Filter</span>
        {FILTERS.map((option) => <button key={option.id} type="button" role="menuitemradio" aria-checked={filter === option.id} className={cn(filter === option.id && "is-on")} onClick={() => { setFilter(option.id); setOpen(false); }}>
          {filter === option.id ? <Icon name="check" size={20} /> : <span className="menu-check-space" />}{option.label}
        </button>)}
      </div>, document.body)}
    </div>
  );
}

/** Deals cards into equal-width columns so reading order stays left to right while
    every card keeps its natural, auto-sized height. Column count follows the width. */
function MasonryGallery({ children, label }: { children: ReactNode; label: string }) {
  const ref = useRef<HTMLElement>(null);
  const [count, setCount] = useState(1);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const measure = () => {
      const style = getComputedStyle(el);
      const gap = parseFloat(style.getPropertyValue("--gallery-gap")) || 16;
      const min = parseFloat(style.getPropertyValue("--tile-min")) || 216;
      const max = parseFloat(style.getPropertyValue("--tile-max")) || 4;
      const fit = Math.floor((el.clientWidth + gap) / (min + gap));
      const next = Math.max(1, Math.min(max, fit || 1));
      setCount((current) => current === next ? current : next);
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);
  const buckets: ReactNode[][] = Array.from({ length: count }, () => []);
  Children.toArray(children).forEach((child, index) => { buckets[index % count]?.push(child); });
  return (
    <section ref={ref} className="gallery" aria-label={label}>
      {buckets.map((bucket, index) => <div className="gallery-col" key={index}>{bucket}</div>)}
    </section>
  );
}

/** Pending space invites are answered here; members are managed by the space owner via the API. */
function SharedInvites() {
  const [invites, setInvites] = useState<api.Invite[]>([]);
  const [busy, setBusy] = useState<string | null>(null);
  useEffect(() => {
    void api.listInvites().then(setInvites).catch(() => { /* the shared list still works */ });
  }, []);
  if (!invites.length) return null;
  const respond = (id: string, accept: boolean) => {
    setBusy(id);
    void (accept ? api.acceptInvite(id) : api.declineInvite(id))
      .then(() => {
        setInvites((list) => list.filter((invite) => invite.id !== id));
        return accept ? refreshDrive() : undefined;
      })
      .then(() => toast(accept ? "Invite accepted" : "Invite declined"))
      .catch((error) => toast(error instanceof Error ? error.message : "Could not answer the invite"))
      .finally(() => setBusy(null));
  };
  return (
    <div className="pub-card">
      <Icon name="group_add" />
      <span>
        <b>{invites.length} pending {invites.length === 1 ? "invite" : "invites"}</b>
        <small>{invites.map((invite) => `${invite.from} invited you to ${invite.space_name}`).join(" · ")}</small>
      </span>
      <span className="profile-actions">
        {invites.map((invite) => (
          <span key={invite.id}>
            <M3 className="m3-tonal" disabled={busy === invite.id} onClick={() => respond(invite.id, true)}>Accept {invite.space_name}</M3>
            <M3 className="m3-text" disabled={busy === invite.id} onClick={() => respond(invite.id, false)}>Decline</M3>
          </span>
        ))}
      </span>
    </div>
  );
}

export function WorkspacePage({ mode }: { mode: Mode }) {
  const drive = useDrive();
  const folderState = useStore(folderStore, null);
  const folderId = mode === "drive" || mode === "public" || mode === "shared" ? folderState : null;
  const setFolderId = (id: string | null) => folderStore.set(id);
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<Filter>("all");
  const [view, setView] = useState<"grid" | "list">("grid");
  const [sort, setSort] = useState<SortState>({ key: "modified", dir: -1 });
  const [foldersFirst, setFoldersFirst] = useState(true);
  const [preview, setPreview] = useState<FileItem | null>(null);
  const [folderDialog, setFolderDialog] = useState<{ id?: string; name: string; color: string } | null>(null);
  const [rename, setRename] = useState<{ id: string; name: string; folder?: boolean } | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [selectMode, setSelectMode] = useState(false);
  const selectionAnchor = useRef<string | null>(null);
  const folderGrid = useRef<HTMLElement>(null);
  const [capacity, setCapacity] = useState(6);
  const [clip, setClip] = useState<{ id: string; cut: boolean } | null>(null);
  const [dragging, setDragging] = useState(false);
  const dragDepth = useRef(0);
  const [drop, setDrop] = useState<string | null>(null);
  const [emptyTrash, setEmptyTrash] = useState(false);
  const [trashMenu, setTrashMenu] = useState<{ left: number; top: number } | null>(null);
  const [moveOpen, setMoveOpen] = useState(false);
  const [itemContext, setItemContext] = useState<{ id: string; folder: boolean; x: number; y: number } | null>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const { preferences } = useDrivePreferences();
  const router = useRouter();

  useEffect(() => { uploadTarget = folderId; setSelectedIds(new Set()); setSelected(null); setItemContext(null); setMoveOpen(false); }, [folderId, mode]);
  useEffect(() => {
    const element = folderGrid.current;
    if (!element) return;
    const observer = new ResizeObserver(() => setCapacity(folderCapacity(element.getBoundingClientRect().width)));
    observer.observe(element);
    return () => observer.disconnect();
  });
  useEffect(() => {
    const clear = () => { dragDepth.current = 0; setDragging(false); setDrop(null); document.querySelectorAll(".is-moving").forEach((element) => element.classList.remove("is-moving")); };
    const escape = (event: KeyboardEvent) => { if (event.key === "Escape") clear(); };
    window.addEventListener("drop", clear);
    window.addEventListener("dragend", clear);
    const leaveWindow = (event: DragEvent) => { if (!event.relatedTarget) clear(); };
    window.addEventListener("dragleave", leaveWindow);
    window.addEventListener("blur", clear);
    window.addEventListener("keydown", escape);
    return () => { window.removeEventListener("drop", clear); window.removeEventListener("dragend", clear); window.removeEventListener("dragleave", leaveWindow); window.removeEventListener("blur", clear); window.removeEventListener("keydown", escape); };
  }, []);
  useEffect(() => () => { uploadTarget = null; }, []);
  useEffect(() => {
    if (!folderId) return;
    const current = drive.folders.find((folder) => folder.id === folderId && !folder.trashed);
    if (!current) { setFolderId(null); return; }
    if (mode === "drive" && current.spaceType !== "private") { setFolderId(null); return; }
    if (mode === "public" && current.visibility !== "public") { setFolderId(null); return; }
    if (mode === "shared" && current.spaceType !== "shared") setFolderId(null);
  }, [drive.folders, folderId, mode]);

  const patchFile = (id: string, p: Partial<FileItem>) => setDrive((s) => ({ ...s, files: s.files.map((f) => (f.id === id ? { ...f, ...p } : f)) }));

  const paste = () => {
    if (!clip?.cut) return;
    const src = drive.files.find((f) => f.id === clip.id);
    if (!src) return;
    const targetSpace = spaceForTarget(folderId);
    if (!targetSpace || src.space !== targetSpace) { toast("Move items inside their own space"); return; }
    void api.patchNode(src.id, { parent: targetParentForApi(folderId) ?? "root" })
      .then(() => refreshSpace(targetSpace))
      .then(() => toast(`Moved ${src.name}`))
      .catch((error) => toast(error instanceof Error ? error.message : "Could not move that file"));
    setClip(null);
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement | null;
      const typing = !!el && (el.tagName === "INPUT" || el.tagName === "TEXTAREA" || el.isContentEditable);
      if (e.key === "Escape") { if (typing) el?.blur(); else { setPreview(null); clearSelection(); } return; }
      if (typing) return;
      const mod = e.metaKey || e.ctrlKey;
      if (mod && e.key.toLowerCase() === "x" && selected) { setClip({ id: selected, cut: true }); toast("Cut, paste it in any folder"); return; }
      if (mod && e.key.toLowerCase() === "v") { e.preventDefault(); paste(); return; }
      if (!preview && mod && e.key.toLowerCase() === "a") { e.preventDefault(); setSelectMode(true); setSelectedIds(new Set(orderedIds)); return; }
      if ((e.key === "Delete" || e.key === "Backspace") && selectedIds.size && mode !== "trash") { e.preventDefault(); bulkPatch("trash"); return; }
      if (mod || e.altKey) return;
      if (e.key === "/") { e.preventDefault(); searchRef.current?.focus(); }
      else if (e.key === "v") setView((v) => (v === "grid" ? "list" : "grid"));
      else if (e.key === "s" && selected) { const f = drive.files.find((x) => x.id === selected); if (f) void api.patchNode(f.id, { starred: !f.starred }).then(() => refreshSpace(f.space ?? "")).catch(() => toast("Could not update that file")); }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  const crumbs = useMemo(() => {
    const out: Folder[] = [];
    let id = folderId;
    while (id) { const f = drive.folders.find((x) => x.id === id); if (!f) break; out.unshift(f); id = f.parent; }
    return out;
  }, [drive.folders, folderId]);

  const q = query.trim().toLowerCase();
  const match = (name: string) => !q || name.toLowerCase().includes(q);
  const folderSort: SortState = sort.key === "size" || sort.key === "type" ? { key: "name", dir: 1 } : sort;
  const reorder = reorderItems;
  const dropOnFile = (e: React.DragEvent, targetId: string) => {
    const id = e.dataTransfer.getData("text/gd-file");
    if (!id) return;
    e.preventDefault(); e.stopPropagation(); setDrop(null);
    if (id === targetId) return;
    const moving = drive.files.find((file) => file.id === id);
    const target = drive.files.find((file) => file.id === targetId);
    if (!moving || !target || moving.parent !== target.parent) return;
    // Reorder the cards the user actually sees, then rebuild the stored list from it.
    const siblings = files.filter((file) => file.parent === moving.parent);
    const desired = reorder(siblings, id, targetId);
    setDrive((s) => ({ ...s, folders: applyVisibleOrder(s.folders, folders), files: applyVisibleOrder(s.files, desired) }));
    setSort({ key: "custom", dir: 1 });
  };
  const dropOnFolder = (e: React.DragEvent, folder: Folder) => {
    const reorderId = e.dataTransfer.getData("text/gd-folder");
    const movingFolder = drive.folders.find((f) => f.id === reorderId);
    // Cards at the same level rearrange; only a folder from another level moves inside.
    if (movingFolder && movingFolder.parent === folder.parent && reorderId !== folder.id) {
      e.preventDefault(); e.stopPropagation(); setDrop(null);
      const siblings = folders.filter((item) => item.parent === folder.parent);
      const desired = reorder(siblings, reorderId, folder.id);
      setDrive((s) => ({ ...s, folders: applyVisibleOrder(s.folders, desired), files: applyVisibleOrder(s.files, files) }));
      setSort({ key: "custom", dir: 1 }); return;
    }
    if (e.dataTransfer.files.length) {
      e.preventDefault(); e.stopPropagation(); setDrop(null);
      void uploadDroppedItems(e.dataTransfer, preferences.defaultPublic ? "public" : "private", folder.id);
      return;
    }
    const fid = e.dataTransfer.getData("text/gd-file"); const did = e.dataTransfer.getData("text/gd-folder");
    if (!fid && !did) return; e.preventDefault(); e.stopPropagation(); setDrop(null);
    const targetSpace = folder.space;
    if (fid) {
      const moving = drive.files.find((file) => file.id === fid);
      if (moving && moving.space === targetSpace && canMoveFileBetween(moving.parent, folder.id)) {
        void api.patchNode(fid, { parent: folder.id }).then(() => refreshSpace(targetSpace ?? "")).then(() => toast(`Moved into ${folder.name}`)).catch((error) => toast(error instanceof Error ? error.message : "Could not move that file"));
      }
    } else if (did && canMoveFolderTo(did, folder.id, drive.folders)) {
      const moving = drive.folders.find((file) => file.id === did);
      if (!moving || moving.space !== targetSpace) { toast("Move folders inside their own space"); return; }
      void api.patchNode(did, { parent: folder.id }).then(() => refreshSpace(targetSpace ?? "")).then(() => toast(`Moved into ${folder.name}`)).catch((error) => toast(error instanceof Error ? error.message : "Could not move that folder"));
    }
  };
  const folders = filter !== "all" && filter !== "starred" ? [] : sortItems(
    mode === "drive" ? drive.folders.filter((f) => !f.trashed && f.spaceType === "private" && (q ? true : f.parent === folderId) && match(f.name) && (filter !== "starred" || f.starred))
      : mode === "trash" ? drive.folders.filter((f) => f.trashed && match(f.name))
      : mode === "public" ? drive.folders.filter((f) => !f.trashed && f.visibility === "public" && (folderId ? f.parent === folderId : true) && match(f.name))
      : mode === "starred" ? drive.folders.filter((f) => !f.trashed && f.starred && match(f.name))
      : mode === "shared" ? drive.folders.filter((f) => !f.trashed && f.spaceType === "shared" && (folderId ? f.parent === folderId : f.synthetic) && match(f.name)) : [],
    folderSort,
  );
  let files = drive.files.filter((f) => match(f.name) && passes(f, filter));
  if (mode === "trash") files = files.filter((f) => f.trashed);
  else {
    files = files.filter((f) => !f.trashed);
    if (mode === "drive") files = files.filter((f) => f.spaceType === "private" && (q ? true : f.parent === folderId));
    if (mode === "public") files = files.filter((f) => f.visibility === "public" && (folderId ? f.parent === folderId : true));
    if (mode === "shared") files = files.filter((f) => f.spaceType === "shared" && (folderId ? f.parent === folderId : f.parent?.startsWith("space:")));
    if (mode === "starred") files = files.filter((f) => f.starred);
    if (mode === "recent") files = [...files].sort((a, b) => b.when - a.when).slice(0, 16);
    else files = sortItems(files, sort);
  }

  const openPreview = (f: FileItem) => {
    setPreview(f);
    if (f.src || f.content !== undefined) return;
    void loadPreviewData(f)
      .then((data) => setPreview((current) => current?.id === f.id ? { ...current, ...data } : current))
      .catch(() => { /* the type card remains as the fallback */ });
  };

  const download = (f: FileItem) => {
    void api.signedUrl(f.id, true)
      .then(({ url }) => { triggerDownload(url); toast(`Downloading ${f.name}`); })
      .catch((error) => toast(error instanceof Error ? error.message : "Could not download this file"));
  };
  const trashFile = (f: FileItem) => {
    void (f.trashed ? api.restoreNode(f.id) : api.trashNode(f.id))
      .then(() => refreshSpace(f.space ?? ""))
      .then(() => toast(f.trashed ? "Restored" : "Moved to trash"))
      .catch((error) => toast(error instanceof Error ? error.message : "Could not update that file"));
    if (preview?.id === f.id) setPreview(null);
  };
  const deleteForever = (f: FileItem) => {
    void api.deleteNode(f.id)
      .then(() => refreshSpace(f.space ?? ""))
      .then(() => toast("Deleted forever"))
      .catch((error) => toast(error instanceof Error ? error.message : "Could not delete that file"));
  };
  const revokeLink = (f: FileItem) => {
    void api.revokeShare(f.id)
      .then(() => refreshSpace(f.space ?? ""))
      .then(() => toast("Link turned off"))
      .catch((error) => toast(error instanceof Error ? error.message : "Could not turn off the link"));
  };
  const copyLink = (f: FileItem) => {
    void api.createShare(f.id)
      .then(async ({ share }) => { copyText(share.app_url); await refreshSpace(f.space ?? ""); toast("Link copied. Anyone with it can view this file."); })
      .catch((error) => toast(error instanceof Error ? error.message : "Could not create a link"));
  };
  const toggleStar = (f: FileItem) => {
    void api.patchNode(f.id, { starred: !f.starred })
      .then(() => refreshSpace(f.space ?? ""))
      .catch((error) => toast(error instanceof Error ? error.message : "Could not update that file"));
  };
  const moveUp = (f: FileItem) => {
    const parent = drive.folders.find((x) => x.id === f.parent)?.parent ?? null;
    void api.patchNode(f.id, { parent: targetParentForApi(parent) ?? "root" })
      .then(() => refreshSpace(f.space ?? ""))
      .then(() => toast("Moved up one folder"))
      .catch((error) => toast(error instanceof Error ? error.message : "Could not move that file"));
  };

  const saveFolder = () => {
    if (!folderDialog) return;
    const name = folderDialog.name.trim() || "Untitled folder";
    const existing = folderDialog.id ? drive.folders.find((folder) => folder.id === folderDialog.id) : undefined;
    const space = existing?.space ?? spaceForTarget(folderId);
    if (!space) { toast("Open a space first"); return; }
    if (existing?.synthetic) {
      void api.renameSpace(space, name)
        .then(() => refreshDrive())
        .then(() => { toast("Space renamed"); setFolderDialog(null); })
        .catch((error) => toast(error instanceof Error ? error.message : "Could not rename that space"));
      return;
    }
    const request = existing
      ? api.patchNode(existing.id, { name })
      : api.createFolder(space, targetParentForApi(folderId), name);
    void request.then((node) => {
      rememberFolderColor(node.id, folderDialog.color);
      return refreshSpace(space);
    }).then(() => {
      toast(existing ? "Folder updated" : `Created ${name}`);
      setFolderDialog(null);
    }).catch((error) => toast(error instanceof Error ? error.message : "Could not save that folder"));
  };

  const downloadFolder = (folder: Folder) => {
    if (!folder.space) { toast("This folder has no space"); return; }
    void api.zipUrl(folder.space, [folder.id], folder.name)
      .then(({ url }) => { triggerDownload(url); toast(`Downloading ${folder.name}.zip`); })
      .catch((error) => toast(error instanceof Error ? error.message : "Could not create this folder ZIP"));
  };
  const createFolderZip = async (folder: Folder) => {
    if (!folder.space) { toast("This folder has no space"); return; }
    try {
      const { url } = await api.zipUrl(folder.space, [folder.id], folder.name);
      const response = await fetch(url);
      if (!response.ok) throw new Error("Could not build the ZIP");
      const file = new File([await response.blob()], `${folder.name}.zip`, { type: "application/zip" });
      await api.uploadFile(folder.space, targetParentForApi(folder.parent), file);
      await refreshSpace(folder.space);
      toast(`Created ${folder.name}.zip`);
    } catch (error) {
      toast(error instanceof Error ? error.message : "Could not create this folder ZIP");
    }
  };

  const fileActions = (f: FileItem): FileActions => ({
    preview: () => openPreview(f), download: () => download(f), trash: () => trashFile(f), del: () => deleteForever(f),
    rename: () => setRename({ id: f.id, name: f.name }), star: () => toggleStar(f), share: () => revokeLink(f),
    link: () => copyLink(f), cut: () => { setClip({ id: f.id, cut: true }); toast("Cut, open a folder and press Ctrl+V"); },
    up: f.parent && !f.parent.startsWith("space:") ? () => moveUp(f) : undefined, extract: f.kind === "archive" ? () => void extractZip(f) : undefined,
  });
  const fileMenu = (f: FileItem) => <FileMenu f={f} mode={mode} items={fileActions(f)} />;

  const folderItems = (f: Folder) => f.synthetic ? [
    { icon: "folder_open", label: "Open", run: () => openFolder(f) },
    ...(f.role === "owner" ? [
      { icon: "edit", label: "Rename space", run: () => setFolderDialog({ id: f.id, name: f.name, color: f.color }) },
      { icon: "delete", label: "Delete space", danger: true, run: () => { if (!f.space) return; void api.deleteSpace(f.space).then(() => refreshDrive()).then(() => toast("Space deleted")).catch((error) => toast(error instanceof Error ? error.message : "Could not delete that space")); } },
    ] : []),
  ] : mode === "trash" ? [
    { icon: "restore_from_trash", label: "Restore", run: () => { void api.restoreNode(f.id).then(() => refreshSpace(f.space ?? "")).then(() => toast("Restored")).catch((error) => toast(error instanceof Error ? error.message : "Could not restore that folder")); } },
    { icon: "delete_forever", label: "Delete forever", danger: true, run: () => { void api.deleteNode(f.id).then(() => refreshSpace(f.space ?? "")).then(() => toast("Deleted forever")).catch((error) => toast(error instanceof Error ? error.message : "Could not delete that folder")); } },
  ] : f.editable === false ? [
    { icon: "folder_open", label: "Open", run: () => openFolder(f) },
    { icon: "download", label: "Download folder as ZIP", run: () => void downloadFolder(f) },
  ] : [
    { icon: "folder_open", label: "Open", run: () => openFolder(f) },
    { icon: "edit", label: "Rename", run: () => setFolderDialog({ id: f.id, name: f.name, color: f.color }) },
    { icon: "palette", label: "Change color", run: () => setFolderDialog({ id: f.id, name: f.name, color: f.color }) },
    ...(f.spaceType === "private" ? [{ icon: "folder_zip", label: "Create ZIP in My Drive", run: () => void createFolderZip(f) }] : []),
    { icon: "download", label: "Download folder as ZIP", run: () => void downloadFolder(f) },
    { icon: f.starred ? "keep_off" : "keep", label: f.starred ? "Unpin from sidebar" : "Pin to sidebar", run: () => { void api.patchNode(f.id, { starred: !f.starred }).then(() => refreshSpace(f.space ?? "")).catch((error) => toast(error instanceof Error ? error.message : "Could not update that folder")); } },
    { icon: "link", label: "Get link", run: () => { void api.createShare(f.id).then(async ({ share }) => { copyText(share.app_url); await refreshSpace(f.space ?? ""); toast("Link copied. Anyone with it can view this folder."); }).catch((error) => toast(error instanceof Error ? error.message : "Could not create a link")); } },
    ...(f.visibility === "public" ? [{ icon: "link_off", label: "Turn off link", run: () => { void api.revokeShare(f.id).then(() => refreshSpace(f.space ?? "")).then(() => toast("Link turned off")).catch((error) => toast(error instanceof Error ? error.message : "Could not turn off the link")); } }] : []),
    { icon: "delete", label: "Move to trash", danger: true, run: () => { void api.trashNode(f.id).then(() => refreshSpace(f.space ?? "")).then(() => toast("Folder moved to trash")).catch((error) => toast(error instanceof Error ? error.message : "Could not move that folder")); } },
  ];
  const countIn = (id: string) => drive.files.filter((x) => x.parent === id && !x.trashed).length + drive.folders.filter((x) => x.parent === id && !x.trashed).length;
  const openFolder = (f: Folder) => {
    if (mode === "trash") return;
    if (mode === "drive" || mode === "public" || mode === "shared") { setFolderId(f.id); setQuery(""); return; }
    folderStore.set(f.id);
    router.push(f.spaceType === "shared" ? "/shared" : f.spaceType === "public" ? "/public" : "/home");
  };

  const title = folderId && (mode === "drive" || mode === "public" || mode === "shared") ? crumbs.at(-1)?.name ?? "" : TITLES[mode];
  const empty = files.length === 0 && folders.length === 0;
  const previewIndex = preview ? files.findIndex((file) => file.id === preview.id) : -1;
  const orderedIds = foldersFirst ? [...folders.map((item) => item.id), ...files.map((item) => item.id)] : [...files.map((item) => item.id), ...folders.map((item) => item.id)];
  const allSelectedStarred = selectedIds.size > 0 && [...drive.folders, ...drive.files].filter((item) => selectedIds.has(item.id)).every((item) => item.starred);
  const compact = areFoldersCompact(folders.length, capacity);
  const clearSelection = () => { setSelectedIds(new Set()); setSelected(null); selectionAnchor.current = null; setSelectMode(false); };
  const selectItem = (id: string, event: React.MouseEvent) => {
    if ((event.target as HTMLElement).closest(".menu, .selection-check, .list-drag")) return;
    setSelected(id);
    if (event.shiftKey && selectionAnchor.current) {
      setSelectedIds((current) => new Set([...current, ...rangeSelection(orderedIds, selectionAnchor.current ?? id, id)]));
    } else if (selectMode || event.ctrlKey || event.metaKey) {
      setSelectedIds((current) => { const next = new Set(current); if (next.has(id)) next.delete(id); else next.add(id); return next; });
      selectionAnchor.current = id;
    } else { setSelectedIds(new Set([id])); selectionAnchor.current = id; }
  };
  const checkbox = (id: string, name: string) => selectMode ? <input type="checkbox" className="selection-check" aria-label={`Select ${name}`} checked={selectedIds.has(id)} onClick={(event) => event.stopPropagation()} onChange={() => {
    setSelected(id); selectionAnchor.current = id;
    setSelectedIds((current) => { const next = new Set(current); if (next.has(id)) next.delete(id); else next.add(id); return next; });
  }} /> : null;
  const bulkPatch = (action: "trash" | "restore" | "star") => {
    // Star toggles as a group: unstar when every selected item is already starred.
    const selected = [...drive.folders, ...drive.files].filter((item) => selectedIds.has(item.id));
    const allStarred = selected.length > 0 && selected.every((item) => item.starred);
    const spaces = new Set(selected.map((item) => item.space).filter((space): space is string => Boolean(space)));
    const requests = selected.map((item) => action === "star"
      ? api.patchNode(item.id, { starred: !allStarred })
      : action === "trash" ? api.trashNode(item.id) : api.restoreNode(item.id));
    void Promise.allSettled(requests)
      .then(() => Promise.all([...spaces].map((space) => refreshSpace(space))))
      .then(() => toast(action === "trash" ? "Selection moved to trash" : action === "restore" ? "Selection restored" : allStarred ? "Selection unstarred" : "Selection starred"))
      .catch((error) => toast(error instanceof Error ? error.message : "Could not update the selection"));
    clearSelection();
  };
  const bulkDownload = async () => {
    const bySpace = new Map<string, string[]>();
    orderedIds.filter((id) => selectedIds.has(id)).forEach((id) => {
      const folder = drive.folders.find((entry) => entry.id === id);
      const file = drive.files.find((entry) => entry.id === id);
      const item = folder ?? file;
      if (!item?.space) return;
      const ids = folder?.synthetic
        ? [...drive.folders.filter((entry) => entry.space === folder.space && entry.parent === id).map((entry) => entry.id),
           ...drive.files.filter((entry) => entry.space === folder.space && entry.parent === id).map((entry) => entry.id)]
        : [id];
      bySpace.set(item.space, [...new Set([...(bySpace.get(item.space) ?? []), ...ids])]);
    });
    if (!bySpace.size) { toast("Nothing to download"); return; }
    try {
      for (const [space, ids] of bySpace) {
        const { url } = await api.zipUrl(space, ids, "GitDrive-selection");
        triggerDownload(url);
      }
      toast("Selection downloaded as ZIP");
    } catch (error) {
      toast(error instanceof Error ? error.message : "Could not download the selection");
    }
  };
  const shareSelection = () => {
    if (selectedIds.size !== 1) { toast("Select one item to get a link"); return; }
    const id = [...selectedIds][0];
    if (!id) return;
    const folder = drive.folders.find((entry) => entry.id === id);
    const item = folder ?? drive.files.find((entry) => entry.id === id);
    if (!item) return;
    if (folder?.synthetic) { toast("Open the space and share a file or folder inside it"); return; }
    void api.createShare(id)
      .then(async ({ share }) => { copyText(share.app_url); await refreshSpace(item.space ?? ""); toast("Link copied. Anyone with it can view this item."); clearSelection(); })
      .catch((error) => toast(error instanceof Error ? error.message : "Could not create a link"));
  };
  const copySelectionLinks = () => {
    if (!selectedIds.size) return;
    const items = orderedIds.filter((id) => selectedIds.has(id))
      .map((id) => drive.folders.find((entry) => entry.id === id) ?? drive.files.find((entry) => entry.id === id))
      .filter((item): item is Folder | FileItem => item !== undefined && !("synthetic" in item && item.synthetic));
    if (!items.length) { toast("Space roots don't have public links; open a space instead"); return; }
    void Promise.all(items.map((item) => api.createShare(item.id).then(({ share }) => share.app_url).catch(() => null)))
      .then(async (links) => {
        const ready = links.filter((link): link is string => Boolean(link));
        if (!ready.length) { toast("Could not create links for the selection"); return; }
        copyText(ready.join("\n"));
        await refreshDrive();
        toast(`${ready.length} ${ready.length === 1 ? "link" : "links"} copied. Anyone with a link can view that item.`);
        clearSelection();
      });
  };
  const canMoveSelection = (target: string | null) => {
    const targetSpace = spaceForTarget(target);
    return drive.files.some((item) => selectedIds.has(item.id) && item.space === targetSpace && canMoveFileBetween(item.parent, target))
      || drive.folders.some((item) => selectedIds.has(item.id) && item.space === targetSpace && canMoveFolderTo(item.id, target, drive.folders));
  };
  const moveSelection = (target: string | null) => {
    const targetSpace = spaceForTarget(target);
    const files = drive.files.filter((item) => selectedIds.has(item.id) && item.space === targetSpace && canMoveFileBetween(item.parent, target));
    const folders = drive.folders.filter((item) => selectedIds.has(item.id) && item.space === targetSpace && canMoveFolderTo(item.id, target, drive.folders));
    const items: (Folder | FileItem)[] = [...folders, ...files];
    void Promise.allSettled(items.map((item) => api.patchNode(item.id, { parent: targetParentForApi(target) ?? "root" })))
      .then(async () => { if (targetSpace) await refreshSpace(targetSpace); })
      .then(() => toast(items.length ? `${items.length} ${items.length === 1 ? "item" : "items"} moved` : "Nothing to move"))
      .catch((error) => toast(error instanceof Error ? error.message : "Could not move the selection"));
    setMoveOpen(false);
    clearSelection();
  };
  const openItemContext = (event: React.MouseEvent, id: string, folder: boolean) => {
    event.preventDefault();
    event.stopPropagation();
    setItemContext({ id, folder, x: event.clientX, y: event.clientY });
  };

  const doRename = () => {
    if (!rename) return;
    const name = rename.name.trim();
    if (!name) return;
    const file = drive.files.find((item) => item.id === rename.id);
    const folder = drive.folders.find((item) => item.id === rename.id);
    const space = file?.space ?? folder?.space;
    void api.patchNode(rename.id, { name })
      .then(() => refreshSpace(space ?? ""))
      .then(() => { setRename(null); toast("Renamed"); })
      .catch((error) => toast(error instanceof Error ? error.message : "Could not rename that item"));
  };

  const listDrag = (id: string, name: string, type: "text/gd-file" | "text/gd-folder") => mode === "drive" ? <M3 className="icon-btn list-drag" title={`Rearrange ${name}`} aria-label={`Rearrange ${name}`} draggable onClick={(event) => event.stopPropagation()} onDragStart={(event) => { event.dataTransfer.setData("text/gd-reorder", id); beginCardDrag(event, type, id); }}><Icon name="drag_indicator" size={18} /></M3> : null;


  return (
    <Shell active={mode === "drive" ? "/home" : `/${mode}`} onNewFolder={() => setFolderDialog({ name: "", color: FOLDER_COLORS[0].value })}>
      <div
        className={cn("work", dragging && "is-drag")}
        onContextMenu={(e) => { if (mode !== "trash") return; e.preventDefault(); setTrashMenu({ left: Math.max(12, Math.min(e.clientX, window.innerWidth - 232)), top: Math.max(12, Math.min(e.clientY, window.innerHeight - 68)) }); }}
        onClick={(e) => { setTrashMenu(null); if (e.target === e.currentTarget) clearSelection(); }}
        onDragEnter={(e) => { if (!e.dataTransfer.types.includes("Files")) return; dragDepth.current += 1; setDragging(true); }}
        onDragOver={(e) => { if (!e.dataTransfer.types.includes("Files")) return; e.preventDefault(); e.dataTransfer.dropEffect = "copy"; }}
        onDragLeave={(e) => { if (!e.dataTransfer.types.includes("Files")) return; dragDepth.current = Math.max(0, dragDepth.current - 1); if (!dragDepth.current) setDragging(false); }}
        onDrop={(e) => { if (!e.dataTransfer.types.includes("Files")) return; e.preventDefault(); dragDepth.current = 0; setDragging(false); void uploadDroppedItems(e.dataTransfer, preferences.defaultPublic ? "public" : "private"); }}
      >
        <header className="work-top">
          <label className="search">
            <Icon name="search" />
            <input ref={searchRef} aria-label="Search files" placeholder="Search your drive" value={query} onChange={(e) => setQuery(e.target.value)} />
            {query ? <button type="button" className="icon-btn" aria-label="Clear search" onClick={() => setQuery("")}><Icon name="close" size={20} /></button> : <kbd className="kbd" aria-hidden="true">/</kbd>}
          </label>
          <button type="button" className="chip glow cmd-chip" aria-label="Open commands, Control K" onClick={() => window.dispatchEvent(new KeyboardEvent("keydown", { key: "k", ctrlKey: true }))}><kbd className="kbd">Ctrl+K</kbd></button>
          <div className="seg" role="group" aria-label="View">
            <button type="button" className={cn(view === "grid" && "is-on")} onClick={() => setView("grid")} aria-label="Gallery view" aria-pressed={view === "grid"}><Icon name="grid_view" size={20} /></button>
            <button type="button" className={cn(view === "list" && "is-on")} onClick={() => setView("list")} aria-label="List view" aria-pressed={view === "list"}><Icon name="view_list" size={20} /></button>
          </div>
        </header>

        <div className="work-head">
          {(mode === "drive" || mode === "public" || mode === "shared") && crumbs.length > 0 && (
            <nav className="crumbs" aria-label="Breadcrumb">
              <button type="button" onClick={() => setFolderId(null)}>{mode === "public" ? "Public" : mode === "shared" ? "Shared" : "My Drive"}</button>
              {crumbs.map((c) => (
                <span key={c.id}><Icon name="chevron_right" size={18} /><button type="button" onClick={() => setFolderId(c.id)}>{c.name}</button></span>
              ))}
            </nav>
          )}
          <div className={cn("work-title-row", (selectMode || selectedIds.size > 0) && "has-selection")}>
            <h1 className="work-title">{title}</h1>
            <div className="work-title-tools">
              {mode === "trash" && <M3 className="m3-tonal" disabled={!drive.files.some((f) => f.trashed) && !drive.folders.some((f) => f.trashed)} onClick={() => setEmptyTrash(true)}><Icon name="delete_sweep" size={20} />Empty trash</M3>}
              <M3 className={cn("chip", selectMode && "is-on")} aria-label={selectMode ? "Exit selection" : "Select items"} aria-pressed={selectMode} onClick={() => { if (selectMode) clearSelection(); else setSelectMode(true); }}><Icon name="checklist" size={18} /><span className="menu-label">Select</span></M3>
              <FilterMenu filter={filter} setFilter={setFilter} />
              <SortMenu sort={sort} setSort={setSort} foldersFirst={foldersFirst} setFoldersFirst={setFoldersFirst} />
              {clip && mode === "drive" && <button type="button" className="chip glow" onClick={paste}><Icon name="content_paste" size={18} /><span className="menu-label">Paste here</span></button>}
            </div>
        {(selectMode || selectedIds.size > 0) && <div className="selection-bar" role="toolbar" aria-label="Selection actions">
          <M3 type="button" className="icon-btn selection-close" aria-label="Clear selection" onPointerDown={(event) => event.stopPropagation()} onClick={(event) => { event.stopPropagation(); clearSelection(); }}><Icon name="close" size={20} /></M3>
          <span>{selectedIds.size} selected</span>
          <M3 className="icon-btn" title="Select all" aria-label="Select all items" onClick={() => setSelectedIds(new Set(orderedIds))}><Icon name="select_all" size={20} /></M3>
          {mode !== "trash" && <>
            <M3 className="icon-btn" title="Download selection as ZIP" aria-label="Download selection" disabled={!selectedIds.size} onClick={() => void bulkDownload()}><Icon name="download" size={20} /></M3>
            <M3 className="icon-btn" title="Get link for selected item" aria-label="Get link for selected item" disabled={!selectedIds.size} onClick={shareSelection}><Icon name="share" size={20} /></M3>
            {mode === "drive" && <M3 className="icon-btn" title="Move selection" aria-label="Move selection" disabled={!selectedIds.size} onClick={() => setMoveOpen(true)}><Icon name="drive_file_move" size={20} /></M3>}
            <M3 className="icon-btn" title="Get links for selection" aria-label="Get links for selection" disabled={!selectedIds.size} onClick={copySelectionLinks}><Icon name="link" size={20} /></M3>
            <M3 className="icon-btn" title={allSelectedStarred ? "Unstar selection" : "Star selection"} aria-label={allSelectedStarred ? "Unstar selection" : "Star selection"} disabled={!selectedIds.size} onClick={() => bulkPatch("star")}><Icon name={allSelectedStarred ? "star" : "star_border"} size={20} /></M3>
          </>}
          <M3 className="icon-btn" title={mode === "trash" ? "Restore selection" : "Move selection to trash"} aria-label={mode === "trash" ? "Restore selection" : "Trash selection"} disabled={!selectedIds.size} onClick={() => bulkPatch(mode === "trash" ? "restore" : "trash")}><Icon name={mode === "trash" ? "restore_from_trash" : "delete"} size={20} /></M3>
        </div>}
          </div>
          {mode === "public" && !folderId && (
            <div className="pub-card">
              <Avatar />
              <span><b>Public links</b><small>Each link opens one file or folder. Use the three-dot menu on any item and choose Get link.</small></span>
            </div>
          )}
          {mode === "shared" && !folderId && <SharedInvites />}
        </div>


        {empty ? (
          <div className="empty">
            <FolderGlyph color="var(--primary)" papers={0} size={1.4} />
            <h2>{q ? "Nothing matches that" : mode === "trash" ? "Trash is empty" : mode === "drive" ? "Your drive is empty" : mode === "public" ? "No public links" : mode === "shared" ? "Nothing shared yet" : "Nothing here yet"}</h2>
            <p>{q ? "Try another name or clear the filter." : mode === "trash" ? "Deleted files stay here until you restore or permanently delete them." : mode === "public" ? "Open an item's three-dot menu and choose Get link. Anyone with that link can view just that item." : mode === "shared" ? "Share a file or folder with a GitDrive member and it shows up here." : "Drag files onto the page, or use New to upload a file or a whole folder."}</p>
          </div>
        ) : view === "grid" ? (
          <div className={cn("grid-wrap", !foldersFirst && "files-first")}>
            {folders.length > 0 && (
              <section ref={folderGrid} className={cn("folders", compact && "is-compact")} aria-label="Folders">
                {folders.map((f) => {
                  const inside = countIn(f.id);
                  return (
                    <div key={f.id} className={cn("folder-card", selectedIds.has(f.id) && "is-sel", drop === f.id && "is-drop")} onClick={(event) => selectItem(f.id, event)} onContextMenu={(event) => openItemContext(event, f.id, true)} draggable={mode === "drive"}
                      onDragStart={(e) => { beginCardDrag(e, "text/gd-folder", f.id); }}
                      onDragOver={(e) => { if (e.dataTransfer.types.includes("Files") || e.dataTransfer.types.includes("text/gd-file") || e.dataTransfer.types.includes("text/gd-folder")) { e.preventDefault(); setDrop(f.id); } }}
                      onDragLeave={() => setDrop((d) => (d === f.id ? null : d))}
                      onDrop={(e) => dropOnFolder(e, f)}>
                      {checkbox(f.id, f.name)}
                      <button type="button" className="folder-hit" onDoubleClick={() => openFolder(f)} aria-label={`Open ${f.name}`}>
                        <FolderGlyph color={f.color} papers={compact ? 0 : inside} size={compact ? 0.34 : 1} />
                        <span className="folder-meta">
                          <b>{f.name}</b>
                          <small>{inside} {inside === 1 ? "item" : "items"}{f.synthetic ? ` · ${f.member_count ?? 1} ${f.member_count === 1 ? "person" : "people"}` : f.visibility === "public" ? " · Public" : ""}</small>
                        </span>
                      </button>
                      <ItemMenu label={`${f.name} options`} items={folderItems(f)} />
                    </div>
                  );
                })}
              </section>
            )}
            {files.length > 0 && (
              <MasonryGallery label="Files">
                {files.map((f) => (
                  <article key={f.id} className={cn("tile", selectedIds.has(f.id) && "is-sel", clip?.cut && clip.id === f.id && "is-cut", drop === f.id && "is-drop")} onClick={(event) => selectItem(f.id, event)}
                    draggable={mode === "drive"}
                    onContextMenu={(event) => openItemContext(event, f.id, false)}
                    onDragStart={(e) => { beginCardDrag(e, "text/gd-file", f.id); }}
                    onDragEnd={() => setDrop(null)}
                    onDragOver={(e) => { if (e.dataTransfer.types.includes("text/gd-file")) { e.preventDefault(); setDrop(f.id); } }}
                    onDragLeave={() => setDrop((d) => (d === f.id ? null : d))}
                    onDrop={(e) => dropOnFile(e, f.id)}>
                    {checkbox(f.id, f.name)}
                    <button type="button" className="tile-hit" onDoubleClick={() => setPreview(f)} aria-label={`Preview ${f.name}`}>
                      <Thumb f={f} onRatio={(r) => patchFile(f.id, { ratio: r })} />
                    </button>
                    <footer className="tile-foot">
                      <span className="tile-ico" style={{ "--kh": KIND_META[f.kind].hue } as CSSProperties}><Icon name={KIND_META[f.kind].icon} size={18} /></span>
                      <span className="tile-name"><b>{f.name}</b><small>{fmtBytes(f.bytes)} · {fmtWhen(f.when)}</small></span>
                      {f.starred && <Icon name="star" fill size={18} className="star" />}
                      {fileMenu(f)}
                    </footer>
                  </article>
                ))}
              </MasonryGallery>
            )}
          </div>
        ) : (
          <section className="list" aria-label="Files and folders">
            <div className="row row-head" aria-hidden="true"><span className="row-hit"><span /><b>Name</b><span>Owner</span><span>Modified</span><span>Size</span><span /></span><span className="row-pad" /></div>
            {(foldersFirst ? [...folders.map((f) => ({ t: "d" as const, f })), ...files.map((f) => ({ t: "f" as const, f }))] : [...files.map((f) => ({ t: "f" as const, f })), ...folders.map((f) => ({ t: "d" as const, f }))]).map((item) => (
              <div key={item.f.id} className={cn("row", item.t === "d" && "row-folder", selectedIds.has(item.f.id) && "is-sel", drop === item.f.id && "is-drop")} onClick={(event) => selectItem(item.f.id, event)} onContextMenu={(event) => openItemContext(event, item.f.id, item.t === "d")}
                onDragOver={(event) => { if (event.dataTransfer.types.includes("text/gd-file") || event.dataTransfer.types.includes("text/gd-folder")) { event.preventDefault(); setDrop(item.f.id); } }}
                onDragLeave={() => setDrop(null)} onDrop={(event) => item.t === "d" ? dropOnFolder(event, item.f) : dropOnFile(event, item.f.id)}>
                {checkbox(item.f.id, item.f.name)}
                {listDrag(item.f.id, item.f.name, item.t === "d" ? "text/gd-folder" : "text/gd-file")}
                <button type="button" className="row-hit" onDoubleClick={() => item.t === "d" ? openFolder(item.f) : setPreview(item.f)} aria-label={`${item.t === "d" ? "Open" : "Preview"} ${item.f.name}`}>
                  {item.t === "d" ? <span className="row-glyph"><FolderGlyph color={item.f.color} papers={0} size={0.34} /></span> : <span className="row-ico" style={{ "--kh": KIND_META[item.f.kind].hue } as CSSProperties}><Icon name={KIND_META[item.f.kind].icon} size={22} /></span>}
                  <b>{item.f.name}</b><span className="row-dim">{item.t === "d" ? "You" : item.f.owner}</span>
                  <span className="row-dim">{fmtWhen(item.f.when)}</span><span className="row-dim">{item.t === "d" ? `${countIn(item.f.id)} items` : fmtBytes(item.f.bytes)}</span>
                  <span className="row-dim"><Icon name={item.f.visibility === "public" ? "public" : "lock"} size={18} /></span>
                </button>
                {item.t === "d" ? <ItemMenu label={`${item.f.name} options`} items={folderItems(item.f)} /> : fileMenu(item.f)}
              </div>
            ))}
          </section>
        )}

        {dragging && createPortal(<div className="drop-veil is-visible" aria-hidden="true"><FolderGlyph color="var(--primary)" papers={3} open size={1.6} /><b>Drop to upload</b></div>, document.body)}
      </div>

      {trashMenu && createPortal(<div className="menu-pop menu-float trash-context" style={trashMenu} role="menu" aria-label="Trash options"><M3 role="menuitem" className="m3-text" onClick={() => { setTrashMenu(null); setEmptyTrash(true); }}><Icon name="delete_sweep" />Empty trash</M3></div>, document.body)}
      {emptyTrash && <Dialog title="Empty trash?" onClose={() => setEmptyTrash(false)}><p>Everything in Trash will be permanently deleted, including files inside deleted folders.</p><div className="dlg-actions"><M3 className="m3-text" onClick={() => setEmptyTrash(false)}>Cancel</M3><M3 className="m3-filled" onClick={() => {
        const spaces = new Set([...drive.folders.filter((item) => item.trashed).map((item) => item.space), ...drive.files.filter((item) => item.trashed).map((item) => item.space)].filter((space): space is string => Boolean(space)));
        void Promise.all([...spaces].map((space) => api.emptyTrash(space)))
          .then(() => refreshDrive())
          .then(() => { setEmptyTrash(false); setPreview(null); toast("Trash emptied"); })
          .catch((error) => toast(error instanceof Error ? error.message : "Could not empty the trash"));
      }}>Empty trash</M3></div></Dialog>}
      {moveOpen && <MoveDialog folders={drive.folders.filter((folder) => !folder.trashed && folder.space === spaceForTarget(folderId))} canMove={canMoveSelection} onMove={moveSelection} onClose={() => setMoveOpen(false)} />}
      {itemContext && (() => {
        const folder = itemContext.folder ? drive.folders.find((item) => item.id === itemContext.id) : undefined;
        const file = itemContext.folder ? undefined : drive.files.find((item) => item.id === itemContext.id);
        const items = folder ? folderItems(folder) : file ? fileMenuItems(file, mode, fileActions(file)) : [];
        return items.length ? <ContextMenu label={folder?.name ?? file?.name ?? "Item options"} items={items} point={itemContext} onClose={() => setItemContext(null)} /> : null;
      })()}
      {preview && <Preview f={preview} onClose={() => setPreview(null)} onDownload={() => download(preview)} onExtract={() => { void extractZip(preview); setPreview(null); }} hasPrevious={previewIndex > 0} hasNext={previewIndex >= 0 && previewIndex < files.length - 1} onPrevious={() => { const next = files[previewIndex - 1]; if (next) openPreview(next); }} onNext={() => { const next = files[previewIndex + 1]; if (next) openPreview(next); }} />}
      {folderDialog && <FolderDialog value={folderDialog} title={folderDialog.id ? (drive.folders.find((folder) => folder.id === folderDialog.id)?.synthetic ? "Edit space" : "Edit folder") : "New folder"} onChange={(v) => setFolderDialog({ ...folderDialog, ...v })} onClose={() => setFolderDialog(null)} onSave={saveFolder} />}
      {rename && (
        <Dialog title="Rename file" onClose={() => setRename(null)}>
          <label className="field">
            <span className="field-label">Name</span>
            <span className="field-box"><input autoFocus aria-label="File name" value={rename.name} onChange={(e) => setRename({ ...rename, name: e.target.value })}
              onKeyDown={(e) => { if (e.key === "Enter") doRename(); }} /></span>
          </label>
          <div className="dlg-actions">
            <M3 className="m3-text" onClick={() => setRename(null)}>Cancel</M3>
            <M3 className="m3-filled" onClick={doRename}>Save</M3>
          </div>
        </Dialog>
      )}
    </Shell>
  );
}

function TypeCard({ f, big }: { f: FileItem; big?: boolean }) {
  const m = KIND_META[f.kind];
  return (
    <span className={cn("tcard", big && "tcard-big")} style={{ "--kh": m.hue } as CSSProperties}>
      <span className="tcard-ico"><Icon name={m.icon} size={big ? 44 : 30} /></span>
      <span className="tcard-ext">{extOf(f.name)}</span>
      <span className="tcard-kind">{m.label}</span>
    </span>
  );
}

function Thumb({ f, onRatio }: { f: FileItem; onRatio?: (ratio: number) => void }) {
  const { preferences } = useDrivePreferences();
  const [src, setSrc] = useState(f.src);
  useEffect(() => {
    if (f.src) { setSrc(f.src); return; }
    if (f.kind !== "image" && f.kind !== "pdf") return;
    let alive = true;
    void loadPreviewData(f).then((data) => { if (alive && data.src) setSrc(data.src); }).catch(() => { /* keep the type card */ });
    return () => { alive = false; };
    // The node id, kind and source identify the file; other fields can change without a refetch.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [f.id, f.kind, f.src]);
  if (preferences.hideThumbs && (f.kind === "image" || f.kind === "pdf")) return <TypeCard f={f} />;
  if (f.kind === "image" && src) return (
    <img src={src} alt="" draggable={false} onContextMenu={(e) => e.preventDefault()} loading="lazy" style={{ aspectRatio: f.ratio ? String(f.ratio) : "auto" }}
      onLoad={(e) => { const el = e.currentTarget; if (!f.ratio && onRatio && el.naturalWidth && el.naturalHeight) onRatio(Math.round((el.naturalWidth / el.naturalHeight) * 100) / 100); }} />
  );
  if (f.kind === "pdf" && src) return <PdfPreview src={src} thumbnail />;
  if ((f.kind === "text" || f.kind === "code") && f.content !== undefined) return <pre className={cn("thumb-text", f.kind === "code" && "is-code")}>{f.content.slice(0, 800)}</pre>;
  return <TypeCard f={f} />;
}

type MenuItem = { icon: string; label: string; run: () => void; danger?: boolean; sep?: boolean };

function ContextMenu({ label, items, point, onClose }: { label: string; items: MenuItem[]; point: { x: number; y: number }; onClose: () => void }) {
  const pop = useRef<HTMLDivElement>(null);
  const measure = useCallback(() => {
    const mobile = window.innerWidth <= 860;
    const bottom = mobile ? 100 : 12;
    const width = Math.min(240, window.innerWidth - 24);
    const height = Math.min(items.length * 46 + 16, window.innerHeight - bottom - 12);
    const x = Number.isFinite(point.x) ? point.x : (window.innerWidth - width) / 2;
    const y = Number.isFinite(point.y) ? point.y : (window.innerHeight - height) / 2;
    return {
      left: Math.max(12, Math.min(x, window.innerWidth - width - 12)),
      top: Math.max(12, Math.min(y, window.innerHeight - bottom - height)),
      width,
      maxHeight: height,
    };
  }, [items.length, point.x, point.y]);
  const [style, setStyle] = useState<CSSProperties>(measure);
  useEffect(() => {
    const place = () => setStyle(measure());
    const down = (event: MouseEvent) => { if (!pop.current?.contains(event.target as Node)) onClose(); };
    const key = (event: KeyboardEvent) => { if (event.key === "Escape") onClose(); };
    place();
    document.addEventListener("mousedown", down);
    document.addEventListener("keydown", key);
    window.addEventListener("resize", place);
    window.addEventListener("scroll", onClose, { passive: true });
    return () => {
      document.removeEventListener("mousedown", down);
      document.removeEventListener("keydown", key);
      window.removeEventListener("resize", place);
      window.removeEventListener("scroll", onClose);
    };
  }, [measure, onClose]);
  return createPortal(
    <div ref={pop} className="menu-pop menu-float context-menu" role="menu" aria-label={label} style={style} onContextMenu={(event) => event.preventDefault()}>
      {items.map((item) => <span key={item.label} className="menu-row">
        {item.sep && <span className="menu-sep" />}
        <button type="button" role="menuitem" className={cn(item.danger && "is-danger")} onClick={() => { onClose(); item.run(); }}><Icon name={item.icon} size={20} />{item.label}</button>
      </span>)}
    </div>, document.body,
  );
}

function ItemMenu({ label, items }: { label: string; items: MenuItem[] }) {
  const [pos, setPos] = useState<CSSProperties | null>(null);
  const btn = useRef<HTMLButtonElement>(null);
  const pop = useRef<HTMLDivElement>(null);
  const open = pos !== null;
  useEffect(() => {
    if (!open) return;
    const close = () => setPos(null);
    const down = (e: MouseEvent) => { if (!pop.current?.contains(e.target as Node) && !btn.current?.contains(e.target as Node)) close(); };
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape") close(); };
    document.addEventListener("mousedown", down); document.addEventListener("keydown", esc);
    window.addEventListener("scroll", close, { passive: true }); window.addEventListener("resize", close);
    return () => { document.removeEventListener("mousedown", down); document.removeEventListener("keydown", esc); window.removeEventListener("scroll", close); window.removeEventListener("resize", close); };
  }, [open]);
  const toggle = () => {
    if (open || !btn.current) { setPos(null); return; }
    const r = btn.current.getBoundingClientRect();
    const bottom = window.innerWidth <= 860 ? 100 : 12;
    const h = Math.min(items.length * 46 + 40, window.innerHeight - bottom - 12);
    const w = Math.min(240, window.innerWidth - 24);
    const below = window.innerHeight - bottom - r.bottom;
    const top = below >= h + 8 ? r.bottom + 6 : r.top >= h + 8 ? r.top - h - 6 : Math.max(12, window.innerHeight - bottom - h);
    const left = Math.min(Math.max(12, r.right - w), window.innerWidth - w - 12);
    setPos({ top, left, width: w, maxHeight: h, transformOrigin: `${r.right - left}px ${top > r.top ? "0" : "100%"}` });
  };
  return (
    <div className="menu">
      <button ref={btn} type="button" className="icon-btn" aria-label={label} aria-expanded={open} onClick={(e) => { e.stopPropagation(); toggle(); }}>
        <Icon name="more_vert" size={20} />
      </button>
      {open && createPortal(
        <div ref={pop} className="menu-pop menu-float" role="menu" style={pos}>
          {items.map((it) => (
            <span key={it.label} className="menu-row">
              {it.sep && <span className="menu-sep" />}
              <button type="button" role="menuitem" className={cn(it.danger && "is-danger")} onClick={(e) => { e.stopPropagation(); setPos(null); it.run(); }}>
                <Icon name={it.icon} size={20} />{it.label}
              </button>
            </span>
          ))}
        </div>, document.body,
      )}
    </div>
  );
}

type FileActions = { preview: () => void; download: () => void; trash: () => void; del: () => void; rename: () => void; star: () => void; share: () => void; link: () => void; cut: () => void; up: (() => void) | undefined; extract: (() => void) | undefined };
function fileMenuItems(f: FileItem, mode: Mode, a: FileActions): MenuItem[] {
  if (f.editable === false) return [
    { icon: "visibility", label: "Open preview", run: a.preview },
    { icon: "download", label: "Download", run: a.download },
  ];
  return mode === "trash"
    ? [{ icon: "restore_from_trash", label: "Restore", run: a.trash }, { icon: "delete_forever", label: "Delete forever", run: a.del, danger: true }]
    : [
        { icon: "visibility", label: "Open preview", run: a.preview },
        { icon: "download", label: "Download", run: a.download },
        ...(a.extract ? [{ icon: "unarchive", label: "Extract here", run: a.extract }] : []),
        { icon: "edit", label: "Rename", run: a.rename, sep: true },
        { icon: "content_cut", label: "Cut to move", run: a.cut },
        ...(a.up ? [{ icon: "drive_file_move", label: "Move up a folder", run: a.up }] : []),
        { icon: "star", label: f.starred ? "Remove star" : "Add star", run: a.star, sep: true },
        { icon: "link", label: "Get link", run: a.link },
        ...(f.visibility === "public" ? [{ icon: "link_off", label: "Turn off link", run: a.share }] : []),
        { icon: "delete", label: "Move to trash", run: a.trash, danger: true, sep: true },
      ];
}

function FileMenu({ f, mode, items: a }: { f: FileItem; mode: Mode; items: FileActions }) {
  return <ItemMenu label={`${f.name} options`} items={fileMenuItems(f, mode, a)} />;
}

function MoveDialog({ folders, canMove, onMove, onClose }: { folders: Folder[]; canMove: (target: string | null) => boolean; onMove: (target: string | null) => void; onClose: () => void }) {
  const depth = (folder: Folder) => {
    let value = 0;
    let parent = folder.parent;
    while (parent && value < 12) { value += 1; parent = folders.find((item) => item.id === parent)?.parent ?? null; }
    return value;
  };
  return <Dialog title="Move selection" onClose={onClose}>
    <div className="move-list" role="list" aria-label="Destination folders">
      <button type="button" className="move-destination" disabled={!canMove(null)} onClick={() => onMove(null)}><Icon name="home_storage" /><span>My Drive</span></button>
      {folders.map((folder) => <button type="button" className="move-destination" key={folder.id} disabled={!canMove(folder.id)} style={{ paddingLeft: 14 + depth(folder) * 18 }} onClick={() => onMove(folder.id)}>
        <span className="rail-dot" style={{ background: folder.color }} /><span>{folder.name}</span>
      </button>)}
    </div>
    <div className="dlg-actions"><M3 className="m3-text" onClick={onClose}>Cancel</M3></div>
  </Dialog>;
}

function Dialog({ title, children, onClose }: { title: string; children: ReactNode; onClose: () => void }) {
  useEffect(() => {
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    document.addEventListener("keydown", esc);
    return () => document.removeEventListener("keydown", esc);
  }, [onClose]);
  return createPortal(
    <div className="scrim" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="dlg" role="dialog" aria-modal="true" aria-label={title}>
        <h2 className="dlg-title">{title}</h2>
        {children}
      </div>
    </div>, document.body,
  );
}

function Preview({ f, onClose, onDownload, onExtract, hasPrevious, hasNext, onPrevious, onNext }: { f: FileItem; onClose: () => void; onDownload: () => void; onExtract: () => void; hasPrevious: boolean; hasNext: boolean; onPrevious: () => void; onNext: () => void }) {
  const [zoom, setZoom] = useState(1);
  useEffect(() => setZoom(1), [f.id]);
  useEffect(() => {
    const keys = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
      else if (event.key === "ArrowLeft" && hasPrevious) onPrevious();
      else if (event.key === "ArrowRight" && hasNext) onNext();
    };
    document.addEventListener("keydown", keys);
    return () => document.removeEventListener("keydown", keys);
  }, [onClose, onPrevious, onNext, hasPrevious, hasNext]);
  return createPortal(
    <div className="viewer" onCopy={(e) => { if (f.kind === "image") e.preventDefault(); }} onContextMenu={(e) => { if (f.kind === "image") e.preventDefault(); }} role="dialog" aria-modal="true" aria-label={`Preview of ${f.name}`}>
      <header className="viewer-top">
        <button type="button" className="icon-btn" onClick={onClose} aria-label="Close preview"><Icon name="arrow_back" /></button>
        <span className="viewer-name"><Icon name={KIND_META[f.kind].icon} size={20} /><b>{f.name}</b><small>{fmtBytes(f.bytes)} · {f.owner} · {f.visibility}</small></span>
        {f.kind === "image" && (
          <span className="seg">
            <button type="button" onClick={() => setZoom((z) => Math.max(0.5, z - 0.25))} aria-label="Zoom out"><Icon name="zoom_out" size={20} /></button>
            <button type="button" onClick={() => setZoom(1)} aria-label="Reset zoom">{Math.round(zoom * 100)}%</button>
            <button type="button" onClick={() => setZoom((z) => Math.min(3, z + 0.25))} aria-label="Zoom in"><Icon name="zoom_in" size={20} /></button>
          </span>
        )}
        <div className="viewer-actions">
          {f.kind === "archive" && <M3 className="m3-tonal" onClick={onExtract}><Icon name="unarchive" />Extract here</M3>}
          <M3 className="m3-filled" onClick={onDownload}><Icon name="download" />Download</M3>
        </div>
      </header>
      <div className="viewer-body" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
        {hasPrevious && <button type="button" className="icon-btn viewer-nav viewer-prev" aria-label="Previous file" onClick={onPrevious}><Icon name="arrow_back_ios_new" size={22} /></button>}
        {f.kind === "image" && f.src ? <img src={f.src} alt={f.name} draggable={false} style={{ transform: `scale(${zoom})` }} />
          : f.kind === "pdf" && f.src ? <PdfPreview src={f.src} />
          : f.kind === "media" && f.src ? (/\.(mp3|wav|flac|m4a|aac|ogg)$/i.test(f.name) ? <audio controls src={f.src} /> : <video controls src={f.src} />)
          : (f.kind === "text" || f.kind === "code") && f.content !== undefined ? (
            <pre className={cn("viewer-text", f.kind === "code" && "is-code")}>
              {f.content.split("\n").map((l, i) => <span key={i}><i>{i + 1}</i>{l || " "}{"\n"}</span>)}
            </pre>
          ) : (
            <div className="viewer-card"><TypeCard f={f} big /><p>{["image", "pdf", "media"].includes(f.kind) ? "Loading the file from GitDrive…" : f.kind === "archive" ? "Extract this zip to browse its files as a folder." : "This file type opens in its own app. Download it to view."}</p></div>
          )}
        {hasNext && <button type="button" className="icon-btn viewer-nav viewer-next" aria-label="Next file" onClick={onNext}><Icon name="arrow_forward_ios" size={22} /></button>}
      </div>
    </div>, document.body,
  );
}

/* ---------------- Settings ---------------- */

const MODES: { id: ThemeMode; label: string; icon: string }[] = [
  { id: "dark", label: "Dark", icon: "dark_mode" },
  { id: "light", label: "Light", icon: "light_mode" },
  { id: "beige", label: "Beige", icon: "coffee" },
  { id: "mud", label: "Mud", icon: "landscape" },
];

export function SettingsPage() {
  const router = useRouter();
  const theme = useTheme();
  const { user } = useSession();
  const { preferences, savePreferences } = useDrivePreferences();
  const [draft, setDraft] = useState(preferences);
  const [pwd, setPwd] = useState<{ old: string; a: string; b: string; err: string } | null>(null);
  const [accountBusy, setAccountBusy] = useState(false);
  const photo = useRef<HTMLInputElement>(null);
  const username = user?.username ?? preferences.username;
  useEffect(() => setDraft(preferences), [preferences]);
  const dirty = JSON.stringify(draft) !== JSON.stringify(preferences);

  const pickPhoto = (file: File | undefined) => {
    if (!file) return;
    const img = new Image();
    img.onload = () => {
      const c = document.createElement("canvas"); c.width = c.height = 160;
      const s = Math.min(img.width, img.height);
      c.getContext("2d")?.drawImage(img, (img.width - s) / 2, (img.height - s) / 2, s, s, 0, 0, 160, 160);
      savePreferences({ ...preferences, avatar: c.toDataURL("image/jpeg", 0.85) });
      toast("Profile picture updated");
    };
    img.src = URL.createObjectURL(file);
  };

  return (
    <Shell active="/settings">
      <div className="work settings">
        <h1 className="work-title">Settings</h1>
        <section className="set-grid">
          <div className="set-col">
            <div className="set-card set-profile">
              <h2>Profile</h2>
              <p className="set-note">Display name and photo are stored on this device</p>
              <div className="profile-main">
                <div className="avatar-edit">
                  <Avatar xl />
                  <button type="button" className="avatar-btn" aria-label="Change profile picture" onClick={() => photo.current?.click()}><Icon name="photo_camera" size={18} /></button>
                  <input ref={photo} type="file" accept="image/*" hidden onChange={(e) => { pickPhoto(e.target.files?.[0]); e.target.value = ""; }} />
                </div>
                <div className="profile-identity">
                  <label className="field"><span className="field-label">Display name</span>
                    <span className="field-box"><Icon name="person" /><input aria-label="Display name" autoComplete="nickname" value={draft.displayName} onChange={(event) => setDraft({ ...draft, displayName: event.target.value })} /></span></label>
                  <div className="profile-links">
                    <span className="profile-username" aria-label={`Username ${username}`}>@{username}</span>
                    {preferences.avatar && <span className="profile-actions"><button type="button" className="profile-remove" onClick={() => savePreferences({ ...preferences, avatar: "" })}>Remove photo</button></span>}
                  </div>
                </div>
              </div>
            </div>

            <div className="set-card set-privacy">
              <h2>Privacy and files</h2>
              <div className="toggle-list">
                <Toggle label="New uploads are public" hint="Creates a share link for every new file." on={draft.defaultPublic} set={(v) => setDraft({ ...draft, defaultPublic: v })} />
                <Toggle label="Hide thumbnails" hint="Images and PDFs show a type icon instead of a preview." on={draft.hideThumbs} set={(v) => setDraft({ ...draft, hideThumbs: v })} />
              </div>
            </div>
          </div>

          <div className="set-col">
            <div className="set-card set-look">
              <h2>Appearance</h2>
              <p className="set-note">Pick a theme and an accent color</p>
              <div className="mode-pick" role="radiogroup" aria-label="Theme mode">
                {MODES.map((m) => (
                  <button key={m.id} type="button" role="radio" aria-checked={theme.mode === m.id} className={cn("mode-opt glow", `mode-${m.id}`, theme.mode === m.id && "is-on")} onClick={() => theme.setMode(m.id)}>
                    <span className="mode-art"><i /><i /><i /></span>
                    <span><Icon name={m.icon} size={20} />{m.label}</span>
                  </button>
                ))}
              </div>
              <h3>Accent</h3>
              <div className="tones" role="radiogroup" aria-label="Accent tone">
                {PALETTES.map((p) => (
                  <button key={p.id} type="button" role="radio" aria-label={p.label} title={p.label} aria-checked={theme.palette === p.id} className={cn("tone glow", theme.palette === p.id && "is-on")}
                    style={{ "--sw": p.swatch } as CSSProperties} onClick={() => theme.setPalette(p.id)}>
                    <span className="tone-dot">{theme.palette === p.id && <Icon name="check" size={14} />}</span>
                  </button>
                ))}
              </div>
            </div>

            <div className="set-card set-account">
              <div className="set-account-copy">
                <h2>Account</h2>
                <p>Signed in as <b>@{username}</b>. Your files are stored on the GitDrive server.</p>
              </div>
              <div className="set-actions">
                <M3 type="button" className="m3-tonal" onClick={() => setPwd({ old: "", a: "", b: "", err: "" })}><Icon name="password" />Change password</M3>
                <M3 type="button" className="m3-filled" onClick={() => { signOut(); router.push("/"); }}><Icon name="logout" />Sign out</M3>
              </div>
            </div>
          </div>
        </section>

        <div className={cn("save-bar", dirty && "is-on")} aria-hidden={!dirty} inert={!dirty}>
          <span>Unsaved changes</span>
          <M3 className="m3-text" onClick={() => setDraft(preferences)}>Discard</M3>
          <M3 className="m3-filled" onClick={() => { savePreferences({ ...draft, displayName: draft.displayName.trim() || username, username, avatar: preferences.avatar }); toast("Settings saved"); }}>Save</M3>
        </div>
      </div>
      {pwd && <Dialog title="Change password" onClose={() => setPwd(null)}>
        <label className="field"><span className="field-label">Current password</span><span className="field-box"><Icon name="key" /><input autoFocus type="password" aria-label="Current password" autoComplete="current-password" value={pwd.old} onChange={(event) => setPwd({ ...pwd, old: event.target.value })} /></span></label>
        <label className="field"><span className="field-label">New password</span><span className="field-box"><Icon name="key" /><input type="password" aria-label="New password" autoComplete="new-password" value={pwd.a} onChange={(event) => setPwd({ ...pwd, a: event.target.value })} /></span></label>
        <label className="field"><span className="field-label">Confirm password</span><span className="field-box"><Icon name="key" /><input type="password" aria-label="Confirm password" autoComplete="new-password" value={pwd.b} onChange={(event) => setPwd({ ...pwd, b: event.target.value })} /></span></label>
        {pwd.err && <p className="field-error" role="alert">{pwd.err}</p>}
        <div className="dlg-actions"><M3 className="m3-text" onClick={() => setPwd(null)}>Cancel</M3><M3 className="m3-filled" disabled={accountBusy} onClick={async () => {
          if (pwd.a.length < 8) { setPwd({ ...pwd, err: "Use at least 8 characters." }); return; }
          if (pwd.a !== pwd.b) { setPwd({ ...pwd, err: "The passwords do not match." }); return; }
          setAccountBusy(true);
          try {
            await api.changePassword(pwd.old, pwd.a);
            setPwd(null); toast("Password updated");
          } catch (error) { setPwd({ ...pwd, err: error instanceof Error ? error.message : "Could not update your password. Try again." }); }
          finally { setAccountBusy(false); }
        }}>Update</M3></div>
      </Dialog>}
    </Shell>
  );
}

function Toggle({ label, hint, on, set }: { label: string; hint: string; on: boolean; set: (v: boolean) => void }) {
  return (
    <button type="button" role="switch" aria-checked={on} aria-label={label} className={cn("toggle", on && "is-on")} onClick={() => set(!on)}>
      <span className="toggle-text"><b>{label}</b><small>{hint}</small></span>
      <span className="switch"><span className="knob">{on && <Icon name="check" size={16} />}</span></span>
    </button>
  );
}

function sharedItemToFile(item: SharedItem): FileItem {
  return {
    id: item.id, name: item.name, kind: kindOfName(item.name, item.mime ?? ""), bytes: item.size,
    parent: null, owner: item.owner ?? "GitDrive", visibility: "public",
    when: isoMs(item.created_at), ...(item.raw_url ? { src: item.raw_url } : {}),
    ...(item.mime ? { mime: item.mime } : {}),
  };
}

/** Public capability links are resolved by the API, not from a local drive snapshot. */
export function SharedLinkPage({ token }: { token: string }) {
  const [info, setInfo] = useState<SharedInfo | null>(null);
  const [parent, setParent] = useState<string | null>(null);
  const [preview, setPreview] = useState<FileItem | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    let alive = true;
    setLoading(true);
    setError("");
    void api.sharedInfo(token, parent ?? undefined)
      .then((data) => { if (alive) { setInfo(data); setLoading(false); } })
      .catch((err) => { if (alive) { setError(err instanceof Error ? err.message : "This link is unavailable."); setLoading(false); } });
    return () => { alive = false; };
  }, [token, parent]);

  const download = (item: SharedItem) => {
    if (!item.raw_url) { toast("This file has no download link"); return; }
    triggerDownload(item.raw_url);
    toast(`Downloading ${item.name}`);
  };
  const openSharedPreview = async (item: SharedItem) => {
    const file = sharedItemToFile(item);
    setPreview(file);
    if ((file.kind !== "text" && file.kind !== "code") || !item.raw_url) return;
    try {
      const response = await fetch(item.raw_url);
      if (!response.ok) return;
      const content = (await response.text()).slice(0, 200000);
      setPreview((current) => current?.id === file.id ? { ...current, content } : current);
    } catch { /* the type card remains as the fallback */ }
  };
  const downloadPreview = (file: FileItem) => {
    if (file.content !== undefined) {
      const url = URL.createObjectURL(new Blob([file.content], { type: "text/plain" }));
      triggerDownload(url);
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
      toast(`Downloading ${file.name}`);
    } else if (file.src) {
      triggerDownload(file.src);
      toast(`Downloading ${file.name}`);
    } else {
      toast("This file has no download link");
    }
  };

  const root = info?.root;
  const folders = root?.type === "folder" ? info?.children.filter((item) => item.type === "folder") ?? [] : [];
  const files = root?.type === "file" ? [root] : info?.children.filter((item) => item.type === "file") ?? [];

  return <main className="shared-link-page">
    <header><Brand /><M3 asChild className="m3-tonal"><Link href="/">Home</Link></M3></header>
    {loading ? <div className="empty"><Loader size={44} /><p>Opening the link…</p></div>
      : error || !root ? <div className="empty"><Icon name="link_off" size={48} /><h1>Link unavailable</h1><p>{error || "This link is private, deleted, or has expired."}</p></div>
      : <>
        <p className="shared-link-note">Shared by {root.owner ?? "a GitDrive member"} · {info?.views ?? 0} {info?.views === 1 ? "view" : "views"}</p>
        <h1>{parent ? info?.path.at(-1)?.name ?? root.name : root.name}</h1>
        {parent && <M3 className="m3-text" onClick={() => setParent(info?.path.at(-2)?.id ?? null)}><Icon name="arrow_back" />Back</M3>}
        {folders.length > 0 && <section className={cn("folders", areFoldersCompact(folders.length) && "is-compact")} aria-label="Shared folders">{folders.map((item) => <div className="folder-card" key={item.id}><M3 className="folder-hit" onClick={() => setParent(item.id)}><FolderGlyph color={folderColorFor(item.id)} size={.34} /><span className="folder-meta"><b>{item.name}</b></span></M3></div>)}</section>}
        <MasonryGallery label="Shared files">{files.map((item) => <article key={item.id} className="tile"><M3 className="tile-hit" aria-label={`Preview ${item.name}`} onClick={() => void openSharedPreview(item)}><Thumb f={sharedItemToFile(item)} /></M3><footer className="tile-foot"><span className="tile-name"><b>{item.name}</b><small>{fmtBytes(item.size)}</small></span><M3 className="icon-btn" aria-label={`Download ${item.name}`} onClick={() => download(item)}><Icon name="download" /></M3></footer></article>)}</MasonryGallery>
        {root.type === "folder" && folders.length === 0 && files.length === 0 && <div className="empty"><p>This folder is empty.</p></div>}
      </>}
    {preview && <Preview f={preview} onClose={() => setPreview(null)} onDownload={() => downloadPreview(preview)} onExtract={() => {}} hasPrevious={false} hasNext={false} onPrevious={() => {}} onNext={() => {}} />}
    <Snack />
  </main>;
}
