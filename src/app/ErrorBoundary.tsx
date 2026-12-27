import { Component, type ReactNode } from 'react';
import { Button } from '../ui';

/** Shows a plain message. It never displays, logs or sends the error itself. */
export class ErrorBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  override state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  override render() {
    if (!this.state.failed) return this.props.children;
    return (
      <div className="gate"><main className="gate__sheet gate__sheet--single"><div className="empty" role="alert">
        <h1>This screen stopped working</h1>
        <p className="muted">Records you have already saved are still on this device. Reload the app and unlock it to carry on. No report was sent.</p>
        <Button variant="primary" onClick={() => window.location.reload()}>Reload the app</Button>
      </div></main></div>
    );
  }
}
