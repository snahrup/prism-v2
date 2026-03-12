import { useState } from 'react';
import AppLayout from '@/components/AppLayout';
import { useWorkspace } from '@/contexts/WorkspaceContext';
import { weeklyReport } from '@/lib/mock-data';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import {
  PageTransition, StaggerList, StaggerItem, FadeIn, AnimatedCounter,
  ProgressNarration, motion,
} from '@/components/motion';
import { CheckCircle2, Clock, AlertTriangle, AlertCircle, ArrowRight, Download, RefreshCw, Send, TrendingUp, TrendingDown, Minus } from 'lucide-react';
import { toast } from 'sonner';

const trendIcons: Record<string, typeof TrendingUp> = { up: TrendingUp, down: TrendingDown, flat: Minus };
const trendColors: Record<string, string> = { up: 'text-claude-green', down: 'text-destructive', flat: 'text-muted-foreground' };

export default function Reports() {
  const { current } = useWorkspace();
  const report = weeklyReport;
  const [regenerating, setRegenerating] = useState(false);
  const [regenSteps, setRegenSteps] = useState<{ label: string; status: 'pending' | 'running' | 'complete' }[]>([]);

  const sections = [
    { title: 'Completed', icon: CheckCircle2, color: 'text-claude-green', borderColor: 'border-l-claude-green', items: report.completed },
    { title: 'In Progress', icon: Clock, color: 'text-claude-blue', borderColor: 'border-l-claude-blue', items: report.inProgress },
    { title: 'Blocked', icon: AlertTriangle, color: 'text-destructive', borderColor: 'border-l-destructive', items: report.blocked },
    { title: 'Risks', icon: AlertCircle, color: 'text-amber-600 dark:text-amber-400', borderColor: 'border-l-amber-500', items: report.risks },
    { title: 'Next Week', icon: ArrowRight, color: 'text-primary', borderColor: 'border-l-primary', items: report.nextWeek },
  ];

  const simulateRegeneration = () => {
    setRegenerating(true);
    const steps = [
      { label: 'Scanning Jira sprint data...', status: 'running' as const },
      { label: 'Analyzing meeting decisions...', status: 'pending' as const },
      { label: 'Cross-referencing email threads...', status: 'pending' as const },
      { label: 'Compiling weekly metrics...', status: 'pending' as const },
      { label: 'Generating report sections...', status: 'pending' as const },
    ];
    setRegenSteps([...steps]);
    let idx = 0;
    const interval = setInterval(() => {
      idx++;
      if (idx >= steps.length) {
        clearInterval(interval);
        setRegenerating(false);
        toast.success('Report regenerated', { description: 'Updated with latest data from all sources' });
        return;
      }
      setRegenSteps(prev => prev.map((s, i) => ({
        ...s,
        status: i < idx ? 'complete' : i === idx ? 'running' : 'pending',
      })));
    }, 700);
  };

  return (
    <AppLayout
      title="Weekly Status Report"
      subtitle={`Week of ${new Date(report.weekOf).toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' })}`}
      actions={
        <div className="flex gap-2">
          <Button variant="outline" size="sm" className="h-7 text-xs gap-1.5 bg-transparent" onClick={simulateRegeneration} disabled={regenerating}>
            <RefreshCw className={`w-3 h-3 ${regenerating ? 'animate-spin' : ''}`} />Regenerate
          </Button>
          <Button variant="outline" size="sm" className="h-7 text-xs gap-1.5 bg-transparent" onClick={() => toast.success('Exported as PDF', { description: 'Download starting...' })}>
            <Download className="w-3 h-3" />Export
          </Button>
          <Button size="sm" className="h-7 text-xs gap-1.5" onClick={() => toast.success('Sent to approval queue', { description: 'Your manager will review the report' })}>
            <Send className="w-3 h-3" />Send for Review
          </Button>
        </div>
      }
    >
      <PageTransition>
        <div className="max-w-3xl space-y-6">
          {/* Regeneration progress */}
          {regenerating && (
            <FadeIn>
              <Card className="bg-card border-primary/20">
                <CardContent className="p-4">
                  <div className="flex items-center gap-2 mb-3">
                    <motion.div
                      animate={{ rotate: 360 }}
                      transition={{ duration: 2, repeat: Infinity, ease: 'linear' }}
                      className="w-4 h-4 rounded-full border-2 border-primary border-t-transparent"
                    />
                    <span className="text-xs font-medium">Regenerating report...</span>
                  </div>
                  <ProgressNarration steps={regenSteps} />
                </CardContent>
              </Card>
            </FadeIn>
          )}

          {/* Metrics row */}
          {report.metrics && report.metrics.length > 0 && (
            <FadeIn delay={0.05}>
              <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
                {report.metrics.map((metric, idx) => {
                  const TIcon = trendIcons[metric.trend] || Minus;
                  return (
                    <motion.div
                      key={metric.label}
                      initial={{ opacity: 0, y: 8 }}
                      animate={{ opacity: 1, y: 0 }}
                      transition={{ delay: idx * 0.06 }}
                    >
                      <Card className="bg-card border-border">
                        <CardContent className="p-3">
                          <p className="text-[10px] text-muted-foreground mb-1">{metric.label}</p>
                          <p className="text-lg font-display font-semibold">{metric.value}</p>
                          <div className={`flex items-center gap-1 text-[10px] mt-0.5 ${trendColors[metric.trend]}`}>
                            <TIcon className="w-2.5 h-2.5" />
                            <span>{metric.change}</span>
                          </div>
                        </CardContent>
                      </Card>
                    </motion.div>
                  );
                })}
              </div>
            </FadeIn>
          )}

          {/* Report sections */}
          <StaggerList className="space-y-4">
            {sections.map(section => (
              <StaggerItem key={section.title}>
                <Card className="bg-card border-border">
                  <CardHeader className="pb-2">
                    <CardTitle className="text-sm font-display font-semibold flex items-center gap-2">
                      <section.icon className={`w-4 h-4 ${section.color}`} />
                      {section.title}
                      <span className="text-[10px] font-mono text-muted-foreground font-normal">({section.items.length})</span>
                    </CardTitle>
                  </CardHeader>
                  <CardContent className="pt-0">
                    <div className="space-y-1.5">
                      {section.items.map((item, i) => (
                        <motion.div
                          key={i}
                          initial={{ opacity: 0, x: -8 }}
                          animate={{ opacity: 1, x: 0 }}
                          transition={{ delay: i * 0.04 }}
                          className={`text-sm pl-3 py-1 border-l-2 ${section.borderColor} leading-relaxed`}
                        >
                          {item}
                        </motion.div>
                      ))}
                    </div>
                  </CardContent>
                </Card>
              </StaggerItem>
            ))}
          </StaggerList>

          {report.evidenceLinks.length > 0 && (
            <FadeIn delay={0.5} className="text-xs text-muted-foreground">
              <p className="font-medium mb-1">Evidence Sources</p>
              <p>{report.evidenceLinks.length} evidence items linked to this report across Jira, meetings, emails, and Notion.</p>
            </FadeIn>
          )}
        </div>
      </PageTransition>
    </AppLayout>
  );
}
