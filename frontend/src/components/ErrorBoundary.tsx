import { Component, type ErrorInfo, type ReactNode } from "react";
import { flushClientLogs, logClientEvent } from "../utils/logger";

interface ErrorBoundaryProps {
  children: ReactNode;
}

interface ErrorBoundaryState {
  hasError: boolean;
  errorMessage: string;
}

export class ErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  constructor(props: ErrorBoundaryProps) {
    super(props);
    this.state = { hasError: false, errorMessage: "" };
  }

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return { hasError: true, errorMessage: error.message || "Erreur inattendue" };
  }

  componentDidCatch(error: Error, info: ErrorInfo): void {
    logClientEvent(
      "react_crash",
      `${error.name}: ${error.message}`,
      {
        stack: error.stack?.slice(0, 1500),
        componentStack: info.componentStack?.slice(0, 1500),
      },
      "error",
    );
    void flushClientLogs();
  }

  render(): ReactNode {
    if (!this.state.hasError) return this.props.children;
    return (
      <div className="main-content" style={{ maxWidth: 640, margin: "3rem auto" }}>
        <div className="card col" style={{ gap: "1rem" }}>
          <h2 className="card-title">Une erreur inattendue est survenue</h2>
          <p className="muted">
            L'incident a été enregistré dans les journaux locaux. Vous pouvez télécharger l'archive{" "}
            <code className="mono">logs.zip</code> pour transmettre le diagnostic.
          </p>
          <div className="alert alert-error mono">{this.state.errorMessage}</div>
          <div className="row">
            <a href="/api/system/logs/export" download className="btn btn-primary">
              ↓ Télécharger logs.zip
            </a>
            <button type="button" className="btn" onClick={() => window.location.reload()}>
              Recharger AstroPlan
            </button>
          </div>
        </div>
      </div>
    );
  }
}
