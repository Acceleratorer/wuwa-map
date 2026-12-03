import assert from "node:assert/strict";
import { test } from "node:test";
import { consumeInviteCode } from "../src/invite-url.ts";

test("invite fragments are consumed and removed before the claim request", () => {
  const url = new URL("https://example.test/wuwa-map/#invite=fragment-code");

  assert.equal(consumeInviteCode(url), "fragment-code");
  assert.equal(url.hash, "");
  assert.equal(url.search, "");
});

test("legacy query invite links are scrubbed while other URL state is retained", () => {
  const url = new URL(
    "https://example.test/wuwa-map/?invite=legacy-code&map=atlas#view=region",
  );

  assert.equal(consumeInviteCode(url), "legacy-code");
  assert.equal(url.searchParams.has("invite"), false);
  assert.equal(url.searchParams.get("map"), "atlas");
  assert.equal(url.hash, "#view=region");
});
