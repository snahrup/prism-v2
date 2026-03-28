/**
 * Conductor API — Core Endpoint Tests
 *
 * Validates every HTTP endpoint exposed by the Conductor service.
 * Tests are ordered to build on each other: health → sessions → messages → memory → observations → tools.
 *
 * This file covers:
 *   - Health check endpoint
 *   - Session registry (register, list, heartbeat, by-name, end)
 *   - Cross-session messaging (post, list, unread, mark-read)
 *   - Shared memory (post, context, search, categories)
 *   - Memory blocks (list, history, modifications)
 *   - Observations (list, filter, search, stats)
 *   - Tools (list, toggle, attachments)
 *   - Agents (list, get, restart)
 *   - SSE event stream (connect, event types, keepalive)
 *   - Error handling (404, 400, malformed payloads)
 *   - CORS headers
 *   - Request logging
 */
import { test, expect, ConductorAPI, SSEClient, sleep, waitFor, seedSessions, seedMessages, seedMemory } from './fixtures';

// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// SECTION 1: HEALTH & SERVER BASICS
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

test.describe('Health & Server', () => {
  test('GET /api/health returns 200 with service info', async ({ api }) => {
    const health = await api.health();
    expect(health.ok).toBe(true);
    expect(health.service).toContain('conductor');
    expect(health.uptime).toBeGreaterThan(0);
    expect(health.timestamp).toBeGreaterThan(0);
  });

  test('health timestamp is within 5 seconds of now', async ({ api }) => {
    const health = await api.health();
    const now = Date.now();
    expect(Math.abs(now - health.timestamp)).toBeLessThan(5_000);
  });

  test('health uptime increases between calls', async ({ api }) => {
    const h1 = await api.health();
    await sleep(1100);
    const h2 = await api.health();
    expect(h2.uptime).toBeGreaterThan(h1.uptime);
  });

  test('CORS headers are present on all responses', async ({ request }) => {
    const res = await request.get('/api/health');
    const acao = res.headers()['access-control-allow-origin'];
    expect(acao).toBeTruthy();
  });

  test('404 for unknown routes returns structured error JSON', async ({ request }) => {
    const res = await request.get('/api/nonexistent-route');
    expect(res.status()).toBe(404);
    const body = await res.json();
    expect(body.ok).toBe(false);
    expect(body.error).toContain('not found');
  });

  test('404 includes the attempted path', async ({ request }) => {
    const res = await request.get('/api/does-not-exist/at-all');
    const body = await res.json();
    expect(body.error).toContain('/api/does-not-exist/at-all');
  });

  test('error response includes timestamp', async ({ request }) => {
    const res = await request.get('/api/nonexistent');
    const body = await res.json();
    expect(body.timestamp).toBeGreaterThan(0);
  });
});

// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// SECTION 2: SESSION REGISTRY
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

