import { useEffect, useState } from 'react';
import { api } from './api.js';
import { duration, rupees } from './labels.js';

const KINDS = [['accepted', 'Accepted'], ['edited', 'Edited'], ['rejected', 'Rejected']];

export function Metrics() {
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  useEffect(() => {
    api('GET', '/metrics').then(setData, (err) => setError(err.message));
  }, []);
  if (!data) return <><h1>Metrics</h1><p className={error ? 'error' : 'muted'} role="alert">{error || 'Loading metrics…'}</p></>;

  return (
    <>
      <h1>Metrics</h1>
      <div className="tiles">
        <Tile label="Cases handled" value={data.handled} note={`${data.approved} approved, ${data.rejected} rejected, ${data.received} received`} />
        <Tile label="Average handling time" value={duration(data.averageHandlingSeconds)}
          note={data.timedCases ? `On screen before deciding, ${data.timedCases} ${data.timedCases === 1 ? 'case' : 'cases'} timed` : 'Timed when a case is decided here'} />
        <Tile label="Sent to a manager" value={data.escalations} note={data.received ? `${Math.round((data.escalations / data.received) * 100)}% of cases received` : ''} />
        <Tile label="Refunds recorded" value={rupees(data.refundedInr)} note="Fictional money" />
      </div>
      <section className="panel suggestions">
        <h2>What people did with Granite's suggestions</h2>
        <p className="muted">Decided cases only.</p>
        <Split title="Drafted replies" counts={data.suggestions.drafts} />
        <Split title="Details read from the message" counts={data.suggestions.fields} />
        <p className="hint">
          Accepted means used unchanged. A draft counts as rejected when it approved a refund and the person declined it.
          A detail counts as rejected when a person cleared it.
        </p>
      </section>
      <p className="muted">
        Average time from request to decision: {duration(data.averageWaitSeconds)}.
        Model: {data.services.model ?? 'switched off'}.
        Customer chat: {data.services.customerChat === 'orchestrate_chat' ? 'watsonx Orchestrate' : 'plain form'}.
      </p>
    </>
  );
}

const Tile = ({ label, value, note }) => (
  <section className="panel tile"><h2>{label}</h2><p className="value">{value}</p><p className="hint">{note}</p></section>
);

function Split({ title, counts }) {
  const total = KINDS.reduce((sum, [kind]) => sum + counts[kind], 0);
  return (
    <div className="split">
      <h3>{title}</h3>
      {total === 0 ? <p className="muted">No data yet</p> : (
        <>
          <div className="segments" aria-hidden="true">
            {KINDS.filter(([kind]) => counts[kind] > 0).map(([kind, label]) => (
              <span key={kind} className={kind} style={{ flexGrow: counts[kind] }} title={`${label}: ${counts[kind]} of ${total}`} />
            ))}
          </div>
          <ul>
            {KINDS.map(([kind, label]) => (
              <li key={kind}><i className={kind} aria-hidden="true" />{label} <b>{counts[kind]}</b> <span className="muted">{Math.round((counts[kind] / total) * 100)}%</span></li>
            ))}
          </ul>
        </>
      )}
    </div>
  );
}
