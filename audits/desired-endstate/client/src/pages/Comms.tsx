import { useState } from 'react';
import AppLayout from '@/components/AppLayout';
import { useWorkspace } from '@/contexts/WorkspaceContext';
import { commThreads, relativeTime, type CommThread } from '@/lib/mock-data';
import { Card, CardContent } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import {
  PageTransition, StaggerList, StaggerItem, FadeIn, HoverCard,
  SourceBadge, ProgressNarration, motion,
} from '@/components/motion';
import { Mail, MessageSquare, AlertCircle, Send, Edit, Copy, Info, Clock, Eye } from 'lucide-react';
import { toast } from 'sonner';

const urgencyColors: Record<string, string> = {
  high: 'text-destructive',
  medium: 'text-amber-600 dark:text-amber-400',
  low: 'text-muted-foreground',
};

export default function Comms() {
  const { current } = useWorkspace();
  const [selected, setSelected] = useState<CommThread | null>(null);
  const [generating, setGenerating] = useState(false);
  const [genSteps, setGenSteps] = useState<{ label: string; status: 'pending' | 'running' | 'complete' }[]>([]);
  const filtered = commThreads.filter(c => current.id === 'personal' || c.workspace === current.id);
  const needsResponse = filtered.filter(c => c.needsResponse);
  const withDrafts = filtered.filter(c => c.draftResponse);

  const simulateGeneration = () => {
    setGenerating(true);
    const steps = [
      { label: 'Analyzing conversation history...', status: 'running' as const },
      { label: 'Cross-referencing related context...', status: 'pending' as const },
      { label: 'Selecting appropriate tone...', status: 'pending' as const },
      { label: 'Generating draft response...', status: 'pending' as const },
    ];
    setGenSteps([...steps]);
    let current = 0;
    const interval = setInterval(() => {
      current++;
      if (current >= steps.length) {
        clearInterval(interval);
        setGenerating(false);
        toast.success('Draft generated', { description: 'Review and send to approval queue' });
        return;
      }
      setGenSteps(prev => prev.map((s, i) => ({
        ...s,
        status: i < current ? 'complete' : i === current ? 'running' : 'pending',
      })));
    }, 800);
  };

  return (
    <AppLayout title="Comms Center" subtitle={`${needsResponse.length} threads need response \u00b7 ${withDrafts.length} drafts ready`}>
      <PageTransition>
        {/* Summary */}
        <FadeIn delay={0.05}>
          <div className="flex items-center gap-4 mb-4 p-3 rounded-lg bg-card border border-border">
            <div className="flex items-center gap-2">
              <Mail className="w-4 h-4 text-primary" />
              <span className="text-xs font-medium">Communication Status</span>
            </div>
            <div className="flex items-center gap-3 text-[10px]">
              <span className="flex items-center gap-1">
                <span className="w-2 h-2 rounded-full bg-destructive" />
                Urgent: {filtered.filter(c => c.urgency === 'high').length}
              </span>
              <span className="flex items-center gap-1">
                <span className="w-2 h-2 rounded-full bg-amber-500" />
                Medium: {filtered.filter(c => c.urgency === 'medium').length}
              </span>
              <span className="flex items-center gap-1">
                <span className="w-2 h-2 rounded-full bg-muted-foreground" />
                Low: {filtered.filter(c => c.urgency === 'low').length}
              </span>
            </div>
          </div>
        </FadeIn>

        <StaggerList className="space-y-3">
          {filtered.map(thread => (
            <StaggerItem key={thread.id}>
              <HoverCard onClick={() => setSelected(thread)}>
                <Card className="bg-card border-border cursor-pointer">
                  <CardContent className="p-4">
                    <div className="flex items-start gap-3">
                      <div className="w-8 h-8 rounded-lg bg-muted flex items-center justify-center shrink-0">
                        {thread.type === 'email' ? <Mail className="w-4 h-4 text-muted-foreground" /> : <MessageSquare className="w-4 h-4 text-muted-foreground" />}
                      </div>
                      <div className="flex-1 min-w-0">
                        <div className="flex items-center gap-2 mb-0.5 flex-wrap">
                          <span className="text-sm font-medium">{thread.subject}</span>
                          {thread.needsResponse && <Badge className="text-[10px] h-4 px-1.5 bg-primary/10 text-primary border-0">Needs response</Badge>}
                          {thread.urgency && thread.urgency !== 'low' && (
                            <Badge variant="outline" className={`text-[10px] h-4 px-1.5 ${urgencyColors[thread.urgency]}`}>{thread.urgency}</Badge>
                          )}
                        </div>
                        <div className="flex items-center gap-2 text-xs text-muted-foreground">
                          <span>From: {thread.from}</span>
                          <span>&middot; {relativeTime(thread.timestamp)}</span>
                          {thread.daysSinceContact !== undefined && thread.daysSinceContact > 0 && (
                            <span className="flex items-center gap-0.5">
                              <Clock className="w-2.5 h-2.5" />{thread.daysSinceContact}d since contact
                            </span>
                          )}
                          <SourceBadge source={thread.type} />
                        </div>
                        <p className="text-xs text-foreground/70 mt-1 line-clamp-2 leading-relaxed">{thread.preview}</p>
                        <div className="flex items-center gap-2 mt-1.5">
                          {thread.draftResponse && (
                            <span className="text-[10px] text-claude-green flex items-center gap-1">
                              <Edit className="w-3 h-3" />Draft ready
                            </span>
                          )}
                          {thread.evidence && thread.evidence.length > 0 && (
                            <span className="text-[10px] text-primary flex items-center gap-0.5">
                              <Eye className="w-2.5 h-2.5" />{thread.evidence.length} evidence
                            </span>
                          )}
                        </div>
                      </div>
                    </div>
                  </CardContent>
                </Card>
              </HoverCard>
            </StaggerItem>
          ))}
        </StaggerList>

        {/* Thread Detail Dialog */}
        <Dialog open={!!selected} onOpenChange={() => setSelected(null)}>
          <DialogContent className="max-w-2xl max-h-[80vh] overflow-y-auto">
            {selected && (
              <>
                <DialogHeader>
                  <div className="flex items-center gap-2 mb-1">
                    <SourceBadge source={selected.type} />
                    {selected.urgency && <Badge variant="outline" className={`text-[10px] h-4 px-1.5 ${urgencyColors[selected.urgency || 'low']}`}>{selected.urgency}</Badge>}
                  </div>
                  <DialogTitle className="font-display">{selected.subject}</DialogTitle>
                  <div className="flex items-center gap-2 text-xs text-muted-foreground mt-1">
                    <span>From: {selected.from}</span>
                    <span>&middot; {relativeTime(selected.timestamp)}</span>
                    {selected.daysSinceContact !== undefined && selected.daysSinceContact > 0 && (
                      <span className="flex items-center gap-0.5">
                        <Clock className="w-2.5 h-2.5" />{selected.daysSinceContact}d since last contact
                      </span>
                    )}
                  </div>
                </DialogHeader>

                <div className="mt-4 space-y-4">
                  {/* Original message */}
                  <motion.div initial={{ opacity: 0, y: 4 }} animate={{ opacity: 1, y: 0 }} className="bg-muted/50 rounded-lg p-4 border border-border/50">
                    <p className="text-xs font-medium text-muted-foreground mb-2">Original Message</p>
                    <p className="text-sm text-foreground/80 leading-relaxed">{selected.preview}</p>
                  </motion.div>

                  {/* Draft response */}
                  {selected.draftResponse && (
                    <motion.div initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.1 }} className="space-y-3">
                      <div className="flex items-center justify-between">
                        <p className="text-xs font-medium text-muted-foreground flex items-center gap-1"><Edit className="w-3 h-3" />Draft Response</p>
                        {selected.toneOptions && (
                          <div className="flex gap-1">
                            {selected.toneOptions.map(tone => (
                              <Button key={tone} variant="outline" size="sm" className="h-5 text-[10px] px-1.5 bg-transparent" onClick={() => toast.info(`Tone adjusted to ${tone}`, { description: 'Regenerating draft with new tone...' })}>{tone}</Button>
                            ))}
                          </div>
                        )}
                      </div>
                      <div className="bg-card rounded-lg p-4 border border-primary/20">
                        <pre className="text-sm text-foreground/90 whitespace-pre-wrap font-sans leading-relaxed">{selected.draftResponse}</pre>
                      </div>
                      {selected.reasoning && (
                        <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ delay: 0.2 }} className="flex items-start gap-2 text-xs text-muted-foreground bg-muted/30 rounded-md p-2.5">
                          <Info className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                          <span>{selected.reasoning}</span>
                        </motion.div>
                      )}
                      <div className="flex gap-2">
                        <Button className="gap-1.5" onClick={() => { toast.success('Sent to approval queue', { description: selected.subject }); setSelected(null); }}>
                          <Send className="w-3.5 h-3.5" />Send to Approvals
                        </Button>
                        <Button variant="outline" className="gap-1.5 bg-transparent" onClick={() => toast.info('Opening editor...', { description: 'Make changes before sending' })}>
                          <Edit className="w-3.5 h-3.5" />Edit Draft
                        </Button>
                        <Button variant="ghost" className="gap-1.5" onClick={() => { navigator.clipboard.writeText(selected.draftResponse || ''); toast.success('Copied to clipboard'); }}>
                          <Copy className="w-3.5 h-3.5" />Copy
                        </Button>
                      </div>
                    </motion.div>
                  )}

                  {!selected.draftResponse && !generating && (
                    <FadeIn className="text-center py-6">
                      <AlertCircle className="w-8 h-8 text-muted-foreground mx-auto mb-2" />
                      <p className="text-sm font-medium">No draft available</p>
                      <p className="text-xs text-muted-foreground mt-1">Prism hasn't generated a response draft for this thread yet.</p>
                      <Button className="mt-3 gap-1.5" onClick={simulateGeneration}>
                        <Edit className="w-3.5 h-3.5" />Generate Draft
                      </Button>
                    </FadeIn>
                  )}

                  {generating && (
                    <FadeIn className="py-6">
                      <div className="flex flex-col items-center gap-4">
                        <motion.div
                          animate={{ rotate: 360 }}
                          transition={{ duration: 2, repeat: Infinity, ease: 'linear' }}
                          className="w-8 h-8 rounded-full border-2 border-primary border-t-transparent"
                        />
                        <ProgressNarration steps={genSteps} />
                      </div>
                    </FadeIn>
                  )}
                </div>
              </>
            )}
          </DialogContent>
        </Dialog>
      </PageTransition>
    </AppLayout>
  );
}
