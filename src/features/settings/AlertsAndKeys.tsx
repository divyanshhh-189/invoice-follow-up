import { alertsAllowed, alertsSupported, askForAlerts } from '../../app/alerts';
import { useSettings } from '../../app/useSettings';
import { saveSettings } from '../../data';
import { Checkbox, useToast } from '../../ui';

export function AlertsAndKeys() {
  const { alerts, shortcuts } = useSettings();
  const toast = useToast();
  const setAlerts = async (on: boolean) => {
    if (on && !(await askForAlerts().catch(() => false))) {
      toast('The browser is blocking alerts. Allow notifications for this page in the browser, then try again.', { tone: 'error' });
      return;
    }
    saveSettings({ alerts: on });
  };
  return (
    <div className="stack">
      {alertsSupported() && <Checkbox checked={alerts && alertsAllowed()} onChange={(e) => void setAlerts(e.target.checked)}
        label={<>Desktop alerts<br /><span className="field__hint">Once a day at most, when invoices need you and the app is open but out of sight. No alerts come while it is closed.</span></>} />}
      <Checkbox checked={shortcuts} onChange={(e) => saveSettings({ shortcuts: e.target.checked })}
        label={<>Keyboard shortcuts<br /><span className="field__hint">Press ? outside a text field to see them.</span></>} />
    </div>
  );
}