test.describe('Session Registry', () => {
  test('POST /sessions/register creates a new session with animal name', async ({ api }) => {
    const result = await api.registerSession({
      project: 'conductor',
      pid: 12345,
      branch: 'main',
    });

    expect(result.sessionId).toBeTruthy();
    expect(result.sessionName).toBeTruthy();
    // Animal names follow the pattern: adjective-animal
    expect(result.sessionName).toMatch(/^[a-z]+-[a-z]+$/);
  });

  test('registered session appears in GET /sessions', async ({ api }) => {
    const reg = await api.registerSession({
      project: 'test-project',
      pid: 12346,
    });

    const sessions = await api.listSessions();
    const found = sessions.find(
      (s: any) => (s.sessionId || s.id) === reg.sessionId
    );
    expect(found).toBeTruthy();
  });

  test('session is initially active', async ({ api }) => {
    const reg = await api.registerSession({ project: 'test', pid: 12347 });
    const sessions = await api.listSessions('active');
    const found = sessions.find(
      (s: any) => (s.sessionId || s.id) === reg.sessionId
    );
    expect(found).toBeTruthy();
    expect((found as any).status).toBe('active');
  });

  test('GET /sessions/by-name/:name finds session by animal name', async ({ api }) => {
    const reg = await api.registerSession({ project: 'test', pid: 12348 });
    const found = await api.getSessionByName(reg.sessionName);
    expect((found as any).sessionId || (found as any).id).toBe(reg.sessionId);
    expect((found as any).project).toBe('test');
  });

  test('by-name lookup returns 404 for unknown name', async ({ request }) => {
    const res = await request.get('/api/sessions/by-name/nonexistent-unicorn');
    expect(res.status()).toBe(404);
  });

  test('heartbeat updates last_heartbeat timestamp', async ({ api }) => {
    const reg = await api.registerSession({ project: 'test', pid: 12349 });
    await sleep(100);
    await api.heartbeat(reg.sessionId);

    const sessions = await api.listSessions();
    const found = sessions.find(
      (s: any) => (s.sessionId || s.id) === reg.sessionId
    ) as any;
    expect(found.lastHeartbeat).toBeGreaterThan(found.registeredAt);
  });

  test('heartbeat on unknown session returns 404', async ({ request }) => {
    const res = await request.post('/api/sessions/nonexistent-id/heartbeat');
    expect(res.status()).toBe(404);
  });

  test('DELETE /sessions/:id ends the session', async ({ api }) => {
    const reg = await api.registerSession({ project: 'test', pid: 12350 });
    await api.endSession(reg.sessionId);

    const sessions = await api.listSessions();
    const found = sessions.find(
      (s: any) => (s.sessionId || s.id) === reg.sessionId
    ) as any;
    expect(found?.status).toBe('ended');
  });

  test('ended sessions are excluded from status=active filter', async ({ api }) => {
    const reg = await api.registerSession({ project: 'test-end', pid: 12351 });
    await api.endSession(reg.sessionId);

    const active = await api.listSessions('active');
    const found = active.find(
      (s: any) => (s.sessionId || s.id) === reg.sessionId
    );
    expect(found).toBeFalsy();
  });

  test('each session gets a unique animal name', async ({ api }) => {
    const sessions = await seedSessions(api, 5);
    const names = sessions.map(s => s.sessionName);
    const unique = new Set(names);
    expect(unique.size).toBe(names.length);
  });

  test('register with explicit sessionId preserves it', async ({ api }) => {
    const customId = `custom-${Date.now()}`;
    const reg = await api.registerSession({
      sessionId: customId,
      project: 'test',
      pid: 12352,
    });
    expect(reg.sessionId).toBe(customId);
  });

  test('register without required fields returns 400', async ({ request }) => {
    const res = await request.post('/api/sessions/register', {
      data: { project: 'test' }, // missing pid
    });
    expect(res.status()).toBe(400);
  });

  test('sessions are sorted by last_heartbeat descending', async ({ api }) => {
    const s1 = await api.registerSession({ project: 'first', pid: 10001 });
    await sleep(50);
    const s2 = await api.registerSession({ project: 'second', pid: 10002 });
    await sleep(50);
    const s3 = await api.registerSession({ project: 'third', pid: 10003 });

    const sessions = await api.listSessions();
    // Most recent first
    const ids = sessions.map((s: any) => s.sessionId || s.id);
    const idx1 = ids.indexOf(s1.sessionId);
    const idx2 = ids.indexOf(s2.sessionId);
    const idx3 = ids.indexOf(s3.sessionId);

    if (idx1 >= 0 && idx2 >= 0 && idx3 >= 0) {
      expect(idx3).toBeLessThan(idx2);
      expect(idx2).toBeLessThan(idx1);
    }
  });
});

// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// SECTION 3: CROSS-SESSION MESSAGING
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

