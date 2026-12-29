// Ten clear requests for comparing work by hand with work in the dashboard.
// None has missing details, so every one ends in approve or reject.
const requests = require('./requests.json');

const HAND_ORDER = ['E01', 'E31', 'E02', 'E06', 'E08', 'E05', 'E17', 'E03', 'E26', 'E38'];
const DASHBOARD_ORDER = ['E17', 'E05', 'E38', 'E08', 'E03', 'E01', 'E26', 'E31', 'E06', 'E02'];

const find = (id) => requests.find((r) => r.id === id);
const rightAction = (id) => (find(id).expected.outcome === 'eligible' ? 'approve' : 'reject');

const median = (list) => {
  const s = [...list].sort((a, b) => a - b);
  const mid = s.length / 2;
  return s.length % 2 ? s[Math.floor(mid)] : (s[mid - 1] + s[mid]) / 2;
};

// Both inputs: [{ id, action, seconds }]. Only cases done both ways count.
function compare(hand, dashboard) {
  const pairs = hand.flatMap((h) => {
    const d = dashboard.find((x) => x.id === h.id);
    return d ? [{ id: h.id, hand: h, dashboard: d }] : [];
  });
  const side = (name) => {
    const list = pairs.map((p) => p[name]);
    const total = list.reduce((sum, x) => sum + x.seconds, 0);
    return {
      averageSeconds: list.length ? Math.round(total / list.length) : null,
      medianSeconds: list.length ? median(list.map((x) => x.seconds)) : null,
      rightDecisions: list.filter((x) => x.action === rightAction(x.id)).length,
    };
  };
  return { cases: pairs.length, hand: side('hand'), dashboard: side('dashboard') };
}

module.exports = { HAND_ORDER, DASHBOARD_ORDER, find, rightAction, compare };
