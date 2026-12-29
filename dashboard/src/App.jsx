import { useEffect, useState, useSyncExternalStore } from 'react';
import { api, getSession, setSession } from './api.js';
import { CaseView } from './CaseView.jsx';
import { Metrics } from './Metrics.jsx';
import { Queue } from './Queue.jsx';

const listen = (name) => (callback) => {
  window.addEventListener(name, callback);
  return () => window.removeEventListener(name, callback);
};
const useHash = () => useSyncExternalStore(listen('hashchange'), () => window.location.hash);
const useSession = () => JSON.parse(useSyncExternalStore(listen('session'), () => JSON.stringify(getSession())));

function SignIn() {
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  async function submit(event) {
    event.preventDefault();
    const { username, password } = Object.fromEntries(new FormData(event.currentTarget));
    setBusy(true);
    setError('');
    try {
      setSession(await api('POST', '/auth/login', { username, password }));
    } catch (err) {
      setError(err.message);
      setBusy(false);
    }
  }
  return (
    <main className="sign-in">
      <form className="panel" onSubmit={submit}>
        <h1>Agent Assist</h1>
        <p className="muted">Sign in to review refund requests.</p>
        <label htmlFor="username">Username</label>
        <input id="username" name="username" autoComplete="username" autoCapitalize="none" required />
        <label htmlFor="password">Password</label>
        <input id="password" name="password" type="password" autoComplete="current-password" required />
        <button type="submit" disabled={busy}>{busy ? 'Signing in…' : 'Sign in'}</button>
        <p className="error" role="alert">{error}</p>
      </form>
    </main>
  );
}

export function App() {
  const session = useSession();
  const hash = useHash();
  const caseId = hash.match(/^#\/cases\/(CASE-\d+)$/)?.[1];
  const page = caseId ? 'case' : hash === '#/metrics' ? 'metrics' : 'queue';

  useEffect(() => {
    window.scrollTo(0, 0);
    document.title = `${caseId ?? (page === 'metrics' ? 'Metrics' : 'Cases')} · RefundFlow Agent Assist`;
  }, [caseId, page]);

  return (
    <>
      <p className="notice">Fictional demo. The shop, orders and customers are invented, and no real money moves.</p>
      {!session ? <SignIn /> : (
        <>
          <header className="bar">
            <a className="brand" href="#/">RefundFlow</a>
            <nav aria-label="Main">
              <a href="#/" aria-current={page === 'metrics' ? undefined : 'page'}>Cases</a>
              <a href="#/metrics" aria-current={page === 'metrics' ? 'page' : undefined}>Metrics</a>
            </nav>
            <span className="who">{session.user.displayName}</span>
            <button type="button" className="link" onClick={() => setSession(null)}>Sign out</button>
          </header>
          <main>
            {page === 'case' && <CaseView key={caseId} id={caseId} user={session.user} />}
            {page === 'metrics' && <Metrics />}
            {page === 'queue' && <Queue />}
          </main>
        </>
      )}
    </>
  );
}