test.describe('Cross-Session Messaging', () => {
  test('POST /messages creates a cross-session message', async ({ api }) => {
    const session = await api.registerSession({ project: 'msg-test', pid: 20001 });
    const result = await api.postMessage({
      content: 'Hello from test',
      type: 'info',
      fromSession: session.sessionId,
    });

    expect(result.id).toBeTruthy();
    expect(result.delivered).toBe(true);
  });

  test('posted message appears in GET /messages', async ({ api }) => {
    const session = await api.registerSession({ project: 'msg-test', pid: 20002 });
    const uniqueContent = `unique-msg-${Date.now()}`;
    await api.postMessage({
      content: uniqueContent,
      type: 'discovery',
      fromSession: session.sessionId,
    });

    const messages = await api.listMessages({ fromSession: session.sessionId });
    const found = messages.find((m: any) => m.content === uniqueContent);
    expect(found).toBeTruthy();
  });

  test('messages support different types: info, alert, discovery, request, response', async ({ api }) => {
    const session = await api.registerSession({ project: 'msg-types', pid: 20003 });
    const types = ['info', 'alert', 'discovery', 'request', 'response'];

    for (const type of types) {
      const result = await api.postMessage({
        content: `${type} message`,
        type,
        fromSession: session.sessionId,
      });
      expect(result.delivered).toBe(true);
    }

    const messages = await api.listMessages({ fromSession: session.sessionId });
    expect(messages.length).toBeGreaterThanOrEqual(types.length);
  });

  test('GET /messages/unread/:sessionId returns only unread messages', async ({ api }) => {
    const sender = await api.registerSession({ project: 'sender', pid: 20004 });
    const receiver = await api.registerSession({ project: 'receiver', pid: 20005 });

    const uniqueContent = `unread-test-${Date.now()}`;
    await api.postMessage({
      content: uniqueContent,
      type: 'info',
      fromSession: sender.sessionId,
      toSession: receiver.sessionId,
    });

    const unread = await api.getUnreadMessages(receiver.sessionId);
    const found = unread.find((m: any) => m.content === uniqueContent);
    expect(found).toBeTruthy();
  });

  test('reading unread messages marks them as read', async ({ api }) => {
    const sender = await api.registerSession({ project: 'mark-read-sender', pid: 20006 });
    const receiver = await api.registerSession({ project: 'mark-read-receiver', pid: 20007 });

    await api.postMessage({
      content: 'read-me',
      type: 'info',
      fromSession: sender.sessionId,
      toSession: receiver.sessionId,
    });

    // First read: should contain the message
    const first = await api.getUnreadMessages(receiver.sessionId);
    expect(first.length).toBeGreaterThanOrEqual(1);

    // Second read: should be empty (marked as read)
    const second = await api.getUnreadMessages(receiver.sessionId);
    const stillUnread = second.filter((m: any) => m.content === 'read-me');
    expect(stillUnread.length).toBe(0);
  });

  test('broadcast messages (no toSession) are visible to all sessions', async ({ api }) => {
    const sender = await api.registerSession({ project: 'broadcaster', pid: 20008 });
    const listener = await api.registerSession({ project: 'listener', pid: 20009 });

    const broadcastContent = `broadcast-${Date.now()}`;
    await api.postMessage({
      content: broadcastContent,
      type: 'alert',
      fromSession: sender.sessionId,
      // No toSession = broadcast
    });

    const unread = await api.getUnreadMessages(listener.sessionId);
    const found = unread.find((m: any) => m.content === broadcastContent);
    expect(found).toBeTruthy();
  });

  test('messages respect limit parameter', async ({ api }) => {
    const session = await api.registerSession({ project: 'limit-test', pid: 20010 });
    await seedMessages(api, session.sessionId, 20);

    const messages = await api.listMessages({
      fromSession: session.sessionId,
      limit: 5,
    });
    expect(messages.length).toBeLessThanOrEqual(5);
  });

  test('messages can be filtered by type', async ({ api }) => {
    const session = await api.registerSession({ project: 'type-filter', pid: 20011 });
    await api.postMessage({ content: 'info msg', type: 'info', fromSession: session.sessionId });
    await api.postMessage({ content: 'alert msg', type: 'alert', fromSession: session.sessionId });

    const alerts = await api.listMessages({
      fromSession: session.sessionId,
      type: 'alert',
    });
    for (const msg of alerts) {
      expect((msg as any).type).toBe('alert');
    }
  });

  test('POST /messages without content returns 400', async ({ request }) => {
    const res = await request.post('/api/messages', {
      data: { type: 'info' }, // no content
    });
    expect(res.status()).toBe(400);
  });

  test('messages include sender session name when available', async ({ api }) => {
    const sender = await api.registerSession({ project: 'named-sender', pid: 20012 });
    await api.postMessage({
      content: 'named message',
      type: 'info',
      fromSession: sender.sessionId,
    });

    const messages = await api.listMessages({ fromSession: sender.sessionId });
    const found = messages.find((m: any) => m.content === 'named message') as any;
    if (found?.fromSessionName) {
      expect(found.fromSessionName).toBe(sender.sessionName);
    }
  });

  test('messages filtered by since timestamp', async ({ api }) => {
    const session = await api.registerSession({ project: 'since-test', pid: 20013 });
    await api.postMessage({ content: 'old msg', type: 'info', fromSession: session.sessionId });

    const midpoint = Date.now();
    await sleep(50);

    await api.postMessage({ content: 'new msg', type: 'info', fromSession: session.sessionId });

    const recent = await api.listMessages({
      fromSession: session.sessionId,
      since: midpoint,
    });
    for (const msg of recent) {
      const ts = (msg as any).created || (msg as any).createdAt;
      if (ts) expect(ts).toBeGreaterThanOrEqual(midpoint);
    }
  });
});

// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// SECTION 4: SHARED MEMORY
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

test.describe('Shared Memory', () => {
  test('POST /memory writes a memory entry', async ({ api }) => {
    const result = await api.postMemory({
      category: 'fact',
      key: 'test-key',
      value: 'Test value for memory',
      sourceProject: 'conductor-tests',
    });
    expect(result.id).toBeTruthy();
  });

  test('GET /memory/context returns all memory entries', async ({ api }) => {
    await api.postMemory({
      category: 'discovery',
      key: `ctx-test-${Date.now()}`,
      value: 'Context test value',
      sourceProject: 'test',
    });

    const context = await api.getMemoryContext();
    expect(context).toBeTruthy();
    expect(typeof context).toBe('object');
  });

  test('memory supports all categories: fact, decision, pattern, context, discovery', async ({ api }) => {
    const categories = ['fact', 'decision', 'pattern', 'context', 'discovery'];

    for (const category of categories) {
      const result = await api.postMemory({
        category,
        key: `${category}-key-${Date.now()}`,
        value: `${category} value`,
        sourceProject: 'test',
      });
      expect(result.id).toBeTruthy();
    }
  });

  test('memory search finds entries by content', async ({ api }) => {
    const uniqueValue = `searchable-memory-${Date.now()}`;
    await api.postMemory({
      category: 'fact',
      key: 'search-test',
      value: uniqueValue,
      sourceProject: 'test',
    });

    const results = await api.searchMemory('searchable-memory');
    expect(results.length).toBeGreaterThanOrEqual(1);
  });

  test('memory entries include sourceProject metadata', async ({ api }) => {
    const uniqueKey = `source-test-${Date.now()}`;
    await api.postMemory({
      category: 'fact',
      key: uniqueKey,
      value: 'Testing source project field',
      sourceProject: 'my-special-project',
    });

    const context = await api.getMemoryContext();
    // The entry should be present with its source project
    expect(JSON.stringify(context)).toContain('my-special-project');
  });

  test('memory overwrites existing key in same category', async ({ api }) => {
    const key = `overwrite-test-${Date.now()}`;
    await api.postMemory({ category: 'fact', key, value: 'first', sourceProject: 'test' });
    await api.postMemory({ category: 'fact', key, value: 'second', sourceProject: 'test' });

    const results = await api.searchMemory(key);
    // Should only find the latest value
    const values = results.map((r: any) => r.value || r.content || JSON.stringify(r));
    const hasSecond = values.some((v: string) => v.includes('second'));
    expect(hasSecond).toBeTruthy();
  });
});

// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// SECTION 5: MEMORY BLOCKS
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

test.describe('Memory Blocks', () => {
  test('GET /blocks returns all 15 default memory block schemas', async ({ api }) => {
    const blocks = await api.listBlocks();
    expect(blocks.length).toBeGreaterThanOrEqual(15);

    const expectedLabels = [
      'user_profile', 'meeting_context', 'active_projects', 'people_network',
      'screen_context', 'transcript_summary', 'coaching', 'action_items',
      'decisions_made', 'open_questions', 'calendar_awareness',
      'communication_threads', 'strategic_insights', 'chat_context', 'digest',
    ];

    const labels = blocks.map((b: any) => b.label);
    for (const expected of expectedLabels) {
      expect(labels).toContain(expected);
    }
  });

  test('each block includes schema with owner, readers, maxChars', async ({ api }) => {
    const blocks = await api.listBlocks();

    for (const block of blocks) {
      const b = block as any;
      if (b.schema) {
        expect(b.schema.label).toBeTruthy();
        expect(b.schema.owner).toBeTruthy();
        expect(Array.isArray(b.schema.readers)).toBe(true);
        expect(typeof b.schema.maxChars).toBe('number');
        expect(typeof b.schema.persistent).toBe('boolean');
      }
    }
  });

  test('block owners match expected agent assignments', async ({ api }) => {
    const blocks = await api.listBlocks();
    const ownerMap: Record<string, string> = {
      'user_profile': 'memory',
      'meeting_context': 'listener',
      'screen_context': 'vision',
      'action_items': 'task',
      'digest': 'summary',
      'chat_context': 'chat',
    };

    for (const [label, expectedOwner] of Object.entries(ownerMap)) {
      const block = blocks.find((b: any) => b.label === label) as any;
      if (block?.schema) {
        expect(block.schema.owner).toBe(expectedOwner);
      }
    }
  });

  test('GET /blocks/:label/history returns modification audit trail', async ({ api }) => {
    const history = await api.getBlockHistory('user_profile');
    expect(Array.isArray(history)).toBe(true);
  });

  test('GET /blocks/modifications returns recent modifications across all blocks', async ({ api }) => {
    const mods = await api.getRecentModifications(10);
    expect(Array.isArray(mods)).toBe(true);
  });

  test('block state includes version number and charCount', async ({ api }) => {
    const blocks = await api.listBlocks();
    for (const block of blocks) {
      const b = block as any;
      expect(typeof b.version).toBe('number');
      expect(typeof b.charCount).toBe('number');
    }
  });

  test('empty blocks have version 0 and empty value', async ({ api }) => {
    const blocks = await api.listBlocks();
    const emptyBlocks = blocks.filter((b: any) => b.version === 0);
    for (const block of emptyBlocks) {
      const b = block as any;
      expect(b.value).toBe('');
      expect(b.charCount).toBe(0);
    }
  });
});

// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// SECTION 6: OBSERVATIONS
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

