import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const source = readFileSync(new URL("../src/index.js", import.meta.url), "utf8");

test("scheduled scan cooldown compares ISO timestamps using SQLite Julian dates", () => {
  assert.match(source, /julianday\(started_at\)>julianday\('now','-12 minutes'\)/);
  assert.doesNotMatch(source, /started_at>datetime\('now','-12 minutes'\)/);
});

test("manual scan cooldown compares ISO timestamps using SQLite Julian dates", () => {
  assert.match(source, /julianday\(started_at\)>julianday\('now','-4 minutes'\)/);
  assert.doesNotMatch(source, /started_at>datetime\('now','-4 minutes'\)/);
});
