/**
 * GraphRAG Knowledge Graph Tools
 *
 * 7 tools for querying and managing the GraphRAG Workbench knowledge graph.
 * All defined as stubs — wired to the real GraphRAGClient in bootstrap.ts.
 *
 * Permissions:
 *   graphrag:read  — query, entities, relationships, communities, state
 *   graphrag:write — ingest, reindex
 */
import type { Tool } from '../types';

const stub = async (): Promise<never> => {
  throw new Error('Not wired — GraphRAG Workbench not configured. Set graphragBaseUrl in settings.');
};

export const graphragTools: Tool[] = [
  {
    name: 'graphrag.query',
    description: 'Query the knowledge graph using natural language. Returns a synthesized answer from entities, relationships, and community reports. Method controls scope: "local" for entity neighborhoods, "global" for cross-community synthesis, "drift" for exploratory traversal, "basic" for direct retrieval.',
    category: 'graphrag',
    parameters: {
      message: { type: 'string', description: 'Natural language question to ask the knowledge graph', required: true },
      method: { type: 'string', description: 'Query method: drift | local | global | basic (default: local)' },
    },
    permissions: ['graphrag:read'],
    enabled: true,
    execute: stub,
  },
  {
    name: 'graphrag.entities',
    description: 'List entities in the knowledge graph. Returns names, types (PERSON, ORGANIZATION, GEO, EVENT), and descriptions. Use to discover what the knowledge graph contains.',
    category: 'graphrag',
    parameters: {
      limit: { type: 'number', description: 'Max entities to return (default: 100)' },
      type: { type: 'string', description: 'Filter by entity type (e.g. "person", "organization", "event")' },
    },
    permissions: ['graphrag:read'],
    enabled: true,
    execute: stub,
  },
  {
    name: 'graphrag.relationships',
    description: 'List relationships between entities in the knowledge graph. Shows how people, projects, and concepts are connected with weighted edges.',
    category: 'graphrag',
    parameters: {
      entity: { type: 'string', description: 'Filter relationships involving this entity name' },
      limit: { type: 'number', description: 'Max relationships to return (default: 100)' },
    },
    permissions: ['graphrag:read'],
    enabled: true,
    execute: stub,
  },
  {
    name: 'graphrag.communities',
    description: 'List community clusters detected in the knowledge graph. Communities are topical groupings of related entities identified by graph algorithms.',
    category: 'graphrag',
    parameters: {
      limit: { type: 'number', description: 'Max communities to return (default: 50)' },
    },
    permissions: ['graphrag:read'],
    enabled: true,
    execute: stub,
  },
  {
    name: 'graphrag.state',
    description: 'Get the current state of the GraphRAG corpus: document count, entity/relationship/community counts, knowledge graph name, and last index time.',
    category: 'graphrag',
    parameters: {},
    permissions: ['graphrag:read'],
    enabled: true,
    execute: stub,
  },
  {
    name: 'graphrag.ingest',
    description: 'Upload a text document to the GraphRAG corpus for entity extraction. The document will be processed into entities and relationships on the next re-index.',
    category: 'graphrag',
    parameters: {
      name: { type: 'string', description: 'Document filename (with .txt extension)', required: true },
      content: { type: 'string', description: 'Document text content to ingest', required: true },
    },
    permissions: ['graphrag:write'],
    enabled: true,
    execute: stub,
  },
  {
    name: 'graphrag.reindex',
    description: 'Trigger a full re-indexing of the GraphRAG corpus. Processes all documents into entities, relationships, and communities. Takes several minutes for large corpora.',
    category: 'graphrag',
    parameters: {},
    permissions: ['graphrag:write'],
    enabled: true,
    execute: stub,
  },
];
