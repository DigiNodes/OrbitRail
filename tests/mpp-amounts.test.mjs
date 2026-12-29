import assert from "node:assert/strict";
import test from "node:test";
import {
  formatStroopsAsXlm,
  parseStroopAmount,
} from "../src/mpp/smart-account-charge-client.ts";

test("parses MPP charge amounts as integer stroops without scaling twice", () => {
  assert.equal(parseStroopAmount("5000000"), 5_000_000n);
  assert.equal(parseStroopAmount("1"), 1n);
  assert.equal(parseStroopAmount("10000000"), 10_000_000n);
  assert.equal(parseStroopAmount("123456789"), 123_456_789n);
});

test("formats stroops as human-readable XLM", () => {
  assert.equal(formatStroopsAsXlm(5_000_000n), "0.5");
  assert.equal(formatStroopsAsXlm(1n), "0.0000001");
  assert.equal(formatStroopsAsXlm(10_000_000n), "1");
  assert.equal(formatStroopsAsXlm(123_456_789n), "12.3456789");
});

test("rejects zero, malformed, decimal, signed, and non-canonical stroop amounts", () => {
  for (const value of ["0", "0.5", "0.0000001", "-1", "+1", "1e7", "01", ""]) {
    assert.throws(() => parseStroopAmount(value), undefined, value);
  }
});

test("rejects values outside the positive i128 range", () => {
  assert.throws(() => parseStroopAmount("170141183460469231731687303715884105728"));
});
