import assert from "node:assert/strict";
import test from "node:test";
import { createOrbitRailAtomicStore } from "../src/store.ts";

class FakeRedis {
  values = new Map();

  async get(key) {
    const raw = this.values.get(key);
    return raw === undefined ? null : JSON.parse(raw);
  }

  async set(key, value, options) {
    this.values.set(key, String(value));
    return "OK";
  }

  async del(key) {
    return this.values.delete(key) ? 1 : 0;
  }

  async eval(_script, keys, args) {
    const [key] = keys;
    const [expectedExists, expectedRaw, operation, nextRaw] = args;
    const current = this.values.get(key);

    if (expectedExists === "1") {
      if (current === undefined || current !== expectedRaw) return 0;
    } else if (current !== undefined) {
      return 0;
    }

    if (operation === "delete") this.values.delete(key);
    else this.values.set(key, nextRaw);
    return 1;
  }
}

test("Upstash adapter performs atomic concurrent updates", async () => {
  const redis = new FakeRedis();
  const store = createOrbitRailAtomicStore(redis);

  await store.put("counter", { value: 0 });

  await Promise.all(
    Array.from({ length: 40 }, () =>
      store.update("counter", (current) => ({
        op: "set",
        value: { value: (current?.value ?? 0) + 1 },
        result: undefined,
      })),
    ),
  );

  assert.deepEqual(await store.get("counter"), { value: 40 });
});

test("Upstash adapter supports atomic create and delete", async () => {
  const redis = new FakeRedis();
  const store = createOrbitRailAtomicStore(redis);

  const first = await store.update("once", (current) =>
    current === null
      ? { op: "set", value: { claimed: true }, result: true }
      : { op: "noop", result: false },
  );
  const second = await store.update("once", (current) =>
    current === null
      ? { op: "set", value: { claimed: true }, result: true }
      : { op: "noop", result: false },
  );

  assert.equal(first, true);
  assert.equal(second, false);

  await store.delete("once");
  assert.equal(await store.get("once"), null);
});
