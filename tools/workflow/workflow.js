import {
  createWorkflowStorage, getUser, pageLink, sendNotification, listNotifications, dismissNotification,
} from './shared.js';

// DA_SDK only resolves when embedded by Experience Workspace; time out so the page stays testable in a tab.
async function getSdk() {
  const timeout = new Promise((resolve) => { setTimeout(() => resolve(null), 3000); });
  try {
    const { default: sdk } = await import('https://da.live/nx/utils/sdk.js');
    return await Promise.race([sdk, timeout]);
  } catch {
    return null;
  }
}

async function listWorkflows(storage) {
  return (await storage.list('/.da/workflows')).map((i) => i.name.replace(/\.json$/, ''));
}

async function loadWorkflow(storage, slug) {
  const workflow = await storage.read(`/.da/workflows/${slug}.json`);
  if (!workflow) throw new Error(`Workflow not found: ${slug}`);
  return workflow;
}

// One run record per page; its existence means the page is in a workflow.
function runPath({ path }) {
  const slug = (path || '').replace(/\.html$/, '').replace(/[^a-z0-9]+/gi, '-').replace(/^-|-$/g, '').toLowerCase() || 'index';
  return `/.da/workflows/runs/${slug}.json`;
}

async function getRun(context, storage) {
  return storage.read(runPath(context));
}

async function saveRun(context, storage, run) {
  await storage.write(runPath(context), run);
}

async function deleteRun(context, storage) {
  await storage.remove(runPath(context));
}

// Order steps by following edges from the start; unconnected steps follow in canvas order.
function orderedSteps({ nodes = [], edges = [] }) {
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const seen = new Set();
  const out = [];
  const visit = (id) => {
    if (seen.has(id) || !byId.has(id)) return;
    seen.add(id);
    out.push(byId.get(id));
    edges.filter((e) => e.source === id).forEach((e) => visit(e.target));
  };
  nodes.filter((n) => !edges.some((e) => e.target === n.id)).forEach((n) => visit(n.id));
  nodes.forEach((n) => visit(n.id));
  return out;
}

const stepLabels = (wf) => orderedSteps(wf).map((n) => n.data?.label || n.id);

// Notification message, keyed by step index.
const stepMessages = (wf) => Object.fromEntries(
  orderedSteps(wf).map((n, i) => [i, n.data?.message]).filter(([, m]) => m),
);

// Email addresses to notify, keyed by step index.
const stepEmails = (wf) => Object.fromEntries(
  orderedSteps(wf).map((n, i) => [i, n.data?.emails]).filter(([, e]) => e?.length),
);

// People allowed to approve, keyed by step index.
const stepApprovers = (wf) => Object.fromEntries(
  orderedSteps(wf).map((n, i) => [i, n.data?.approvers]).filter(([, a]) => a?.length),
);

// Steps that carry an AI prompt, keyed by step index.
const stepPrompts = (wf) => Object.fromEntries(
  orderedSteps(wf).map((n, i) => [i, n.data?.prompt?.trim()]).filter(([, p]) => p),
);

const timeAgo = (iso) => {
  const mins = Math.round((Date.now() - new Date(iso).getTime()) / 60000);
  if (Number.isNaN(mins)) return '';
  if (mins < 1) return 'just now';
  if (mins < 60) return `${mins}m ago`;
  if (mins < 1440) return `${Math.floor(mins / 60)}h ago`;
  return `${Math.floor(mins / 1440)}d ago`;
};

const make = (tag, className, text) => {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text) node.textContent = text;
  return node;
};

