import { useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App';
import './index.css';
import { initNotifications } from './lib/notifications';
import { ensureAuth } from './lib/auth';

const PROJECT = 'hrislqqmqfixaunzsrji';
const authSettingsUrl = `https://supabase.com/dashboard/project/${PROJECT}/auth/providers`;
const sqlEditorUrl = `https://supabase.com/dashboard/project/${PROJECT}/sql/new`;

function Root() {
  const [ready, setReady] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    ensureAuth().then(() => setReady(true)).catch((e: unknown) => setError(e instanceof Error ? e.message : 'Verbinden met de database mislukt.'));
  }, []);

  if (error) {
    const anonymousDisabled = /anonymous sign-?ins are disabled/i.test(error);
    return <main className="min-h-dvh grid place-items-center bg-paper px-6 py-10">
      <div className="w-full max-w-md text-left" role="alert">
        <p className="text-sm font-bold text-ink">De app kan niet verbinden.</p>
        {anonymousDisabled ? <>
          <p className="mt-2 text-sm text-ink">Anonieme aanmeldingen staan uit in Supabase. Zet ze aan:</p>
          <ol className="mt-3 list-decimal space-y-1 pl-5 text-sm text-ink">
            <li>Open in Supabase <b>Authentication → Sign In / Providers</b>.</li>
            <li>Zet <b>Anonymous sign-ins</b> aan en bewaar.</li>
            <li>Voer daarna de beveiligingsmigratie uit in de SQL Editor (zie <b>supabase/BEVEILIGING.md</b>).</li>
          </ol>
          <div className="mt-4 flex flex-wrap gap-2">
            <a className="btn-primary" href={authSettingsUrl} target="_blank" rel="noreferrer">Instellingen openen</a>
            <a className="btn-ghost" href={sqlEditorUrl} target="_blank" rel="noreferrer">SQL Editor</a>
          </div>
        </> : <p className="mt-1 text-xs text-mute">{error}</p>}
        <button className="btn-ghost mt-4" onClick={() => window.location.reload()}>Opnieuw proberen</button>
      </div>
    </main>;
  }
  if (!ready) return <main className="min-h-dvh grid place-items-center bg-paper"><p className="text-sm font-bold text-mute">Verbinden…</p></main>;
  return <App />;
}

createRoot(document.getElementById('root')!).render(<Root />);

initNotifications().catch(() => {});
