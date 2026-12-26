import { Component, type ReactNode } from "react";

/** Says so when the page cannot render, instead of leaving it empty. */
export class CrashScreen extends Component<{ children: ReactNode }, { error: Error | null }> {
  override state: { error: Error | null } = { error: null };

  static getDerivedStateFromError(error: unknown) {
    return { error: error instanceof Error ? error : new Error(String(error)) };
  }

  override render() {
    const { error } = this.state;
    if (!error) return this.props.children;
    return (
      <main className="dev-crash">
        <h1>The timeline editor stopped working</h1>
        <p>
          Reload the page to start again. Your settings are kept, edits to the timeline are lost.
        </p>
        <code>{error.message}</code>
        <button type="button" className="dev-button" onClick={() => window.location.reload()}>
          Reload
        </button>
      </main>
    );
  }
}
