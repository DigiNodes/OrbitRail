import { Redis } from "@upstash/redis";
import { Store } from "mppx/server";

type StoreChange<value = unknown, result = unknown> =
  | { op: "noop"; result: result }
  | { op: "set"; value: value; result: result }
  | { op: "delete"; result: result };

type UpstashAtomicClient = {
  get<T = unknown>(key: string): Promise<T | null>;
  set(key: string, value: string, options?: { px: number }): Promise<unknown>;
  del(key: string): Promise<unknown>;
  eval<T = unknown>(script: string, keys: string[], args: (string | number)[]): Promise<T>;
};

const compareAndSwapScript = `
local current = redis.call("GET", KEYS[1])
local expectedExists = ARGV[1] == "1"

if expectedExists then
  if current == false or current ~= ARGV[2] then
    return 0
  end
else
  if current ~= false then
    return 0
  end
end

if ARGV[3] == "delete" then
  redis.call("DEL", KEYS[1])
else
  redis.call("SET", KEYS[1], ARGV[4])
end

return 1
`;

/**
 * Adapts Upstash Redis to mppx's Store.upstash contract.
 *
 * The update operation is a Redis Lua compare-and-set, not a get-then-set.
 * All instances sharing this Redis database therefore contend on one atomic
 * operation for each replay key.
 */
export function createOrbitRailAtomicStore(
  redis: UpstashAtomicClient = Redis.fromEnv(),
) {
  const adapter = {
    async get(key: string) {
      return redis.get<unknown>(key);
    },

    async set(key: string, value: unknown, options?: { px: number }) {
      const serialized = JSON.stringify(value);
      if (serialized === undefined) {
        throw new TypeError("MPP store values must be JSON-serializable.");
      }
      if (options?.px !== undefined) {
        await redis.set(key, serialized, { px: options.px });
      } else {
        await redis.set(key, serialized);
      }
    },

    async del(key: string) {
      await redis.del(key);
    },

    async update<result>(
      key: string,
      fn: (current: unknown | null) => StoreChange<unknown, result>,
    ): Promise<result> {
      const maxAttempts = 32;

      for (let attempt = 0; attempt < maxAttempts; attempt += 1) {
        const current = await redis.get<unknown>(key);
        const expectedRaw = current === null ? null : JSON.stringify(current);
        const change = fn(current);

        if (change.op === "noop") return change.result;

        const nextRaw =
          change.op === "set" ? JSON.stringify(change.value) : null;
        if (change.op === "set" && nextRaw === undefined) {
          throw new TypeError("MPP store values must be JSON-serializable.");
        }

        const applied = await redis.eval<number>(
          compareAndSwapScript,
          [key],
          [
            expectedRaw === null ? "0" : "1",
            expectedRaw ?? "",
            change.op,
            nextRaw ?? "",
          ],
        );

        if (applied === 1) return change.result;

        if (attempt + 1 < maxAttempts) {
          const backoffMs = Math.min(2 ** (attempt + 1), 100);
          await new Promise((resolve) =>
            setTimeout(resolve, Math.random() * backoffMs),
          );
        }
      }

      throw new Error(`Upstash MPP store update conflicted for key "${key}".`);
    },
  };

  return Store.upstash(adapter);
}
