import { useState } from 'react';
import AppLayout from '@/components/AppLayout';
import { useWorkspace } from '@/contexts/WorkspaceContext';
import { memoryItems, relativeTime, type MemoryItem } from '@/lib/mock-data';
import { Card, CardContent } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import {
  PageTransition, StaggerList, StaggerItem, FadeIn, ConfidenceBar,
  HoverCard, motion, AnimatePresence,
} from '@/components/motion';
import { Brain, FileText, CheckCircle2, Heart, Layout, Trash2, RefreshCw, Plus, Search, Repeat, Activity, TrendingUp } from 'lucide-react';
import { toast } from 'sonner';

const typeIcons: Record<string, typeof Brain> = { fact: FileText, decision: CheckCircle2, preference: Heart, template: Layout, pattern: Repeat, behavioral: Activity };
const typeColors: Record<string, string> = { fact: 'bg-claude-blue/10 text-claude-blue', decision: 'bg-claude-green/10 text-claude-green', preference: 'bg-primary/10 text-primary', template: 'bg-muted text-muted-foreground', pattern: 'bg-amber-100/80 text-amber-700 dark:bg-amber-900/20 dark:text-amber-400', behavioral: 'bg-purple-100/80 text-purple-700 dark:bg-purple-900/20 dark:text-purple-400' };

export default function Memory() {
  const { current } = useWorkspace();
  const [items, setItems] = useState(memoryItems);
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState<string>('all');
  const [deletedIds, setDeletedIds] = useState<Set<string>>(new Set());

  const all = items
    .filter(m => current.id === 'personal' || m.workspace === current.id)
    .filter(m => !deletedIds.has(m.id));
  const filtered = all
    .filter(m => filter === 'all' || m.type === filter)
    .filter(m => !search || m.content.toLowerCase().includes(search.toLowerCase()));

  const types = ['all', ...Array.from(new Set(items.map(m => m.type)))];
  const counts: Record<string, number> = { all: all.length };
  all.forEach(m => { counts[m.type] = (counts[m.type] || 0) + 1; });

  const handleDelete = (id: string) => {
    setDeletedIds(prev => new Set(prev).add(id));
    toast.success('Memory item deleted', { description: 'This can be undone within 10 seconds', action: { label: 'Undo', onClick: () => setDeletedIds(prev => { const next = new Set(prev); next.delete(id); return next; }) } });
  };

  const handleReverify = (id: string) => {
    toast.success('Reverifying memory...', { description: 'Cross-checking against current data sources' });
  };

  return (
    <AppLayout
      title="Memory"
      subtitle={`${all.length} items \u2014 facts, decisions, preferences, patterns, and behavioral insights`}
      actions={
        <Button size="sm" className="h-7 text-xs gap-1.5" onClick={() => toast.info('Opening memory editor...', { description: 'Add a new fact, preference, or behavioral note' })}>
          <Plus className="w-3 h-3" />Add Memory
        </Button>
      }
    >
      <PageTransition>
        {/* Summary */}
        <FadeIn delay={0.05}>
          <div className="flex items-center gap-4 mb-4 p-3 rounded-lg bg-card border border-border">
            <div className="flex items-center gap-2">
              <Brain className="w-4 h-4 text-primary" />
              <span className="text-xs font-medium">Memory Bank</span>
            </div>
            <div className="flex items-center gap-3 text-[10px] text-muted-foreground">
              {types.filter(t => t !== 'all' && counts[t]).map(t => (
                <span key={t} className="capitalize">{t}: {counts[t]}</span>
              ))}
            </div>
          </div>
        </FadeIn>

        {/* Search and filters */}
        <FadeIn delay={0.1}>
          <div className="flex gap-2 items-center mb-4 flex-wrap">
            <div className="relative flex-1 max-w-sm">
              <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-muted-foreground" />
              <Input placeholder="Search memories..." value={search} onChange={e => setSearch(e.target.value)} className="h-8 text-xs pl-8" />
            </div>
            {types.filter(t => t === 'all' || counts[t]).map(f => (
              <Button key={f} variant={filter === f ? 'default' : 'outline'} size="sm" className="h-7 text-xs capitalize bg-transparent data-[active=true]:bg-primary data-[active=true]:text-primary-foreground" data-active={filter === f} onClick={() => setFilter(f)}>
                {f === 'all' ? 'All' : f}
                <span className="ml-1 text-[10px] opacity-60">{counts[f] || 0}</span>
              </Button>
            ))}
          </div>
        </FadeIn>

        {/* Memory items */}
        <AnimatePresence mode="popLayout">
          {filtered.map((item, idx) => {
            const Icon = typeIcons[item.type] || Brain;
            return (
              <motion.div
                key={item.id}
                layout
                initial={{ opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, x: -80, height: 0, marginBottom: 0, transition: { duration: 0.25 } }}
                transition={{ delay: idx * 0.03 }}
                className="mb-2"
              >
                <Card className="bg-card border-border">
                  <CardContent className="p-4 flex items-start gap-3">
                    <div className={`w-7 h-7 rounded-md flex items-center justify-center shrink-0 ${typeColors[item.type]}`}>
                      <Icon className="w-3.5 h-3.5" />
                    </div>
                    <div className="flex-1 min-w-0">
                      <p className="text-sm leading-relaxed">{item.content}</p>
                      <div className="flex items-center gap-2 mt-1.5 text-[10px] text-muted-foreground flex-wrap">
                        <Badge variant="outline" className="text-[10px] h-4 px-1.5 capitalize">{item.type}</Badge>
                        <span>Source: {item.source}</span>
                        <span>&middot; Verified {relativeTime(item.lastVerified)}</span>
                        {item.confidence !== undefined && (
                          <ConfidenceBar value={item.confidence} />
                        )}
                        {item.usageCount !== undefined && item.usageCount > 0 && (
                          <span className="flex items-center gap-0.5">
                            <TrendingUp className="w-2.5 h-2.5" />Used {item.usageCount}x
                          </span>
                        )}
                      </div>
                    </div>
                    <div className="flex gap-1 shrink-0">
                      <motion.div whileTap={{ scale: 0.9 }}>
                        <Button variant="ghost" size="sm" className="h-7 w-7 p-0" onClick={() => handleReverify(item.id)}>
                          <RefreshCw className="w-3 h-3 text-muted-foreground" />
                        </Button>
                      </motion.div>
                      <motion.div whileTap={{ scale: 0.9 }}>
                        <Button variant="ghost" size="sm" className="h-7 w-7 p-0" onClick={() => handleDelete(item.id)}>
                          <Trash2 className="w-3 h-3 text-muted-foreground hover:text-destructive" />
                        </Button>
                      </motion.div>
                    </div>
                  </CardContent>
                </Card>
              </motion.div>
            );
          })}
        </AnimatePresence>

        {filtered.length === 0 && (
          <FadeIn className="text-center py-12">
            <Brain className="w-10 h-10 text-muted-foreground mx-auto mb-3" />
            <p className="text-sm font-medium">No memories found</p>
            <p className="text-xs text-muted-foreground mt-1">Try adjusting your search or filters</p>
          </FadeIn>
        )}
      </PageTransition>
    </AppLayout>
  );
}
