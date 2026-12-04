import { hashToken } from "./security.mjs";

export const LIVE_TOKEN_PATTERN = /^[a-zA-Z0-9_-]{32,100}$/;
export const LIVE_STALE_AFTER_MS = 10_000;
const MAX_COORDINATE_RANGE = 10_000_000;

function isFiniteNumber(value) {
  return typeof value === "number" && Number.isFinite(value);
}

export function normalizeLiveBounds(bounds) {
  if (
    typeof bounds !== "object" ||
    bounds === null ||
    !isFiniteNumber(bounds.minX) ||
    !isFiniteNumber(bounds.minY) ||
    !isFiniteNumber(bounds.maxX) ||
    !isFiniteNumber(bounds.maxY) ||
    bounds.maxX <= bounds.minX ||
    bounds.maxY <= bounds.minY ||
    bounds.maxX - bounds.minX > MAX_COORDINATE_RANGE ||
    bounds.maxY - bounds.minY > MAX_COORDINATE_RANGE
  ) {
    return undefined;
  }

  return {
    minX: bounds.minX,
    minY: bounds.minY,
    maxX: bounds.maxX,
    maxY: bounds.maxY,
  };
}

export function validateLivePosition(payload, session, now = Date.now()) {
  if (
    typeof payload !== "object" ||
    payload === null ||
    typeof payload.mapId !== "string" ||
    !isFiniteNumber(payload.x) ||
    !isFiniteNumber(payload.y) ||
    !Number.isInteger(payload.timestamp)
  ) {
    return { error: "Vị trí live không hợp lệ." };
  }

  const bounds = session.maps.get(payload.mapId);
  if (!bounds) {
    return { error: "Bản đồ này chưa được đăng ký cho live session." };
  }
  if (
    payload.x < bounds.minX ||
    payload.x > bounds.maxX ||
    payload.y < bounds.minY ||
    payload.y > bounds.maxY
  ) {
    return { error: "Tọa độ nằm ngoài phạm vi bản đồ." };
  }
  if (
    payload.timestamp < now - 30_000 ||
    payload.timestamp > now + 10_000
  ) {
    return { error: "Timestamp của vị trí đã cũ hoặc sai lệch." };
  }
  if (
    payload.floorId !== undefined &&
    (typeof payload.floorId !== "string" || payload.floorId.length > 128)
  ) {
    return { error: "floorId không hợp lệ." };
  }

  return {
    position: {
      mapId: payload.mapId,
      x: payload.x,
      y: payload.y,
      ...(payload.floorId ? { floorId: payload.floorId } : {}),
      timestamp: payload.timestamp,
      receivedAt: now,
    },
  };
}

function writeEvent(response, event, payload) {
  response.write(`event: ${event}\ndata: ${JSON.stringify(payload)}\n\n`);
}

export class LiveSessionRegistry {
  constructor({ staleAfterMs = LIVE_STALE_AFTER_MS, now = () => Date.now() } = {}) {
    this.sessions = new Map();
    this.staleAfterMs = staleAfterMs;
    this.now = now;
  }

  register(token, mapId, bounds, ownerProfileId) {
    const tokenHash = hashToken(token);
    let session = this.sessions.get(tokenHash);
    if (!session) {
      session = {
        tokenHash,
        ownerProfileId,
        maps: new Map(),
        clients: new Set(),
        position: undefined,
        lastUpdateAt: 0,
      };
      this.sessions.set(tokenHash, session);
    }
    if (ownerProfileId) {
      session.ownerProfileId = ownerProfileId;
    }
    session.maps.set(mapId, bounds);
    return session;
  }

  get(token) {
    return this.sessions.get(hashToken(token));
  }

  getForOwner(ownerProfileId) {
    return [...this.sessions.values()].find(
      (session) => session.ownerProfileId === ownerProfileId,
    );
  }

  removeForOwner(ownerProfileId) {
    const session = this.getForOwner(ownerProfileId);
    if (!session) {
      return false;
    }
    return this.removeHash(session.tokenHash);
  }

  remove(token) {
    return this.removeHash(hashToken(token));
  }

  removeHash(tokenHash) {
    const session = this.sessions.get(tokenHash);
    if (!session) {
      return false;
    }
    for (const client of session.clients) {
      clearInterval(client.heartbeat);
      client.response.end();
    }
    this.sessions.delete(tokenHash);
    return true;
  }

  publish(token, position) {
    const session = this.get(token);
    if (!session) {
      return false;
    }
    session.position = position;
    session.lastUpdateAt = this.now();
    for (const client of session.clients) {
      if (client.mapId === position.mapId) {
        writeEvent(client.response, "position", position);
      }
    }
    return true;
  }

  subscribe(token, mapId, response) {
    const session = this.sessions.get(token);
    if (!session) {
      return undefined;
    }

    const client = {
      mapId,
      response,
      heartbeat: undefined,
      stale: true,
    };
    session.clients.add(client);
    const current = session.position?.mapId === mapId
      ? session.position
      : undefined;
    writeEvent(response, "status", this.status(session, current));
    if (current) {
      client.stale = this.isStale(session);
    }
    client.heartbeat = setInterval(() => {
      if (response.destroyed || response.writableEnded) {
        this.unsubscribe(session, client);
        return;
      }
      response.write(": heartbeat\n\n");
      const currentPosition = session.position?.mapId === mapId
        ? session.position
        : undefined;
      const stale = this.isStale(session);
      if (stale !== client.stale) {
        client.stale = stale;
        writeEvent(response, "status", this.status(session, currentPosition));
      }
    }, 2_000);

    return () => this.unsubscribe(session, client);
  }

  isStale(session) {
    return !session.lastUpdateAt || this.now() - session.lastUpdateAt > this.staleAfterMs;
  }

  status(session, position) {
    return {
      connected: true,
      stale: this.isStale(session),
      lastUpdateAt: session.lastUpdateAt || undefined,
      position,
    };
  }

  unsubscribe(session, client) {
    clearInterval(client.heartbeat);
    session.clients.delete(client);
  }
}
