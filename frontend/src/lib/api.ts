/* Typed client for the GitDrive FastAPI backend.
   The API uses bearer tokens (not cookies), so the token is kept in localStorage
   and every request sends `Authorization: Bearer <token>`. */

export const API_BASE = (process.env["NEXT_PUBLIC_API_URL"] || "http://localhost:10000").replace(/\/+$/, "");

const TOKEN_KEY = "gitdrive-token";
export const AUTH_EXPIRED_EVENT = "gitdrive-auth-expired";

export function getToken(): string | null {
  if (typeof window === "undefined") return null;
  try { return window.localStorage.getItem(TOKEN_KEY); } catch { return null; }
}

export function setToken(token: string | null) {
  if (typeof window === "undefined") return;
  try {
    if (token) window.localStorage.setItem(TOKEN_KEY, token);
    else window.localStorage.removeItem(TOKEN_KEY);
  } catch { /* storage may be unavailable */ }
}

export class ApiError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.name = "ApiError";
    this.status = status;
  }
}

type RequestOptions = {
  method?: string;
  body?: unknown;
  raw?: BodyInit;
  headers?: Record<string, string>;
  signal?: AbortSignal;
};

async function request<T>(path: string, options: RequestOptions = {}): Promise<T> {
  const headers: Record<string, string> = { ...(options.headers ?? {}) };
  const token = getToken();
  if (token) headers["Authorization"] = `Bearer ${token}`;

  let body: BodyInit | undefined;
  if (options.raw !== undefined) {
    body = options.raw;
  } else if (options.body !== undefined) {
    headers["Content-Type"] = "application/json";
    body = JSON.stringify(options.body);
  }

  let response: Response;
  try {
    const init: RequestInit = {
      method: options.method ?? (body === undefined ? "GET" : "POST"),
      headers,
      body: body ?? null,
    };
    if (options.signal) init.signal = options.signal;
    response = await fetch(`${API_BASE}${path}`, init);
  } catch (error) {
    if (error instanceof DOMException && error.name === "AbortError") throw error;
    throw new ApiError(0, "Could not reach the GitDrive server. Check that the API is running.");
  }

  if (response.status === 401 && token) {
    setToken(null);
    if (typeof window !== "undefined") window.dispatchEvent(new Event(AUTH_EXPIRED_EVENT));
  }

  if (!response.ok) {
    let detail = response.statusText || `Request failed (${response.status})`;
    try {
      const data: unknown = await response.json();
      if (data && typeof data === "object" && "detail" in data) {
        const value = (data as { detail: unknown }).detail;
        if (typeof value === "string") detail = value;
        else if (Array.isArray(value)) {
          detail = value.map((item) => {
            if (item && typeof item === "object" && "msg" in item) return String((item as { msg: unknown }).msg);
            return String(item);
          }).join(", ");
        }
      }
    } catch { /* non-JSON error body */ }
    throw new ApiError(response.status, detail);
  }

  if (response.status === 204) return undefined as T;
  const text = await response.text();
  return (text ? JSON.parse(text) : undefined) as T;
}

/* ------------------------------------------------------------------ types */

export type ApiUser = {
  username: string;
  email?: string | null;
  is_admin: boolean;
  used_bytes: number;
  quota_bytes: number;
  created_at?: string | null;
};

export type AuthResponse = { token: string; user: ApiUser };

export type SpaceType = "private" | "public" | "shared";
export type SpaceRole = "viewer" | "editor" | "owner";

export type ApiSpace = {
  id: string;
  name: string;
  type: SpaceType;
  owner: string | null;
  role: SpaceRole;
  member_count: number;
  created_at?: string | null;
};

export type ApiNode = {
  id: string;
  space: string;
  parent: string | null;
  type: "folder" | "file";
  name: string;
  size: number;
  mime?: string | null;
  owner?: string | null;
  created_at?: string | null;
  updated_at?: string | null;
  trashed_at?: string | null;
  starred: boolean;
  shared: boolean;
  role?: SpaceRole;
  path?: { id: string; name: string }[];
};

export type NodeList = { nodes: ApiNode[]; path: { id: string; name: string }[]; role: SpaceRole };

export type ApiShare = {
  token: string;
  page_url: string;
  raw_url: string | null;
  app_url: string;
  expires_at?: string | null;
  views: number;
  created_at?: string | null;
};

export type UploadStart = { upload_id: string; chunk_size: number; total_chunks: number };

export type SharedItem = {
  id: string;
  name: string;
  type: "folder" | "file";
  size: number;
  mime?: string | null;
  created_at?: string | null;
  raw_url?: string;
  owner?: string | null;
};

