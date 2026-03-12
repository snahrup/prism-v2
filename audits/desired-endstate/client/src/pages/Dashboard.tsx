import AppLayout from '@/components/AppLayout';
import { useWorkspace } from '@/contexts/WorkspaceContext';
import {
  timelineEvents, insights, approvalQueue, meetings, jiraTickets,
  relativeTime, categoryLabels, categoryColors, sourceFusions,
  avatarState, auditLog, interventionLedger, weeklyReport,
} from '@/lib/mock-data';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Link } from 'wouter';
import { toast } from 'sonner';
import {
  PageTransition, StaggerList, StaggerItem, AnimatedCounter,
  HoverCard, ConfidenceBar, SourceBadge, FadeIn, SlideIn,
  PulseIndicator,
} from '@/components/motion';
import {
  Clock, Lightbulb, ShieldCheck, Video, ArrowRight, AlertTriangle,
  Mail, FileText, Columns3, CheckCircle2, Circle, Timer,
  TrendingDown, TrendingUp, Minus, Activity, Layers, Eye,
  Zap, GitBranch, MessageSquare, Monitor, Calendar, Hash,
  ArrowUpRight, ChevronRight, BarChart3, Brain, Shield,
} from 'lucide-react';

const eventIcons: Record<string, typeof Clock> = {
  meeting: Video, email: Mail, jira: Columns3, notion: FileText,
  agent: CheckCircle2, screen: Monitor, slack: MessageSquare, calendar: Calendar,
};

const sourceTypeIcons: Record<string, typeof Clock> = {
  jira: Columns3, email: Mail, meeting: Video, notion: FileText,
  slack: MessageSquare, calendar: Calendar, screen: Monitor, agent: Zap,
};

const trendIcons: Record<string, typeof TrendingUp> = {
  up: TrendingUp, down: TrendingDown, flat: Minus,
};

