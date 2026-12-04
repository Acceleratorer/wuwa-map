#!/usr/bin/env node

const args = new Map();
for (let index = 2; index < process.argv.length; index += 1) {
  const argument = process.argv[index];
  if (!argument?.startsWith("--")) {
    continue;
  }
  args.set(argument.slice(2), process.argv[index + 1]);
  index += 1;
}

const api = args.get("api") ?? "http://127.0.0.1:8787/wuwa-map/api";
const token = args.get("token");
const mapId = args.get("map-id");
const intervalMs = Number(args.get("interval") ?? 1000);
const fixedX = Number(args.get("x"));
const fixedY = Number(args.get("y"));

if (
  typeof token !== "string" ||
  typeof mapId !== "string" ||
  !Number.isFinite(intervalMs) ||
  intervalMs < 250 ||
  !Number.isFinite(fixedX) ||
  !Number.isFinite(fixedY)
) {
  console.error(
    "Dùng: node tools/live-position-simulator.mjs --api <url> --token <token> --map-id <id> --x <x> --y <y> [--interval 1000]",
  );
  process.exitCode = 2;
} else {
  const endpoint = `${api.replace(/\/$/, "")}/live/position`;

  async function sendPosition() {
    const response = await fetch(endpoint, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-Wayfinder-Live-Token": token,
      },
      body: JSON.stringify({
        mapId,
        x: fixedX,
        y: fixedY,
        timestamp: Date.now(),
      }),
    });

    if (!response.ok) {
      throw new Error(`${response.status}: ${await response.text()}`);
    }
    process.stdout.write(`live ${mapId} x=${fixedX} y=${fixedY}\n`);
  }

  let stopped = false;
  const stop = () => {
    stopped = true;
  };
  process.once("SIGINT", stop);
  process.once("SIGTERM", stop);

  const run = async () => {
    while (!stopped) {
      try {
        await sendPosition();
      } catch (error) {
        console.error(error instanceof Error ? error.message : error);
      }
      await new Promise((resolve) => setTimeout(resolve, intervalMs));
    }
  };

  await run();
}
