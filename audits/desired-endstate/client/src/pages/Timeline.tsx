import { useState } from 'react';
import AppLayout from '@/components/AppLayout';
import { useWorkspace } from '@/contexts/WorkspaceContext';
import { timelineEvents, relativeTime, type TimelineEvent, type Evidence } from '@/lib/mock-data';
import { Card, CardContent } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import {
  PageTransition, StaggerList, StaggerItem, ConfidenceBar,
  SourceBadge, FadeIn, motion,
} from '@/components/motion';
import {
  Video, Mail, Columns3, FileText, CheckCircle2, Monitor,
  AlertTriangle, Users, Folder, Cpu, Building,
  Copy, ChevronRight, MessageSquare, Calendar, Eye,
} from 'lucide-react';
import { toast } from 'sonner';

const typeIcons: Record<string, typeof Video> = { meeting: Video, email: Mail, jira: Columns3, notion: FileText, agent: CheckCircle2, screen: Monitor, slack: MessageSquare, calendar: Calendar };
const typeLabels: Record<string, string> = { meeting: 'Meeting', email: 'Email', jira: 'Jira', notion: 'Notion', agent: 'Agent', screen: 'Screen', slack: 'Slack', calendar: 'Calendar' };
const entityIcons: Record<string, typeof Users> = { person: Users, project: Folder, system: Cpu, org: Building };

function EvidenceCard({ ev, index }: { ev: Evidence; index: number }) {
  return (
    <motion.div
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ delay: index * 0.08, duration: 0.25 }}
      className="border border-border rounded-lg p-3 bg-card"
    >
      <div className="flex items-center justify-between mb-2">
        <div className="flex items-center gap-2">
          <SourceBadge source={ev.type} />
          <span className="text-xs font-medium">{ev.label}</span>
        </div>
        <ConfidenceBar value={ev.confidence} />
      </div>
      <blockquote className="text-xs text-foreground/80 border-l-2 border-primary/30 pl-3 italic leading-relaxed">
        {ev.snippet}
      </blockquote>
      <div className="flex items-center justify-between mt-2">
        <span className="text-[10px] text-muted-foreground">{ev.source} &middot; {relativeTime(ev.timestamp)}</span>
        <Button variant="ghost" size="sm" className="h-5 text-[10px] px-1.5 gap-1" onClick={() => { navigator.clipboard.writeText(ev.snippet); toast.success('Copied to clipboard'); }}>
          <Copy className="w-2.5 h-2.5" />Copy
        </Button>
      </div>
    </motion.div>
  );
}