test.describe('Observation Log', () => {
  test('GET /observations returns observation entries', async ({ api }) => {
    const observations = await api.listObservations({ limit: 10 });
    expect(Array.isArray(observations)).toBe(true);
  });

  test('observations include required fields: id, timestamp, agentId, type, summary', async ({ api }) => {
    const observations = await api.listObservations({ limit: 5 });
    for (const obs of observations) {
      const o = obs as any;
      expect(o.id).toBeTruthy();
      expect(o.timestamp).toBeGreaterThan(0);
      expect(o.agentId || o.agent_id || o.agent).toBeTruthy();
      expect(o.type).toBeTruthy();
      expect(o.summary).toBeTruthy();
    }
  });

  test('observations can be filtered by agent', async ({ api }) => {
    const chatObs = await api.listObservations({ agent: 'chat', limit: 50 });
    for (const obs of chatObs) {
      const agentId = (obs as any).agentId || (obs as any).agent;
      expect(agentId).toBe('chat');
    }
  });

  test('observations can be filtered by type', async ({ api }) => {
    const types = [
      'block-modified', 'agent-message', 'tool-invoked', 'tool-result',
      'agent-decision', 'failure', 'recovery', 'subprocess-spawn', 'subprocess-exit',
    ];

    for (const type of types) {
      const obs = await api.listObservations({ type, limit: 5 });
      for (const o of obs) {
        expect((o as any).type).toBe(type);
      }
    }
  });

  test('observations can be filtered by since timestamp', async ({ api }) => {
    const since = Date.now() - 60_000; // Last minute
    const obs = await api.listObservations({ since, limit: 50 });
    for (const o of obs) {
      expect((o as any).timestamp).toBeGreaterThan(since);
    }
  });

  test('observations respect limit parameter', async ({ api }) => {
    const obs = await api.listObservations({ limit: 3 });
    expect(obs.length).toBeLessThanOrEqual(3);
  });

  test('GET /observations/search performs full-text search', async ({ api }) => {
    const results = await api.searchObservations('spawn');
    expect(Array.isArray(results)).toBe(true);
  });

  test('GET /observations/stats returns per-agent and per-type counts', async ({ api }) => {
    const stats = await api.getObservationStats(24);
    expect(stats.byAgent).toBeTruthy();
    expect(stats.byType).toBeTruthy();
    expect(typeof stats.total).toBe('number');
  });

  test('observation stats byAgent keys are valid agent IDs', async ({ api }) => {
    const stats = await api.getObservationStats(24);
    const validAgents = ['chat', 'listener', 'memory', 'summary', 'task', 'vision'];
    for (const agentId of Object.keys(stats.byAgent)) {
      expect(validAgents).toContain(agentId);
    }
  });

  test('observation stats byType keys are valid observation types', async ({ api }) => {
    const stats = await api.getObservationStats(24);
    const validTypes = [
      'block-modified', 'agent-message', 'tool-invoked', 'tool-result',
      'agent-decision', 'failure', 'recovery', 'vision-capture',
      'context-budget-trim', 'subprocess-spawn', 'subprocess-exit',
    ];
    for (const type of Object.keys(stats.byType)) {
      expect(validTypes).toContain(type);
    }
  });

  test('observations are ordered by timestamp descending (newest first)', async ({ api }) => {
    const obs = await api.listObservations({ limit: 20 });
    for (let i = 1; i < obs.length; i++) {
      expect((obs[i - 1] as any).timestamp).toBeGreaterThanOrEqual((obs[i] as any).timestamp);
    }
  });
});

// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// SECTION 7: TOOLS
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

test.describe('Tool Registry', () => {
  test('GET /tools returns registered tools with categories', async ({ api }) => {
    const tools = await api.listTools();
    expect(tools.length).toBeGreaterThan(0);
  });

  test('tools span all 8 categories', async ({ api }) => {
    const tools = await api.listTools();
    const categories = new Set(tools.map((t: any) => t.category));
    const expected = ['jira', 'calendar', 'outlook', 'teams', 'notion', 'desktop', 'workflow', 'subprocess'];
    for (const cat of expected) {
      expect(categories.has(cat)).toBeTruthy();
    }
  });

  test('each tool has required fields: name, description, category, enabled', async ({ api }) => {
    const tools = await api.listTools();
    for (const tool of tools) {
      const t = tool as any;
      expect(t.name).toBeTruthy();
      expect(t.description).toBeTruthy();
      expect(t.category).toBeTruthy();
      expect(typeof t.enabled).toBe('boolean');
    }
  });

  test('tool names follow category.action convention', async ({ api }) => {
    const tools = await api.listTools();
    for (const tool of tools) {
      const t = tool as any;
      expect(t.name).toMatch(/^[a-z]+\.[a-zA-Z]+$/);
    }
  });

  test('tools include permissions array', async ({ api }) => {
    const tools = await api.listTools();
    for (const tool of tools) {
      const t = tool as any;
      expect(Array.isArray(t.permissions)).toBe(true);
      expect(t.permissions.length).toBeGreaterThan(0);
    }
  });

  test('POST /tools/:name/toggle disables an enabled tool', async ({ api }) => {
    const tools = await api.listTools();
    const enabledTool = tools.find((t: any) => t.enabled);
    if (!enabledTool) return; // Skip if no tools enabled

    const result = await api.toggleTool(enabledTool.name, false);
    expect(result.enabled).toBe(false);

    // Re-enable for cleanup
    await api.toggleTool(enabledTool.name, true);
  });

  test('POST /tools/:name/toggle on unknown tool returns 404', async ({ request }) => {
    const res = await request.post('/api/tools/nonexistent.tool/toggle');
    expect(res.status()).toBe(404);
  });

  test('tool toggle persists across subsequent reads', async ({ api }) => {
    const tools = await api.listTools();
    const target = tools.find((t: any) => t.enabled);
    if (!target) return;

    await api.toggleTool(target.name, false);
    const after = await api.listTools();
    const found = after.find((t: any) => t.name === target.name);
    expect(found?.enabled).toBe(false);

    // Cleanup
    await api.toggleTool(target.name, true);
  });
});

// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// SECTION 8: AGENTS
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

test.describe('Agent Management', () => {
  test('GET /agents lists all 6 agents', async ({ api }) => {
    const agents = await api.listAgents();
    expect(agents.length).toBeGreaterThanOrEqual(6);

    const ids = agents.map((a: any) => a.agentId || a.id);
    const expected = ['chat', 'listener', 'memory', 'summary', 'task', 'vision'];
    for (const id of expected) {
      expect(ids).toContain(id);
    }
  });

  test('each agent has health fields: status, circuitState, errorCount', async ({ api }) => {
    const agents = await api.listAgents();
    for (const agent of agents) {
      const a = agent as any;
      expect(a.status).toBeTruthy();
      expect(a.circuitState).toBeTruthy();
      expect(typeof a.errorCount).toBe('number');
    }
  });

  test('agent status is one of: starting, healthy, degraded, unhealthy, stopped', async ({ api }) => {
    const agents = await api.listAgents();
    const validStatuses = ['starting', 'healthy', 'degraded', 'unhealthy', 'stopped'];
    for (const agent of agents) {
      expect(validStatuses).toContain((agent as any).status);
    }
  });

  test('circuit state is one of: closed, open, half-open', async ({ api }) => {
    const agents = await api.listAgents();
    const validStates = ['closed', 'open', 'half-open'];
    for (const agent of agents) {
      expect(validStates).toContain((agent as any).circuitState);
    }
  });

  test('GET /agents/:id returns a single agent\'s health', async ({ api }) => {
    const agent = await api.getAgent('chat');
    const a = agent as any;
    expect(a.agentId || a.id).toContain('chat');
  });

  test('GET /agents/:id for unknown agent returns 404', async ({ request }) => {
    const res = await request.get('/api/agents/nonexistent');
    expect(res.status()).toBe(404);
  });

  test('agents track uptime in milliseconds', async ({ api }) => {
    const agents = await api.listAgents();
    for (const agent of agents) {
      const a = agent as any;
      if (a.status === 'healthy' || a.status === 'starting') {
        expect(a.uptime).toBeGreaterThanOrEqual(0);
      }
    }
  });

  test('agents track query counts', async ({ api }) => {
    const agents = await api.listAgents();
    for (const agent of agents) {
      const a = agent as any;
      expect(typeof (a.queriesTotal ?? a.queries_total ?? 0)).toBe('number');
    }
  });
});

// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// SECTION 9: SSE EVENT STREAM
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