export type SharedInfo = {
  root: SharedItem;
  views: number;
  children: SharedItem[];
  path: { id: string; name: string }[];
};

export type Member = { username: string; role: SpaceRole };
export type Invite = { id: string; space: string; space_name: string; from: string; role: SpaceRole; created_at?: string | null };
export type SpaceMembers = { owner: string | null; role: SpaceRole; members: Member[]; invites: { id: string; to: string; role: SpaceRole; created_at?: string | null }[] };

/* ------------------------------------------------------------------- auth */

export function signup(username: string, password: string, email: string) {
  return request<AuthResponse>("/api/auth/signup", { body: { username, password, email } });
}

export function login(username: string, password: string) {
  return request<AuthResponse>("/api/auth/login", { body: { username, password } });
}

export function me() {
  return request<ApiUser>("/api/me");
}

export function changePassword(currentPassword: string, newPassword: string) {
  return request<AuthResponse>("/api/me/password", { body: { current_password: currentPassword, new_password: newPassword } });
}

export function forgotPassword(email: string) {
  return request<{ ok: boolean }>("/api/auth/forgot", { body: { email } });
}

export function resetPassword(token: string, password: string) {
  return request<{ ok: boolean }>("/api/auth/reset", { body: { token, password } });
}

/* ----------------------------------------------------------------- spaces */

export function listSpaces() {
  return request<ApiSpace[]>("/api/spaces");
}

export function createSpace(name: string) {
  return request<ApiSpace>("/api/spaces", { body: { name } });
}

export function renameSpace(spaceId: string, name: string) {
  return request<ApiSpace>(`/api/spaces/${encodeURIComponent(spaceId)}`, { method: "PATCH", body: { name } });
}

export function deleteSpace(spaceId: string) {
  return request<{ ok: boolean }>(`/api/spaces/${encodeURIComponent(spaceId)}`, { method: "DELETE" });
}

export function spaceMembers(spaceId: string) {
  return request<SpaceMembers>(`/api/spaces/${encodeURIComponent(spaceId)}/members`);
}

export function inviteMember(spaceId: string, username: string, role: "viewer" | "editor" = "editor") {
  return request<{ id: string; to: string; role: SpaceRole }>(`/api/spaces/${encodeURIComponent(spaceId)}/invites`, { body: { username, role } });
}

export function removeMember(spaceId: string, username: string) {
  return request<{ ok: boolean }>(`/api/spaces/${encodeURIComponent(spaceId)}/members/${encodeURIComponent(username)}`, { method: "DELETE" });
}

export function setMemberRole(spaceId: string, username: string, role: "viewer" | "editor") {
  return request<{ ok: boolean }>(`/api/spaces/${encodeURIComponent(spaceId)}/members/${encodeURIComponent(username)}`, { method: "PATCH", body: { role } });
}

export function listInvites() {
  return request<Invite[]>("/api/invites");
}

export function acceptInvite(inviteId: string) {
  return request<{ ok: boolean; space: string }>(`/api/invites/${encodeURIComponent(inviteId)}/accept`, { method: "POST" });
}

export function declineInvite(inviteId: string) {
  return request<{ ok: boolean }>(`/api/invites/${encodeURIComponent(inviteId)}/decline`, { method: "POST" });
}

/* ------------------------------------------------------------------ nodes */

export function listNodes(spaceId: string, parent: string = "root", trashed = false) {
  const params = new URLSearchParams({ parent, trashed: String(trashed) });
  return request<NodeList>(`/api/spaces/${encodeURIComponent(spaceId)}/nodes?${params.toString()}`);
}

export function getNode(nodeId: string) {
  return request<ApiNode & { role: SpaceRole; path: { id: string; name: string }[] }>(`/api/nodes/${encodeURIComponent(nodeId)}`);
}

export function createFolder(spaceId: string, parent: string | null, name: string) {
  return request<ApiNode>(`/api/spaces/${encodeURIComponent(spaceId)}/folders`, { body: { name, parent } });
}

export function ensureFolders(spaceId: string, parent: string | null, path: string) {
  return request<{ id: string | null }>(`/api/spaces/${encodeURIComponent(spaceId)}/folders/ensure`, { body: { path, parent } });
}

export function patchNode(nodeId: string, patch: { name?: string; parent?: string; starred?: boolean }) {
  return request<ApiNode>(`/api/nodes/${encodeURIComponent(nodeId)}`, { method: "PATCH", body: patch });
}

export function trashNode(nodeId: string) {
  return request<{ ok: boolean }>(`/api/nodes/${encodeURIComponent(nodeId)}/trash`, { method: "POST" });
}

