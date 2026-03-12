import { useState } from 'react';
import AppLayout from '@/components/AppLayout';
import { useWorkspace } from '@/contexts/WorkspaceContext';
import { jiraTickets, type JiraTicket } from '@/lib/mock-data';
import { Card, CardContent } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import {
  PageTransition, StaggerList, StaggerItem, FadeIn, HoverCard,
  SourceBadge, ConfidenceBar, motion,
} from '@/components/motion';
import { ArrowRight, Lightbulb, Clock, User, AlertTriangle, TrendingUp, Link2 } from 'lucide-react';
import { toast } from 'sonner';

const statusColumns = ['todo', 'in-progress', 'review', 'done'] as const;
const statusLabels: Record<string, string> = { 'todo': 'To Do', 'in-progress': 'In Progress', 'review': 'Review', 'done': 'Done' };
const statusColors: Record<string, string> = { 'todo': 'bg-muted', 'in-progress': 'bg-claude-blue/10', 'review': 'bg-amber-50 dark:bg-amber-900/10', 'done': 'bg-claude-green/10' };
const priorityColors: Record<string, string> = { critical: 'bg-destructive/10 text-destructive border-destructive/20', high: 'bg-primary/10 text-primary border-primary/20', medium: 'bg-amber-50 text-amber-700 border-amber-200 dark:bg-amber-900/20 dark:text-amber-400 dark:border-amber-700', low: 'bg-muted text-muted-foreground border-border' };