export default function Timeline() {
  const { current } = useWorkspace();
  const [selected, setSelected] = useState<TimelineEvent | null>(null);
  const [filter, setFilter] = useState<string>('all');

  const filtered = timelineEvents
    .filter(e => current.id === 'personal' || e.workspace === current.id)
    .filter(e => filter === 'all' || e.type === filter);

  const types = ['all', ...Array.from(new Set(timelineEvents.map(e => e.type)))];

  return (
    <AppLayout title="Timeline" subtitle="Unified event stream with evidence navigation">
      <PageTransition>
        {/* Filter bar */}
        <FadeIn delay={0.05}>
          <div className="flex gap-2 mb-4 flex-wrap">
            {types.map(f => (
              <Button key={f} variant={filter === f ? 'default' : 'outline'} size="sm" className="h-7 text-xs capitalize bg-transparent data-[active=true]:bg-primary data-[active=true]:text-primary-foreground" data-active={filter === f} onClick={() => setFilter(f)}>
                {f === 'all' ? `All Events (${timelineEvents.filter(e => current.id === 'personal' || e.workspace === current.id).length})` : `${typeLabels[f] || f} (${timelineEvents.filter(e => e.type === f && (current.id === 'personal' || e.workspace === current.id)).length})`}
              </Button>
            ))}
          </div>
        </FadeIn>

        {/* Timeline */}
        <StaggerList className="space-y-1">
          {filtered.map((event, i) => {
            const Icon = typeIcons[event.type] || CheckCircle2;
            return (
              <StaggerItem key={event.id}>
                <div className="flex gap-3">
                  {/* Timeline spine */}
                  <div className="flex flex-col items-center w-8 shrink-0">
                    <motion.div
                      whileHover={{ scale: 1.1 }}
                      className="w-8 h-8 rounded-lg bg-muted flex items-center justify-center"
                    >
                      <Icon className="w-4 h-4 text-muted-foreground" />
                    </motion.div>
                    {i < filtered.length - 1 && <div className="w-px flex-1 bg-border mt-1" />}
                  </div>
                  {/* Event card */}
                  <motion.div
                    whileHover={{ y: -1 }}
                    transition={{ duration: 0.15 }}
                    className="flex-1 mb-3"
                  >
                    <Card className="bg-card border-border hover:shadow-sm transition-shadow cursor-pointer" onClick={() => setSelected(event)}>
                      <CardContent className="p-4">
                        <div className="flex items-start justify-between gap-2">
                          <div className="flex-1 min-w-0">
                            <div className="flex items-center gap-2 flex-wrap">
                              <h3 className="text-sm font-medium">{event.title}</h3>
                              {event.uncertainty && (
                                <Badge variant="outline" className="text-[10px] h-5 px-1.5 gap-1 text-amber-600 border-amber-300 dark:text-amber-400 dark:border-amber-600">
                                  <AlertTriangle className="w-2.5 h-2.5" />Uncertain
                                </Badge>
                              )}
                            </div>
                            <p className="text-xs text-muted-foreground mt-1 leading-relaxed">{event.summary}</p>
                            {/* Source blend + entities */}
                            <div className="flex items-center gap-2 mt-2 flex-wrap">
                              {event.sourceBlend && event.sourceBlend.map(s => (
                                <SourceBadge key={s} source={s} />
                              ))}
                              {event.entities.slice(0, 3).map(ent => {
                                const EIcon = entityIcons[ent.type] || Users;
                                return (
                                  <span key={ent.name} className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] bg-secondary text-secondary-foreground border border-border">
                                    <EIcon className="w-2.5 h-2.5" />{ent.name}
                                  </span>
                                );
                              })}
                              {event.entities.length > 3 && (
                                <span className="text-[10px] text-muted-foreground">+{event.entities.length - 3} more</span>
                              )}
                            </div>
                          </div>
                          <div className="text-right shrink-0 space-y-1">
                            <span className="text-[10px] font-mono text-muted-foreground">{relativeTime(event.timestamp)}</span>
                            <ConfidenceBar value={event.confidence} />
                            {event.evidence.length > 0 && (
                              <span className="text-[10px] text-primary flex items-center gap-0.5 justify-end">
                                <Eye className="w-2.5 h-2.5" />{event.evidence.length} receipts <ChevronRight className="w-2.5 h-2.5" />
                              </span>
                            )}
                          </div>
                        </div>
                      </CardContent>
                    </Card>
                  </motion.div>
                </div>
              </StaggerItem>
            );
          })}
        </StaggerList>

        {filtered.length === 0 && (
          <FadeIn className="text-center py-16">
            <p className="text-sm text-muted-foreground">No events match this filter.</p>
          </FadeIn>
        )}

        {/* Evidence Viewer Dialog */}
        <Dialog open={!!selected} onOpenChange={() => setSelected(null)}>
          <DialogContent className="max-w-2xl max-h-[80vh] overflow-y-auto">
            {selected && (
              <>
                <DialogHeader>
                  <div className="flex items-center gap-2 mb-1">
                    <SourceBadge source={selected.type} />
                    {selected.sourceBlend && selected.sourceBlend.map(s => (
                      <SourceBadge key={s} source={s} />
                    ))}
                  </div>
                  <DialogTitle className="font-display text-lg">{selected.title}</DialogTitle>
                  <p className="text-sm text-muted-foreground mt-1 leading-relaxed">{selected.summary}</p>
                  {selected.uncertainty && (
                    <div className="flex items-start gap-2 mt-2 p-2 rounded-md bg-amber-50 dark:bg-amber-900/20 border border-amber-200 dark:border-amber-800">
                      <AlertTriangle className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400 mt-0.5 shrink-0" />
                      <p className="text-xs text-amber-700 dark:text-amber-300">{selected.uncertainty}</p>
                    </div>
                  )}
                </DialogHeader>
                <Tabs defaultValue="evidence" className="mt-4">
                  <TabsList className="w-full justify-start">
                    <TabsTrigger value="evidence">Evidence ({selected.evidence.length})</TabsTrigger>
                    <TabsTrigger value="entities">Entities ({selected.entities.length})</TabsTrigger>
                    <TabsTrigger value="meta">Metadata</TabsTrigger>
                  </TabsList>
                  <TabsContent value="evidence" className="space-y-3 mt-3">
                    {selected.evidence.length === 0 ? (
                      <div className="text-center py-8">
                        <AlertTriangle className="w-8 h-8 text-amber-500 mx-auto mb-2" />
                        <p className="text-sm font-medium">Insufficient Evidence</p>
                        <p className="text-xs text-muted-foreground mt-1">This event lacks supporting evidence. Consider gathering data from related sources.</p>
                      </div>
                    ) : (
                      selected.evidence.map((ev, idx) => <EvidenceCard key={ev.id} ev={ev} index={idx} />)
                    )}
                  </TabsContent>
                  <TabsContent value="entities" className="mt-3">
                    <div className="space-y-2">
                      {selected.entities.map((ent, idx) => {
                        const EIcon = entityIcons[ent.type] || Users;
                        return (
                          <motion.div
                            key={ent.name}
                            initial={{ opacity: 0, x: -8 }}
                            animate={{ opacity: 1, x: 0 }}
                            transition={{ delay: idx * 0.06 }}
                            className="flex items-center gap-3 p-3 rounded-lg border border-border"
                          >
                            <div className="w-8 h-8 rounded-md bg-muted flex items-center justify-center">
                              <EIcon className="w-4 h-4 text-muted-foreground" />
                            </div>
                            <div>
                              <p className="text-sm font-medium">{ent.name}</p>
                              <p className="text-[10px] text-muted-foreground capitalize">{ent.type}</p>
                            </div>
                          </motion.div>
                        );
                      })}
                    </div>
                  </TabsContent>
                  <TabsContent value="meta" className="mt-3">
                    <div className="space-y-2 text-xs">
                      {[
                        { label: 'Type', value: selected.type },
                        { label: 'Workspace', value: selected.workspace },
                        { label: 'Confidence', value: `${Math.round(selected.confidence * 100)}%` },
                        { label: 'Timestamp', value: new Date(selected.timestamp).toLocaleString() },
                        { label: 'Sources', value: selected.sourceBlend?.join(', ') || selected.type },
                      ].map((row, idx) => (
                        <motion.div
                          key={row.label}
                          initial={{ opacity: 0 }}
                          animate={{ opacity: 1 }}
                          transition={{ delay: idx * 0.05 }}
                          className="flex justify-between py-2 border-b border-border"
                        >
                          <span className="text-muted-foreground">{row.label}</span>
                          <span className="font-medium capitalize">{row.value}</span>
                        </motion.div>
                      ))}
                      {selected.uncertainty && (
                        <div className="py-2 border-b border-border">
                          <span className="text-muted-foreground">Uncertainty</span>
                          <p className="text-amber-600 dark:text-amber-400 mt-1">{selected.uncertainty}</p>
                        </div>
                      )}
                    </div>
                  </TabsContent>
                </Tabs>
              </>
            )}
          </DialogContent>
        </Dialog>
      </PageTransition>
    </AppLayout>
  );
}
