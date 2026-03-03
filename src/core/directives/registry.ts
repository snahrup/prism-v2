import type { DirectivePlugin } from './types';

export class DirectiveRegistry {
  private plugins: DirectivePlugin[] = [];

  register(plugin: DirectivePlugin): void {
    this.plugins.push(plugin);
  }

  registerAll(plugins: DirectivePlugin[]): void {
    plugins.forEach((p) => this.register(p));
  }

  /** Try to match input against all registered patterns. Returns first match or null. */
  match(input: string): { plugin: DirectivePlugin; match: RegExpMatchArray } | null {
    for (const plugin of this.plugins) {
      const m = input.match(plugin.pattern);
      if (m) return { plugin, match: m };
    }
    return null;
  }

  getAll(): DirectivePlugin[] {
    return [...this.plugins];
  }

  get(name: string): DirectivePlugin | undefined {
    return this.plugins.find((p) => p.name === name);
  }
}
