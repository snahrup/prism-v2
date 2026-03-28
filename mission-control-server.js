/**
 * Mission Control Server — launches ecosystem services directly,
 * captures stdout/stderr, streams to dashboard via SSE.
 * Zero dependencies — Node built-ins only.
 * Port: 3795
 *
 * Profile: snahrup (C:\Users\snahrup)
 */
const http = require('http');
const fs = require('fs');
const path = require('path');
const { spawn, execSync } = require('child_process');

const PORT = 3795;
const HTML_FILE = path.join(__dirname, 'mission-control.html');
const HOME = 'C:\\Users\\snahrup';
const PROJECTS = path.join(HOME, 'CascadeProjects');

// ── Service definitions ──────────────────────────
const SERVICES = {
  'conductor': {
    label: 'Conductor',
    cmd: 'node', args: ['service/manage.cjs', 'start'],
    cwd: path.join(PROJECTS, 'conductor'),
    port: 3777, group: 'conductor',
  },
  'prism-dashboard': {
    label: 'Prism Dashboard',
    cmd: 'npx', args: ['vite', '--config', 'vite.dashboard.config.ts'],
    cwd: path.join(PROJECTS, 'prism-v2'),
    port: 3790, group: 'prism-dashboard',
  },
  'graphrag': {
    label: 'GraphRAG Workbench',
    // Need to activate venv first, then pnpm dev
    cmd: 'cmd.exe', args: ['/c', 'call C:\\grenv\\Scripts\\activate.bat && pnpm dev'],
    cwd: path.join(PROJECTS, 'graphrag-workbench'),
    port: 3000, group: 'graphrag',
  },
  'mri-server': {
    label: 'MRI API Server',
    cmd: 'python', args: ['server.py'],
    cwd: path.join(PROJECTS, 'MRI', 'server'),
    port: 8788, group: 'mri-server',
  },
  'mri-dashboard': {
    label: 'MRI Dashboard',
    cmd: 'npm', args: ['run', 'dev'],
    cwd: path.join(PROJECTS, 'MRI', 'dashboard'),
    port: 5188, group: 'mri-dashboard',
  },
  'paperclip': {
    label: 'Paperclip',
    cmd: 'pnpm', args: ['--filter', '@paperclipai/server', 'dev'],
    cwd: path.join(PROJECTS, 'paperclip'),
    port: 3100, group: 'paperclip',
    env: { PAPERCLIP_UI_DEV_MIDDLEWARE: 'true', PAPERCLIP_MIGRATION_PROMPT: 'never' },
  },
  'nexus': {
    label: 'Nexus Gateway',
    cmd: 'npx', args: ['tsx', 'src/index.ts'],
    cwd: path.join(PROJECTS, 'nexus', 'server'),
    port: 3800, group: 'nexus',
  },
};

// ── Process log storage ──────────────────────────
const MAX_LOG_LINES = 2000;
const processLogs = {};   // { [group]: string[] }
const processInfo = {};   // { [group]: { pid, running, startedAt, child } }
const sseClients = [];    // SSE subscribers

function getLog(group) {
  if (!processLogs[group]) processLogs[group] = [];
  return processLogs[group];
}

function appendLog(group, line) {
  const log = getLog(group);
  log.push(line);
  if (log.length > MAX_LOG_LINES) log.splice(0, log.length - MAX_LOG_LINES);
  const event = JSON.stringify({ type: 'log', group, line });
  for (const client of sseClients) {
    try { client.write(`data: ${event}\n\n`); } catch {}
  }
}

function broadcastStatus(group, status) {
  const event = JSON.stringify({ type: 'status', group, ...status });
  for (const client of sseClients) {
    try { client.write(`data: ${event}\n\n`); } catch {}
  }
}

// ── Kill process on port ─────────────────────────
function killPort(port) {
  try {
    const result = execSync(`netstat -ano | findstr :${port} | findstr LISTENING`, { encoding: 'utf8', timeout: 5000 });
    const lines = result.trim().split('\n');
    const pids = new Set();
    for (const line of lines) {
      const parts = line.trim().split(/\s+/);
      const pid = parts[parts.length - 1];
      if (pid && pid !== '0') pids.add(pid);
    }
    for (const pid of pids) {
      try { execSync(`taskkill /F /T /PID ${pid}`, { timeout: 5000 }); } catch {}
    }
    return pids.size;
  } catch {
    return 0;
  }
}

