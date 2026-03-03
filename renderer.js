// ─── DOM references ────────────────────────────────────────────────────────
const $endpoint   = document.getElementById("inp-endpoint");
const $apiKey     = document.getElementById("inp-apikey");
const $btnConnect = document.getElementById("btn-connect");
const $selIndex   = document.getElementById("sel-index");
const $indexInfo  = document.getElementById("index-info");
const $fieldCount = document.getElementById("index-field-count");
const $deepInfra  = document.getElementById("inp-deepinfra");
const $aiPrompt   = document.getElementById("inp-ai-prompt");
const $btnAI      = document.getElementById("btn-ai");
const $editor     = document.getElementById("query-editor");
const $btnRun     = document.getElementById("btn-run");
const $resultJson = document.getElementById("result-json");
const $resultMeta = document.getElementById("result-meta");
const $status     = document.getElementById("status-bar");

// ─── State ─────────────────────────────────────────────────────────────────
let currentSchema = null;

// ─── Persistence helpers ───────────────────────────────────────────────────
function saveField(el) { localStorage.setItem(el.id, el.value); }
function loadField(el) { const v = localStorage.getItem(el.id); if (v) el.value = v; }
[$endpoint, $apiKey, $deepInfra].forEach(loadField);
[$endpoint, $apiKey, $deepInfra].forEach(el => el.addEventListener("change", () => saveField(el)));

// ─── Status helpers ────────────────────────────────────────────────────────
function setStatus(msg, isError = false) {
  $status.textContent = msg;
  $status.style.color = isError ? "#f44747" : "";
}

function setLoading(btn, loading) {
  btn.disabled = loading;
  if (loading) {
    btn.dataset.origText = btn.textContent;
    btn.innerHTML = '<span class="spinner"></span>Working…';
  } else {
    btn.textContent = btn.dataset.origText || btn.textContent;
  }
}

// ─── JSON syntax highlighting ──────────────────────────────────────────────
function highlightJson(obj) {
  const raw = JSON.stringify(obj, null, 2);
  return raw.replace(
    /("(?:\\u[\da-fA-F]{4}|\\[^u]|[^\\"])*")\s*(:)?|(\b(?:true|false)\b)|(null)|(-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?)|([[\]{}])/g,
    (match, str, colon, bool, nul, num, bracket) => {
      if (str) {
        const escaped = escapeHtml(str);
        if (colon) return `<span class="json-key">${escaped}</span>:`;
        return `<span class="json-string">${escaped}</span>`;
      }
      if (bool)    return `<span class="json-boolean">${match}</span>`;
      if (nul)     return `<span class="json-null">${match}</span>`;
      if (num)     return `<span class="json-number">${match}</span>`;
      if (bracket) return `<span class="json-bracket">${match}</span>`;
      return match;
    }
  );
}

