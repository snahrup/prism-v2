/**
 * EmailTemplateStore — CRUD for email templates with variable substitution.
 *
 * Templates use {{variable}} placeholders that get extracted automatically.
 * Persists to PersistentStore under category 'email-template'.
 * Emits events for IPC forwarding.
 */

import { EventEmitter } from 'events';
import type { PersistentStore } from './persistent-store';
import type { EmailTemplate } from '../../shared/types';

const CATEGORY = 'email-template';

export class EmailTemplateStore extends EventEmitter {
  private templates = new Map<string, EmailTemplate>();

  constructor(private persistentStore: PersistentStore) {
    super();
    this.setMaxListeners(20);
    this._loadFromPersistent();
  }

  // ── Queries ──────────────────────────────────────────────────

  getAll(): EmailTemplate[] {
    return Array.from(this.templates.values())
      .sort((a, b) => b.updated - a.updated);
  }

  get(id: string): EmailTemplate | undefined {
    return this.templates.get(id);
  }

  // ── Mutations ────────────────────────────────────────────────

  /** Create a new template. Returns the created template. */
  create(input: { name: string; subject: string; htmlBody: string }): EmailTemplate {
    const now = Date.now();
    const template: EmailTemplate = {
      id: `tmpl-${now}-${Math.random().toString(36).slice(2, 6)}`,
      name: input.name,
      subject: input.subject,
      htmlBody: input.htmlBody,
      variables: extractVariables(input.subject + ' ' + input.htmlBody),
      created: now,
      updated: now,
    };

    this.templates.set(template.id, template);
    this._persist(template);
    this.emit('created', template);
    return template;
  }

  /** Update an existing template. Returns updated template or null. */
  update(id: string, patch: Partial<Pick<EmailTemplate, 'name' | 'subject' | 'htmlBody'>>): EmailTemplate | null {
    const existing = this.templates.get(id);
    if (!existing) return null;

    // Clone before mutating so a failed _persist doesn't leave the Map dirty
    const template = { ...existing };

    if (patch.name !== undefined) template.name = patch.name;
    if (patch.subject !== undefined) template.subject = patch.subject;
    if (patch.htmlBody !== undefined) template.htmlBody = patch.htmlBody;

    template.variables = extractVariables(template.subject + ' ' + template.htmlBody);
    template.updated = Date.now();

    this._persist(template);
    this.templates.set(id, template);
    this.emit('updated', template);
    return template;
  }

  /** Delete a template. */
  delete(id: string): boolean {
    const existed = this.templates.delete(id);
    if (existed) {
      const dbRecord = this.persistentStore.get(CATEGORY, id);
      if (dbRecord) this.persistentStore.delete(dbRecord.id);
      this.emit('deleted', id);
    }
    return existed;
  }

  /** Render a template with variable substitution. */
  render(id: string, vars: Record<string, string>): { subject: string; htmlBody: string } | null {
    const template = this.templates.get(id);
    if (!template) return null;

    let subject = template.subject;
    let htmlBody = template.htmlBody;

    for (const [key, value] of Object.entries(vars)) {
      const pattern = new RegExp(`\\{\\{${key}\\}\\}`, 'g');
      subject = subject.replace(pattern, value);
      htmlBody = htmlBody.replace(pattern, value);
    }

    // Mark as recently used
    template.lastUsed = Date.now();
    this._persist(template);

    return { subject, htmlBody };
  }

  // ── Internal ─────────────────────────────────────────────────

  private _persist(template: EmailTemplate): void {
    try {
      this.persistentStore.save(CATEGORY, template.id, JSON.stringify(template), 'email-template-store');
    } catch (err) {
      console.error('[EmailTemplateStore] Persist failed:', err);
    }
  }

  private _loadFromPersistent(): void {
    try {
      const records = this.persistentStore.getByCategory(CATEGORY, 10000);
      for (const record of records) {
        try {
          const template = JSON.parse(record.value) as EmailTemplate;
          if (template.id && template.name) {
            this.templates.set(template.id, template);
          }
        } catch {
          // Skip malformed records
        }
      }
      console.log(`[EmailTemplateStore] Loaded ${this.templates.size} templates.`);
    } catch (err) {
      console.error('[EmailTemplateStore] Load failed:', err);
    }
  }
}

/** Extract {{variable}} placeholders from text. */
function extractVariables(text: string): string[] {
  const vars = new Set<string>();
  const regex = /\{\{(\w+)\}\}/g;
  let match: RegExpExecArray | null;
  while ((match = regex.exec(text)) !== null) {
    vars.add(match[1]);
  }
  return [...vars].sort();
}
