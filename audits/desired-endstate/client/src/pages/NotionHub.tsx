import { useState } from 'react';
import AppLayout from '@/components/AppLayout';
import { useWorkspace } from '@/contexts/WorkspaceContext';
import { notionPages, relativeTime } from '@/lib/mock-data';
import { Card, CardContent } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  PageTransition, StaggerList, StaggerItem, FadeIn, HoverCard,
} from '@/components/motion';
import { FileText, BookOpen, File, Globe, Sparkles, ExternalLink, Users, FileType, ClipboardList } from 'lucide-react';
import { toast } from 'sonner';

const typeIcons: Record<string, typeof FileText> = { 'meeting-summary': BookOpen, note: FileText, doc: File, wiki: Globe, template: FileType, 'decision-log': ClipboardList };
const typeLabels: Record<string, string> = { 'meeting-summary': 'Meeting Summary', note: 'Note', doc: 'Document', wiki: 'Wiki', template: 'Template', 'decision-log': 'Decision Log' };

export default function NotionHub() {
  const { current } = useWorkspace();
  const [filter, setFilter] = useState<string>('all');
  const all = notionPages.filter(p => current.id === 'personal' || p.workspace === current.id);
  const filtered = all.filter(p => filter === 'all' || p.type === filter);
  const types = ['all', ...Array.from(new Set(all.map(p => p.type)))];
  const prismGenCount = all.filter(p => p.prismGenerated).length;

  return (
    <AppLayout title="Notion Hub" subtitle={`${all.length} documents \u00b7 ${prismGenCount} Prism-generated`}>
      <PageTransition>
        {/* Summary */}
        <FadeIn delay={0.05}>
          <div className="flex items-center gap-4 mb-4 p-3 rounded-lg bg-card border border-border">
            <div className="flex items-center gap-2">
              <FileText className="w-4 h-4 text-primary" />
              <span className="text-xs font-medium">Document Overview</span>
            </div>
            <div className="flex items-center gap-3 text-[10px] text-muted-foreground">
              <span>{all.reduce((sum, p) => sum + (p.wordCount || 0), 0).toLocaleString()} total words</span>
              <span>&middot;</span>
              <span>{prismGenCount} auto-generated</span>
              <span>&middot;</span>
              <span>{all.filter(p => !p.prismGenerated).length} manual</span>
            </div>
          </div>
        </FadeIn>

        {/* Filters */}
        <FadeIn delay={0.1}>
          <div className="flex gap-1.5 mb-4 flex-wrap">
            {types.map(t => (
              <Button key={t} variant={filter === t ? 'default' : 'outline'} size="sm" className="h-7 text-xs bg-transparent data-[active=true]:bg-primary data-[active=true]:text-primary-foreground" data-active={filter === t} onClick={() => setFilter(t)}>
                {t === 'all' ? `All (${all.length})` : `${typeLabels[t] || t} (${all.filter(p => p.type === t).length})`}
              </Button>
            ))}
          </div>
        </FadeIn>

        <StaggerList className="space-y-2">
          {filtered.map(page => {
            const Icon = typeIcons[page.type] || FileText;
            return (
              <StaggerItem key={page.id}>
                <HoverCard onClick={() => toast.info('Opening in Notion...', { description: page.title })}>
                  <Card className="bg-card border-border cursor-pointer">
                    <CardContent className="p-4 flex items-center gap-3">
                      <div className="w-8 h-8 rounded-lg bg-muted flex items-center justify-center shrink-0">
                        <Icon className="w-4 h-4 text-muted-foreground" />
                      </div>
                      <div className="flex-1 min-w-0">
                        <div className="flex items-center gap-2">
                          <p className="text-sm font-medium truncate">{page.title}</p>
                          {page.prismGenerated && (
                            <Badge className="text-[10px] h-4 px-1.5 bg-primary/10 text-primary border-0 gap-1 shrink-0">
                              <Sparkles className="w-2.5 h-2.5" />Prism
                            </Badge>
                          )}
                        </div>
                        <div className="flex items-center gap-2 text-[10px] text-muted-foreground mt-0.5 flex-wrap">
                          <span>{typeLabels[page.type]}</span>
                          <span>&middot;</span>
                          <span>Edited by {page.editedBy}</span>
                          <span>&middot;</span>
                          <span>{relativeTime(page.lastEdited)}</span>
                          {page.wordCount && (
                            <>
                              <span>&middot;</span>
                              <span>{page.wordCount.toLocaleString()} words</span>
                            </>
                          )}
                        </div>
                        {page.linkedEntities && page.linkedEntities.length > 0 && (
                          <div className="flex items-center gap-1.5 mt-1.5 flex-wrap">
                            <Users className="w-2.5 h-2.5 text-muted-foreground" />
                            {page.linkedEntities.slice(0, 3).map(ent => (
                              <Badge key={ent} variant="outline" className="text-[10px] h-4 px-1.5">{ent}</Badge>
                            ))}
                            {page.linkedEntities.length > 3 && (
                              <span className="text-[10px] text-muted-foreground">+{page.linkedEntities.length - 3}</span>
                            )}
                          </div>
                        )}
                      </div>
                      <ExternalLink className="w-4 h-4 text-muted-foreground shrink-0" />
                    </CardContent>
                  </Card>
                </HoverCard>
              </StaggerItem>
            );
          })}
        </StaggerList>

        {filtered.length === 0 && (
          <FadeIn className="text-center py-16">
            <FileText className="w-8 h-8 text-muted-foreground mx-auto mb-2" />
            <p className="text-sm text-muted-foreground">No documents match this filter.</p>
          </FadeIn>
        )}
      </PageTransition>
    </AppLayout>
  );
}