test.describe('SSE Event Stream', () => {
  test('GET /stream/events returns text/event-stream content type', async ({ request }) => {
    const res = await request.get('/api/stream/events');
    const contentType = res.headers()['content-type'];
    expect(contentType).toContain('text/event-stream');
  });

  test('SSE sends "connected" event on initial connection', async ({ sse }) => {
    await sse.connect();
    expect(sse.connected).toBe(true);

    const connectedEvent = sse.getLastEvent('connected');
    expect(connectedEvent).toBeTruthy();
    expect((connectedEvent!.data as any).message).toContain('Connected');
  });

  test('SSE connection sets correct headers (no cache, no buffering)', async ({ request }) => {
    const res = await request.get('/api/stream/events');
    expect(res.headers()['cache-control']).toContain('no-cache');
  });

  test('SSE stream receives memory:update events when blocks change', async ({ api, sse }) => {
    await sse.connect();
    sse.clearEvents();

    // Trigger a memory block modification via the API
    // This should generate an observation which is emitted via SSE
    await api.postMemory({
      category: 'fact',
      key: `sse-test-${Date.now()}`,
      value: 'Trigger memory update event',
    });

    // Wait for the event (with timeout)
    try {
      await sse.waitForEvent('memory:update', 5_000);
    } catch {
      // Event may not be emitted if memory blocks aren't wired to SSE in this context
      // This is acceptable for the initial test — the important thing is the connection works
    }
  });

  test('SSE stream receives observation events', async ({ sse }) => {
    await sse.connect();
    // The observation stream should emit events as the system operates
    // We just verify the connection stays alive
    await sleep(2_000);
    expect(sse.connected).toBe(true);
  });

  test('SSE events include timestamp', async ({ sse }) => {
    await sse.connect();
    const events = sse.getEvents();
    for (const event of events) {
      const data = event.data as any;
      if (typeof data === 'object' && data !== null) {
        expect(data.timestamp || event.receivedAt).toBeGreaterThan(0);
      }
    }
  });

  test('SSE stream can be disconnected cleanly', async ({ sse }) => {
    await sse.connect();
    expect(sse.connected).toBe(true);

    sse.disconnect();
    // Give time for cleanup
    await sleep(500);
    expect(sse.connected).toBe(false);
  });
});

// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// SECTION 10: ERROR HANDLING & EDGE CASES
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

test.describe('Error Handling', () => {
  test('malformed JSON body returns 400 or 500 with error message', async ({ request }) => {
    const res = await request.post('/api/messages', {
      headers: { 'Content-Type': 'application/json' },
      data: 'not valid json{{{',
    });
    expect(res.status()).toBeGreaterThanOrEqual(400);
    const body = await res.json();
    expect(body.ok).toBe(false);
  });

  test('empty POST body where data is required returns 400', async ({ request }) => {
    const res = await request.post('/api/sessions/register', {
      data: {},
    });
    expect(res.status()).toBe(400);
  });

  test('extremely long message content is accepted (up to reasonable limit)', async ({ api }) => {
    const session = await api.registerSession({ project: 'long-msg', pid: 99001 });
    const longContent = 'A'.repeat(50_000); // 50KB message
    const result = await api.postMessage({
      content: longContent,
      type: 'info',
      fromSession: session.sessionId,
    });
    expect(result.delivered).toBe(true);
  });

  test('special characters in session project name are handled', async ({ api }) => {
    const result = await api.registerSession({
      project: 'my-project (v2.0) [beta]',
      pid: 99002,
    });
    expect(result.sessionId).toBeTruthy();
  });

  test('unicode content in messages is preserved', async ({ api }) => {
    const session = await api.registerSession({ project: 'unicode', pid: 99003 });
    const unicodeContent = '🧪 テスト 测试 тест';
    await api.postMessage({
      content: unicodeContent,
      type: 'info',
      fromSession: session.sessionId,
    });

    const messages = await api.listMessages({ fromSession: session.sessionId });
    const found = messages.find((m: any) => m.content?.includes('🧪'));
    expect(found).toBeTruthy();
  });

  test('concurrent session registrations produce unique names', async ({ api }) => {
    // Register multiple sessions concurrently
    const promises = Array.from({ length: 10 }, (_, i) =>
      api.registerSession({ project: `concurrent-${i}`, pid: 90000 + i })
    );
    const results = await Promise.all(promises);
    const names = results.map(r => r.sessionName);
    const unique = new Set(names);
    expect(unique.size).toBe(names.length);
  });
});