export default function Dashboard() {
  const { current } = useWorkspace();
  const filteredTimeline = timelineEvents.filter(e => current.id === 'personal' || e.workspace === current.id).slice(0, 6);
  const filteredInsights = insights.filter(i => current.id === 'personal' || i.workspace === current.id).slice(0, 5);
  const filteredApprovals = approvalQueue.filter(a => (current.id === 'personal' || a.workspace === current.id) && a.status === 'pending');
  const upcomingMeetings = meetings.filter(m => m.status === 'upcoming' && (current.id === 'personal' || m.workspace === current.id));
  const activeTickets = jiraTickets.filter(t => t.status !== 'done' && (current.id === 'personal' || t.workspace === current.id)).slice(0, 5);
  const recentAudit = auditLog.filter(a => current.id === 'personal' || a.workspace === current.id).slice(0, 5);
  const fusions = sourceFusions;
  const metrics = weeklyReport.metrics || [];

  return (
    <AppLayout title="Dashboard" subtitle={`${current.name} workspace \u00b7 ${new Date('2026-02-14').toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric' })}`}>
      <PageTransition>
        {/* === TOP: Source Activity + Key Metrics === */}
        <div className="grid grid-cols-1 lg:grid-cols-4 gap-3 mb-4">
          {/* Source activity strip */}
          <FadeIn delay={0.05} className="lg:col-span-4">
            <Card className="bg-card border-border">
              <CardContent className="p-3">
                <div className="flex items-center justify-between mb-2">
                  <div className="flex items-center gap-2">
                    <Activity className="w-3.5 h-3.5 text-primary" />
                    <span className="text-xs font-medium">Live Sources</span>
                    <span className="text-[10px] text-muted-foreground">{avatarState.currentSources.length} connected</span>
                  </div>
                  <span className="text-[10px] font-mono text-muted-foreground">
                    {avatarState.currentSources.reduce((sum, s) => sum + s.itemsProcessed, 0)} items processed today
                  </span>
                </div>
                <div className="flex gap-2 flex-wrap">
                  {avatarState.currentSources.map((src, i) => {
                    const SIcon = sourceTypeIcons[src.type] || Activity;
                    return (
                      <FadeIn key={src.source} delay={0.05 * i}>
                        <div className={`flex items-center gap-1.5 px-2 py-1 rounded-md text-[10px] border ${
                          src.status === 'active' ? 'border-primary/20 bg-primary/5' :
                          src.status === 'error' ? 'border-destructive/20 bg-destructive/5' :
                          'border-border bg-secondary/50'
                        }`}>
                          <PulseIndicator
                            active={src.status === 'active'}
                            color={src.status === 'active' ? 'bg-primary' : src.status === 'error' ? 'bg-destructive' : 'bg-muted-foreground'}
                            size="w-1.5 h-1.5"
                          />
                          <SIcon className="w-3 h-3" />
                          <span className="font-medium">{src.source.replace('Google ', '').replace(' Cloud', '')}</span>
                          <span className="text-muted-foreground">{src.itemsProcessed}</span>
                        </div>
                      </FadeIn>
                    );
                  })}
                </div>
              </CardContent>
            </Card>
          </FadeIn>

          {/* Key metrics row */}
          {metrics.slice(0, 4).map((metric, i) => {
            const TIcon = trendIcons[metric.trend] || Minus;
            const trendColor = metric.trend === 'up'
              ? (metric.label.includes('Blocker') || metric.label.includes('Review') || metric.label.includes('Meeting') ? 'text-destructive' : 'text-claude-green')
              : metric.trend === 'down'
              ? (metric.label.includes('Velocity') || metric.label.includes('NPS') ? 'text-destructive' : 'text-claude-green')
              : 'text-muted-foreground';
            return (
              <FadeIn key={metric.label} delay={0.1 + i * 0.05}>
                <Card className="bg-card border-border">
                  <CardContent className="p-3">
                    <div className="flex items-center justify-between mb-1">
                      <span className="text-[10px] text-muted-foreground uppercase tracking-wider">{metric.label}</span>
                      <div className={`flex items-center gap-0.5 ${trendColor}`}>
                        <TIcon className="w-3 h-3" />
                        <span className="text-[10px] font-mono">{metric.change}</span>
                      </div>
                    </div>
                    <span className="text-xl font-display font-semibold">{metric.value}</span>
                  </CardContent>
                </Card>
              </FadeIn>
            );
          })}
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
          {/* === LEFT COLUMN: Intelligence Fusion + Activity === */}
          <div className="lg:col-span-2 space-y-4">
            {/* Intelligence Fusion Panel */}
            <SlideIn from="left" delay={0.15}>
              <Card className="bg-card border-border">
                <CardHeader className="pb-2">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2">
                      <Brain className="w-4 h-4 text-primary" />
                      <CardTitle className="text-sm font-display font-semibold">Intelligence Fusion</CardTitle>
                    </div>
                    <Badge variant="outline" className="text-[10px] h-5 px-1.5 gap-1">
                      <Layers className="w-2.5 h-2.5" />{fusions.length} analyses
                    </Badge>
                  </div>
                </CardHeader>
                <CardContent className="p-0">
                  <StaggerList>
                    {fusions.map((fusion) => (
                      <StaggerItem key={fusion.id}>
                        <div className="px-4 py-3 border-b border-border last:border-0 hover:bg-accent/30 transition-colors">
                          <div className="flex items-start justify-between gap-2 mb-2">
                            <h4 className="text-xs font-medium">{fusion.label}</h4>
                            <span className="text-[10px] font-mono text-muted-foreground shrink-0">{relativeTime(fusion.timestamp)}</span>
                          </div>
                          {/* Source contribution bars */}
                          <div className="flex gap-0.5 mb-2 h-1.5 rounded-full overflow-hidden bg-muted">
                            {fusion.sources.map((src, si) => {
                              const colors: Record<string, string> = {
                                jira:'bg-blue-500', email:'bg-amber-500', meeting:'bg-violet-500',
                                notion:'bg-stone-500', slack:'bg-emerald-500', calendar:'bg-rose-500',
                                screen:'bg-cyan-500', agent:'bg-primary',
                              };
                              return (
                                <div
                                  key={si}
                                  className={`h-full ${colors[src.type] || 'bg-muted-foreground'} first:rounded-l-full last:rounded-r-full`}
                                  style={{ width: `${src.contribution}%` }}
                                  title={`${src.name}: ${src.contribution}%`}
                                />
                              );
                            })}
                          </div>
                          <div className="flex gap-1.5 mb-2 flex-wrap">
                            {fusion.sources.map((src, si) => (
                              <SourceBadge key={si} source={src.name.split(' ')[0]} />
                            ))}
                          </div>
                          <p className="text-xs text-muted-foreground leading-relaxed">{fusion.output}</p>
                        </div>
                      </StaggerItem>
                    ))}
                  </StaggerList>
                </CardContent>
              </Card>
            </SlideIn>

            {/* Recent Activity Timeline */}
            <SlideIn from="left" delay={0.25}>
              <Card className="bg-card border-border">
                <CardHeader className="pb-2 flex-row items-center justify-between">
                  <CardTitle className="text-sm font-display font-semibold">Recent Activity</CardTitle>
                  <Link href="/timeline" className="text-xs text-primary hover:underline flex items-center gap-1">View all <ArrowRight className="w-3 h-3" /></Link>
                </CardHeader>
                <CardContent className="p-0">
                  <StaggerList>
                    {filteredTimeline.map(event => {
                      const Icon = eventIcons[event.type] || Circle;
                      return (
                        <StaggerItem key={event.id}>
                          <Link href={`/timeline?event=${event.id}`} className="flex items-start gap-3 px-4 py-3 hover:bg-accent/30 transition-colors border-b border-border last:border-0">
                            <div className="mt-0.5 w-7 h-7 rounded-md bg-muted flex items-center justify-center shrink-0">
                              <Icon className="w-3.5 h-3.5 text-muted-foreground" />
                            </div>
                            <div className="flex-1 min-w-0">
                              <div className="flex items-center gap-2">
                                <p className="text-sm font-medium truncate">{event.title}</p>
                                {event.uncertainty && <AlertTriangle className="w-3 h-3 text-amber-500 shrink-0" />}
                              </div>
                              <p className="text-xs text-muted-foreground mt-0.5 line-clamp-1">{event.summary}</p>
                              <div className="flex items-center gap-2 mt-1.5 flex-wrap">
                                <span className="text-[10px] font-mono text-muted-foreground">{relativeTime(event.timestamp)}</span>
                                {event.sourceBlend && event.sourceBlend.map(s => (
                                  <SourceBadge key={s} source={s} />
                                ))}
                                {event.evidence.length > 0 && (
                                  <span className="text-[10px] text-primary flex items-center gap-0.5">
                                    <Eye className="w-2.5 h-2.5" />{event.evidence.length} receipts
                                  </span>
                                )}
                              </div>
                            </div>
                            <ConfidenceBar value={event.confidence} className="shrink-0 mt-1" />
                          </Link>
                        </StaggerItem>
                      );
                    })}
                  </StaggerList>
                </CardContent>
              </Card>
            </SlideIn>

            {/* Active Insights */}
            <SlideIn from="left" delay={0.35}>
              <Card className="bg-card border-border">
                <CardHeader className="pb-2 flex-row items-center justify-between">
                  <div className="flex items-center gap-2">
                    <Lightbulb className="w-4 h-4 text-primary" />
                    <CardTitle className="text-sm font-display font-semibold">Active Insights</CardTitle>
                    <span className="text-[10px] font-medium px-1.5 py-0.5 rounded-full bg-primary/10 text-primary">
                      {filteredInsights.length}
                    </span>
                  </div>
                  <Link href="/insights" className="text-xs text-primary hover:underline flex items-center gap-1">View all <ArrowRight className="w-3 h-3" /></Link>
                </CardHeader>
                <CardContent className="p-0">
                  <StaggerList>
                    {filteredInsights.map(insight => (
                      <StaggerItem key={insight.id}>
                        <Link href={`/insights?id=${insight.id}`} className="flex items-start gap-3 px-4 py-3 hover:bg-accent/30 transition-colors border-b border-border last:border-0">
                          <Lightbulb className={`w-4 h-4 mt-0.5 shrink-0 ${categoryColors[insight.category]}`} />
                          <div className="flex-1 min-w-0">
                            <p className="text-sm font-medium">{insight.summary}</p>
                            <div className="flex items-center gap-2 mt-1.5 flex-wrap">
                              <span className={`text-[10px] font-medium ${categoryColors[insight.category]}`}>{categoryLabels[insight.category]}</span>
                              <Badge variant={insight.impact === 'high' ? 'destructive' : insight.impact === 'medium' ? 'secondary' : 'outline'} className="text-[10px] h-4 px-1.5">
                                {insight.impact}
                              </Badge>
                              {insight.sourceTypes && insight.sourceTypes.map(s => (
                                <SourceBadge key={s} source={s} />
                              ))}
                              {insight.requiresApproval && (
                                <span className="text-[10px] text-muted-foreground flex items-center gap-0.5">
                                  <Shield className="w-2.5 h-2.5" />Needs approval
                                </span>
                              )}
                            </div>
                          </div>
                          <ChevronRight className="w-4 h-4 text-muted-foreground shrink-0 mt-0.5" />
                        </Link>
                      </StaggerItem>
                    ))}
                  </StaggerList>
                </CardContent>
              </Card>
            </SlideIn>
          </div>

          {/* === RIGHT COLUMN: Approvals + Meetings + Tickets + Audit === */}
          <div className="space-y-4">
            {/* Pending Approvals */}
            <SlideIn from="right" delay={0.15}>
              <Card className="bg-card border-border">
                <CardHeader className="pb-2 flex-row items-center justify-between">
                  <div className="flex items-center gap-2">
                    <ShieldCheck className="w-4 h-4 text-primary" />
                    <CardTitle className="text-sm font-display font-semibold">Pending Approvals</CardTitle>
                    <span className="text-[10px] font-medium px-1.5 py-0.5 rounded-full bg-primary/10 text-primary">
                      {filteredApprovals.length}
                    </span>
                  </div>
                  <Link href="/approvals" className="text-xs text-primary hover:underline">View all</Link>
                </CardHeader>
                <CardContent className="p-0">
                  <StaggerList>
                    {filteredApprovals.slice(0, 4).map(item => (
                      <StaggerItem key={item.id}>
                        <div className="px-4 py-3 border-b border-border last:border-0">
                          <div className="flex items-center gap-2 mb-1">
                            <span className="text-xs font-medium">{item.action}</span>
                            <Badge variant={item.risk === 'high' ? 'destructive' : item.risk === 'medium' ? 'secondary' : 'outline'} className="text-[10px] h-4 px-1.5">
                              {item.risk}
                            </Badge>
                          </div>
                          <p className="text-[10px] text-muted-foreground truncate mb-2">{item.target}</p>
                          <div className="flex gap-1.5">
                            <Button size="sm" className="h-6 text-[10px] px-2.5" onClick={() => toast.success(`Approved: ${item.action}`, { description: item.target })}>
                              Approve
                            </Button>
                            <Button size="sm" variant="outline" className="h-6 text-[10px] px-2.5 bg-transparent" onClick={() => toast.info(`Rejected: ${item.action}`)}>
                              Reject
                            </Button>
                            <Button size="sm" variant="ghost" className="h-6 text-[10px] px-2" onClick={() => toast.info('Deferred to later')}>
                              Defer
                            </Button>
                          </div>
                        </div>
                      </StaggerItem>
                    ))}
                  </StaggerList>
                </CardContent>
              </Card>
            </SlideIn>

            {/* Upcoming Meetings */}
            <SlideIn from="right" delay={0.25}>
              <Card className="bg-card border-border">
                <CardHeader className="pb-2 flex-row items-center justify-between">
                  <div className="flex items-center gap-2">
                    <Video className="w-4 h-4 text-claude-blue" />
                    <CardTitle className="text-sm font-display font-semibold">Upcoming Meetings</CardTitle>
                  </div>
                  <Link href="/meetings" className="text-xs text-primary hover:underline">View all</Link>
                </CardHeader>
                <CardContent className="p-0">
                  {upcomingMeetings.length === 0 ? (
                    <p className="px-4 py-6 text-xs text-muted-foreground text-center">No upcoming meetings</p>
                  ) : (
                    <StaggerList>
                      {upcomingMeetings.map(mtg => (
                        <StaggerItem key={mtg.id}>
                          <Link href={`/meetings?id=${mtg.id}`} className="block px-4 py-3 hover:bg-accent/30 transition-colors border-b border-border last:border-0">
                            <div className="flex items-center gap-2 mb-1">
                              <Timer className="w-3.5 h-3.5 text-claude-blue" />
                              <span className="text-xs font-medium">{mtg.title}</span>
                            </div>
                            <p className="text-[10px] text-muted-foreground">
                              {new Date(mtg.startTime).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })} · {mtg.attendees.length} attendees
                            </p>
                            {mtg.openLoops.length > 0 && (
                              <p className="text-[10px] text-amber-600 dark:text-amber-400 mt-1 flex items-center gap-1">
                                <AlertTriangle className="w-2.5 h-2.5" />{mtg.openLoops.length} open loops from previous meetings
                              </p>
                            )}
                            {mtg.meetingAssists && mtg.meetingAssists.length > 0 && (
                              <p className="text-[10px] text-primary mt-1 flex items-center gap-1">
                                <Brain className="w-2.5 h-2.5" />{mtg.meetingAssists.length} assists prepared
                              </p>
                            )}
                          </Link>
                        </StaggerItem>
                      ))}
                    </StaggerList>
                  )}
                </CardContent>
              </Card>
            </SlideIn>

            {/* Active Tickets */}
            <SlideIn from="right" delay={0.35}>
              <Card className="bg-card border-border">
                <CardHeader className="pb-2 flex-row items-center justify-between">
                  <div className="flex items-center gap-2">
                    <Columns3 className="w-4 h-4 text-claude-blue" />
                    <CardTitle className="text-sm font-display font-semibold">Active Tickets</CardTitle>
                  </div>
                  <Link href="/jira" className="text-xs text-primary hover:underline">View all</Link>
                </CardHeader>
                <CardContent className="p-0">
                  <StaggerList>
                    {activeTickets.map(ticket => (
                      <StaggerItem key={ticket.id}>
                        <Link href={`/jira?ticket=${ticket.key}`} className="block px-4 py-2.5 hover:bg-accent/30 transition-colors border-b border-border last:border-0">
                          <div className="flex items-center gap-2">
                            <span className="text-[10px] font-mono text-primary">{ticket.key}</span>
                            <Badge variant={ticket.priority === 'critical' ? 'destructive' : ticket.priority === 'high' ? 'secondary' : 'outline'} className="text-[10px] h-4 px-1.5">
                              {ticket.priority}
                            </Badge>
                            {ticket.blockedBy && (
                              <Badge variant="outline" className="text-[10px] h-4 px-1.5 text-amber-600 border-amber-300 dark:text-amber-400 dark:border-amber-600">blocked</Badge>
                            )}
                          </div>
                          <p className="text-xs mt-0.5 truncate">{ticket.title}</p>
                          <div className="flex items-center gap-2 mt-1">
                            <span className="text-[10px] text-muted-foreground">{ticket.assignee}</span>
                            <span className="text-[10px] text-muted-foreground">· {ticket.status}</span>
                            {ticket.storyPoints && <span className="text-[10px] text-muted-foreground">· {ticket.storyPoints}sp</span>}
                          </div>
                        </Link>
                      </StaggerItem>
                    ))}
                  </StaggerList>
                </CardContent>
              </Card>
            </SlideIn>

            {/* Prism Activity Log */}
            <SlideIn from="right" delay={0.45}>
              <Card className="bg-card border-border">
                <CardHeader className="pb-2">
                  <div className="flex items-center gap-2">
                    <Zap className="w-4 h-4 text-primary" />
                    <CardTitle className="text-sm font-display font-semibold">Prism Activity</CardTitle>
                  </div>
                </CardHeader>
                <CardContent className="p-0">
                  <StaggerList>
                    {recentAudit.map(entry => (
                      <StaggerItem key={entry.id}>
                        <div className="px-4 py-2.5 border-b border-border last:border-0">
                          <div className="flex items-center gap-2 mb-0.5">
                            <div className={`w-1.5 h-1.5 rounded-full ${
                              entry.result === 'success' ? 'bg-claude-green' :
                              entry.result === 'failed' ? 'bg-destructive' : 'bg-amber-500'
                            }`} />
                            <span className="text-xs font-medium">{entry.action}</span>
                            <span className="text-[10px] font-mono text-muted-foreground ml-auto">{relativeTime(entry.timestamp)}</span>
                          </div>
                          <p className="text-[10px] text-muted-foreground ml-3.5 line-clamp-1">{entry.details}</p>
                        </div>
                      </StaggerItem>
                    ))}
                  </StaggerList>
                </CardContent>
              </Card>
            </SlideIn>

            {/* Intervention Ledger Summary */}
            <SlideIn from="right" delay={0.55}>
              <Card className="bg-card border-border">
                <CardHeader className="pb-2">
                  <div className="flex items-center gap-2">
                    <GitBranch className="w-4 h-4 text-primary" />
                    <CardTitle className="text-sm font-display font-semibold">Intervention Ledger</CardTitle>
                  </div>
                </CardHeader>
                <CardContent className="p-3 pt-0">
                  <div className="grid grid-cols-3 gap-2 mb-3">
                    <div className="text-center p-2 rounded-md bg-claude-green/10">
                      <span className="text-lg font-display font-semibold text-claude-green">
                        <AnimatedCounter value={interventionLedger.filter(i => i.decision === 'accepted').length} />
                      </span>
                      <p className="text-[10px] text-muted-foreground">Accepted</p>
                    </div>
                    <div className="text-center p-2 rounded-md bg-amber-500/10">
                      <span className="text-lg font-display font-semibold text-amber-600 dark:text-amber-400">
                        <AnimatedCounter value={interventionLedger.filter(i => i.decision === 'modified').length} />
                      </span>
                      <p className="text-[10px] text-muted-foreground">Modified</p>
                    </div>
                    <div className="text-center p-2 rounded-md bg-muted">
                      <span className="text-lg font-display font-semibold text-muted-foreground">
                        <AnimatedCounter value={interventionLedger.filter(i => i.decision === 'declined').length} />
                      </span>
                      <p className="text-[10px] text-muted-foreground">Declined</p>
                    </div>
                  </div>
                  <div className="space-y-2">
                    {interventionLedger.slice(0, 3).map(entry => (
                      <div key={entry.id} className="flex items-start gap-2 text-[10px]">
                        <div className={`w-1.5 h-1.5 rounded-full mt-1 shrink-0 ${
                          entry.decision === 'accepted' ? 'bg-claude-green' :
                          entry.decision === 'modified' ? 'bg-amber-500' : 'bg-muted-foreground'
                        }`} />
                        <div>
                          <span className="text-foreground">{entry.recommendation}</span>
                          {entry.outcome && <p className="text-muted-foreground mt-0.5">{entry.outcome}</p>}
                        </div>
                      </div>
                    ))}
                  </div>
                </CardContent>
              </Card>
            </SlideIn>
          </div>
        </div>

        {/* === BOTTOM: Extended Metrics === */}
        {metrics.length > 4 && (
          <FadeIn delay={0.5} className="mt-4">
            <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
              {metrics.slice(4).map((metric, i) => {
                const TIcon = trendIcons[metric.trend] || Minus;
                const trendColor = metric.trend === 'up'
                  ? (metric.label.includes('Blocker') || metric.label.includes('Review') || metric.label.includes('Meeting') ? 'text-destructive' : 'text-claude-green')
                  : metric.trend === 'down'
                  ? (metric.label.includes('Velocity') || metric.label.includes('NPS') ? 'text-destructive' : 'text-claude-green')
                  : 'text-muted-foreground';
                return (
                  <Card key={metric.label} className="bg-card border-border">
                    <CardContent className="p-3">
                      <div className="flex items-center justify-between mb-1">
                        <span className="text-[10px] text-muted-foreground uppercase tracking-wider">{metric.label}</span>
                        <div className={`flex items-center gap-0.5 ${trendColor}`}>
                          <TIcon className="w-3 h-3" />
                          <span className="text-[10px] font-mono">{metric.change}</span>
                        </div>
                      </div>
                      <span className="text-xl font-display font-semibold">{metric.value}</span>
                    </CardContent>
                  </Card>
                );
              })}
            </div>
          </FadeIn>
        )}
      </PageTransition>
    </AppLayout>
  );
}
