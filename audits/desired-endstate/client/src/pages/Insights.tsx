import { useState } from 'react';
import AppLayout from '@/components/AppLayout';
import { useWorkspace } from '@/contexts/WorkspaceContext';
import { insights, categoryLabels, categoryColors, relativeTime, type InsightCategory } from '@/lib/mock-data';
import { Card, CardContent } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  PageTransition, StaggerList, StaggerItem, Collapse, SourceBadge,
  FadeIn, HoverCard, motion,
} from '@/components/motion';
import { Lightbulb, ArrowRight, BookOpen, ShieldCheck, ChevronDown, ChevronUp, Eye, Repeat } from 'lucide-react';
import { toast } from 'sonner';

export default function Insights() {
  const { current } = useWorkspace();
  const [filter, setFilter] = useState<InsightCategory | 'all'>('all');
  const [expandedId, setExpandedId] = useState<string | null>(null);

  const all = insights.filter(i => current.id === 'personal' || i.workspace === current.id);
  const filtered = all.filter(i => filter === 'all' || i.category === filter);

  const categories: (InsightCategory | 'all')[] = ['all', 'follow-up', 'risk', 'contradiction', 'bottleneck', 'relationship', 'focus-drift', 'process', 'pattern', 'behavioral', 'strategic'];

  // Count per category
  const counts: Record<string, number> = { all: all.length };
  all.forEach(i => { counts[i.category] = (counts[i.category] || 0) + 1; });

  return (
    <AppLayout title="Insights" subtitle={`${all.length} evidence-backed recommendations and observations`}>
      <PageTransition>
        {/* Summary strip */}
        <FadeIn delay={0.05}>
          <div className="flex items-center gap-4 mb-4 p-3 rounded-lg bg-card border border-border">
            <div className="flex items-center gap-2">
              <Lightbulb className="w-4 h-4 text-primary" />
              <span className="text-xs font-medium">Impact Distribution</span>
            </div>
            <div className="flex items-center gap-3 text-[10px]">
              <span className="flex items-center gap-1">
                <span className="w-2 h-2 rounded-full bg-destructive" />
                High: {all.filter(i => i.impact === 'high').length}
              </span>
              <span className="flex items-center gap-1">
                <span className="w-2 h-2 rounded-full bg-amber-500" />
                Medium: {all.filter(i => i.impact === 'medium').length}
              </span>
              <span className="flex items-center gap-1">
                <span className="w-2 h-2 rounded-full bg-muted-foreground" />
                Low: {all.filter(i => i.impact === 'low').length}
              </span>
            </div>
            <div className="flex-1" />
            <span className="text-[10px] text-muted-foreground">
              {all.filter(i => i.requiresApproval).length} need approval
            </span>
          </div>
        </FadeIn>

        {/* Filter bar */}
        <FadeIn delay={0.1}>
          <div className="flex gap-1.5 mb-4 flex-wrap">
            {categories.filter(c => c === 'all' || counts[c]).map(c => (
              <Button
                key={c}
                variant={filter === c ? 'default' : 'outline'}
                size="sm"
                className="h-7 text-xs bg-transparent data-[active=true]:bg-primary data-[active=true]:text-primary-foreground"
                data-active={filter === c}
                onClick={() => setFilter(c)}
              >
                {c === 'all' ? 'All' : categoryLabels[c as InsightCategory]}
                <span className="ml-1 text-[10px] opacity-60">{counts[c] || 0}</span>
              </Button>
            ))}
          </div>
        </FadeIn>

        {/* Insights list */}
        <StaggerList className="space-y-3">
          {filtered.map(insight => {
            const isExpanded = expandedId === insight.id;
            return (
              <StaggerItem key={insight.id}>
                <HoverCard>
                  <Card className="bg-card border-border">
                    <CardContent className="p-4">
                      <div className="flex items-start gap-3">
                        <motion.div
                          animate={{ rotate: isExpanded ? 15 : 0 }}
                          transition={{ duration: 0.2 }}
                        >
                          <Lightbulb className={`w-4 h-4 mt-0.5 shrink-0 ${categoryColors[insight.category]}`} />
                        </motion.div>
                        <div className="flex-1 min-w-0">
                          <div className="flex items-start justify-between gap-2">
                            <div>
                              <p className="text-sm font-medium">{insight.summary}</p>
                              <div className="flex items-center gap-2 mt-1.5 flex-wrap">
                                <span className={`text-[10px] font-medium ${categoryColors[insight.category]}`}>{categoryLabels[insight.category]}</span>
                                <Badge variant={insight.impact === 'high' ? 'destructive' : insight.impact === 'medium' ? 'secondary' : 'outline'} className="text-[10px] h-4 px-1.5">{insight.impact}</Badge>
                                <span className="text-[10px] font-mono text-muted-foreground">{relativeTime(insight.timestamp)}</span>
                                {insight.sourceTypes && insight.sourceTypes.map(s => (
                                  <SourceBadge key={s} source={s} />
                                ))}
                                {insight.patternFrequency && (
                                  <span className="text-[10px] text-muted-foreground flex items-center gap-0.5">
                                    <Repeat className="w-2.5 h-2.5" />{insight.patternFrequency}
                                  </span>
                                )}
                                {insight.evidenceIds.length > 0 && (
                                  <span className="text-[10px] text-primary flex items-center gap-0.5">
                                    <Eye className="w-2.5 h-2.5" />{insight.evidenceIds.length} evidence
                                  </span>
                                )}
                              </div>
                            </div>
                            <motion.button
                              whileTap={{ scale: 0.9 }}
                              onClick={() => setExpandedId(isExpanded ? null : insight.id)}
                              className="p-1 rounded hover:bg-accent"
                            >
                              {isExpanded ? <ChevronUp className="w-4 h-4 text-muted-foreground" /> : <ChevronDown className="w-4 h-4 text-muted-foreground" />}
                            </motion.button>
                          </div>

                          <Collapse open={isExpanded}>
                            <div className="mt-3 space-y-3 pt-3 border-t border-border">
                              <div>
                                <p className="text-xs font-medium text-muted-foreground mb-2">Recommended Actions</p>
                                <div className="space-y-2">
                                  {insight.recommendedActions.map((action, i) => (
                                    <motion.div
                                      key={i}
                                      initial={{ opacity: 0, x: -8 }}
                                      animate={{ opacity: 1, x: 0 }}
                                      transition={{ delay: i * 0.08 }}
                                      className="flex items-start gap-2 text-xs"
                                    >
                                      <ArrowRight className="w-3 h-3 text-primary shrink-0 mt-0.5" />
                                      <span>{action}</span>
                                    </motion.div>
                                  ))}
                                </div>
                              </div>
                              <div className="flex gap-2 flex-wrap">
                                {insight.requiresApproval && (
                                  <Button size="sm" className="h-7 text-xs gap-1.5" onClick={() => toast.success('Sent to Approval Queue', { description: insight.summary })}>
                                    <ShieldCheck className="w-3 h-3" />Send to Approvals
                                  </Button>
                                )}
                                {insight.convertToRunbook && (
                                  <Button size="sm" variant="outline" className="h-7 text-xs gap-1.5 bg-transparent" onClick={() => toast.success('Converting to runbook...', { description: 'Runbook will appear in the Runbooks page' })}>
                                    <BookOpen className="w-3 h-3" />Convert to Runbook
                                  </Button>
                                )}
                                <Button size="sm" variant="outline" className="h-7 text-xs bg-transparent" onClick={() => toast.info('Insight dismissed', { description: 'You can find it in the archive' })}>
                                  Dismiss
                                </Button>
                              </div>
                            </div>
                          </Collapse>
                        </div>
                      </div>
                    </CardContent>
                  </Card>
                </HoverCard>
              </StaggerItem>
            );
          })}
        </StaggerList>

        {filtered.length === 0 && (
          <FadeIn className="text-center py-16">
            <Lightbulb className="w-8 h-8 text-muted-foreground mx-auto mb-2" />
            <p className="text-sm text-muted-foreground">No insights match this filter.</p>
          </FadeIn>
        )}
      </PageTransition>
    </AppLayout>
  );
}
