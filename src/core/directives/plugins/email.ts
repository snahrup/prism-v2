import type { DirectivePlugin } from '../types';

/**
 * Email directives — draft, reply, send, and template-based email operations.
 *
 * Directive formats:
 *   EMAIL DRAFT: <subject> | TO: <recipients> | <body>
 *   EMAIL REPLY: <emailId> | <body>
 *   EMAIL SEND: <subject> | TO: <recipients> | <body>
 *   EMAIL TEMPLATE: <templateName> | TO: <recipients> | VARS: key=val, key=val
 */

const emailDraft: DirectivePlugin = {
  name: 'email-draft',
  pattern: /^EMAIL DRAFT:\s*(.+?)\s*\|\s*TO:\s*(.+?)\s*\|\s*(.+)$/ms,
  description: 'Create an email draft with subject, recipients, and body',
  riskLevel: 'low',
  async execute(match, context) {
    const subject = match[1].trim();
    const recipients = match[2].split(',').map((r) => r.trim()).filter(Boolean);
    const body = match[3].trim();

    context.observe(
      `Drafting email: "${subject}" to ${recipients.join(', ')}`,
      JSON.stringify({ subject, recipients, bodyLength: body.length }),
      'User requested email draft via directive',
    );

    const tool = context.tools.get('email.createDraft');
    if (!tool) return 'Error: email.createDraft tool not available';

    const result = await tool.execute({ subject, toRecipients: recipients, body, bodyType: 'html' });
    return `Email draft created: "${subject}" → ${recipients.join(', ')}. ${typeof result === 'object' && result !== null && 'id' in result ? `Draft ID: ${(result as { id: string }).id}` : ''}`;
  },
};

const emailReply: DirectivePlugin = {
  name: 'email-reply',
  pattern: /^EMAIL REPLY:\s*(.+?)\s*\|\s*(.+)$/ms,
  description: 'Reply to an existing email by ID with a response body',
  riskLevel: 'medium',
  async execute(match, context) {
    const emailId = match[1].trim();
    const body = match[2].trim();

    context.observe(
      `Replying to email ${emailId}`,
      JSON.stringify({ emailId, bodyLength: body.length }),
      'User requested email reply via directive',
    );

    const tool = context.tools.get('email.reply');
    if (!tool) return 'Error: email.reply tool not available';

    const result = await tool.execute({ emailId, body, bodyType: 'html' });
    return `Reply sent to email ${emailId}. ${typeof result === 'object' && result !== null && 'id' in result ? `Reply ID: ${(result as { id: string }).id}` : 'Done.'}`;
  },
};

const emailSend: DirectivePlugin = {
  name: 'email-send',
  pattern: /^EMAIL SEND:\s*(.+?)\s*\|\s*TO:\s*(.+?)\s*\|\s*(.+)$/ms,
  description: 'Send an email immediately (creates draft and sends)',
  riskLevel: 'high',
  async execute(match, context) {
    const subject = match[1].trim();
    const recipients = match[2].split(',').map((r) => r.trim()).filter(Boolean);
    const body = match[3].trim();

    context.observe(
      `Sending email: "${subject}" to ${recipients.join(', ')}`,
      JSON.stringify({ subject, recipients, bodyLength: body.length }),
      'User requested immediate email send via directive',
    );

    const tool = context.tools.get('email.send');
    if (!tool) return 'Error: email.send tool not available';

    const result = await tool.execute({ subject, toRecipients: recipients, body, bodyType: 'html' });
    return `Email sent: "${subject}" → ${recipients.join(', ')}. ${typeof result === 'object' && result !== null && 'success' in result ? (result as { success: boolean }).success ? 'Delivered.' : 'Send may have failed.' : 'Done.'}`;
  },
};

const emailTemplate: DirectivePlugin = {
  name: 'email-template',
  pattern: /^EMAIL TEMPLATE:\s*(.+?)\s*\|\s*TO:\s*(.+?)\s*\|\s*VARS:\s*(.+)$/ms,
  description: 'Send an email using a stored template with variable substitution',
  riskLevel: 'high',
  async execute(match, context) {
    const templateName = match[1].trim();
    const recipients = match[2].split(',').map((r) => r.trim()).filter(Boolean);
    const varsRaw = match[3].trim();

    // Parse VARS: key=val, key2=val2
    const variables: Record<string, string> = {};
    for (const pair of varsRaw.split(',')) {
      const eqIdx = pair.indexOf('=');
      if (eqIdx > 0) {
        const key = pair.substring(0, eqIdx).trim();
        const val = pair.substring(eqIdx + 1).trim();
        variables[key] = val;
      }
    }

    context.observe(
      `Sending template email "${templateName}" to ${recipients.join(', ')}`,
      JSON.stringify({ templateName, recipients, variables }),
      'User requested template-based email via directive',
    );

    const tool = context.tools.get('email.sendTemplate');
    if (!tool) return 'Error: email.sendTemplate tool not available';

    const result = await tool.execute({ templateName, toRecipients: recipients, variables });
    return `Template email "${templateName}" sent to ${recipients.join(', ')} with ${Object.keys(variables).length} variables. ${typeof result === 'object' && result !== null && 'success' in result ? (result as { success: boolean }).success ? 'Delivered.' : 'Send may have failed.' : 'Done.'}`;
  },
};

export const emailPlugins: DirectivePlugin[] = [emailDraft, emailReply, emailSend, emailTemplate];
