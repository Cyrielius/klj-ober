import { useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App';
import './index.css';
import { initNotifications } from './lib/notifications';
import { ensureAuth } from './lib/auth';

function Root() {
  const [ready, setReady] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    ensureAuth().then(() => setReady(true)).catch((e: unknown) => setError(e instanceof Error ? e.message : 'Verbinden met de database mislukt.'));
  }, []);

  if (error) return <main className="min-h-dvh grid place-items-center bg-paper px-6 text-center">
    <div>
      <p className="text-sm font-bold text-ink">Geen verbinding met de database.</p>
      <p className="mt-1 text-xs text-mute">{error}</p>
      <button className="btn-primary mt-4" onClick={() => window.location.reload()}>Opnieuw proberen</button>
    </div>
  </main>;
  if (!ready) return <main className="min-h-dvh grid place-items-center bg-paper"><p className="text-sm font-bold text-mute">Verbinden…</p></main>;
  return <App />;
}

createRoot(document.getElementById('root')!).render(<Root />);

initNotifications().catch(() => {});
