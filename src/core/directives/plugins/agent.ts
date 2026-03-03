import type { DirectivePlugin } from '../types';

/**
 * Agent directives — inter-agent communication, spawning, and messaging.
 *
 * Directive formats:
 *   SEND @<agentId>: <message>
 *   AGENT SPAWN: <agentId> | <task description>
 *   AGENT MESSAGE: <agentId> | <message type> | <message body>
 */

const sendToAgent: DirectivePlugin = {
  name: 'send-to-agent',
  pattern: /^SEND @(\w+):\s*(.+)$/ms,
  description: 'Send a direct message to another agent by ID',
  riskLevel: 'low',
  async execute(match, context) {
    const targetAgent = match[1].trim();
    const message = match[2].trim();

    context.observe(
      `Sending message to @${targetAgent}`,
      JSON.stringify({ targetAgent, messageLength: message.length }),
      `Inter-agent communication: ${context.agentId} → ${targetAgent}`,
    );

    context.bus.postReport(context.agentId, {
      type: 'agent-message',
      from: context.agentId,
      to: targetAgent,
      content: message,
      timestamp: Date.now(),
    });

    return `Message sent to @${targetAgent} (${message.length} chars)`;
  },
};

const agentSpawn: DirectivePlugin = {
  name: 'agent-spawn',
  pattern: /^AGENT SPAWN:\s*(\w+)\s*\|\s*(.+)$/ms,
  description: 'Spawn a new agent instance with a specific task',
  riskLevel: 'medium',
  async execute(match, context) {
    const agentId = match[1].trim();
    const taskDescription = match[2].trim();

    context.observe(
      `Spawning agent: ${agentId}`,
      JSON.stringify({ agentId, taskDescription }),
      'User requested agent spawn via directive',
    );

    const tool = context.tools.get('agent.spawn');
    if (!tool) {
      // Fallback: post a spawn request through the bus
      context.bus.postReport(context.agentId, {
        type: 'spawn-request',
        targetAgent: agentId,
        task: taskDescription,
        requestedBy: context.agentId,
        timestamp: Date.now(),
      });
      return `Spawn request for agent "${agentId}" posted to bus. Task: "${taskDescription}"`;
    }

    const result = await tool.execute({ agentId, task: taskDescription });
    return `Agent "${agentId}" spawned with task: "${taskDescription}". ${typeof result === 'object' && result !== null && 'status' in result ? `Status: ${(result as { status: string }).status}` : ''}`;
  },
};

const agentMessage: DirectivePlugin = {
  name: 'agent-message',
  pattern: /^AGENT MESSAGE:\s*(\w+)\s*\|\s*(\w+)\s*\|\s*(.+)$/ms,
  description: 'Send a typed message to another agent (info, alert, request, report)',
  riskLevel: 'low',
  async execute(match, context) {
    const targetAgent = match[1].trim();
    const messageType = match[2].trim();
    const body = match[3].trim();

    context.observe(
      `Agent message [${messageType}] to ${targetAgent}`,
      JSON.stringify({ targetAgent, messageType, bodyLength: body.length }),
      `Structured inter-agent message: ${context.agentId} → ${targetAgent} [${messageType}]`,
    );

    context.bus.postReport(context.agentId, {
      type: 'agent-message',
      messageType,
      from: context.agentId,
      to: targetAgent,
      content: body,
      timestamp: Date.now(),
    });

    return `[${messageType}] message sent to ${targetAgent} (${body.length} chars)`;
  },
};

export const agentPlugins: DirectivePlugin[] = [sendToAgent, agentSpawn, agentMessage];
