function sendMessage<T = unknown>(msg: Record<string, unknown>): Promise<T> {
  return new Promise((resolve, reject) => {
    chrome.runtime.sendMessage(msg, (response) => {
      if (chrome.runtime.lastError) {
        reject(new Error(chrome.runtime.lastError.message));
        return;
      }
      if (!response?.ok) {
        reject(new Error(response?.error ?? "Unknown error"));
        return;
      }
      resolve(response.result as T);
    });
  });
}

interface StatusResult {
  fingerprint: string;
  publicKeyPem: string;
  agentId: string | null;
  registered: boolean;
  registryUrl: string;
  name: string;
  owner: string;
  authorizedLimit: number;
}

interface ChainEntry {
  index: number;
  action: string;
  entryHash: string;
  timestamp: number;
}

interface ChainResult {
  chain: ChainEntry[];
  audit: { valid: boolean } | null;
}

function $(id: string): HTMLElement {
  const el = document.getElementById(id);
  if (!el) throw new Error(`Missing element #${id}`);
  return el;
}

function show(el: HTMLElement) { el.classList.remove("hidden"); }
function hide(el: HTMLElement) { el.classList.add("hidden"); }

async function refreshStatus(): Promise<StatusResult> {
  const status = await sendMessage<StatusResult>({ type: "GET_STATUS" });
  $("fingerprint").textContent = status.fingerprint;

  const statusPanel = $("status-panel");
  statusPanel.innerHTML = "";

  const idRow = document.createElement("div");
  idRow.className = "status-row";
  idRow.innerHTML = `<span class="label">Identity</span><span class="mono">${status.fingerprint}</span>`;
  statusPanel.appendChild(idRow);

  const regRow = document.createElement("div");
  regRow.className = "status-row";
  const badge = status.registered
    ? `<span class="badge verified">Registered</span>`
    : `<span class="badge unverified">Not registered</span>`;
  regRow.innerHTML = `<span class="label">Registry</span>${badge}`;
  statusPanel.appendChild(regRow);

  if (status.registered) {
    const details = document.createElement("div");
    details.className = "status-row";
    details.innerHTML = `<span class="label">${status.name}</span><span class="mono">${status.owner}</span>`;
    statusPanel.appendChild(details);

    const limitRow = document.createElement("div");
    limitRow.className = "status-row";
    limitRow.innerHTML = `<span class="label">Authorized limit</span><span class="mono">$${status.authorizedLimit}</span>`;
    statusPanel.appendChild(limitRow);

    hide($("register-panel"));
    show($("action-panel"));
    show($("chain-panel"));
  } else {
    show($("register-panel"));
    hide($("action-panel"));
    hide($("chain-panel"));
    (document.getElementById("registryUrl") as HTMLInputElement).value = status.registryUrl;
  }

  return status;
}

async function refreshChain() {
  try {
    const result = await sendMessage<ChainResult>({ type: "GET_CHAIN" });
    const list = $("chainList");
    list.innerHTML = "";
    if (result.chain.length === 0) {
      list.innerHTML = `<li class="entry-hash">No actions recorded yet.</li>`;
      return;
    }
    for (const entry of [...result.chain].reverse().slice(0, 8)) {
      const li = document.createElement("li");
      const when = new Date(entry.timestamp).toLocaleTimeString();
      li.innerHTML = `<span class="action-name">${escapeHtml(entry.action)}</span> · ${when}<br/><span class="entry-hash mono">${entry.entryHash.slice(0, 20)}…</span>`;
      list.appendChild(li);
    }
    if (result.audit) {
      const auditLi = document.createElement("li");
      auditLi.innerHTML = result.audit.valid
        ? `<span class="badge verified">Chain audit: valid</span>`
        : `<span class="badge unverified">Chain audit: FAILED</span>`;
      list.prepend(auditLi);
    }
  } catch (err) {
    // Non-fatal — chain panel just stays empty if this fails.
    console.error("[agent-attestation popup] failed to load chain", err);
  }
}

function escapeHtml(s: string): string {
  const div = document.createElement("div");
  div.textContent = s;
  return div.innerHTML;
}

async function init() {
  await refreshStatus();
  await refreshChain();

  $("registerBtn").addEventListener("click", async () => {
    const btn = $("registerBtn") as HTMLButtonElement;
    const errorEl = $("registerError");
    hide(errorEl);
    btn.disabled = true;
    btn.textContent = "Registering…";
    try {
      const registryUrl = (document.getElementById("registryUrl") as HTMLInputElement).value.trim();
      const name = (document.getElementById("agentName") as HTMLInputElement).value.trim() || "Unnamed Agent";
      const owner = (document.getElementById("agentOwner") as HTMLInputElement).value.trim() || "unknown";
      const authorizedLimit = Number((document.getElementById("authorizedLimit") as HTMLInputElement).value) || 0;

      await sendMessage({ type: "REGISTER", registryUrl, name, owner, authorizedLimit });
      await refreshStatus();
      await refreshChain();
    } catch (err) {
      errorEl.textContent = err instanceof Error ? err.message : String(err);
      show(errorEl);
    } finally {
      btn.disabled = false;
      btn.textContent = "Register with registry";
    }
  });

  $("submitActionBtn").addEventListener("click", async () => {
    const btn = $("submitActionBtn") as HTMLButtonElement;
    const errorEl = $("actionError");
    const successEl = $("actionSuccess");
    hide(errorEl);
    hide(successEl);
    btn.disabled = true;
    btn.textContent = "Signing…";
    try {
      const action = (document.getElementById("actionType") as HTMLInputElement).value.trim();
      const description = (document.getElementById("actionDescription") as HTMLInputElement).value.trim();
      const reasoning = (document.getElementById("actionReasoning") as HTMLTextAreaElement).value.trim();

      if (!action || !description || !reasoning) {
        throw new Error("Action type, description, and reasoning are all required.");
      }

      await sendMessage({ type: "SUBMIT_ACTION", action, description, reasoning });
      successEl.textContent = "Signed and submitted.";
      show(successEl);
      (document.getElementById("actionType") as HTMLInputElement).value = "";
      (document.getElementById("actionDescription") as HTMLInputElement).value = "";
      (document.getElementById("actionReasoning") as HTMLTextAreaElement).value = "";
      await refreshChain();
    } catch (err) {
      errorEl.textContent = err instanceof Error ? err.message : String(err);
      show(errorEl);
    } finally {
      btn.disabled = false;
      btn.textContent = "Sign & submit";
    }
  });

  $("openDashboard").addEventListener("click", async () => {
    const status = await refreshStatus();
    chrome.tabs.create({ url: status.registryUrl });
  });
}

init().catch((err) => {
  console.error("[agent-attestation popup] init failed", err);
  const panel = $("status-panel");
  panel.innerHTML = `<p class="error">Failed to load: ${err instanceof Error ? err.message : String(err)}</p>`;
});
