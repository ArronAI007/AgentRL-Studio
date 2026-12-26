import { describe, expect, it } from "vitest";
import { canonicalJson, contentDigest } from "../src/digest.js";

describe("contentDigest", () => {
  it("is stable across object key order", () => {
    expect(canonicalJson({ b: 1, a: { d: 2, c: 3 } })).toBe(
      '{"a":{"c":3,"d":2},"b":1}',
    );
    expect(contentDigest({ b: 1, a: 2 })).toBe(contentDigest({ a: 2, b: 1 }));
    expect(contentDigest({ a: 2, nested: { z: true }, list: [1] })).toBe(
      "sha256:6241d4a65794ba88ffaaa948204b6b40cd828ad73f4ab51eb1ea28fb98754ec8",
    );
  });
});
