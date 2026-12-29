import assert from "node:assert/strict";
import test from "node:test";
import { parseXlmAmountToStroops } from "../src/mpp/smart-account-charge-client.ts";

test("converts decimal XLM challenge amounts to 7-decimal stroops", () => {
  assert.equal(parseXlmAmountToStroops("0.5"), 5_000_000n);
  assert.equal(parseXlmAmountToStroops("0.0000001"), 1n);
  assert.equal(parseXlmAmountToStroops("1"), 10_000_000n);
  assert.equal(parseXlmAmountToStroops("12.3456789"), 123_456_789n);
});

test("rejects zero, malformed, over-precision, and non-decimal amounts", () => {
  for (const value of ["0", "0.0000000", "-1", "1e-7", "1.00000001", ".5", "01.5", ""]) {
    assert.throws(() => parseXlmAmountToStroops(value), undefined, value);
  }
});
