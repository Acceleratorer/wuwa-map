import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, test } from "node:test";
import { createWayfinderServer, RateLimiter } from "./app.mjs";
import { hashToken } from "./security.mjs";

const origin = "http://wayfinder.test";
const tempDirectory = mkdtempSync(join(tmpdir(), "wayfinder-server-"));
const databasePath = join(tempDirectory, "test.sqlite");
const loggedErrors = [];
const silentLogger = { error(_message, context) { loggedErrors.push(context); } };
const { server, repository } = createWayfinderServer({
  databasePath,
  distDirectory: join(tempDirectory, "missing-dist"),
  allowedOrigins: [origin],
  cookieSecure: false,
  trustProxy: true,
  logger: silentLogger,
});

let baseUrl;

before(async () => {
  await new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", resolve);
  });
  const address = server.address();
  if (!address || typeof address === "string") {
    throw new Error("Test server did not expose a TCP address.");
  }
  baseUrl = `http://127.0.0.1:${address.port}/wuwa-map/api`;
});

after(async () => {
  await new Promise((resolve) => server.close(resolve));
  repository.close();
  rmSync(tempDirectory, { recursive: true, force: true });
});

async function api(path, options = {}) {
  return fetch(`${baseUrl}${path}`, options);
}

function jsonHeaders() {
  return {
    "Content-Type": "application/json",
    Origin: origin,
  };
}

test("one-time invite creates a session and syncs authorized progress", async () => {
  const anonymous = await api("/session");
  assert.equal(anonymous.status, 401);

  const inviteCode = "test_invite_code_1234567890";
  const now = Date.now();
  repository.createInvite({
    codeHash: hashToken(inviteCode),
    profileId: "friend",
    expiresAt: now + 60_000,
    now,
  });

  const claim = await api("/invites/claim", {
    method: "POST",
    headers: jsonHeaders(),
    body: JSON.stringify({ code: inviteCode }),
  });
  assert.equal(claim.status, 200);
  const claimBody = await claim.json();
  assert.equal(claimBody.profile.id, "friend");

  const setCookie = claim.headers.get("set-cookie");
  assert.ok(setCookie?.includes("HttpOnly"));
  assert.ok(setCookie?.includes("SameSite=Strict"));
  assert.ok(setCookie?.includes("Max-Age=315360000"));
  assert.ok(setCookie?.includes("Path=/wuwa-map/"));
  const cookie = setCookie.split(";")[0];

  const reusedInvite = await api("/invites/claim", {
    method: "POST",
    headers: jsonHeaders(),
    body: JSON.stringify({ code: inviteCode }),
  });
  assert.equal(reusedInvite.status, 401);

  const session = await api("/session", {
    headers: { Cookie: cookie },
  });
  assert.equal(session.status, 200);
  assert.equal((await session.json()).profile.id, "friend");

  const unauthorizedSync = await api("/progress/sync", {
    method: "POST",
    headers: jsonHeaders(),
    body: JSON.stringify({ records: [] }),
  });
  assert.equal(unauthorizedSync.status, 401);

  const sync = await api("/progress/sync", {
    method: "POST",
    headers: { ...jsonHeaders(), Cookie: cookie },
    body: JSON.stringify({
      records: [
        {
          mapId: "clean-room-demo",
          markerId: "demo-chest-01",
          done: true,
        },
      ],
    }),
  });
  assert.equal(sync.status, 200);
  const syncBody = await sync.json();
  assert.equal(syncBody.records.length, 1);
  assert.equal(syncBody.records[0].done, true);
  assert.equal(syncBody.records[0].pendingSync, false);

  const progress = await api("/progress?mapId=clean-room-demo", {
    headers: { Cookie: cookie },
  });
  assert.equal(progress.status, 200);
  const progressBody = await progress.json();
  assert.equal(progressBody.records.length, 1);
  assert.equal(progressBody.records[0].markerId, "demo-chest-01");
  assert.deepEqual(
    repository.getProgress("owner", "clean-room-demo"),
    [],
  );

  const logout = await api("/logout", {
    method: "POST",
    headers: { Origin: origin, Cookie: cookie },
  });
  assert.equal(logout.status, 204);
  assert.match(logout.headers.get("set-cookie") ?? "", /Max-Age=0/);

  const expiredSession = await api("/session", {
    headers: { Cookie: cookie },
  });
  assert.equal(expiredSession.status, 401);
});