function renderInbox(items, onDismiss) {
  const list = document.getElementById('inbox-list');
  const count = document.getElementById('inbox-count');
  count.hidden = !items.length;
  count.textContent = String(items.length);
  document.getElementById('inbox-empty').hidden = !!items.length;
  list.replaceChildren(...items.map((n) => {
    const card = make('li', 'inbox-item');

    const dismiss = make('button', 'dismiss', '×');
    dismiss.type = 'button';
    dismiss.setAttribute('aria-label', `Dismiss notification for ${n.page}`);
    dismiss.addEventListener('click', () => onDismiss(n));

    const top = make('div', 'inbox-top');
    top.append(make('span', 'inbox-time', n.at ? `${timeAgo(n.at)} · ${new Date(n.at).toLocaleString()}` : ''), dismiss);

    const open = make('a', 'open-link', `Open ${n.page || 'page'}`);
    open.href = n.link;
    open.target = '_blank';
    open.rel = 'noopener';

    const body = make('div', 'inbox-body');
    body.append(top);
    if (n.message) body.append(make('p', 'inbox-message', n.message));
    body.append(open);

    card.append(body);
    return card;
  }));
}

function setupTabs() {
  const tabs = [...document.querySelectorAll('.tab')];
  const selectTab = (selected) => tabs.forEach((tab) => {
    const on = tab === selected;
    tab.setAttribute('aria-selected', String(on));
    tab.tabIndex = on ? 0 : -1;
    document.getElementById(tab.getAttribute('aria-controls')).hidden = !on;
  });
  tabs.forEach((tab, i) => {
    tab.addEventListener('click', () => selectTab(tab));
    tab.addEventListener('keydown', (e) => {
      if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return;
      const next = tabs[(i + (e.key === 'ArrowRight' ? 1 : tabs.length - 1)) % tabs.length];
      selectTab(next);
      next.focus();
    });
  });
}

