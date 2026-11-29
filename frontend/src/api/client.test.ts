import { describe, expect, it } from "vitest";
import { formatApiErrorDetail } from "./client";

describe("formatApiErrorDetail (m5)", () => {
  it("formats string detail directly", () => {
    expect(formatApiErrorDetail("Site introuvable.", 404)).toBe("Site introuvable.");
  });

  it("formats FastAPI 422 validation arrays without [object Object]", () => {
    const fastapi422 = [
      { loc: ["body", "min_slot_minutes"], msg: "Input should be greater than or equal to 30" },
      { loc: ["body", "target_count"], msg: "Input should be less than or equal to 4" },
    ];
    const msg = formatApiErrorDetail(fastapi422, 422);
    expect(msg).not.toContain("[object Object]");
    expect(msg).toContain("min_slot_minutes");
    expect(msg).toContain("greater than or equal to 30");
    expect(msg).toContain("target_count");
  });

  it("falls back to HTTP status when detail is missing", () => {
    expect(formatApiErrorDetail(undefined, 500)).toBe("Erreur HTTP 500");
  });
});
