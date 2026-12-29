const $ = (id) => document.getElementById(id);
const show = (id) => ['start', 'work', 'finished'].forEach((name) => { $(name).hidden = name !== id; });
const day = (time) => new Date(time).toLocaleDateString('en-IN', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Asia/Kolkata' });

(async () => {
  const { cases, done, today, orders, rules } = await (await fetch('data')).json();
  const left = cases.filter((c) => !done.includes(c.id));
  let seconds = 0;
  let working = false;

  setInterval(() => { if (working && !document.hidden) seconds += 1; }, 1000);
  function showStart() {
    const saved = cases.length - left.length;
    $('progress').textContent = `${saved} of ${cases.length} cases saved. ${left.length} to go.`;
    $('begin').textContent = `Start case ${saved + 1} of ${cases.length}`;
    show('start');
  }
  $('today').textContent = day(today);
  $('policy').append(...rules.map((text) => Object.assign(document.createElement('li'), { textContent: text })));
  if (left.length) showStart();
  else show('finished');

  function next() {
    const current = left[0];
    if (!current) return show('finished');
    $('title').textContent = `Case ${cases.length - left.length + 1} of ${cases.length}`;
    $('message').textContent = current.message;
    $('email').textContent = current.email;
    $('form').reset();
    $('search').value = '';
    $('order').replaceChildren();
    show('work');
    window.scrollTo(0, 0);
    seconds = 0;
    working = true;
  }

  $('search').addEventListener('input', () => {
    const found = orders.find((o) => o.id === $('search').value.trim().toUpperCase());
    const rows = !found ? [] : [
      ['Item', found.item], ['Customer', found.customer], ['Email', found.email],
      ['Amount', `₹${found.amountInr.toLocaleString('en-IN')}`], ['Status', found.status],
      ['Delivered', found.deliveredDaysAgo == null ? 'Not yet' : day(today - found.deliveredDaysAgo * 86400000)],
      ['Final sale', found.finalSale ? 'Yes' : 'No'],
    ];
    $('order').replaceChildren(...rows.flatMap(([name, value]) => [
      Object.assign(document.createElement('dt'), { textContent: name }), Object.assign(document.createElement('dd'), { textContent: value }),
    ]));
  });

  $('begin').addEventListener('click', next);
  $('form').addEventListener('submit', async (event) => {
    event.preventDefault();
    working = false;
    const body = { id: left[0].id, action: new FormData($('form')).get('action'), seconds, reply: $('reply').value };
    const res = await fetch('done', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }).catch(() => null);
    if (!res?.ok) {
      working = true;
      $('problem').textContent = 'That did not save. Press the button again.';
      return;
    }
    $('problem').textContent = '';
    left.shift();
    if (!left.length) return show('finished');
    showStart();
  });
})();