export default function JiraHub() {
  const { current } = useWorkspace();
  const [selected, setSelected] = useState<JiraTicket | null>(null);
  const [view, setView] = useState<'board' | 'list'>('board');
  const filtered = jiraTickets.filter(t => current.id === 'personal' || t.workspace === current.id);

  return (
    <AppLayout
      title="Jira Hub"
      subtitle={`${filtered.length} tickets across ${statusColumns.length} columns`}
      actions={
        <div className="flex gap-1">
          <Button variant={view === 'board' ? 'default' : 'outline'} size="sm" className="h-7 text-xs bg-transparent data-[active=true]:bg-primary data-[active=true]:text-primary-foreground" data-active={view === 'board'} onClick={() => setView('board')}>Board</Button>
          <Button variant={view === 'list' ? 'default' : 'outline'} size="sm" className="h-7 text-xs bg-transparent data-[active=true]:bg-primary data-[active=true]:text-primary-foreground" data-active={view === 'list'} onClick={() => setView('list')}>List</Button>
        </div>
      }
    >
      <PageTransition>
        {/* Sprint summary */}
        <FadeIn delay={0.05}>
          <div className="flex items-center gap-4 mb-4 p-3 rounded-lg bg-card border border-border">
            <span className="text-xs font-medium">Sprint Health</span>
            <div className="flex-1 flex gap-1 h-2 rounded-full overflow-hidden bg-muted">
              {statusColumns.map(s => {
                const count = filtered.filter(t => t.status === s).length;
                const pct = filtered.length > 0 ? (count / filtered.length) * 100 : 0;
                const colors: Record<string, string> = { 'todo': 'bg-muted-foreground/30', 'in-progress': 'bg-claude-blue', 'review': 'bg-amber-500', 'done': 'bg-claude-green' };
                return <div key={s} className={`${colors[s]} transition-all duration-500`} style={{ width: `${pct}%` }} />;
              })}
            </div>
            <div className="flex items-center gap-3 text-[10px] text-muted-foreground">
              {statusColumns.map(s => (
                <span key={s}>{statusLabels[s]}: {filtered.filter(t => t.status === s).length}</span>
              ))}
            </div>
          </div>
        </FadeIn>

        {view === 'board' ? (
          <div className="grid grid-cols-4 gap-3">
            {statusColumns.map((status, colIdx) => {
              const tickets = filtered.filter(t => t.status === status);
              return (
                <motion.div
                  key={status}
                  initial={{ opacity: 0, y: 12 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ delay: colIdx * 0.08 }}
                >
                  <div className={`rounded-lg p-2 ${statusColors[status]}`}>
                    <div className="flex items-center justify-between mb-2 px-1">
                      <h3 className="text-xs font-medium text-muted-foreground uppercase tracking-wider">{statusLabels[status]}</h3>
                      <span className="text-[10px] font-mono text-muted-foreground">{tickets.length}</span>
                    </div>
                    <div className="space-y-2">
                      {tickets.map((ticket, idx) => (
                        <motion.div
                          key={ticket.id}
                          initial={{ opacity: 0, y: 8 }}
                          animate={{ opacity: 1, y: 0 }}
                          transition={{ delay: colIdx * 0.08 + idx * 0.04 }}
                        >
                          <HoverCard onClick={() => setSelected(ticket)}>
                            <Card className="bg-card border-border cursor-pointer">
                              <CardContent className="p-3">
                                <div className="flex items-center gap-1.5 mb-1">
                                  <span className="text-[10px] font-mono text-primary">{ticket.key}</span>
                                  <Badge className={`text-[10px] h-4 px-1 border ${priorityColors[ticket.priority]}`}>{ticket.priority}</Badge>
                                </div>
                                <p className="text-xs font-medium line-clamp-2 mb-2">{ticket.title}</p>
                                <div className="flex items-center justify-between text-[10px] text-muted-foreground">
                                  <span className="flex items-center gap-1"><User className="w-2.5 h-2.5" />{ticket.assignee}</span>
                                  {ticket.timeLogged !== '0m' && <span className="flex items-center gap-1"><Clock className="w-2.5 h-2.5" />{ticket.timeLogged}</span>}
                                </div>
                                {ticket.storyPoints && (
                                  <div className="flex items-center gap-1 mt-1 text-[10px] text-muted-foreground">
                                    <TrendingUp className="w-2.5 h-2.5" />{ticket.storyPoints} pts
                                    {ticket.blockedBy && (
                                      <span className="text-destructive flex items-center gap-0.5 ml-2">
                                        <AlertTriangle className="w-2.5 h-2.5" />Blocked
                                      </span>
                                    )}
                                  </div>
                                )}
                                {ticket.prismAnalysis && (
                                  <div className="mt-2 pt-2 border-t border-border">
                                    <p className="text-[10px] text-primary flex items-center gap-1 line-clamp-1"><Lightbulb className="w-2.5 h-2.5" />{ticket.prismAnalysis}</p>
                                  </div>
                                )}
                              </CardContent>
                            </Card>
                          </HoverCard>
                        </motion.div>
                      ))}
                    </div>
                  </div>
                </motion.div>
              );
            })}
          </div>
        ) : (
          <StaggerList className="space-y-1">
            {filtered.map(ticket => (
              <StaggerItem key={ticket.id}>
                <HoverCard onClick={() => setSelected(ticket)}>
                  <Card className="bg-card border-border cursor-pointer">
                    <CardContent className="p-3 flex items-center gap-3">
                      <span className="text-xs font-mono text-primary w-20 shrink-0">{ticket.key}</span>
                      <Badge className={`text-[10px] h-4 px-1 border shrink-0 ${priorityColors[ticket.priority]}`}>{ticket.priority}</Badge>
                      <span className="text-xs flex-1 truncate">{ticket.title}</span>
                      {ticket.storyPoints && <span className="text-[10px] text-muted-foreground shrink-0">{ticket.storyPoints}pts</span>}
                      <Badge variant="outline" className="text-[10px] h-4 px-1.5 shrink-0">{statusLabels[ticket.status]}</Badge>
                      <span className="text-[10px] text-muted-foreground w-20 text-right shrink-0">{ticket.assignee}</span>
                      {ticket.prismAnalysis && <Lightbulb className="w-3 h-3 text-primary shrink-0" />}
                    </CardContent>
                  </Card>
                </HoverCard>
              </StaggerItem>
            ))}
          </StaggerList>
        )}

        {/* Ticket Detail Dialog */}
        <Dialog open={!!selected} onOpenChange={() => setSelected(null)}>
          <DialogContent className="max-w-lg max-h-[80vh] overflow-y-auto">
            {selected && (
              <>
                <DialogHeader>
                  <div className="flex items-center gap-2">
                    <span className="text-sm font-mono text-primary">{selected.key}</span>
                    <Badge className={`text-[10px] h-5 px-1.5 border ${priorityColors[selected.priority]}`}>{selected.priority}</Badge>
                    <Badge variant="outline" className="text-[10px] h-5 px-1.5">{statusLabels[selected.status]}</Badge>
                    {selected.storyPoints && <span className="text-[10px] text-muted-foreground">{selected.storyPoints} pts</span>}
                  </div>
                  <DialogTitle className="font-display mt-2">{selected.title}</DialogTitle>
                </DialogHeader>
                <div className="mt-4 space-y-4">
                  <div className="grid grid-cols-2 gap-3 text-xs">
                    {[
                      { label: 'Assignee', value: selected.assignee },
                      { label: 'Sprint', value: selected.sprint },
                      { label: 'Time Logged', value: selected.timeLogged },
                      { label: 'Workspace', value: selected.workspace },
                    ].map((row, idx) => (
                      <motion.div key={row.label} initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ delay: idx * 0.05 }}>
                        <span className="text-muted-foreground">{row.label}</span>
                        <p className="font-medium capitalize">{row.value}</p>
                      </motion.div>
                    ))}
                  </div>
                  {selected.blockedBy && (
                    <motion.div initial={{ opacity: 0, y: 4 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.15 }} className="flex items-start gap-2 p-2 rounded-md bg-destructive/5 border border-destructive/20">
                      <AlertTriangle className="w-3.5 h-3.5 text-destructive mt-0.5 shrink-0" />
                      <div>
                        <p className="text-xs font-medium text-destructive">Blocked by</p>
                        <p className="text-[10px] text-muted-foreground">{selected.blockedBy}</p>
                      </div>
                    </motion.div>
                  )}
                  {selected.evidenceLinks && selected.evidenceLinks.length > 0 && (
                    <motion.div initial={{ opacity: 0, y: 4 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.2 }}>
                      <p className="text-xs font-medium text-muted-foreground mb-1.5 flex items-center gap-1"><Link2 className="w-3 h-3" />Linked Evidence</p>
                      <div className="flex gap-1.5 flex-wrap">
                        {selected.evidenceLinks.map((item: string) => (
                          <Badge key={item} variant="outline" className="text-[10px] h-5 px-1.5">{item}</Badge>
                        ))}
                      </div>
                    </motion.div>
                  )}
                  {selected.prismAnalysis && (
                    <motion.div initial={{ opacity: 0, y: 4 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.25 }} className="bg-primary/5 rounded-lg p-3 border border-primary/10">
                      <p className="text-xs font-medium text-primary mb-1 flex items-center gap-1"><Lightbulb className="w-3 h-3" />Prism Analysis</p>
                      <p className="text-xs text-foreground/80 leading-relaxed">{selected.prismAnalysis}</p>
                    </motion.div>
                  )}
                  {selected.recommendedActions && (
                    <motion.div initial={{ opacity: 0, y: 4 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.3 }}>
                      <p className="text-xs font-medium text-muted-foreground mb-1.5">Recommended Actions</p>
                      {selected.recommendedActions.map((a, i) => (
                        <motion.div key={i} initial={{ opacity: 0, x: -8 }} animate={{ opacity: 1, x: 0 }} transition={{ delay: 0.3 + i * 0.06 }} className="flex items-start gap-2 text-xs py-1">
                          <ArrowRight className="w-3 h-3 text-primary shrink-0 mt-0.5" />{a}
                        </motion.div>
                      ))}
                    </motion.div>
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
