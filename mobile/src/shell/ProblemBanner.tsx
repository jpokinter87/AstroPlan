import { useEffect, useState } from "react";
import { onProblem, reportProblem, type Problem } from "./problems";

export function ProblemBanner() {
  const [problem, setProblem] = useState<Problem | null>(null);
  useEffect(() => onProblem(setProblem), []);
  if (!problem) return null;
  return (
    <div className="m-problem" role="alert">
      <span>{problem.message}</span>
      {problem.retry && (
        <button
          type="button"
          className="m-btn"
          onClick={() => {
            reportProblem(null);
            problem.retry!();
          }}
        >
          Réessayer
        </button>
      )}
    </div>
  );
}
