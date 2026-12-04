import type { Profile, ProgressRecord } from "./types";

export interface RemoteSession {
  profile: Profile;
  expiresAt: string;
}

interface ProgressResponse {
  records: ProgressRecord[];
}

export interface LiveMapRegistration {
  mapId: string;
  bounds: {
    minX: number;
    minY: number;
    maxX: number;
    maxY: number;
  };
}

export interface LivePosition {
  mapId: string;
  x: number;
  y: number;
  floorId?: string;
  timestamp: number;
  receivedAt?: number;
}

interface LiveSessionResponse {
  token: string;
  maps: string[];
}

const apiBase = `${import.meta.env.BASE_URL}api`;

export class SyncApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
  }
}

async function readError(response: Response): Promise<string> {
  try {
    const payload = (await response.json()) as { error?: unknown };
    if (typeof payload.error === "string") {
      return payload.error;
    }
  } catch {
    // Fall back to a generic message below.
  }
  return `API request thất bại (${response.status}).`;
}

async function apiFetch(
  path: string,
  options: RequestInit = {},
): Promise<Response> {
  return fetch(`${apiBase}${path}`, {
    credentials: "include",
    ...options,
    headers: {
      "X-Wayfinder-Client": "web",
      ...options.headers,
    },
  });
}

export class SyncClient {
  async getSession(): Promise<RemoteSession | undefined> {
    const response = await apiFetch("/session");
    if (response.status === 401) {
      return undefined;
    }
    if (!response.ok) {
      throw new SyncApiError(await readError(response), response.status);
    }
    return (await response.json()) as RemoteSession;
  }

  async claimInvite(code: string): Promise<RemoteSession> {
    const response = await apiFetch("/invites/claim", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ code }),
    });
    if (!response.ok) {
      throw new SyncApiError(await readError(response), response.status);
    }
    return (await response.json()) as RemoteSession;
  }

  async pullProgress(mapId: string): Promise<ProgressRecord[]> {
    const response = await apiFetch(
      `/progress?mapId=${encodeURIComponent(mapId)}`,
    );
    if (!response.ok) {
      throw new SyncApiError(await readError(response), response.status);
    }
    return ((await response.json()) as ProgressResponse).records;
  }

  async pushProgress(
    records: ProgressRecord[],
  ): Promise<ProgressRecord[]> {
    const response = await apiFetch("/progress/sync", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        records: records.map((record) => ({
          mapId: record.mapId,
          markerId: record.markerId,
          done: record.done,
        })),
      }),
    });
    if (!response.ok) {
      throw new SyncApiError(await readError(response), response.status);
    }
    return ((await response.json()) as ProgressResponse).records;
  }

  async createLiveSession(maps: LiveMapRegistration[]): Promise<LiveSessionResponse> {
    const response = await apiFetch("/live/session", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ maps }),
    });
    if (!response.ok) {
      throw new SyncApiError(await readError(response), response.status);
    }
    return (await response.json()) as LiveSessionResponse;
  }

  async addLiveMaps(token: string, maps: LiveMapRegistration[]): Promise<string[]> {
    const response = await apiFetch("/live/session/maps", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ token, maps }),
    });
    if (!response.ok) {
      throw new SyncApiError(await readError(response), response.status);
    }
    return ((await response.json()) as { maps: string[] }).maps;
  }

  async stopLiveSession(token: string): Promise<void> {
    const response = await apiFetch("/live/session/stop", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ token }),
    });
    if (!response.ok && response.status !== 204) {
      throw new SyncApiError(await readError(response), response.status);
    }
  }

  openLiveStream(
    mapId: string,
    onPosition: (position: LivePosition) => void,
    onStatus: (status: { stale: boolean; lastUpdateAt?: number }) => void,
    onError: () => void,
  ): () => void {
    const stream = new EventSource(
      `${apiBase}/live/stream?mapId=${encodeURIComponent(mapId)}`,
      { withCredentials: true },
    );
    const positionHandler = (event: MessageEvent<string>) => {
      onPosition(JSON.parse(event.data) as LivePosition);
    };
    const statusHandler = (event: MessageEvent<string>) => {
      onStatus(JSON.parse(event.data) as { stale: boolean; lastUpdateAt?: number });
    };
    stream.addEventListener("position", positionHandler);
    stream.addEventListener("status", statusHandler);
    stream.addEventListener("error", onError);
    return () => {
      stream.removeEventListener("position", positionHandler);
      stream.removeEventListener("status", statusHandler);
      stream.removeEventListener("error", onError);
      stream.close();
    };
  }

  async logout(): Promise<void> {
    const response = await apiFetch("/logout", { method: "POST" });
    if (!response.ok && response.status !== 204) {
      throw new SyncApiError(await readError(response), response.status);
    }
  }
}