function escapeHtml(s) {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

function showResult(data) {
  $resultJson.innerHTML = highlightJson(data);
  const count = data?.value?.length ?? data?.["@odata.count"] ?? "—";
  $resultMeta.textContent = `${count} docs returned`;
}

function showError(msg) {
  $resultJson.innerHTML = `<span class="json-null">${escapeHtml(msg)}</span>`;
  $resultMeta.textContent = "Error";
}

// ─── Connect & list indexes ────────────────────────────────────────────────
$btnConnect.addEventListener("click", async () => {
  const endpoint = $endpoint.value.trim();
  const apiKey   = $apiKey.value.trim();
  if (!endpoint || !apiKey) return setStatus("Enter endpoint & API key", true);

  setLoading($btnConnect, true);
  setStatus("Connecting…");
  try {
    const data = await window.azSearch.listIndexes({ endpoint, apiKey });
    const indexes = data.value || [];
    $selIndex.innerHTML = "";
    if (indexes.length === 0) {
      $selIndex.innerHTML = '<option value="">No indexes found</option>';
      $selIndex.disabled = true;
    } else {
      indexes.forEach(idx => {
        const opt = document.createElement("option");
        opt.value = idx.name;
        opt.textContent = idx.name;
        $selIndex.appendChild(opt);
      });
      $selIndex.disabled = false;
      $selIndex.dispatchEvent(new Event("change"));
    }
    setStatus(`Connected – ${indexes.length} index(es) found`);
  } catch (err) {
    setStatus(err.message, true);
  } finally {
    setLoading($btnConnect, false);
  }
});

// ─── Index selection → fetch schema ────────────────────────────────────────
$selIndex.addEventListener("change", async () => {
  const indexName = $selIndex.value;
  if (!indexName) return;

  $btnRun.disabled = false;
  $btnAI.disabled = !$deepInfra.value.trim();

  try {
    const schema = await window.azSearch.getIndexSchema({
      endpoint: $endpoint.value.trim(),
      apiKey: $apiKey.value.trim(),
      indexName,
    });
    currentSchema = schema;
    const fieldNames = (schema.fields || []).map(f => f.name);
    $indexInfo.style.display = "block";
    $fieldCount.textContent = fieldNames.length;
    setStatus(`Index "${indexName}" – ${fieldNames.length} fields`);
  } catch (err) {
    setStatus(err.message, true);
    currentSchema = null;
  }
});

// ─── Run query ─────────────────────────────────────────────────────────────
$btnRun.addEventListener("click", runQuery);
$editor.addEventListener("keydown", (e) => {
  // Ctrl/Cmd+Enter to run
  if ((e.ctrlKey || e.metaKey) && e.key === "Enter") { e.preventDefault(); runQuery(); }
  // Tab inserts 2 spaces
  if (e.key === "Tab") {
    e.preventDefault();
    const start = $editor.selectionStart;
    $editor.value = $editor.value.substring(0, start) + "  " + $editor.value.substring($editor.selectionEnd);
    $editor.selectionStart = $editor.selectionEnd = start + 2;
  }
});

async function runQuery() {
  const indexName = $selIndex.value;
  if (!indexName) return;

  let body;
  try {
    body = $editor.value.trim();
    JSON.parse(body); // validate
  } catch {
    return showError("Invalid JSON in query editor");
  }

  setLoading($btnRun, true);
  setStatus("Running query…");
  try {
    const data = await window.azSearch.search({
      endpoint: $endpoint.value.trim(),
      apiKey: $apiKey.value.trim(),
      indexName,
      body,
    });
    showResult(data);
    setStatus("Query completed");
  } catch (err) {
    showError(err.message);
    setStatus(err.message, true);
  } finally {
    setLoading($btnRun, false);
  }
}

// ─── AI query generation ───────────────────────────────────────────────────
$deepInfra.addEventListener("input", () => {
  $btnAI.disabled = !$deepInfra.value.trim() || !$selIndex.value;
});

$btnAI.addEventListener("click", async () => {
  const prompt = $aiPrompt.value.trim();
  if (!prompt) return setStatus("Describe the query you want", true);
  if (!currentSchema) return setStatus("Select an index first", true);

  setLoading($btnAI, true);
  setStatus("Asking AI…");
  try {
    let suggestion = await window.ai.suggest({
      deepInfraKey: $deepInfra.value.trim(),
      prompt,
      indexSchema: {
        name: currentSchema.name,
        fields: (currentSchema.fields || []).map(f => ({
          name: f.name,
          type: f.type,
          searchable: f.searchable,
          filterable: f.filterable,
          sortable: f.sortable,
          facetable: f.facetable,
          key: f.key,
        })),
      },
    });

    // Strip markdown fences if AI wraps them anyway
    suggestion = suggestion.replace(/```json\s*/gi, "").replace(/```\s*/g, "").trim();

    // Try to pretty-print
    try {
      suggestion = JSON.stringify(JSON.parse(suggestion), null, 2);
    } catch { /* leave as-is */ }

    $editor.value = suggestion;
    setStatus("AI query generated – review and run it");
  } catch (err) {
    setStatus(err.message, true);
  } finally {
    setLoading($btnAI, false);
  }
});
