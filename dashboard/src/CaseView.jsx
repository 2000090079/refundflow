import { useEffect, useRef, useState } from 'react';
import { api, getImage } from './api.js';
import {
  ACTION, CONDITION, FIELD, REASON, actorLabel, dateTime, day, duration, eventLabel, rupees,
} from './labels.js';
import { Status } from './Queue.jsx';

const isOpen = (c) => !['decided', 'closed'].includes(c.status);
const PROMISE = 'Change the reply first. It does not tell the customer that the request was declined.';

// Seconds this case has been open and visible in this tab. Kept if you leave and come back.
function useHandlingTime(id, running) {
  const key = `seconds:${id}`;
  const seconds = useRef(Number(sessionStorage.getItem(key) ?? 0));
  useEffect(() => {
    if (!running) return undefined;
    const timer = setInterval(() => {
      if (document.hidden) return;
      seconds.current += 1;
      sessionStorage.setItem(key, seconds.current);
    }, 1000);
    return () => clearInterval(timer);
  }, [key, running]);
  return seconds;
}

export function CaseView({ id, user }) {
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState('');
  const seconds = useHandlingTime(id, Boolean(data && isOpen(data)));

  // New messages are read in the background, so check again until the draft is there.
  const reading = Boolean(data && isOpen(data) && !data.draftReply && Date.now() - new Date(data.updatedAt) < 60_000);
  useEffect(() => {
    let current = true;
    const load = () => api('GET', `/cases/${id}`).then((c) => current && setData(c), (err) => current && setError(err.message));
    if (!data) load();
    const timer = reading ? setInterval(load, 3000) : null;
    return () => { current = false; clearInterval(timer); };
  }, [id, reading]);

  // Runs one action at a time, then shows the stored case, even if a later step failed.
  async function run(label, work) {
    setBusy(label);
    setError('');
    try {
      const next = await work();
      setData(next?.auditTrail ? next : await api('GET', `/cases/${id}`));
    } catch (err) {
      setError(err.message);
      await api('GET', `/cases/${id}`).then(setData, () => {});
    } finally {
      setBusy('');
    }
  }

  const back = <a className="back" href="#/">Back to cases</a>;
  if (!data) return <>{back}<h1>{id}</h1><p className={error ? 'error' : 'muted'} role="alert">{error || 'Loading case…'}</p></>;

  const save = (fields) => run('save', async () => {
    const saved = await api('PATCH', `/cases/${id}`, fields);
    setData(saved);
    return api('POST', `/cases/${id}/draft`).catch((err) => {
      if (err.code !== 'ai_unavailable') throw err;
      return saved;
    });
  });
  const finish = async (approved) => {
    if (approved) await api('POST', '/refunds', { caseId: id });
    await api('POST', '/notifications', { caseId: id });
  };

  return (
    <>
      {back}
      <div className="title">
        <h1>{id}</h1>
        <Status status={data.status} waiting={Boolean(data.question)} />
        <span className="muted">Received {dateTime(data.createdAt)}</span>
      </div>
      <div className="case">
        <div className="column">
          <section className="panel">
            <h2>Customer's message</h2>
            <p className="message">{data.message}</p>
            <p className="muted">
              {data.customerEmail}
              {data.aiSuggestions.extraction?.output?.sentiment === 'angry' && ' · Sounds angry'}
            </p>
            <Photos id={id} photos={data.photos} />
          </section>
          <Details key={FIELDS.map(([field]) => data[field]).join('|')} data={data} reading={reading} busy={busy} onSave={save}
            onRead={() => run('read', () => api('POST', `/cases/${id}/analysis`))} />
          <Order data={data} />
        </div>
        <div className="column decision">
          <Verdict data={data} busy={busy}
            onCheck={() => run('check', async () => { await api('POST', '/policy/check', { caseId: id }); })} />
          {isOpen(data)
            ? <Decide key={`${data.policyResult?.outcome} ${data.policyResult?.decidingRule?.id}`} data={data} reading={reading} user={user} busy={busy} run={run} finish={finish} seconds={seconds} />
            : <Outcome data={data} busy={busy} onFinish={() => run('finish', () => finish(data.decision.action === 'approve'))} />}
          <p className="error" role="alert">{error}</p>
        </div>
      </div>
      <details className="panel history">
        <summary>History</summary>
        <ol>
          {data.auditTrail.map((e, i) => (
            <li key={i}><span className="muted">{dateTime(e.createdAt)}</span> <b>{eventLabel(e)}</b> <span className="muted">{actorLabel(e)}</span></li>
          ))}
        </ol>
      </details>
    </>
  );
}

