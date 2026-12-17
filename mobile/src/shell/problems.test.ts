import { describe, expect, it } from "vitest";
import { onProblem, reportProblem, type Problem } from "./problems";

describe("problems", () => {
  it("transmet à un abonné tardif le problème signalé avant lui, puis sa levée", () => {
    reportProblem({ message: "Sites non chargés" });
    const seen: Array<Problem | null> = [];
    const off = onProblem((p) => seen.push(p));
    reportProblem(null);
    off();
    reportProblem({ message: "ignoré" });
    expect(seen).toEqual([{ message: "Sites non chargés" }, null]);
  });
});