export function restoreNode(nodeId: string) {
  return request<{ ok: boolean }>(`/api/nodes/${encodeURIComponent(nodeId)}/restore`, { method: "POST" });
}

export function deleteNode(nodeId: string) {
  return request<{ ok: boolean }>(`/api/nodes/${encodeURIComponent(nodeId)}`, { method: "DELETE" });
}

export function emptyTrash(spaceId: string) {
  return request<{ ok: boolean; deleted: number }>(`/api/spaces/${encodeURIComponent(spaceId)}/trash/empty`, { method: "POST" });
}

export function recentNodes() {
  return request<ApiNode[]>("/api/recent");
}

export function starredNodes() {
  return request<ApiNode[]>("/api/starred");
}

export function searchNodes(query: string) {
  return request<ApiNode[]>(`/api/search?q=${encodeURIComponent(query)}`);
}

/* ------------------------------------------------------------------ shares */

export function getShare(nodeId: string) {
  return request<{ share: ApiShare | null }>(`/api/nodes/${encodeURIComponent(nodeId)}/share`);
}

export function createShare(nodeId: string, expiresDays?: number) {
  const body = expiresDays === undefined ? {} : { expires_days: expiresDays };
  return request<{ share: ApiShare }>(`/api/nodes/${encodeURIComponent(nodeId)}/share`, { body });
}

export function revokeShare(nodeId: string) {
  return request<{ ok: boolean }>(`/api/nodes/${encodeURIComponent(nodeId)}/share`, { method: "DELETE" });
}

/* -------------------------------------------------------------- downloads */

export function signedUrl(nodeId: string, download = false) {
  return request<{ url: string }>(`/api/nodes/${encodeURIComponent(nodeId)}/url`, { body: { download } });
}

export function zipUrl(spaceId: string, ids: string[], name?: string) {
  const body = name === undefined ? { space: spaceId, ids } : { space: spaceId, ids, name };
  return request<{ url: string }>("/api/zip-url", { body });
}

/* ----------------------------------------------------------------- uploads */

export function startUpload(input: { space: string; parent: string | null; name: string; size: number; mime: string }) {
  return request<UploadStart>("/api/uploads", { body: input });
}

export function putChunk(uploadId: string, index: number, chunk: Blob, signal?: AbortSignal) {
  const options: RequestOptions = {
    method: "PUT",
    raw: chunk,
    headers: { "Content-Type": "application/octet-stream" },
  };
  if (signal) options.signal = signal;
  return request<{ ok: boolean; received: number; total: number }>(`/api/uploads/${encodeURIComponent(uploadId)}/chunks/${index}`, options);
}

export function completeUpload(uploadId: string) {
  return request<ApiNode>(`/api/uploads/${encodeURIComponent(uploadId)}/complete`, { method: "POST" });
}

export function abortUpload(uploadId: string) {
  return request<{ ok: boolean }>(`/api/uploads/${encodeURIComponent(uploadId)}`, { method: "DELETE" });
}

/** Upload one file through the backend's chunked upload session. */
export async function uploadFile(
  space: string,
  parent: string | null,
  file: File,
  onProgress?: (written: number) => void,
  signal?: AbortSignal,
): Promise<ApiNode> {
  const started = await startUpload({ space, parent, name: file.name, size: file.size, mime: file.type });
  try {
    for (let index = 0; index < started.total_chunks; index += 1) {
      if (signal?.aborted) throw new DOMException("Upload cancelled", "AbortError");
      const start = index * started.chunk_size;
      const chunk = file.slice(start, Math.min(file.size, start + started.chunk_size));
      await putChunk(started.upload_id, index, chunk, signal);
      onProgress?.(Math.min(file.size, start + chunk.size));
    }
    return await completeUpload(started.upload_id);
  } catch (error) {
    void abortUpload(started.upload_id).catch(() => {});
    throw error;
  }
}

/* -------------------------------------------------------------------- zip */

export function extractNode(nodeId: string) {
  return request<{ job_id: string }>(`/api/nodes/${encodeURIComponent(nodeId)}/extract`, { method: "POST" });
}

export type Job = { id: string; status: "running" | "done" | "error"; done: number; total: number; skipped: number; error: string | null; folder?: string };

export function jobStatus(jobId: string) {
  return request<Job>(`/api/jobs/${encodeURIComponent(jobId)}`);
}

/* ------------------------------------------------------------ public links */

export function sharedInfo(token: string, parent?: string) {
  const suffix = parent ? `?parent=${encodeURIComponent(parent)}` : "";
  return request<SharedInfo>(`/api/shared/${encodeURIComponent(token)}${suffix}`);
}
