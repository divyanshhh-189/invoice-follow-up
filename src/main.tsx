import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import './styles/tokens.css';
import './styles/base.css';
import { App } from './app/App';
import { applyTheme } from './app/theme';
import { registerOffline } from './offline/register';

applyTheme();
registerOffline();

// React prints errors to the console by default. An error could quote a record,
// so these handlers keep the console empty; the error boundary tells the user.
const quiet = () => undefined;
const root = document.getElementById('root');
if (root) {
  createRoot(root, { onCaughtError: quiet, onUncaughtError: quiet, onRecoverableError: quiet })
    .render(<StrictMode><App /></StrictMode>);
}
