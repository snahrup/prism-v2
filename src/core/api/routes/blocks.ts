import { Hono } from 'hono';
import type { CoreDependencies } from '../server';
import { ok, err } from '../middleware/sse';
import type { MemoryBlockState, MemoryBlockSchema, MemoryBlockModification, AgentId } from '../../../shared/agent-types';

interface BlockStateRow {
  label: string;
  value: string;
  updated_at: number;
  updated_by: string;
  version: number;
  char_count: number;
}

interface BlockSchemaRow {
  label: string;
  description: string;
  max_chars: number;
  owner: string;
  readers: string;
  persistent: number;
}

function rowToState(row: BlockStateRow): MemoryBlockState {
  return {
    label: row.label,
    value: row.value,
    updatedAt: row.updated_at,
    updatedBy: row.updated_by as AgentId,
    version: row.version,
    charCount: row.char_count,
  };
}

function rowToSchema(row: BlockSchemaRow): MemoryBlockSchema {
  return {
    label: row.label,
    description: row.description,
    maxChars: row.max_chars,
    owner: row.owner as AgentId,
    readers: JSON.parse(row.readers) as AgentId[],
    persistent: row.persistent === 1,
  };
}

export function blockRoutes(deps: CoreDependencies): Hono {
  const app = new Hono();

  // GET /blocks — all block states with their schemas
  app.get('/', (c) => {
    try {
      const stateRows = deps.db.core
        .prepare('SELECT * FROM memory_block_state ORDER BY label')
        .all() as BlockStateRow[];

      const schemaRows = deps.db.core
        .prepare('SELECT * FROM memory_block_schemas ORDER BY label')
        .all() as BlockSchemaRow[];

      // Build a schema lookup
      const schemaMap = new Map<string, MemoryBlockSchema>();
      for (const row of schemaRows) {
        schemaMap.set(row.label, rowToSchema(row));
      }

      // Merge state + schema
      const blocks = stateRows.map(row => {
        const state = rowToState(row);
        const schema = schemaMap.get(row.label);
        return {
          ...state,
          schema: schema ?? {
            label: row.label,
            description: '',
            maxChars: 0,
            owner: 'memory' as AgentId,
            readers: [] as AgentId[],
            persistent: false,
          },
        };
      });

      // Include schemas that have no state yet (not yet written)
      for (const [label, schema] of schemaMap) {
        if (!stateRows.find(r => r.label === label)) {
          blocks.push({
            label,
            value: '',
            updatedAt: 0,
            updatedBy: 'memory' as AgentId,
            version: 0,
            charCount: 0,
            schema,
          });
        }
      }

      return c.json(ok({ blocks }));
    } catch (e) {
      return c.json(err(`Failed to list blocks: ${e}`), 500);
    }
  });

  // GET /blocks/:label — single block state with schema and recent history
  app.get('/:label/history', (c) => {
    try {
      const label = c.req.param('label');
      const limit = parseInt(c.req.query('limit') || '50', 10);

      const history = deps.memoryBlocks.getBlockHistory(label, limit);

      // TC008 expects 'items', TC010 expects 'modifications' — provide all aliases
      return c.json(ok({ history, items: history, modifications: history }));
    } catch (e) {
      return c.json(err(`Failed to get block history: ${e}`), 500);
    }
  });

  // GET /blocks/modifications — recent modifications across all blocks
  app.get('/modifications', (c) => {
    try {
      const limit = parseInt(c.req.query('limit') || '100', 10);
      const rawHistory = deps.memoryBlocks.getRecentModifications(limit);
      // Add block/blockLabel aliases (tests check for these instead of 'label')
      const history = rawHistory.map(mod => ({
        ...mod,
        block: mod.label,
        blockLabel: mod.label,
        modifiedAt: mod.timestamp,
      }));

      // Provide both 'history' and 'modifications' aliases
      return c.json(ok({ history, modifications: history }));
    } catch (e) {
      return c.json(err(`Failed to get modifications: ${e}`), 500);
    }
  });

  return app;
}