// ── Launch ──────────────────────────────────────
function launchService(id) {
  const svc = SERVICES[id];
  if (!svc) return { ok: false, error: `Unknown service: ${id}` };
  if (!svc.cmd) return { ok: false, error: svc.note || 'No launcher configured' };

  const group = svc.group;

  // Kill existing process for this group
  if (processInfo[group] && processInfo[group].running && processInfo[group].child) {
    try {
      const oldPid = processInfo[group].child.pid;
      appendLog(group, `\n--- Stopping previous process (PID ${oldPid}) ---`);
      execSync(`taskkill /F /T /PID ${oldPid}`, { timeout: 5000 });
    } catch {}
  }

  // Kill anything on the target port
  if (svc.port) {
    const killed = killPort(svc.port);
    if (killed > 0) {
      appendLog(group, `Killed ${killed} process(es) on port ${svc.port}`);
    }
  }

  // Verify cwd exists
  if (!fs.existsSync(svc.cwd)) {
    return { ok: false, error: `Directory not found: ${svc.cwd}` };
  }

  try {
    const env = { ...process.env, ...(svc.env || {}) };
    const child = spawn(svc.cmd, svc.args, {
      cwd: svc.cwd,
      env,
      stdio: ['ignore', 'pipe', 'pipe'],
      shell: true,
    });

    // Clear old logs
    processLogs[group] = [];
    const ts = new Date().toLocaleTimeString('en-US', { hour12: false });
    appendLog(group, `[${ts}] ${svc.label} — ${svc.cmd} ${svc.args.join(' ')}`);
    appendLog(group, `[${ts}] cwd: ${svc.cwd}`);
    if (svc.port) appendLog(group, `[${ts}] port: ${svc.port}`);
    appendLog(group, `[${ts}] PID: ${child.pid}`);
    appendLog(group, '---');

    processInfo[group] = { pid: child.pid, running: true, startedAt: Date.now(), child };
    broadcastStatus(group, { running: true, pid: child.pid });

    child.stdout.on('data', (data) => {
      for (const line of data.toString().split(/\r?\n/)) {
        if (line.length > 0) appendLog(group, line);
      }
    });

    child.stderr.on('data', (data) => {
      for (const line of data.toString().split(/\r?\n/)) {
        if (line.length > 0) appendLog(group, `[ERR] ${line}`);
      }
    });

    child.on('close', (code) => {
      const ts2 = new Date().toLocaleTimeString('en-US', { hour12: false });
      appendLog(group, `\n[${ts2}] Process exited with code ${code}`);
      if (processInfo[group]) processInfo[group].running = false;
      broadcastStatus(group, { running: false, exitCode: code });
    });

    child.on('error', (err) => {
      appendLog(group, `[ERR] ${err.message}`);
      if (processInfo[group]) processInfo[group].running = false;
      broadcastStatus(group, { running: false, error: err.message });
    });

    return { ok: true, status: 'launched', service: svc.label, group, pid: child.pid };
  } catch (err) {
    return { ok: false, error: err.message };
  }
}

// ── HTTP Server ──────────────────────────────────
const server = http.createServer((req, res) => {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
  if (req.method === 'OPTIONS') { res.writeHead(204); res.end(); return; }

  const url = new URL(req.url, `http://localhost:${PORT}`);

  // POST /api/launch/:serviceId
  if (req.method === 'POST' && url.pathname.startsWith('/api/launch/')) {
    const serviceId = url.pathname.split('/').pop();
    const result = launchService(serviceId);
    res.writeHead(result.ok ? 200 : 400, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify(result));
    return;
  }

  // GET /api/launchers
  if (req.method === 'GET' && url.pathname === '/api/launchers') {
    const info = {};
    for (const [id, svc] of Object.entries(SERVICES)) {
      info[id] = { label: svc.label, group: svc.group, port: svc.port, hasLauncher: !!svc.cmd };
    }
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify(info));
    return;
  }

  // GET /api/logs/:group
  if (req.method === 'GET' && url.pathname.startsWith('/api/logs/')) {
    const group = url.pathname.split('/').pop();
    const lines = processLogs[group] || [];
    const info = processInfo[group] || { running: false };
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ group, lines, running: info.running, pid: info.pid }));
    return;
  }

  // GET /api/logs
  if (req.method === 'GET' && url.pathname === '/api/logs') {
    const summary = {};
    for (const [group, info] of Object.entries(processInfo)) {
      summary[group] = { running: info.running, pid: info.pid, lines: (processLogs[group] || []).length };
    }
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify(summary));
    return;
  }

  // GET /api/stream — SSE
  if (req.method === 'GET' && url.pathname === '/api/stream') {
    res.writeHead(200, {
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-cache',
      'Connection': 'keep-alive',
    });
    res.write(':ok\n\n');
    sseClients.push(res);
    req.on('close', () => {
      const idx = sseClients.indexOf(res);
      if (idx >= 0) sseClients.splice(idx, 1);
    });
    return;
  }

  // Serve the HTML
  if (req.method === 'GET' && (url.pathname === '/' || url.pathname === '/index.html')) {
    fs.readFile(HTML_FILE, (err, data) => {
      if (err) { res.writeHead(500); res.end('Error reading HTML'); return; }
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      res.end(data);
    });
    return;
  }

  res.writeHead(404);
  res.end('Not Found');
});

server.listen(PORT, () => {
  console.log(`\n  Mission Control running at http://localhost:${PORT}`);
  console.log(`  Profile: snahrup`);
  console.log(`  Services: ${Object.keys(SERVICES).join(', ')}`);
  console.log(`  SSE: /api/stream | Logs: /api/logs/:group\n`);
});