function Photos({ id, photos }) {
  const [urls, setUrls] = useState([]);
  const ids = photos.map((p) => p.id).join();
  useEffect(() => {
    let current = true;
    const made = [];
    Promise.all(ids.split(',').filter(Boolean).map((photo) => getImage(`/cases/${id}/photos/${photo}`).then((u) => { made.push(u); return u; }, () => null)))
      .then((all) => current && setUrls(all));
    return () => { current = false; made.forEach((u) => URL.revokeObjectURL(u)); };
  }, [id, ids]);
  if (!photos.length) return null;
  return (
    <div className="photos">
      {urls.map((url, i) => (url
        ? <a key={url} href={url} target="_blank" rel="noreferrer"><img src={url} alt={`Photo ${i + 1} from the customer`} /></a>
        : <span key={i} className="muted">Photo {i + 1} could not load</span>))}
    </div>
  );
}

const FIELDS = [
  ['orderId', 'Order ID', null, 'extraction', 'orderId'],
  ['reason', 'Reason', REASON, 'classification', 'category'],
  ['itemCondition', 'Item condition', CONDITION, 'extraction', 'itemCondition'],
  ['requestedAction', 'Customer wants', ACTION, 'extraction', 'requestedAction'],
];

function Details({ data, reading, busy, onSave, onRead }) {
  const stored = Object.fromEntries(FIELDS.map(([field]) => [field, data[field] ?? '']));
  const [values, setValues] = useState(stored);
  const changed = FIELDS.filter(([field]) => values[field].trim() !== stored[field]);
  const locked = !isOpen(data);
  const { extraction, classification } = data.aiSuggestions;
  const unread = !extraction || extraction.status === 'failed' || classification?.status === 'failed';

  function submit(event) {
    event.preventDefault();
    onSave(Object.fromEntries(changed.map(([field]) => [field, values[field].trim() || null])));
  }
  return (
    <form className="panel" onSubmit={submit}>
      <h2>Details</h2>
      {reading && !data.aiSuggestions.extraction && <p className="muted" role="status">Granite is reading the message…</p>}
      <div className="fields">
        {FIELDS.map(([field, label, options, kind, key]) => (
          <div key={field}>
            <label htmlFor={field}>{label}</label>
            {options ? (
              <select id={field} value={values[field]} disabled={locked || Boolean(busy)} onChange={(e) => setValues({ ...values, [field]: e.target.value })}>
                <option value="">Not known</option>
                {Object.entries(options).map(([value, text]) => <option key={value} value={value}>{text}</option>)}
              </select>
            ) : (
              <input id={field} value={values[field]} disabled={locked || Boolean(busy)} placeholder="RF-1001" pattern="\s*[Rr][Ff]-[0-9]{4}\s*"
                title="RF- followed by 4 digits" autoComplete="off" onChange={(e) => setValues({ ...values, [field]: e.target.value })} />
            )}
            <Suggestion suggestion={data.aiSuggestions[kind]} name={key} options={options} value={stored[field]} />
          </div>
        ))}
      </div>
      {!locked && changed.length > 0 && (
        <button type="submit" disabled={Boolean(busy)}>{busy === 'save' ? 'Checking…' : 'Save and check policy again'}</button>
      )}
      {!locked && !reading && unread && changed.length === 0 && (
        <button type="button" className="quiet" disabled={Boolean(busy)} onClick={onRead}>{busy === 'read' ? 'Reading…' : 'Read the message with Granite'}</button>
      )}
    </form>
  );
}

function Suggestion({ suggestion, name, options, value }) {
  if (!suggestion) return null;
  const found = suggestion.output?.[name];
  if (found == null) return <p className="hint">Granite found nothing</p>;
  const confidence = suggestion.confidence?.[name];
  return (
    <p className="hint">
      {found === value ? 'Read by Granite' : `Granite read: ${options?.[found] ?? found}`}
      {confidence && <span className={`confidence ${confidence}`}>{confidence} confidence</span>}
    </p>
  );
}

