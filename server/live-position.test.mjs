import assert from "node:assert/strict";
import { test } from "node:test";
import {
  LiveSessionRegistry,
  normalizeLiveBounds,
  validateLivePosition,
} from "./live-position.mjs";

const bounds = { minX: 0, minY: 0, maxX: 1000, maxY: 800 };

test("normalizes valid live bounds and rejects inverted bounds", () => {
  assert.deepEqual(normalizeLiveBounds(bounds), bounds);
  assert.equal(normalizeLiveBounds({ ...bounds, maxX: 0 }), undefined);
});

test("accepts a current position inside a registered map", () => {
  const registry = new LiveSessionRegistry();
  const token = "a".repeat(43);
  const session = registry.register(token, "map-a", bounds, "owner");
  const result = validateLivePosition(
    {
      mapId: "map-a",
      x: 120,
      y: 240,
      timestamp: 1_000,
    },
    session,
    1_000,
  );

  assert.equal(result.error, undefined);
  assert.equal(result.position?.mapId, "map-a");
});

test("rejects unknown maps, out-of-bounds coordinates, and stale timestamps", () => {
  const registry = new LiveSessionRegistry();
  const token = "b".repeat(43);
  const session = registry.register(token, "map-a", bounds, "owner");

  assert.match(
    validateLivePosition(
      { mapId: "map-b", x: 1, y: 1, timestamp: 1_000 },
      session,
      1_000,
    ).error,
    /chưa được đăng ký/,
  );
  assert.match(
    validateLivePosition(
      { mapId: "map-a", x: 1001, y: 1, timestamp: 1_000 },
      session,
      1_000,
    ).error,
    /ngoài phạm vi/,
  );
  assert.match(
    validateLivePosition(
      { mapId: "map-a", x: 1, y: 1, timestamp: 1 },
      session,
      40_000,
    ).error,
    /cũ hoặc sai lệch/,
  );
});

test("publishes only to subscribers watching the same map", () => {
  const registry = new LiveSessionRegistry();
  const token = "c".repeat(43);
  const session = registry.register(token, "map-a", bounds, "owner");
  registry.register(token, "map-b", bounds, "owner");
  const responses = [
    { chunks: [], write(chunk) { this.chunks.push(chunk); }, destroyed: false, writableEnded: false },
    { chunks: [], write(chunk) { this.chunks.push(chunk); }, destroyed: false, writableEnded: false },
  ];
  const cleanupA = registry.subscribe(session.tokenHash, "map-a", responses[0]);
  const cleanupB = registry.subscribe(session.tokenHash, "map-b", responses[1]);

  registry.publish(token, {
    mapId: "map-a",
    x: 10,
    y: 20,
    timestamp: 1_000,
    receivedAt: 1_000,
  });

  assert.match(responses[0].chunks.join(""), /event: position/);
  assert.doesNotMatch(responses[1].chunks.join(""), /event: position/);
  cleanupA();
  cleanupB();
  assert.equal(session.clients.size, 0);
});