(async function init() {
  setupTabs();
  const statusEl = document.getElementById('status');
  const startBtn = document.getElementById('start');
  const stopBtn = document.getElementById('stop');
  const startForm = document.getElementById('start-form');
  const activeEl = document.getElementById('active');
  const activeInfo = document.getElementById('active-info');
  const msg = document.getElementById('msg');

  const sdk = await getSdk();
  if (!sdk) {
    statusEl.textContent = 'Open this plugin from Experience Workspace to see page details.';
    statusEl.classList.add('error');
    startBtn.disabled = true;
    return;
  }

  const { context, token, actions } = sdk;
  let storage;
  try {
    storage = await createWorkflowStorage(context, actions);
  } catch (e) {
    statusEl.textContent = e.message;
    statusEl.classList.add('error');
    startBtn.disabled = true;
    return;
  }

  // Workflow notifications addressed to the signed-in user.
  const me = await getUser(token);
  const refreshInbox = async () => {
    try {
      renderInbox(await listNotifications(storage, me), async (n) => {
        try {
          await dismissNotification(storage, me, n.id);
          await refreshInbox();
        } catch (e) {
          msg.textContent = e.message;
        }
      });
    } catch (e) {
      msg.textContent = e.message;
    }
  };
  refreshInbox();
  setInterval(() => { if (!document.hidden) refreshInbox(); }, 30000);

  const manage = document.getElementById('manage');
  const ref = context.ref && context.ref !== 'main' ? `?ref=${context.ref}` : '';
  manage.href = `https://da.live/app/${context.org}/${context.repo || context.site}/tools/workflow/admin${ref}`;
  manage.hidden = false;

  const picker = document.getElementById('workflow');
  const startFields = document.getElementById('start-fields');
  const previewEl = document.getElementById('preview-steps');
  picker.addEventListener('change', async () => {
    startFields.hidden = !picker.value;
    previewEl.hidden = true;
    if (!picker.value) return;
    const slug = picker.value;
    try {
      const steps = stepLabels(await loadWorkflow(storage, slug));
      if (picker.value !== slug) return;
      previewEl.replaceChildren(...steps.map((label) => {
        const li = document.createElement('li');
        li.textContent = label;
        return li;
      }));
      previewEl.hidden = !steps.length;
    } catch (e) {
      msg.textContent = e.message;
    }
  });
  try {
    (await listWorkflows(storage)).forEach((slug) => {
      picker.append(new Option(slug, slug));
    });
    picker.disabled = false;
  } catch (e) {
    msg.textContent = e.message;
  }

  const nextBtn = document.getElementById('next');
  const stepsEl = document.getElementById('active-steps');
  const rejectBtn = document.getElementById('reject');
  const approvalNote = document.getElementById('approval-note');
  const rejectForm = document.getElementById('reject-form');
  const actionsEl = document.getElementById('actions');
  const setRejecting = (on) => {
    rejectForm.hidden = !on;
    actionsEl.hidden = on;
  };
  const aiRow = document.getElementById('ai-fallback');
  const copyBtn = document.getElementById('copy-prompt');
  const manualBtn = document.getElementById('manual');
  const manualForm = document.getElementById('manual-form');
  const manualNote = document.getElementById('manual-note');
  const promptText = document.getElementById('prompt-text');
  const setManual = (on) => {
    manualForm.hidden = !on;
    actionsEl.hidden = on;
  };
  const rejectTo = document.getElementById('reject-to');
  const rejectComment = document.getElementById('reject-comment');
  let currentRun = null;
  let waiting = false;
  let canWatchChat = false;

  const stepDetails = (run, i) => {
    const fmt = (t) => (t ? new Date(t).toLocaleString() : '');
    const times = run.times?.[i] || {};
    const manual = run.manual?.find((m) => m.step === i);
    const rows = [
      ['Started', fmt(times.started || (i === 0 ? run.startedAt : ''))],
      ['Completed', fmt(times.completed)],
      ['Completed manually', manual ? `${manual.by || 'Unknown'}${manual.note ? `: ${manual.note}` : ''}` : ''],
      ['Message', run.messages?.[i] || ''],
      ['Notify', (run.emails?.[i] || []).join(', ')],
      ['Approvers', (run.approvers?.[i] || []).join(', ')],
    ].filter(([, v]) => v);
    const dl = document.createElement('dl');
    dl.append(...rows.flatMap(([k, v]) => {
      const dt = document.createElement('dt');
      dt.textContent = k;
      const dd = document.createElement('dd');
      dd.textContent = v;
      return [dt, dd];
    }));
    const rejections = (run.rejections || []).filter((r) => r.to === i).map((r) => {
      const box = document.createElement('div');
      box.className = 'rejection';
      const head = document.createElement('div');
      head.textContent = `Rejected from ${run.steps[r.from]} ${fmt(r.at)}${r.by ? ` by ${r.by}` : ''}`;
      box.append(head);
      if (r.comment) {
        const comment = document.createElement('p');
        comment.textContent = r.comment;
        box.append(comment);
      }
      return box;
    });
    const host = { Preview: ['aem.page', 'Open preview'], Publish: ['aem.live', 'Open live page'] }[run.steps[i]];
    if (host) {
      const { org, repo, site } = context;
      const structuredPreview = run.steps[i] === 'Preview' && context.view === 'form';
      let path = (run.page || '').replace(/\.html$/, '');
      if (structuredPreview && !path.endsWith('.json')) path += '.json';
      if (!structuredPreview) path = path.replace(/\/index$/, '/');
      const link = document.createElement('a');
      link.href = `https://main--${repo || site}--${org}.${host[0]}${path.startsWith('/') ? path : `/${path}`}`;
      link.target = '_blank';
      link.rel = 'noopener';
      link.textContent = host[1];
      const wrap = document.createElement('div');
      wrap.append(dl, ...rejections, link);
      wrap.className = 'step-link';
      return wrap;
    }
    if (!rejections.length) return dl;
    const wrap = document.createElement('div');
    wrap.append(dl, ...rejections);
    return wrap;
  };

  const showRun = (run) => {
    currentRun = run;
    const active = !!run;
    activeEl.hidden = !active;
    startForm.hidden = active;
    if (!active) return;
    const steps = run.steps || [];
    const current = run.current || 0;
    const title = document.createElement('strong');
    title.textContent = run.workflow || 'Untitled';
    const lines = [
      run.startedBy && `Started by ${run.startedBy}`,
      run.startedAt && new Date(run.startedAt).toLocaleString(),
    ].filter(Boolean).map((text) => {
      const small = document.createElement('small');
      small.textContent = text;
      return small;
    });
    activeInfo.replaceChildren(title, ...lines);
    const done = Math.min(current, steps.length);
    const bar = document.getElementById('progress-bar');
    bar.style.width = `${steps.length ? (done / steps.length) * 100 : 0}%`;
    bar.parentElement.setAttribute('aria-valuemax', String(steps.length));
    bar.parentElement.setAttribute('aria-valuenow', String(done));
    document.getElementById('progress-text').textContent = `${done} of ${steps.length} steps complete`;
    stepsEl.replaceChildren(...steps.map((label, i) => {
      const item = document.createElement('details');
      item.name = 'workflow-step';
      item.open = i === current;
      if (i < current) item.classList.add('done');
      if (i === current) item.classList.add('current');
      const summary = document.createElement('summary');
      summary.textContent = `${i + 1}. ${label}`;
      if (i === current) summary.setAttribute('aria-current', 'step');
      item.append(summary, stepDetails(run, i));
      return item;
    }));
    // Set after attaching so the exclusive-name accordion keeps the current step open.
    const currentEl = stepsEl.querySelector('details.current');
    if (currentEl) currentEl.open = true;
    nextBtn.hidden = current >= steps.length;
    const approvers = run.approvers?.[current] || [];
    const allowed = !approvers.length || approvers.some((a) => a.toLowerCase() === me.toLowerCase());
    nextBtn.disabled = waiting || !allowed;
    rejectBtn.disabled = !allowed;
    const hasPrompt = current < steps.length && !!run.prompts?.[current];
    aiRow.hidden = !hasPrompt;
    manualBtn.disabled = !allowed;
    if (!hasPrompt) {
      promptText.hidden = true;
      setManual(false);
    }
    approvalNote.hidden = allowed;
    approvalNote.textContent = allowed ? '' : `Waiting for approval from: ${approvers.join(', ')}`;
    rejectBtn.hidden = current < 1;
    if (current < 1) setRejecting(false);
    // A finished workflow has nothing left to execute, reject or approve; Stop becomes "start new".
    const finished = current >= steps.length;
    if (finished) {
      rejectForm.hidden = true;
      manualForm.hidden = true;
      approvalNote.hidden = true;
    }
    actionsEl.hidden = finished || !rejectForm.hidden || !manualForm.hidden;
    stopBtn.classList.toggle('stop', !finished);
    stopBtn.textContent = finished ? 'Start new workflow' : 'Stop';
    stopBtn.title = finished ? 'Start a new workflow' : 'Stop workflow';
    stopBtn.setAttribute('aria-label', stopBtn.title);
  };

  const notifyPeople = async (run, step, emails, message) => {
    const from = await getUser(token);
    await Promise.all(emails.map((email) => sendNotification(storage, email, {
      workflow: run.workflow,
      step,
      message,
      page: run.page,
      link: pageLink(context, run.page),
      from,
      at: new Date().toISOString(),
    })));
  };

  // Entering a Preview, Publish or Notify step runs it automatically.
  const STEP_ACTIONS = {
    Preview: {
      autoComplete: true,
      working: 'Previewing page…',
      done: 'Page previewed.',
      execute: () => storage.publish('preview', context.path),
    },
    Publish: {
      autoComplete: true,
      working: 'Publishing page…',
      done: 'Page published.',
      execute: () => storage.publish('live', context.path),
    },
    Notify: {
      autoComplete: true,
      working: 'Notifying…',
      done: 'Notifications sent.',
      execute: (run, index) => notifyPeople(
        run,
        run.steps[index],
        run.emails?.[index] || [],
        run.messages?.[index] || '',
      ),
    },
    // Approvers are told when a rejected run comes back to them for another look.
    Approve: {
      when: (run) => !!run.rejections?.length,
      working: 'Notifying approvers…',
      done: 'Approvers notified.',
      execute: (run, index) => notifyPeople(
        run,
        run.steps[index],
        run.approvers?.[index] || [],
        `Ready for another look after changes (${run.workflow || 'workflow'}).`,
      ),
    },
  };

  const moveNext = (run) => {
    const index = run.current || 0;
    const now = new Date().toISOString();
    const times = { ...run.times, [index]: { ...run.times?.[index], completed: now } };
    if (index + 1 < run.steps.length) times[index + 1] = { started: now };
    return { ...run, current: index + 1, times };
  };

  // Each automatic step runs once per workflow run; progress is stored in run.executed.
  // Steps flagged autoComplete move on to the next step as soon as they succeed.
  const runStepAction = async (run) => {
    const index = run.current || 0;
    const action = STEP_ACTIONS[run.steps?.[index]];
    if (!action || run.executed?.includes(index) || action.when?.(run) === false) return;
    msg.textContent = action.working;
    try {
      await action.execute(run, index);
      let updated = { ...run, executed: [...(run.executed || []), index] };
      const advance = !!action.autoComplete;
      if (advance) updated = moveNext(updated);
      await saveRun(context, storage, updated);
      showRun(updated);
      msg.textContent = action.done;
      if (advance) await runStepAction(updated);
    } catch (e) {
      msg.textContent = e.message;
    }
  };

  rejectBtn.addEventListener('click', () => {
    rejectTo.replaceChildren(...currentRun.steps
      .map((label, i) => new Option(`${i + 1}. ${label}${i === 0 ? ' (start of workflow)' : ''}`, String(i)))
      .slice(0, currentRun.current || 0));
    rejectTo.value = '0';
    rejectComment.value = '';
    setRejecting(true);
    rejectComment.focus();
  });

  document.getElementById('reject-cancel').addEventListener('click', () => setRejecting(false));

  rejectComment.addEventListener('input', () => rejectComment.setCustomValidity(''));

  // Reject: send the workflow back (to the start by default), record why and tell the initiator.
  rejectForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    const comment = rejectComment.value.trim();
    if (!comment) {
      rejectComment.setCustomValidity('Add a comment so the initiator knows what to change.');
      rejectComment.reportValidity();
      return;
    }
    try {
      const from = Math.min(currentRun.current || 0, currentRun.steps.length - 1);
      const to = Number(rejectTo.value);
      const now = new Date().toISOString();
      const times = {};
      Object.entries(currentRun.times || {}).forEach(([k, v]) => { if (Number(k) < to) times[k] = v; });
      times[to] = { ...currentRun.times?.[to], started: now, completed: undefined };
      const run = {
        ...currentRun,
        current: to,
        awaiting: undefined,
        executed: (currentRun.executed || []).filter((i) => i < to),
        manual: (currentRun.manual || []).filter((m) => m.step < to),
        times,
        rejections: [
          ...(currentRun.rejections || []),
          {
            from, to, comment, by: await getUser(token), at: now,
          },
        ],
      };
      waiting = false;
      await saveRun(context, storage, run);
      setRejecting(false);
      showRun(run);
      msg.textContent = `Rejected back to ${run.steps[to]}.`;
      const initiator = run.startedBy;
      const rejecter = run.rejections[run.rejections.length - 1].by;
      if (initiator && initiator.toLowerCase() !== (rejecter || '').toLowerCase()) {
        try {
          await notifyPeople(
            run,
            `Rejected at ${run.steps[from]}`,
            [initiator],
            `${rejecter || 'A reviewer'} sent this back to ${run.steps[to]}: ${comment}`,
          );
        } catch (err) {
          msg.textContent = `Rejected back to ${run.steps[to]}, but ${initiator} could not be notified: ${err.message}`;
        }
      }
      await runStepAction(run);
    } catch (err) {
      msg.textContent = err.message;
    }
  });

  // Fallbacks for Coworker AI steps when the chat can't be used.
  const stepPrompt = () => {
    const prompt = currentRun.prompts?.[currentRun.current || 0];
    return `${prompt}\n\nPage: ${currentRun.page}`;
  };

  copyBtn.addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText(stepPrompt());
      promptText.hidden = true;
      msg.textContent = 'Prompt copied.';
    } catch {
      // Clipboard access can be blocked in an embedded frame; let the author copy it by hand.
      promptText.value = stepPrompt();
      promptText.hidden = false;
      promptText.select();
      msg.textContent = 'Could not copy automatically. Copy the prompt below.';
    }
  });

  manualBtn.addEventListener('click', () => {
    manualNote.value = '';
    setManual(true);
    manualNote.focus();
  });

  document.getElementById('manual-cancel').addEventListener('click', () => setManual(false));

  manualForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    try {
      const entry = {
        step: currentRun.current || 0,
        by: await getUser(token),
        at: new Date().toISOString(),
        note: manualNote.value.trim(),
      };
      const run = moveNext({
        ...currentRun,
        awaiting: undefined,
        manual: [...(currentRun.manual || []), entry],
      });
      waiting = false;
      await saveRun(context, storage, run);
      setManual(false);
      showRun(run);
      await runStepAction(run);
    } catch (err) {
      msg.textContent = err.message;
    }
  });

  // Execute: send the step's AI prompt (if any) to the Coworker chat. Prompt steps complete
  // only when the chat reports its turn finished; other steps complete immediately.
  nextBtn.addEventListener('click', async () => {
    try {
      const index = currentRun.current || 0;
      const prompt = currentRun.prompts?.[index];
      let run;
      if (prompt) {
        actions.setPrompt(`${prompt}\n\nPage: ${currentRun.page}`, { autoSend: true });
        if (canWatchChat) {
          waiting = true;
          nextBtn.disabled = true;
          run = { ...currentRun, awaiting: index };
          msg.textContent = 'Waiting for Coworker to finish…';
        } else {
          msg.textContent = 'Prompt sent to Coworker.';
        }
      }
      run = run || moveNext(currentRun);
      currentRun = run;
      await saveRun(context, storage, run);
      showRun(run);
      if (run.awaiting === undefined) await runStepAction(run);
    } catch (e) {
      waiting = false;
      msg.textContent = e.message;
    }
  });

  const onChatTurn = async (detail) => {
    const run = currentRun;
    if (!run || run.awaiting === undefined || run.awaiting !== (run.current || 0)) return;
    waiting = false;
    try {
      const cleared = { ...run, awaiting: undefined };
      if (detail.status !== 'completed') {
        await saveRun(context, storage, cleared);
        showRun(cleared);
        msg.textContent = `Coworker did not finish (${detail.status}). Execute the step again to retry.`;
        return;
      }
      const next = moveNext(cleared);
      await saveRun(context, storage, next);
      showRun(next);
      msg.textContent = 'Coworker finished.';
      await runStepAction(next);
    } catch (e) {
      msg.textContent = e.message;
    }
  };

  try {
    actions.subscribeChatTurnCompleted(onChatTurn);
    canWatchChat = true;
  } catch {
    canWatchChat = false;
  }

  try {
    const run = await getRun(context, storage);
    showRun(run);
    if (run) await runStepAction(run);
  } catch (e) {
    msg.textContent = e.message;
    startBtn.disabled = true;
  }

  stopBtn.addEventListener('click', async () => {
    try {
      const finished = !!currentRun && (currentRun.current || 0) >= currentRun.steps.length;
      await deleteRun(context, storage);
      waiting = false;
      showRun(null);
      msg.textContent = finished ? 'Ready to start a new workflow.' : 'Workflow stopped.';
    } catch (e) {
      msg.textContent = e.message;
    }
  });

  startBtn.addEventListener('click', async () => {
    const page = context.path || 'the current page';
    try {
      const wf = await loadWorkflow(storage, picker.value);
      const run = {
        workflow: wf.name || picker.value,
        slug: picker.value,
        page,
        steps: stepLabels(wf),
        prompts: stepPrompts(wf),
        emails: stepEmails(wf),
        messages: stepMessages(wf),
        approvers: stepApprovers(wf),
        current: 0,
        times: { 0: { started: new Date().toISOString() } },
        startedAt: new Date().toISOString(),
        startedBy: await getUser(token),
      };
      await saveRun(context, storage, run);
      showRun(run);
      msg.textContent = 'Workflow started.';
      await runStepAction(run);
    } catch (e) {
      msg.textContent = e.message;
    }
  });
}());