function Order({ data }) {
  const { order } = data;
  return (
    <section className="panel">
      <h2>Order</h2>
      {!order && <p className="muted">{data.orderId ? `${data.orderId} does not match an order for this customer.` : 'No order ID yet.'}</p>}
      {order && (
        <dl>
          <div><dt>Item</dt><dd>{order.itemName}</dd></div>
          <div><dt>Amount</dt><dd>{rupees(order.amountInr)}</dd></div>
          <div><dt>Customer</dt><dd>{order.customerName}</dd></div>
          <div><dt>Delivered</dt><dd>{day(order.deliveredAt)}</dd></div>
          <div><dt>Final sale</dt><dd>{order.finalSale ? 'Yes' : 'No'}</dd></div>
          <div><dt>Order status</dt><dd>{{ placed: 'Placed', shipped: 'Shipped', delivered: 'Delivered', refunded: 'Refunded' }[order.status]}</dd></div>
        </dl>
      )}
    </section>
  );
}

function Verdict({ data, busy, onCheck }) {
  const { policyResult: policy, recommendation, order } = data;
  if (!policy) {
    return (
      <section className="panel">
        <h2>Policy not checked yet</h2>
        {isOpen(data) && <button type="button" className="quiet" disabled={Boolean(busy)} onClick={onCheck}>{busy === 'check' ? 'Checking…' : 'Check the policy'}</button>}
      </section>
    );
  }
  const title = {
    approve: `Suggested: approve the ${rupees(order?.amountInr)} refund`,
    reject: 'Suggested: reject the request',
    escalate: `Suggested: a manager decides on ${rupees(order?.amountInr)}`,
    ask_customer: 'Suggested: ask the customer for details',
  }[recommendation];
  const days = policy.facts?.daysSinceDelivery;
  return (
    <section className={`panel verdict ${recommendation}`}>
      <h2>{title}</h2>
      {policy.decidingRule
        ? <blockquote><b>Rule {policy.decidingRule.id}</b> {policy.decidingRule.text}</blockquote>
        : <p>Missing: {policy.missingFields.map((f) => FIELD[f]).join(', ')}.</p>}
      {days != null && <p className="muted">The request came {days} {days === 1 ? 'day' : 'days'} after delivery.</p>}
      {data.escalation && <p className="muted">Sent to a manager {dateTime(data.escalation.createdAt)}: {data.escalation.reason}</p>}
      <p className="hint">The policy rules decide this suggestion, not the AI model.</p>
    </section>
  );
}

