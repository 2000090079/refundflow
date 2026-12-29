const $ = (id) => document.getElementById(id);

const EXAMPLES = [
  ['meera.iyer@example.com', 'RF-1024', 'The pressure cooker arrived with a cracked lid and does not work. I would like a refund please.'],
  ['diya.nair@example.com', 'RF-1002', 'I ordered this kurta in blue but got a green one. It is still sealed.'],
  ['ananya.rao@example.com', 'RF-1006', 'Shoes do hafte late aaye, ab nahi chahiye. Box is still sealed. Paisa wapas karo.'],
];
const PROGRESS = {
  received: 'We have your request and are looking into it.',
  under_review: 'A person on our team is reviewing your request.',
  closed: 'This request is closed. Our reply:',
};

async function call(path, options) {
  let res;
  try {
    res = await fetch(path, options);
  } catch {
    throw new Error('We could not reach the server. Check your connection and try again.');
  }
  const body = await res.json().catch(() => ({}));
  if (res.ok) return body;
  const { message, details } = body.error ?? {};
  if (res.status === 404) throw new Error('We could not find a case with that ID and email.');
  if (res.status === 413) throw new Error('That photo is larger than 2 MB.');
  throw new Error(details?.length ? `Please check: ${details.map((d) => d.message).join(', ')}.` : `${message ?? 'Something went wrong. Please try again'}.`);
}
const postJson = (path, body) =>
  call(path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });

function say(element, text, good = false) {
  element.textContent = text;
  element.classList.toggle('good', good);
}

// Runs a form's work once at a time and shows any problem next to it.
function onSubmit(form, output, work) {
  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    const button = form.querySelector('[type=submit]');
    button.disabled = true;
    say(output, '');
    try {
      await work();
    } catch (err) {
      say(output, err.message);
    } finally {
      button.disabled = false;
    }
  });
}

const line = (text, className) => {
  const p = document.createElement('p');
  p.textContent = text;
  if (className) p.className = className;
  return p;
};

function setUpForms() {
  const statusResult = $('status-result');
  const statusMessage = line('', 'message');
  $('status-form').append(statusMessage);

  onSubmit($('status-form'), statusMessage, async () => {
    statusResult.replaceChildren();
    $('details-form').hidden = true;
    const found = await postJson('/public/status', { caseId: $('status-case').value, email: $('status-email').value });
    const box = document.createElement('div');
    box.className = 'result';
    box.append(line(PROGRESS[found.status]));
    if (found.needsReply) box.append(line('We need a little more information:'));
    if (found.reply) box.append(line(found.reply, 'reply'));
    $('details-form').hidden = !found.needsReply;
    statusResult.replaceChildren(box);
  });

  onSubmit($('details-form'), $('details-message'), async () => {
    const caseId = $('status-case').value.trim();
    await postJson(`/public/cases/${encodeURIComponent(caseId)}/details`, { email: $('status-email').value, message: $('details').value });
    $('details-form').reset();
    $('details-form').hidden = true;
    statusResult.replaceChildren(line('Thank you. We have added this to your request.', 'result'));
  });

  onSubmit($('photo-form'), $('photo-message'), async () => {
    const [file] = $('photo').files;
    const caseId = $('status-case').value.trim();
    const email = $('status-email').value.trim();
    if (!caseId || !email) throw new Error('Fill in the case ID and email above first.');
    if (file.size > 2 * 1024 * 1024) throw new Error('That photo is larger than 2 MB.');
    const { photos } = await call(`/public/cases/${encodeURIComponent(caseId)}/photos`, {
      method: 'POST', headers: { 'Content-Type': file.type, 'X-Customer-Email': email }, body: file,
    });
    $('photo').value = '';
    say($('photo-message'), `Photo added. This case now has ${photos}.`, true);
  });
}

function setUpRequestForm() {
  let next = 0;
  $('case-form').hidden = false;
  $('sample').addEventListener('click', () => {
    [$('email').value, $('order').value, $('message').value] = EXAMPLES[next % EXAMPLES.length];
    next += 1;
  });
  onSubmit($('case-form'), $('case-message'), async () => {
    const email = $('email').value.trim();
    const created = await postJson('/public/cases', {
      customerEmail: email, orderId: $('order').value.trim() || null, message: $('message').value,
    });
    $('status-case').value = created.id;
    $('status-email').value = email;
    $('case-form').reset();
    say($('case-message'), `Thank you. Your case ID is ${created.id}. Keep it to check progress or add a photo.`, true);
  });
}

// The chat focuses its text box while loading, which scrolls past the notice at
// the top. Undo that until the visitor does something or 15 seconds pass.
function stayAtTop() {
  const controller = new AbortController();
  const { signal } = controller;
  for (const type of ['pointerdown', 'touchstart', 'wheel', 'keydown']) {
    window.addEventListener(type, () => controller.abort(), { signal, passive: true });
  }
  window.addEventListener('scroll', () => window.scrollTo(0, 0), { signal });
  setTimeout(() => controller.abort(), 15000);
}

const CHAT_WAIT_MS = 25_000;

// The embedded watsonx Orchestrate agent. Its token comes from our backend.
// If it does not appear, the plain form takes its place. The chat reports itself
// as loaded even when Orchestrate refuses it, so visitors can also switch themselves.
async function setUpChat(chat) {
  $('chat').hidden = false;
  stayAtTop();
  let settled = false;
  const showForm = () => {
    settled = true;
    $('chat').hidden = true;
    setUpRequestForm();
  };
  const failed = () => {
    if (settled) return;
    showForm();
    say($('case-message'), 'The chat is not available right now. Please use this form instead.');
  };
  $('use-form').addEventListener('click', () => { showForm(); $('email').focus(); });
  setTimeout(failed, CHAT_WAIT_MS);
  const getToken = async () => (await postJson('/public/chat-token', {})).token;
  try {
    window.wxOConfiguration = {
      orchestrationID: chat.orchestrationID,
      hostURL: chat.hostURL,
      layout: { form: 'custom', customElement: $('root'), showMaxWidth: true },
      header: { showAgentName: false, showAgentAvatar: false },
      style: { theme: window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light' },
      deploymentPlatform: 'ibmcloud',
      crn: chat.crn,
      token: await getToken(),
      chatOptions: {
        agentId: chat.agentId,
        agentEnvironmentId: chat.agentEnvironmentId,
        onLoad: (instance) => {
          settled = true;
          instance.on('authTokenNeeded', async (event) => { event.authToken = await getToken(); });
        },
      },
    };
  } catch {
    failed();
    return;
  }
  const script = document.createElement('script');
  script.src = `${chat.hostURL}/wxochat/wxoLoader.js?embed=true`;
  script.addEventListener('load', () => window.wxoLoader.init());
  script.addEventListener('error', failed);
  document.head.append(script);
}

(async () => {
  setUpForms();
  let config = { mode: 'local', policy: [] };
  try {
    config = await call('/public/config');
  } catch {
    // The form still works without the policy text.
  }
  $('policy').replaceChildren(...config.policy.map((text) => Object.assign(document.createElement('li'), { textContent: text })));
  if (config.mode === 'orchestrate_chat') await setUpChat(config.chat);
  else setUpRequestForm();
})();
