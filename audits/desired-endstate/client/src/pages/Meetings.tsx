import { useState } from 'react';
import AppLayout from '@/components/AppLayout';
import { useWorkspace } from '@/contexts/WorkspaceContext';
import { meetings, relativeTime, type Meeting, type MeetingAssist } from '@/lib/mock-data';
import { Card, CardContent } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import {
  PageTransition, StaggerList, StaggerItem, FadeIn, HoverCard,
  ConfidenceBar, SourceBadge, motion, PulseIndicator,
} from '@/components/motion';
import {
  Video, Users, Clock, AlertCircle, CheckCircle2, HelpCircle,
  ListTodo, Brain, Zap, AlertTriangle, TrendingUp, Bookmark,
  MessageCircle, Shield, ArrowRight,
} from 'lucide-react';
import { toast } from 'sonner';

const statusColors: Record<string, string> = {
  upcoming: 'bg-claude-blue/10 text-claude-blue',
  live: 'bg-destructive/10 text-destructive',
  ended: 'bg-muted text-muted-foreground',
};

const assistIcons: Record<string, typeof Brain> = {
  'correction': AlertTriangle,
  'suggestion': Zap,
  'fact-check': Shield,
  'talking-point': MessageCircle,
  'divergence-alert': TrendingUp,
};

const assistColors: Record<string, string> = {
  'correction': 'border-amber-300 bg-amber-50 dark:border-amber-700 dark:bg-amber-900/20',
  'suggestion': 'border-primary/30 bg-primary/5',
  'fact-check': 'border-claude-blue/30 bg-claude-blue/5',
  'talking-point': 'border-claude-green/30 bg-claude-green/5',
  'divergence-alert': 'border-destructive/30 bg-destructive/5',
};

function MeetingAssistCard({ assist, index }: { assist: MeetingAssist; index: number }) {
  const AIcon = assistIcons[assist.type] || Brain;
  return (
    <motion.div
      initial={{ opacity: 0, x: -12, scale: 0.95 }}
      animate={{ opacity: 1, x: 0, scale: 1 }}
      transition={{ delay: index * 0.1, type: 'spring', stiffness: 300, damping: 20 }}
      className={`p-3 rounded-lg border ${assistColors[assist.type] || 'border-border bg-card'}`}
    >
      <div className="flex items-start gap-2">
        <div className="mt-0.5">
          {assist.urgency === 'high' ? (
            <PulseIndicator active color="bg-destructive" size="w-2 h-2" />
          ) : (
            <AIcon className="w-3.5 h-3.5 text-muted-foreground" />
          )}
        </div>
        <div className="flex-1">
          <div className="flex items-center gap-2 mb-1">
            <span className="text-[10px] font-medium uppercase tracking-wider text-muted-foreground">{assist.type.replace('-', ' ')}</span>
            <Badge variant={assist.urgency === 'high' ? 'destructive' : assist.urgency === 'medium' ? 'secondary' : 'outline'} className="text-[10px] h-4 px-1.5">{assist.urgency}</Badge>
            <ConfidenceBar value={assist.confidence} className="ml-auto" />
          </div>
          <p className="text-xs font-medium mb-1">{assist.content}</p>
          <p className="text-[10px] text-muted-foreground italic">{assist.evidence}</p>
        </div>
      </div>
    </motion.div>
  );
}