function Decide({ data, reading, user, busy, run, finish, seconds }) {
  const { id, policyResult: policy, draftReply, aiSuggestions } = data;
  const draft = draftReply?.trim() ?? '';
  const [reply, setReply] = useState(draft);
  const [shownDraft, setShownDraft] = useState(draft);
  const [byAgent, setByAgent] = useState(false);
  const [reason, setReason] = useState(null);
  const [warning, setWarning] = useState('');
  // A new draft replaces the old one, but never text a person has changed.
  if (draft !== shownDraft) {
    setShownDraft(draft);
    if (reply === shownDraft) setReply(draft);
  }
  const edited = reply.trim() !== draft;
  const needsManager = policy?.requiredApprover === 'manager' || data.status === 'escalated';
  const allowed = !needsManager || user.role === 'manager';
  const asking = policy?.outcome === 'needs_information';
  const off = Boolean(busy) || !reply.trim();

  const decide = (action) => {
    if (action === 'reject' && !edited && policy?.outcome !== 'not_eligible') return setWarning(PROMISE);
    setWarning('');
    return run(action, async () => {
      await api('PATCH', `/cases/${id}`, { decision: { action, reply: reply.trim(), handlingSeconds: Math.min(seconds.current, 86_400) } });
      if (!byAgent) await finish(action === 'approve');
    });
  };
  const send = byAgent ? '' : ' and send';
  const fixed = aiSuggestions.draft?.status === 'fallback';

  return (
    <section className="panel">
      <h2>{asking ? 'Question to the customer' : 'Reply to the customer'}</h2>
      {data.question && <p className="asked">Sent {dateTime(data.questionAt)}. Waiting for the customer to answer on the refund page.</p>}
      <p id="reply-hint" className="hint above">
        {!draft && (reading || busy === 'save' ? 'Granite is writing a draft…' : 'No draft yet. Write the reply here.')}
        {draft && (edited ? 'Edited by you' : fixed ? 'Standard text, because the AI draft was missing or failed the safety check' : 'Drafted by Granite. You can edit it.')}
      </p>
      <textarea aria-label={asking ? 'Question to the customer' : 'Reply to the customer'} aria-describedby="reply-hint" rows={9} maxLength={asking ? 2000 : 5000} value={reply} onChange={(e) => { setReply(e.target.value); setWarning(''); }} />
      <div className="small-actions">
        {edited && draft && <button type="button" className="link" onClick={() => setReply(draft)}>Undo my changes</button>}
        {policy && <button type="button" className="link" disabled={Boolean(busy)} onClick={() => { setReply(draft); run('draft', () => api('POST', `/cases/${id}/draft`)); }}>{busy === 'draft' ? 'Writing…' : 'Write a new draft'}</button>}
      </div>

      {!allowed && <p className="asked">A manager must decide this case.</p>}
      <div className="actions">
        {asking && (
          <button type="button" className={data.question ? 'quiet' : ''} disabled={off} onClick={() => run('ask', () => api('POST', `/cases/${id}/question`, { message: reply.trim() }))}>
            {busy === 'ask' ? 'Sending…' : data.question ? 'Send another question' : 'Send question'}
          </button>
        )}
        {allowed && policy?.outcome === 'eligible' && (
          <button type="button" disabled={off} onClick={() => decide('approve')}>{busy === 'approve' ? 'Approving…' : `Approve${edited ? ', edit' : ''}${send}`}</button>
        )}
        {allowed && (
          <button type="button" className={policy?.outcome === 'not_eligible' ? '' : 'quiet'} disabled={off} onClick={() => decide('reject')}>{busy === 'reject' ? 'Rejecting…' : `Reject${send}`}</button>
        )}
        {data.status !== 'escalated' && user.role !== 'manager' && (
          <button type="button" className={allowed ? 'quiet' : ''} disabled={Boolean(busy)} aria-expanded={reason !== null}
            onClick={() => setReason(reason === null ? (needsManager ? policy.decidingRule?.text ?? '' : '') : null)}>Send to a manager</button>
        )}
      </div>
      <p className="error" role="alert">{warning}</p>
      {reason !== null && data.status !== 'escalated' && (
        <form className="to-manager" onSubmit={(e) => { e.preventDefault(); run('escalate', async () => { await api('POST', '/escalations', { caseId: id, reason }); }); }}>
          <label htmlFor="reason-text">Why should a manager look at this?</label>
          <textarea id="reason-text" rows={2} required maxLength={500} value={reason} onChange={(e) => setReason(e.target.value)} />
          <button type="submit" disabled={Boolean(busy)}>{busy === 'escalate' ? 'Sending…' : 'Send'}</button>
        </form>
      )}
      {allowed && (
        <label className="check">
          <input type="checkbox" checked={byAgent} onChange={(e) => setByAgent(e.target.checked)} />
          Only record my decision. The Refund Ops Agent will finish the case.
        </label>
      )}
    </section>
  );
}

function Outcome({ data, busy, onFinish }) {
  const { decision, refund, notification } = data;
  return (
    <section className="panel">
      <h2>{decision.action === 'approve' ? 'Approved' : 'Rejected'} by {decision.decidedBy}</h2>
      <p className="muted">
        {dateTime(decision.createdAt)}
        {decision.handlingSeconds != null && ` · Handled in ${duration(decision.handlingSeconds)}`}
      </p>
      <p className="message">{decision.reply}</p>
      {refund && <p>Refund of {rupees(refund.amountInr)} recorded.</p>}
      {notification
        ? <p>The customer can see this reply on the refund page.</p>
        : (
          <>
            <p>{decision.action === 'approve' && !refund ? 'The refund is not recorded and the reply is not sent yet.' : 'The reply is not sent yet.'} Finish here, or ask the Refund Ops Agent to “Finish {data.id}”.</p>
            <button type="button" disabled={Boolean(busy)} onClick={onFinish}>{busy === 'finish' ? 'Finishing…' : 'Finish the case'}</button>
          </>
        )}
    </section>
  );
}
