/**
 * GraphRAG Directive Plugins
 *
 * Chat commands for querying and managing the GraphRAG knowledge graph.
 *
 * Directives:
 *   GRAPHRAG QUERY: <question>
 *   GRAPHRAG QUERY LOCAL|GLOBAL|DRIFT|BASIC: <question>
 *   GRAPHRAG STATUS
 *   GRAPHRAG INGEST: <text content>
 */
import type { DirectivePlugin } from '../types';

const graphragQuery: DirectivePlugin = {
  name: 'graphrag-query',
  pattern: /^GRAPHRAG QUERY(?:\s+(LOCAL|GLOBAL|DRIFT|BASIC))?:\s*(.+)$/ims,
  description: 'Query the knowledge graph with natural language. Optionally specify method (LOCAL, GLOBAL, DRIFT, BASIC).',
  riskLevel: 'low',
  async execute(match, context) {
    const method = (match[1] || 'local').toLowerCase();
    const question = match[2].trim();

    context.observe(
      `GraphRAG query (${method}): ${question.slice(0, 80)}`,
      JSON.stringify({ method, questionLength: question.length }),
      'User requested knowledge graph query via directive',
    );

    const tool = context.tools.get('graphrag.query');
    if (!tool) return 'GraphRAG not configured. Set graphragBaseUrl in settings.';

    const result = await tool.execute({ message: question, method }) as {
      answer: string;
      highlights: unknown[];
    };

    // Cache result in graphrag_context block for other agents
    context.memory.writeBlock(
      'graphrag_context',
      `Query: "${question.slice(0, 60)}"\n\n${(result.answer || '').slice(0, 2500)}`,
      `Directive query: ${question.slice(0, 80)}`,
    );

    const highlightCount = result.highlights?.length ?? 0;
    return `**GraphRAG (${method})**: ${result.answer}\n\n_${highlightCount} entity highlights found._`;
  },
};

const graphragStatus: DirectivePlugin = {
  name: 'graphrag-status',
  pattern: /^GRAPHRAG STATUS$/i,
  description: 'Show the current state of the GraphRAG knowledge corpus.',
  riskLevel: 'low',
  async execute(_match, context) {
    context.observe(
      'GraphRAG status check',
      '{}',
      'User requested knowledge graph corpus status',
    );

    const tool = context.tools.get('graphrag.state');
    if (!tool) return 'GraphRAG not configured. Set graphragBaseUrl in settings.';

    const state = await tool.execute({}) as {
      uploads: unknown[];
      outputStats: { entities: number; relationships: number; communities: number };
      kgName: string;
    };

    return [
      `**Knowledge Graph: ${state.kgName || 'Unnamed'}**`,
      `- Documents: ${state.uploads?.length ?? 0}`,
      `- Entities: ${state.outputStats?.entities ?? 0}`,
      `- Relationships: ${state.outputStats?.relationships ?? 0}`,
      `- Communities: ${state.outputStats?.communities ?? 0}`,
    ].join('\n');
  },
};

const graphragIngest: DirectivePlugin = {
  name: 'graphrag-ingest',
  pattern: /^GRAPHRAG INGEST:\s*(.+)$/ims,
  description: 'Upload text content to the GraphRAG corpus for entity extraction.',
  riskLevel: 'medium',
  async execute(match, context) {
    const content = match[1].trim();
    const name = `prism-manual-${Date.now()}.txt`;

    context.observe(
      `GraphRAG ingest: ${content.length} chars as ${name}`,
      JSON.stringify({ name, contentLength: content.length }),
      'User manually ingesting document to knowledge graph',
    );

    const tool = context.tools.get('graphrag.ingest');
    if (!tool) return 'GraphRAG not configured. Set graphragBaseUrl in settings.';

    await tool.execute({ name, content });
    return `Uploaded "${name}" to GraphRAG corpus (${content.length} chars). Run GRAPHRAG STATUS to check.`;
  },
};

export const graphragPlugins: DirectivePlugin[] = [graphragQuery, graphragStatus, graphragIngest];
