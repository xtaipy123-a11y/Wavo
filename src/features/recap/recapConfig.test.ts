import { describe, expect, it } from "vitest";
import { mergeRecapConfigs } from "./recapConfig";

describe("recap configuration merging", () => {
  it("lets the shared cloud configuration win over local overrides", () => {
    const merged = mergeRecapConfigs(
      { headline: "Local", visible: true },
      { headline: "Shared", published: false },
    );

    expect(merged.headline).toBe("Shared");
    expect(merged.visible).toBe(true);
    expect(merged.published).toBe(false);
  });

  it("keeps explicit empty strings so an override can be cleared", () => {
    const merged = mergeRecapConfigs(
      { headline: "Old local value" },
      { headline: "" },
    );

    expect(merged.headline).toBe("");
  });

  it("ignores null and undefined values", () => {
    const merged = mergeRecapConfigs(
      { headline: "Kept", subtitle: null as unknown as string },
      { subtitle: undefined },
    );

    expect(merged.headline).toBe("Kept");
    expect(merged.subtitle).toBeUndefined();
  });
});