export default function Meetings() {
  const { current } = useWorkspace();
  const [selected, setSelected] = useState<Meeting | null>(null);
  const [statusFilter, setStatusFilter] = useState<string>('all');
  const filtered = meetings
    .filter(m => current.id === 'personal' || m.workspace === current.id)
    .filter(m => statusFilter === 'all' || m.status === statusFilter);

  const liveMeeting = meetings.find(m => m.status === 'live');

  return (
    <AppLayout title="Meeting Center" subtitle="Pre-briefs, live capture, and post-meeting processing">
      <PageTransition>
        {/* Live meeting banner */}
        {liveMeeting && (
          <FadeIn delay={0.05}>
            <motion.div
              animate={{ boxShadow: ['0 0 0 0 rgba(217,119,87,0)', '0 0 0 4px rgba(217,119,87,0.15)', '0 0 0 0 rgba(217,119,87,0)'] }}
              transition={{ duration: 2, repeat: Infinity }}
              className="mb-4 p-4 rounded-lg border border-destructive/30 bg-destructive/5 cursor-pointer"
              onClick={() => setSelected(liveMeeting)}
            >
              <div className="flex items-center gap-3">
                <PulseIndicator active color="bg-destructive" size="w-3 h-3" />
                <div className="flex-1">
                  <div className="flex items-center gap-2">
                    <span className="text-sm font-medium">Live Now: {liveMeeting.title}</span>
                    <Badge className="text-[10px] h-5 px-1.5 bg-destructive/10 text-destructive">LIVE</Badge>
                  </div>
                  <p className="text-xs text-muted-foreground mt-0.5">
                    {liveMeeting.attendees.length} attendees &middot; {liveMeeting.meetingAssists?.length || 0} assists ready
                  </p>
                </div>
                <Button size="sm" className="h-7 text-xs gap-1.5">
                  <Brain className="w-3 h-3" />View Assists
                </Button>
              </div>
            </motion.div>
          </FadeIn>
        )}

        {/* Filter */}
        <FadeIn delay={0.1}>
          <div className="flex gap-2 mb-4">
            {['all', 'upcoming', 'live', 'ended'].map(s => (
              <Button key={s} variant={statusFilter === s ? 'default' : 'outline'} size="sm" className="h-7 text-xs capitalize bg-transparent data-[active=true]:bg-primary data-[active=true]:text-primary-foreground" data-active={statusFilter === s} onClick={() => setStatusFilter(s)}>
                {s === 'all' ? `All (${meetings.filter(m => current.id === 'personal' || m.workspace === current.id).length})` : `${s} (${meetings.filter(m => m.status === s && (current.id === 'personal' || m.workspace === current.id)).length})`}
              </Button>
            ))}
          </div>
        </FadeIn>

        {/* Meeting list */}
        <StaggerList className="space-y-3">
          {filtered.map(mtg => (
            <StaggerItem key={mtg.id}>
              <HoverCard onClick={() => setSelected(mtg)}>
                <Card className="bg-card border-border cursor-pointer">
                  <CardContent className="p-4">
                    <div className="flex items-start justify-between">
                      <div className="flex items-start gap-3">
                        <div className="w-10 h-10 rounded-lg bg-muted flex items-center justify-center shrink-0">
                          <Video className="w-5 h-5 text-muted-foreground" />
                        </div>
                        <div>
                          <div className="flex items-center gap-2 mb-1">
                            <h3 className="text-sm font-medium">{mtg.title}</h3>
                            <Badge className={`text-[10px] h-5 px-1.5 ${statusColors[mtg.status]}`}>{mtg.status}</Badge>
                            {mtg.status === 'live' && <PulseIndicator active color="bg-destructive" size="w-2 h-2" />}
                          </div>
                          <div className="flex items-center gap-3 text-xs text-muted-foreground">
                            <span className="flex items-center gap-1"><Clock className="w-3 h-3" />{new Date(mtg.startTime).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })} &mdash; {new Date(mtg.endTime).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })}</span>
                            <span className="flex items-center gap-1"><Users className="w-3 h-3" />{mtg.attendees.length}</span>
                          </div>
                          <div className="flex items-center gap-2 mt-1.5 flex-wrap">
                            {mtg.openLoops.length > 0 && (
                              <span className="text-[10px] text-amber-600 dark:text-amber-400 flex items-center gap-1">
                                <AlertCircle className="w-3 h-3" />{mtg.openLoops.length} open loops
                              </span>
                            )}
                            {mtg.meetingAssists && mtg.meetingAssists.length > 0 && (
                              <span className="text-[10px] text-primary flex items-center gap-1">
                                <Brain className="w-3 h-3" />{mtg.meetingAssists.length} assists
                              </span>
                            )}
                            {mtg.sentiment && (
                              <span className="text-[10px] text-muted-foreground">{mtg.sentiment}</span>
                            )}
                            {mtg.keyMoments && mtg.keyMoments.length > 0 && (
                              <span className="text-[10px] text-muted-foreground flex items-center gap-1">
                                <Bookmark className="w-2.5 h-2.5" />{mtg.keyMoments.length} key moments
                              </span>
                            )}
                          </div>
                        </div>
                      </div>
                    </div>
                    {/* Agenda preview */}
                    {mtg.agenda.length > 0 && (
                      <div className="mt-3 ml-13 flex gap-2 flex-wrap">
                        {mtg.agenda.slice(0, 3).map((item, i) => (
                          <span key={i} className="text-[10px] px-2 py-0.5 rounded-md bg-secondary text-secondary-foreground border border-border">{item}</span>
                        ))}
                        {mtg.agenda.length > 3 && <span className="text-[10px] text-muted-foreground">+{mtg.agenda.length - 3} more</span>}
                      </div>
                    )}
                  </CardContent>
                </Card>
              </HoverCard>
            </StaggerItem>
          ))}
        </StaggerList>

        {filtered.length === 0 && (
          <FadeIn className="text-center py-16">
            <Video className="w-8 h-8 text-muted-foreground mx-auto mb-2" />
            <p className="text-sm text-muted-foreground">No meetings match this filter.</p>
          </FadeIn>
        )}

        {/* Meeting Detail Dialog */}
        <Dialog open={!!selected} onOpenChange={() => setSelected(null)}>
          <DialogContent className="max-w-2xl max-h-[80vh] overflow-y-auto">
            {selected && (
              <>
                <DialogHeader>
                  <div className="flex items-center gap-2 mb-1">
                    <Badge className={`text-[10px] h-5 px-1.5 ${statusColors[selected.status]}`}>{selected.status}</Badge>
                    {selected.status === 'live' && <PulseIndicator active color="bg-destructive" size="w-2 h-2" />}
                    {selected.sentiment && <span className="text-[10px] text-muted-foreground">{selected.sentiment}</span>}
                  </div>
                  <DialogTitle className="font-display text-lg">{selected.title}</DialogTitle>
                  <div className="flex items-center gap-3 text-xs text-muted-foreground mt-1">
                    <span>{new Date(selected.startTime).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })} &mdash; {new Date(selected.endTime).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })}</span>
                    <span>{selected.attendees.join(', ')}</span>
                  </div>
                </DialogHeader>

                <Tabs defaultValue={selected.meetingAssists && selected.meetingAssists.length > 0 ? 'assists' : selected.status === 'ended' ? 'summary' : 'brief'} className="mt-4">
                  <TabsList className="w-full justify-start flex-wrap">
                    {selected.meetingAssists && selected.meetingAssists.length > 0 && (
                      <TabsTrigger value="assists" className="gap-1">
                        <Brain className="w-3 h-3" />Assists ({selected.meetingAssists.length})
                      </TabsTrigger>
                    )}
                    {selected.status === 'upcoming' && <TabsTrigger value="brief">Pre-Brief</TabsTrigger>}
                    {selected.status === 'ended' && <TabsTrigger value="summary">Summary</TabsTrigger>}
                    {selected.transcript && <TabsTrigger value="transcript">Transcript</TabsTrigger>}
                    <TabsTrigger value="agenda">Agenda</TabsTrigger>
                    {selected.keyMoments && selected.keyMoments.length > 0 && <TabsTrigger value="moments">Key Moments</TabsTrigger>}
                    <TabsTrigger value="context">Context</TabsTrigger>
                  </TabsList>

                  {/* Meeting Assists */}
                  {selected.meetingAssists && (
                    <TabsContent value="assists" className="mt-3 space-y-3">
                      <div className="flex items-center gap-2 p-2 rounded-md bg-primary/5 border border-primary/20 mb-3">
                        <Brain className="w-3.5 h-3.5 text-primary" />
                        <p className="text-xs text-foreground">
                          Prism has prepared {selected.meetingAssists.length} real-time assists based on cross-referencing meeting context with your data sources.
                        </p>
                      </div>
                      {selected.meetingAssists.map((assist, i) => (
                        <MeetingAssistCard key={assist.id} assist={assist} index={i} />
                      ))}
                    </TabsContent>
                  )}

                  {/* Pre-brief */}
                  {selected.status === 'upcoming' && (
                    <TabsContent value="brief" className="mt-3 space-y-4">
                      <div>
                        <p className="text-xs font-medium text-muted-foreground mb-2 flex items-center gap-1"><AlertCircle className="w-3 h-3 text-amber-500" />Open Loops</p>
                        {selected.openLoops.map((loop, i) => (
                          <motion.div key={i} initial={{ opacity: 0, x: -8 }} animate={{ opacity: 1, x: 0 }} transition={{ delay: i * 0.08 }} className="flex items-start gap-2 text-xs py-1.5">
                            <ArrowRight className="w-3 h-3 text-amber-500 shrink-0 mt-0.5" />{loop}
                          </motion.div>
                        ))}
                      </div>
                      <div>
                        <p className="text-xs font-medium text-muted-foreground mb-2 flex items-center gap-1"><CheckCircle2 className="w-3 h-3 text-claude-green" />Last Decisions</p>
                        {selected.lastDecisions.map((d, i) => (
                          <motion.div key={i} initial={{ opacity: 0, x: -8 }} animate={{ opacity: 1, x: 0 }} transition={{ delay: i * 0.08 + 0.2 }} className="flex items-start gap-2 text-xs py-1.5">
                            <CheckCircle2 className="w-3 h-3 text-claude-green shrink-0 mt-0.5" />{d}
                          </motion.div>
                        ))}
                      </div>
                    </TabsContent>
                  )}

                  {/* Summary */}
                  {selected.status === 'ended' && (
                    <TabsContent value="summary" className="mt-3 space-y-4">
                      {selected.decisions && (
                        <div>
                          <p className="text-xs font-medium text-muted-foreground mb-2 flex items-center gap-1"><CheckCircle2 className="w-3 h-3 text-claude-green" />Decisions ({selected.decisions.length})</p>
                          {selected.decisions.map((d, i) => (
                            <motion.p key={i} initial={{ opacity: 0, x: -8 }} animate={{ opacity: 1, x: 0 }} transition={{ delay: i * 0.06 }} className="text-xs py-1.5 pl-4 border-l-2 border-claude-green/30">{d}</motion.p>
                          ))}
                        </div>
                      )}
                      {selected.actionItems && (
                        <div>
                          <p className="text-xs font-medium text-muted-foreground mb-2 flex items-center gap-1"><ListTodo className="w-3 h-3 text-primary" />Action Items ({selected.actionItems.length})</p>
                          {selected.actionItems.map((a, i) => (
                            <motion.p key={i} initial={{ opacity: 0, x: -8 }} animate={{ opacity: 1, x: 0 }} transition={{ delay: i * 0.06 + 0.15 }} className="text-xs py-1.5 pl-4 border-l-2 border-primary/30">{a}</motion.p>
                          ))}
                        </div>
                      )}
                      {selected.unansweredQuestions && (
                        <div>
                          <p className="text-xs font-medium text-muted-foreground mb-2 flex items-center gap-1"><HelpCircle className="w-3 h-3 text-amber-500" />Unanswered Questions ({selected.unansweredQuestions.length})</p>
                          {selected.unansweredQuestions.map((q, i) => (
                            <motion.p key={i} initial={{ opacity: 0, x: -8 }} animate={{ opacity: 1, x: 0 }} transition={{ delay: i * 0.06 + 0.3 }} className="text-xs py-1.5 pl-4 border-l-2 border-amber-400/30">{q}</motion.p>
                          ))}
                        </div>
                      )}
                    </TabsContent>
                  )}

                  {/* Transcript */}
                  {selected.transcript && (
                    <TabsContent value="transcript" className="mt-3">
                      <div className="space-y-3">
                        {selected.transcript.map((entry, i) => (
                          <motion.div
                            key={i}
                            initial={{ opacity: 0, y: 4 }}
                            animate={{ opacity: 1, y: 0 }}
                            transition={{ delay: i * 0.04 }}
                            className="flex gap-3"
                          >
                            <div className="w-7 h-7 rounded-full bg-muted flex items-center justify-center shrink-0 text-[10px] font-medium">
                              {entry.speaker.split(' ').map(w => w[0]).join('')}
                            </div>
                            <div className="flex-1">
                              <div className="flex items-center gap-2 mb-0.5">
                                <span className="text-xs font-medium">{entry.speaker}</span>
                                <span className="text-[10px] font-mono text-muted-foreground">{entry.timestamp}</span>
                              </div>
                              <p className="text-xs text-foreground/80 leading-relaxed">{entry.text}</p>
                            </div>
                          </motion.div>
                        ))}
                      </div>
                    </TabsContent>
                  )}

                  {/* Agenda */}
                  <TabsContent value="agenda" className="mt-3">
                    <div className="space-y-2">
                      {selected.agenda.map((item, i) => (
                        <motion.div
                          key={i}
                          initial={{ opacity: 0, x: -8 }}
                          animate={{ opacity: 1, x: 0 }}
                          transition={{ delay: i * 0.06 }}
                          className="flex items-center gap-3 p-2 rounded-md border border-border"
                        >
                          <span className="w-5 h-5 rounded-full bg-muted flex items-center justify-center text-[10px] font-mono">{i + 1}</span>
                          <span className="text-xs">{item}</span>
                        </motion.div>
                      ))}
                    </div>
                  </TabsContent>

                  {/* Key Moments */}
                  {selected.keyMoments && (
                    <TabsContent value="moments" className="mt-3">
                      <div className="space-y-2">
                        {selected.keyMoments.map((moment, i) => (
                          <motion.div
                            key={i}
                            initial={{ opacity: 0, x: -8 }}
                            animate={{ opacity: 1, x: 0 }}
                            transition={{ delay: i * 0.08 }}
                            className="flex items-center gap-3 p-2 rounded-md border border-border"
                          >
                            <span className="text-[10px] font-mono text-muted-foreground w-12 shrink-0">{moment.timestamp}</span>
                            <Bookmark className="w-3 h-3 text-primary shrink-0" />
                            <span className="text-xs">{moment.label}</span>
                            <SourceBadge source={moment.type} className="ml-auto" />
                          </motion.div>
                        ))}
                      </div>
                    </TabsContent>
                  )}

                  {/* Context */}
                  <TabsContent value="context" className="mt-3">
                    <div className="space-y-2 text-xs">
                      {[
                        { label: 'Workspace', value: selected.workspace },
                        { label: 'Duration', value: `${Math.round((new Date(selected.endTime).getTime() - new Date(selected.startTime).getTime()) / 60000)} minutes` },
                        { label: 'Attendees', value: selected.attendees.join(', ') },
                        { label: 'Open Loops', value: `${selected.openLoops.length}` },
                        ...(selected.sentiment ? [{ label: 'Sentiment', value: selected.sentiment }] : []),
                      ].map((row, idx) => (
                        <motion.div key={row.label} initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ delay: idx * 0.05 }} className="flex justify-between py-2 border-b border-border">
                          <span className="text-muted-foreground">{row.label}</span>
                          <span className="font-medium">{row.value}</span>
                        </motion.div>
                      ))}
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