test("state-changing endpoints reject foreign origins and invalid input", async () => {
  const invalidOrigin = await api("/invites/claim", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Origin: "https://attacker.example",
    },
    body: JSON.stringify({ code: "test_invite_code_1234567890" }),
  });
  assert.equal(invalidOrigin.status, 403);

  const invalidBody = await api("/invites/claim", {
    method: "POST",
    headers: jsonHeaders(),
    body: JSON.stringify({ code: "short" }),
  });
  assert.equal(invalidBody.status, 400);

  const wrongContentType = await api("/invites/claim", {
    method: "POST",
    headers: { Origin: origin, "Content-Type": "text/plain" },
    body: "{}",
  });
  assert.equal(wrongContentType.status, 415);
});

test("live session accepts a companion position and streams it to the map", async () => {
  const inviteCode = "live_invite_code_1234567890_123456";
  const now = Date.now();
  repository.createInvite({
    codeHash: hashToken(inviteCode),
    profileId: "owner",
    expiresAt: now + 60_000,
    now,
  });

  const claim = await api("/invites/claim", {
    method: "POST",
    headers: jsonHeaders(),
    body: JSON.stringify({ code: inviteCode }),
  });
  assert.equal(claim.status, 200);
  const cookie = claim.headers.get("set-cookie")?.split(";", 1)[0];
  assert.ok(cookie);

  const liveSession = await api("/live/session", {
    method: "POST",
    headers: { ...jsonHeaders(), Cookie: cookie },
    body: JSON.stringify({
      maps: [
        {
          mapId: "clean-room-demo",
          bounds: { minX: 0, minY: 0, maxX: 1000, maxY: 800 },
        },
      ],
    }),
  });
  assert.equal(liveSession.status, 200);
  const { token } = await liveSession.json();
  assert.match(token, /^[a-zA-Z0-9_-]{32,100}$/);

  const stream = await api("/live/stream?mapId=clean-room-demo", {
    headers: { Cookie: cookie },
  });
  assert.equal(stream.status, 200);
  assert.match(stream.headers.get("content-type") ?? "", /text\/event-stream/);
  const reader = stream.body?.getReader();
  assert.ok(reader);
  const initial = await reader.read();
  assert.match(new TextDecoder().decode(initial.value), /event: status/);

  const position = await api("/live/position", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "X-Wayfinder-Live-Token": token,
    },
    body: JSON.stringify({
      mapId: "clean-room-demo",
      x: 120,
      y: 240,
      timestamp: Date.now(),
    }),
  });
  assert.equal(position.status, 202);
  const update = await reader.read();
  const updateText = new TextDecoder().decode(update.value);
  assert.match(updateText, /event: position/);
  assert.match(updateText, /"x":120/);
  await reader.cancel();
});

test("trusted proxy rate limiting uses the last forwarded address", async () => {
  for (let attempt = 0; attempt < 180; attempt += 1) {
    const response = await api("/health", {
      headers: {
        "X-Forwarded-For": `spoof-${attempt}, 198.51.100.42`,
      },
    });
    assert.equal(response.status, 200);
  }

  const blocked = await api("/health", {
    headers: { "X-Forwarded-For": "another-spoof, 198.51.100.42" },
  });
  assert.equal(blocked.status, 429);

  const otherClient = await api("/health", {
    headers: { "X-Forwarded-For": "spoof, 198.51.100.43" },
  });
  assert.equal(otherClient.status, 200);
});

test("rate limiter reclaims expired entries and caps unique clients", () => {
  const realNow = Date.now;
  let now = realNow();
  Date.now = () => now;

  try {
    const limiter = new RateLimiter(2);
    assert.equal(limiter.consume("client-a", 1, 10), true);
    assert.equal(limiter.consume("client-b", 1, 10), true);
    assert.equal(limiter.consume("client-c", 1, 10), false);

    now += 11;
    assert.equal(limiter.consume("client-c", 1, 10), true);
    assert.equal(limiter.consume("client-a", 1, 10), true);
  } finally {
    Date.now = realNow;
  }
});

test("unexpected request errors do not log query strings", async () => {
  const staticBaseUrl = baseUrl.replace(/\/api$/, "");
  const response = await fetch(`${staticBaseUrl}/?invite=secret-test-value`);
  assert.equal(response.status, 500);
  assert.equal(loggedErrors.at(-1)?.path, "/wuwa-map/");
  assert.doesNotMatch(JSON.stringify(loggedErrors.at(-1)), /secret-test-value/);
});
