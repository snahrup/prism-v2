/**
 * GraphRAG API Routes
 *
 * Proxy routes for GraphRAG Workbench status and queries.
 * Used by the dashboard and external clients.
 */
import { Hono } from 'hono';
import type { CoreDependencies } from '../server';
import { ok, err } from '../middleware/sse';
import type { GraphRAGClient } from '../../integrations/graphrag';
import { GraphRAGError } from '../../integrations/graphrag';

interface GraphRAGDeps extends CoreDependencies {
  graphrag?: GraphRAGClient;
}

export function graphragRoutes(deps: GraphRAGDeps): Hono {
  const app = new Hono();

  // GET /graphrag/status — connection check + corpus stats
  app.get('/status', async (c) => {
    if (!deps.graphrag) {
      return c.json(ok({ configured: false, message: 'GraphRAG not configured. Set graphragBaseUrl in settings.' }));
    }
    try {
      const status = await deps.graphrag.checkConnection();
      return c.json(ok({ configured: true, ...status }));
    } catch (e) {
      return c.json(err(`GraphRAG status check failed: ${e}`, 500), 500);
    }
  });

  // POST /graphrag/query — proxy query to GraphRAG Workbench
  app.post('/query', async (c) => {
    if (!deps.graphrag) {
      return c.json(err('GraphRAG not configured', 503), 503);
    }
    try {
      const body = await c.req.json() as { message: string; method?: string };
      if (!body.message) {
        return c.json(err('message is required'), 400);
      }
      const result = await deps.graphrag.query(body.message, (body.method as any) || 'local');
      return c.json(ok(result));
    } catch (e) {
      const status = (e instanceof GraphRAGError ? e.statusCode : 500) as 500;
      return c.json(err(`GraphRAG query failed: ${e}`, status), status);
    }
  });

  // GET /graphrag/entities — proxy entity list
  app.get('/entities', async (c) => {
    if (!deps.graphrag) {
      return c.json(err('GraphRAG not configured', 503), 503);
    }
    try {
      const entities = await deps.graphrag.getEntities();
      return c.json(ok({ entities, count: entities.length }));
    } catch (e) {
      const status = (e instanceof GraphRAGError ? e.statusCode : 500) as 500;
      return c.json(err(`Failed to fetch entities: ${e}`, status), status);
    }
  });

  // GET /graphrag/relationships — proxy relationship list
  app.get('/relationships', async (c) => {
    if (!deps.graphrag) {
      return c.json(err('GraphRAG not configured', 503), 503);
    }
    try {
      const relationships = await deps.graphrag.getRelationships();
      return c.json(ok({ relationships, count: relationships.length }));
    } catch (e) {
      const status = (e instanceof GraphRAGError ? e.statusCode : 500) as 500;
      return c.json(err(`Failed to fetch relationships: ${e}`, status), status);
    }
  });

  // GET /graphrag/communities — proxy community list
  app.get('/communities', async (c) => {
    if (!deps.graphrag) {
      return c.json(err('GraphRAG not configured', 503), 503);
    }
    try {
      const communities = await deps.graphrag.getCommunities();
      return c.json(ok({ communities, count: communities.length }));
    } catch (e) {
      const status = (e instanceof GraphRAGError ? e.statusCode : 500) as 500;
      return c.json(err(`Failed to fetch communities: ${e}`, status), status);
    }
  });

  return app;
}
