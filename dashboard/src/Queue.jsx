import { useEffect, useState } from 'react';
import { api } from './api.js';
import { REASON, RECOMMENDATION, STATUS, dateTime, rupees } from './labels.js';

const PAGE = 50;
const REFRESH_MS = 15_000;
const TABS = [['', 'All'], ...Object.entries(STATUS)];
let lastTab = ''; // kept while moving between a case and the queue

export function Queue() {
  const [tab, setTab] = useState(lastTab);
  const [limit, setLimit] = useState(PAGE);
  const [data, setData] = useState(null);
  const [error, setError] = useState('');

  useEffect(() => {
    let current = true;
    async function load() {
      if (document.hidden) return;
      try {
        const next = await api('GET', `/cases?limit=${limit}${tab && `&status=${tab}`}`);
        if (current) { setData(next); setError(''); }
      } catch (err) {
        if (current) setError(err.message);
      }
    }
    load();
    const timer = setInterval(load, REFRESH_MS);
    document.addEventListener('visibilitychange', load);
    return () => {
      current = false;
      clearInterval(timer);
      document.removeEventListener('visibilitychange', load);
    };
  }, [tab, limit]);

  const choose = (next) => { lastTab = next; setTab(next); setLimit(PAGE); setData((d) => d && { ...d, cases: null }); };
  const count = (status) => (status ? data?.counts[status] ?? 0 : Object.values(data?.counts ?? {}).reduce((a, b) => a + b, 0));

  return (
    <>
      <h1>Cases</h1>
      <div className="tabs" role="group" aria-label="Filter cases">
        {TABS.map(([status, label]) => (
          <button type="button" key={status} aria-pressed={tab === status} onClick={() => choose(status)}>
            {label} {data && <span className="count">{count(status)}</span>}
          </button>
        ))}
      </div>
      <p className="error" role="alert">{error}</p>
      {!data?.cases && !error && <p className="muted">Loading cases…</p>}
      {data?.cases?.length === 0 && <p className="empty">No cases here.</p>}
      {data?.cases?.length > 0 && (
        <table className="queue panel">
          <thead>
            <tr><th>Case</th><th>Item</th><th className="number">Amount</th><th>Reason</th><th>Suggested</th><th>Status</th><th>Received</th></tr>
          </thead>
          <tbody>
            {data.cases.map((c) => (
              <tr key={c.id}>
                <td><a href={`#/cases/${c.id}`}>{c.id}</a></td>
                <td>{c.itemName ?? <span className="muted">{c.orderId ? 'No matching order' : 'No order ID'}</span>}</td>
                <td className="number">{rupees(c.amountInr)}</td>
                <td>{REASON[c.reason]}</td>
                <td>{['decided', 'closed'].includes(c.status) ? '' : RECOMMENDATION[c.recommendation]}</td>
                <td><Status status={c.status} waiting={c.waitingForCustomer} /></td>
                <td className="muted">{dateTime(c.createdAt)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {data?.cases && data.total > data.cases.length && limit < 100 && (
        <button type="button" className="quiet" onClick={() => setLimit(100)}>Show more</button>
      )}
    </>
  );
}

export const Status = ({ status, waiting }) => (
  <span className={`status ${status}`}>{waiting ? 'Waiting for customer' : STATUS[status]}</span>
);
