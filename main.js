const { app, BrowserWindow, ipcMain, net } = require("electron");
const path = require("path");

let mainWindow;

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1400,
    height: 900,
    minWidth: 960,
    minHeight: 600,
    title: "Azure Search Explorer",
    backgroundColor: "#1e1e1e",
    webPreferences: {
      preload: path.join(__dirname, "preload.js"),
      contextIsolation: true,
      nodeIntegration: false,
    },
  });

  mainWindow.loadFile("index.html");
}

app.whenReady().then(createWindow);
app.on("window-all-closed", () => { if (process.platform !== "darwin") app.quit(); });
app.on("activate", () => { if (BrowserWindow.getAllWindows().length === 0) createWindow(); });

// ─── helpers ───────────────────────────────────────────────────────────────────

/** Make an HTTPS request and return { status, body } */
function httpsRequest(url, options = {}) {
  return new Promise((resolve, reject) => {
    const req = net.request({
      url,
      method: options.method || "GET",
      headers: options.headers || {},
    });

    if (options.body) {
      req.write(typeof options.body === "string" ? options.body : JSON.stringify(options.body));
    }

    let data = "";
    req.on("response", (response) => {
      response.on("data", (chunk) => { data += chunk.toString(); });
      response.on("end", () => {
        resolve({ status: response.statusCode, body: data });
      });
    });
    req.on("error", reject);
    req.end();
  });
}

// ─── Azure Search IPC ──────────────────────────────────────────────────────────

ipcMain.handle("azure:listIndexes", async (_event, { endpoint, apiKey }) => {
  const url = `${endpoint.replace(/\/+$/, "")}/indexes?api-version=2024-07-01&$select=name`;
  const res = await httpsRequest(url, {
    headers: { "api-key": apiKey, "Content-Type": "application/json" },
  });
  if (res.status !== 200) throw new Error(`Azure responded ${res.status}: ${res.body}`);
  return JSON.parse(res.body);
});

ipcMain.handle("azure:getIndexSchema", async (_event, { endpoint, apiKey, indexName }) => {
  const url = `${endpoint.replace(/\/+$/, "")}/indexes/${encodeURIComponent(indexName)}?api-version=2024-07-01`;
  const res = await httpsRequest(url, {
    headers: { "api-key": apiKey, "Content-Type": "application/json" },
  });
  if (res.status !== 200) throw new Error(`Azure responded ${res.status}: ${res.body}`);
  return JSON.parse(res.body);
});

ipcMain.handle("azure:search", async (_event, { endpoint, apiKey, indexName, body }) => {
  const url = `${endpoint.replace(/\/+$/, "")}/indexes/${encodeURIComponent(indexName)}/docs/search?api-version=2024-07-01`;
  const res = await httpsRequest(url, {
    method: "POST",
    headers: { "api-key": apiKey, "Content-Type": "application/json" },
    body,
  });
  if (res.status !== 200) throw new Error(`Azure responded ${res.status}: ${res.body}`);
  return JSON.parse(res.body);
});

// ─── AI / DeepInfra IPC ────────────────────────────────────────────────────────

ipcMain.handle("ai:suggest", async (_event, { deepInfraKey, prompt, indexSchema }) => {
  const systemPrompt = `You are an expert at Azure AI Search (formerly Azure Cognitive Search) REST query syntax.
The user is querying an index with the following schema:

${JSON.stringify(indexSchema, null, 2)}

Help the user write a valid JSON POST body for the /docs/search endpoint (api-version 2024-07-01).
Return ONLY valid JSON – no markdown fences, no explanations outside the JSON.
Include helpful comments as a top-level "_comment" field if needed.`;

  const res = await httpsRequest("https://api.deepinfra.com/v1/openai/chat/completions", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${deepInfraKey}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      model: "meta-llama/Llama-3.3-70B-Instruct-Turbo",
      messages: [
        { role: "system", content: systemPrompt },
        { role: "user", content: prompt },
      ],
      temperature: 0.3,
      max_tokens: 2048,
    }),
  });

  if (res.status !== 200) throw new Error(`DeepInfra responded ${res.status}: ${res.body}`);
  const json = JSON.parse(res.body);
  return json.choices?.[0]?.message?.content ?? "";
});
