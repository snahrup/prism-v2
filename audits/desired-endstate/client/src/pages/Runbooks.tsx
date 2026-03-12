import { useState } from 'react';
import AppLayout from '@/components/AppLayout';
import { useWorkspace } from '@/contexts/WorkspaceContext';
import { runbooks, executionReports, relativeTime, type Runbook, type ExecutionReport } from '@/lib/mock-data';
import { Card, CardContent } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import {
  PageTransition, StaggerList, StaggerItem, FadeIn, HoverCard,
  ProgressNarration, motion,
} from '@/components/motion';
import { BookOpen, Play, CheckCircle2, XCircle, Clock, AlertCircle, Shield, History, TrendingUp, BarChart3 } from 'lucide-react';
import { toast } from 'sonner';

const safetyColors: Record<string, string> = { read: 'bg-claude-green/10 text-claude-green', draft: 'bg-claude-blue/10 text-claude-blue', execute: 'bg-primary/10 text-primary', bounded: 'bg-amber-100 text-amber-700 dark:bg-amber-900/30 dark:text-amber-400' };
const stepStatusIcons: Record<string, typeof CheckCircle2> = { complete: CheckCircle2, failed: XCircle, running: Clock, pending: AlertCircle, skipped: AlertCircle };

export default function Runbooks() {
  const { current } = useWorkspace();
  const [selectedRunbook, setSelectedRunbook] = useState<string | null>(null);
  const [selectedReport, setSelectedReport] = useState<string | null>(null);
  const [executing, setExecuting] = useState(false);
  const [execSteps, setExecSteps] = useState<{ label: string; status: 'pending' | 'running' | 'complete' }[]>([]);

  const filtered = runbooks.filter(r => current.id === 'personal' || r.workspace === current.id);
  const rb = filtered.find(r => r.id === selectedRunbook);
  const report = executionReports.find(r => r.id === selectedReport);

  const simulateExecution = (runbook: Runbook) => {
    setExecuting(true);
    const steps: { label: string; status: 'pending' | 'running' | 'complete' }[] = runbook.steps.map(s => ({ label: s.label, status: 'pending' as const }));
    steps[0] = { ...steps[0], status: 'running' as const };
    setExecSteps([...steps]);
    let idx = 0;
    const interval = setInterval(() => {
      idx++;
      if (idx >= steps.length) {
        clearInterval(interval);
        setExecuting(false);
        setSelectedRunbook(null);
        toast.success(`Runbook "${runbook.name}" completed`, { description: `${runbook.steps.length} steps executed successfully` });
        return;
      }
      setExecSteps(prev => prev.map((s, i) => ({
        ...s,
        status: i < idx ? 'complete' : i === idx ? 'running' : 'pending',
      })));
    }, 900);
  };

  return (
    <AppLayout title="Runbooks" subtitle={`${filtered.length} workflows \u00b7 ${executionReports.length} recent executions`}>
      <PageTransition>
        {/* Summary */}
        <FadeIn delay={0.05}>
          <div className="flex items-center gap-4 mb-4 p-3 rounded-lg bg-card border border-border">
            <div className="flex items-center gap-2">
              <BookOpen className="w-4 h-4 text-primary" />
              <span className="text-xs font-medium">Workflow Library</span>
            </div>
            <div className="flex items-center gap-3 text-[10px] text-muted-foreground">
              <span className="flex items-center gap-1"><Shield className="w-2.5 h-2.5" />{filtered.filter(r => r.approvalRequired).length} require approval</span>
              <span>&middot;</span>
              <span>{executionReports.filter(r => r.status === 'complete').length} successful runs</span>
              <span>&middot;</span>
              <span>{executionReports.filter(r => r.status === 'failed').length} failures</span>
            </div>
          </div>
        </FadeIn>

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {filtered.map((runbook, idx) => (
            <motion.div
              key={runbook.id}
              initial={{ opacity: 0, y: 12 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ delay: idx * 0.06 }}
            >
              <HoverCard onClick={() => { setSelectedRunbook(runbook.id); setExecuting(false); setExecSteps([]); }}>
                <Card className="bg-card border-border cursor-pointer h-full">
                  <CardContent className="p-4">
                    <div className="flex items-start justify-between mb-2">
                      <div className="w-8 h-8 rounded-lg bg-muted flex items-center justify-center">
                        <BookOpen className="w-4 h-4 text-muted-foreground" />
                      </div>
                      <Badge className={`text-[10px] h-5 px-1.5 ${safetyColors[runbook.safetyLevel]}`}>
                        {runbook.safetyLevel}
                      </Badge>
                    </div>
                    <h3 className="text-sm font-medium mb-1">{runbook.name}</h3>
                    <p className="text-xs text-muted-foreground line-clamp-2 mb-3">{runbook.description}</p>
                    <div className="flex items-center justify-between text-[10px] text-muted-foreground">
                      <span>v{runbook.version} &middot; {runbook.steps.length} steps</span>
                      {runbook.lastRun && <span>Last run {relativeTime(runbook.lastRun)}</span>}
                    </div>
                    {/* Stats row */}
                    <div className="flex items-center gap-3 mt-2 text-[10px] text-muted-foreground">
                      {runbook.executionCount !== undefined && (
                        <span className="flex items-center gap-0.5"><History className="w-2.5 h-2.5" />{runbook.executionCount} runs</span>
                      )}
                      {runbook.avgDuration && (
                        <span className="flex items-center gap-0.5"><Clock className="w-2.5 h-2.5" />{runbook.avgDuration}</span>
                      )}
                      {runbook.successRate !== undefined && (
                        <span className="flex items-center gap-0.5"><TrendingUp className="w-2.5 h-2.5" />{runbook.successRate}%</span>
                      )}
                    </div>
                    {runbook.approvalRequired && (
                      <div className="flex items-center gap-1 mt-2 text-[10px] text-muted-foreground">
                        <Shield className="w-3 h-3" />Requires approval
                      </div>
                    )}
                  </CardContent>
                </Card>
              </HoverCard>
            </motion.div>
          ))}
        </div>

        {/* Execution Reports */}
        {executionReports.length > 0 && (
          <FadeIn delay={0.3} className="mt-8">
            <h2 className="text-sm font-display font-semibold mb-3 flex items-center gap-2">
              <BarChart3 className="w-4 h-4 text-muted-foreground" />Recent Executions
            </h2>
            <StaggerList className="space-y-2">
              {executionReports.map(rpt => {
                const statusIcon = rpt.status === 'complete' ? CheckCircle2 : rpt.status === 'failed' ? XCircle : rpt.status === 'running' ? Clock : AlertCircle;
                const StatusIcon = statusIcon;
                const statusColor = rpt.status === 'complete' ? 'text-claude-green' : rpt.status === 'failed' ? 'text-destructive' : 'text-muted-foreground';
                return (
                  <StaggerItem key={rpt.id}>
                    <HoverCard onClick={() => setSelectedReport(rpt.id)}>
                      <Card className="bg-card border-border cursor-pointer">
                        <CardContent className="p-4 flex items-center justify-between">
                          <div className="flex items-center gap-3">
                            <StatusIcon className={`w-4 h-4 ${statusColor}`} />
                            <div>
                              <p className="text-sm font-medium">{rpt.runbookName}</p>
                              <p className="text-[10px] text-muted-foreground">
                                {relativeTime(rpt.startedAt)} &middot; {rpt.steps.length} steps
                                {rpt.triggeredBy && ` \u00b7 Triggered by ${rpt.triggeredBy}`}
                              </p>
                            </div>
                          </div>
                          <Badge variant="outline" className={`text-[10px] h-5 px-1.5 ${statusColor}`}>{rpt.status}</Badge>
                        </CardContent>
                      </Card>
                    </HoverCard>
                  </StaggerItem>
                );
              })}
            </StaggerList>
          </FadeIn>
        )}

        {/* Runbook Detail Dialog */}
        <Dialog open={!!rb} onOpenChange={() => { setSelectedRunbook(null); setExecuting(false); }}>
          <DialogContent className="max-w-lg max-h-[80vh] overflow-y-auto">
            {rb && (
              <>
                <DialogHeader>
                  <DialogTitle className="font-display">{rb.name}</DialogTitle>
                  <p className="text-sm text-muted-foreground">{rb.description}</p>
                </DialogHeader>
                <div className="mt-4 space-y-4">
                  <div className="flex items-center gap-2 flex-wrap">
                    <Badge className={`text-[10px] h-5 px-1.5 ${safetyColors[rb.safetyLevel]}`}>{rb.safetyLevel}</Badge>
                    <Badge variant="outline" className="text-[10px] h-5 px-1.5">v{rb.version}</Badge>
                    {rb.approvalRequired && <Badge variant="outline" className="text-[10px] h-5 px-1.5 gap-1"><Shield className="w-2.5 h-2.5" />Approval required</Badge>}
                    {rb.executionCount !== undefined && <span className="text-[10px] text-muted-foreground">{rb.executionCount} runs</span>}
                    {rb.successRate !== undefined && <span className="text-[10px] text-muted-foreground">{rb.successRate}% success</span>}
                  </div>
                  {rb.prerequisites.length > 0 && (
                    <div>
                      <p className="text-xs font-medium text-muted-foreground mb-1">Prerequisites</p>
                      {rb.prerequisites.map((p, i) => (
                        <motion.p key={i} initial={{ opacity: 0, x: -8 }} animate={{ opacity: 1, x: 0 }} transition={{ delay: i * 0.06 }} className="text-xs text-foreground flex items-center gap-1.5 py-0.5">
                          <CheckCircle2 className="w-3 h-3 text-claude-green" />{p}
                        </motion.p>
                      ))}
                    </div>
                  )}

                  {!executing ? (
                    <>
                      <div>
                        <p className="text-xs font-medium text-muted-foreground mb-2">Steps ({rb.steps.length})</p>
                        <div className="space-y-2">
                          {rb.steps.map((step, i) => (
                            <motion.div
                              key={step.id}
                              initial={{ opacity: 0, x: -8 }}
                              animate={{ opacity: 1, x: 0 }}
                              transition={{ delay: i * 0.06 }}
                              className="flex gap-3 items-start"
                            >
                              <div className="w-6 h-6 rounded-full bg-muted flex items-center justify-center shrink-0 text-[10px] font-mono font-medium">{i + 1}</div>
                              <div className="flex-1 pb-2 border-b border-border last:border-0">
                                <p className="text-xs font-medium">{step.label}</p>
                                <p className="text-[10px] text-muted-foreground">{step.description}</p>
                                <p className="text-[10px] text-muted-foreground mt-0.5">Expected: {step.expectedOutput}</p>
                              </div>
                            </motion.div>
                          ))}
                        </div>
                      </div>
                      <Button className="w-full gap-2" onClick={() => simulateExecution(rb)}>
                        <Play className="w-3.5 h-3.5" />Execute Runbook
                      </Button>
                    </>
                  ) : (
                    <div className="py-4">
                      <div className="flex items-center gap-2 mb-4">
                        <motion.div
                          animate={{ rotate: 360 }}
                          transition={{ duration: 2, repeat: Infinity, ease: 'linear' }}
                          className="w-5 h-5 rounded-full border-2 border-primary border-t-transparent"
                        />
                        <span className="text-sm font-medium">Executing...</span>
                      </div>
                      <ProgressNarration steps={execSteps} />
                    </div>
                  )}
                </div>
              </>
            )}
          </DialogContent>
        </Dialog>

        {/* Execution Report Dialog */}
        <Dialog open={!!report} onOpenChange={() => setSelectedReport(null)}>
          <DialogContent className="max-w-lg max-h-[80vh] overflow-y-auto">
            {report && (
              <>
                <DialogHeader>
                  <DialogTitle className="font-display">Execution Report</DialogTitle>
                  <p className="text-sm text-muted-foreground">{report.runbookName}</p>
                </DialogHeader>
                <div className="mt-4 space-y-3">
                  <div className="grid grid-cols-2 gap-2 text-xs">
                    <div><span className="text-muted-foreground">Started</span><p className="font-mono">{new Date(report.startedAt).toLocaleString()}</p></div>
                    {report.completedAt && <div><span className="text-muted-foreground">Completed</span><p className="font-mono">{new Date(report.completedAt).toLocaleString()}</p></div>}
                    {report.triggeredBy && <div><span className="text-muted-foreground">Triggered by</span><p>{report.triggeredBy}</p></div>}
                    <div><span className="text-muted-foreground">Status</span><p className="capitalize">{report.status}</p></div>
                  </div>
                  <div className="space-y-2 mt-4">
                    {report.steps.map((step, i) => {
                      const SIcon = stepStatusIcons[step.status] || AlertCircle;
                      const colors = step.status === 'complete' ? 'text-claude-green' : step.status === 'failed' ? 'text-destructive' : step.status === 'running' ? 'text-primary' : 'text-muted-foreground';
                      return (
                        <motion.div
                          key={step.stepId}
                          initial={{ opacity: 0, y: 4 }}
                          animate={{ opacity: 1, y: 0 }}
                          transition={{ delay: i * 0.06 }}
                          className="border border-border rounded-lg p-3"
                        >
                          <div className="flex items-center gap-2 mb-1">
                            <SIcon className={`w-3.5 h-3.5 ${colors}`} />
                            <span className="text-xs font-medium">{step.label}</span>
                            {step.duration && <span className="text-[10px] font-mono text-muted-foreground ml-auto">{step.duration}</span>}
                          </div>
                          {step.output && <p className="text-[10px] text-muted-foreground ml-5.5">{step.output}</p>}
                          {step.receipt && <p className="text-[10px] text-primary ml-5.5 mt-0.5">Receipt: {step.receipt}</p>}
                        </motion.div>
                      );
                    })}
                  </div>
                </div>
              </>
            )}
          </DialogContent>
        </Dialog>
      </PageTransition>
    </AppLayout>
  );
}
