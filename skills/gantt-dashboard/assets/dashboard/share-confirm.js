const SHARE_REQUEST_PATTERN = /^\/share\/confirm\/(sr_[A-Za-z0-9_-]{16,})$/;
const requestId = SHARE_REQUEST_PATTERN.exec(window.location.pathname)?.[1] ?? null;

function byId(id) {
  return document.getElementById(id);
}

function setText(id, value) {
  const element = byId(id);
  if (element) element.textContent = String(value ?? "");
}

function fillList(id, values) {
  const list = byId(id);
  list.replaceChildren(...(Array.isArray(values) ? values : []).map((value) => {
    const item = document.createElement("li");
    item.textContent = String(value);
    return item;
  }));
  setText(`${id.replace("-list", "")}-count`, values.length);
}

function formatDate(value) {
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return "—";
  return new Intl.DateTimeFormat(undefined, {
    dateStyle: "medium",
    timeStyle: "short",
  }).format(date);
}

function showError(message) {
  byId("loading-card").hidden = true;
  byId("preview").hidden = true;
  byId("error-card").hidden = false;
  setText("error-text", message);
}

async function readJson(response) {
  try {
    return await response.json();
  } catch {
    return null;
  }
}

async function loadPreview() {
  if (!requestId) {
    showError("This confirmation link is incomplete.");
    return;
  }
  try {
    const response = await fetch(`/api/share/requests/${encodeURIComponent(requestId)}`, {
      cache: "no-store",
      headers: { "x-gantt-dashboard-share": "1" },
    });
    const body = await readJson(response);
    if (!response.ok || !body?.ok) {
      showError(body?.error ?? "This share preview expired or was replaced.");
      return;
    }
    render(body);
  } catch {
    showError("The local dashboard could not load this preview.");
  }
}

function render(request) {
  const preview = request.preview;
  setText("destination", preview.relayOrigin);
  setText("expires-at", formatDate(preview.expiresAt));
  setText("preset", preview.preset === "minimal" ? "Minimal" : "Standard");
  setText("password-state", preview.passwordProtected ? "4-character passcode" : "Not used");
  setText("confirmation-expiry", formatDate(request.confirmationExpiresAt));
  setText("goal-count", preview.goalTitles.length);

  const goalList = byId("goal-list");
  goalList.replaceChildren(...preview.goalTitles.map((goal) => {
    const item = document.createElement("li");
    const code = document.createElement("code");
    code.textContent = goal.id;
    const title = document.createElement("span");
    title.textContent = goal.title;
    item.append(code, title);
    return item;
  }));
  byId("revocation-note").hidden = preview.result !== "revoke";

  fillList("included-list", preview.includedFields);
  fillList("excluded-list", preview.excludedFields);
  byId("loading-card").hidden = true;
  byId("preview").hidden = false;

  const button = byId("confirm-button");
  if (request.confirmed) {
    showConfirmed(preview.previewHash);
    return;
  }
  button.addEventListener("click", async () => {
    button.disabled = true;
    button.textContent = "Confirming…";
    try {
      const response = await fetch(
        `/api/share/requests/${encodeURIComponent(requestId)}/confirm`,
        {
          method: "POST",
          headers: {
            "content-type": "application/json",
            "x-gantt-dashboard-share": "1",
          },
          body: "{}",
        },
      );
      const body = await readJson(response);
      if (!response.ok || !body?.ok) {
        throw new Error(body?.error ?? "Confirmation failed.");
      }
      showConfirmed(body.previewHash);
    } catch (error) {
      button.disabled = false;
      button.textContent = "Confirm share preview";
      const confirmError = byId("confirm-error");
      confirmError.textContent = error?.message ?? "Confirmation failed.";
      confirmError.hidden = false;
    }
  });
}

function showConfirmed(previewHash) {
  const confirmPanel = document.querySelector(".confirm-panel");
  if (confirmPanel) confirmPanel.hidden = true;
  const success = byId("success-panel");
  success.hidden = false;
  setText("confirmed-hash", previewHash);
  success.scrollIntoView({ block: "nearest" });
}

loadPreview();
