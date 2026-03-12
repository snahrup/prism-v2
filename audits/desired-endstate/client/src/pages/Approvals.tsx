import { useState } from 'react';
import AppLayout from '@/components/AppLayout';
import { useWorkspace } from '@/contexts/WorkspaceContext';
import { approvalQueue, relativeTime, type ApprovalItem } from '@/lib/mock-data';
import { Card, CardContent } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  PageTransition, StaggerList, StaggerItem, FadeIn, SourceBadge,
  motion, AnimatePresence,
} from '@/components/motion';
import {
  Mail, Columns3, Calendar, MessageSquare, FileText, Trash2,
  CheckCircle2, XCircle, Clock, Edit, Eye, Shield,
} from 'lucide-react';
import { toast } from 'sonner';

const typeIcons: Record<string, typeof Mail> = { email: Mail, jira: Columns3, calendar: Calendar, comment: MessageSquare, form: FileText, destructive: Trash2, slack: MessageSquare, notion: FileText };
const riskColors: Record<string, string> = {
  low: 'bg-claude-green/10 text-claude-green border-claude-green/20',
  medium: 'bg-amber-50 text-amber-700 border-amber-200 dark:bg-amber-900/20 dark:text-amber-400 dark:border-amber-700',
  high: 'bg-destructive/10 text-destructive border-destructive/20',
};

export default function Approvals() {
  const { current } = useWorkspace();
  const [items, setItems] = useState(approvalQueue);
  const [dismissedIds, setDismissedIds] = useState<Set<string>>(new Set());
  const filtered = items.filter(a => current.id === 'personal' || a.workspace === current.id);
  const pending = filtered.filter(a => a.status === 'pending' && !dismissedIds.has(a.id));
  const resolved = filtered.filter(a => a.status !== 'pending' || dismissedIds.has(a.id));

  const handleAction = (id: string, action: 'approved' | 'rejected' | 'deferred') => {
    // Optimistic: dismiss card immediately with animation
    setDismissedIds(prev => new Set(prev).add(id));
    // Then update state after animation
    setTimeout(() => {
      setItems(prev => prev.map(item => item.id === id ? { ...item, status: action } : item));
      const item = items.find(i => i.id === id);
      const messages: Record<string, string> = {
        approved: `Approved: ${item?.action || 'Action'}`,
        rejected: `Rejected: ${item?.action || 'Action'}`,
        deferred: `Deferred: ${item?.action || 'Action'}`,
      };
      const descriptions: Record<string, string> = {
        approved: item?.target || '',
        rejected: 'This action has been blocked.',
        deferred: 'Moved to deferred queue for later review.',
      };
      toast[action === 'rejected' ? 'error' : 'success'](messages[action], { description: descriptions[action] });
    }, 350);
  };

  return (
    <AppLayout title="Approval Queue" subtitle={`${pending.length} pending actions requiring your review`}>
      <PageTransition>
        {/* Summary strip */}
        <FadeIn delay={0.05}>
          <div className="flex items-center gap-4 mb-4 p-3 rounded-lg bg-card border border-border">
            <div className="flex items-center gap-2">
              <Shield className="w-4 h-4 text-primary" />
              <span className="text-xs font-medium">Safety Gate</span>
            </div>
            <div className="flex items-center gap-3 text-[10px]">
              <span className="flex items-center gap-1">
                <span className="w-2 h-2 rounded-full bg-destructive" />
                High risk: {filtered.filter(i => i.risk === 'high' && i.status === 'pending').length}
              </span>
              <span className="flex items-center gap-1">
                <span className="w-2 h-2 rounded-full bg-amber-500" />
                Medium: {filtered.filter(i => i.risk === 'medium' && i.status === 'pending').length}
              </span>
              <span className="flex items-center gap-1">
                <span className="w-2 h-2 rounded-full bg-claude-green" />
                Low: {filtered.filter(i => i.risk === 'low' && i.status === 'pending').length}
              </span>
            </div>
            <div className="flex-1" />
            <span className="text-[10px] text-muted-foreground">
              {resolved.filter(r => r.status === 'approved').length} approved &middot; {resolved.filter(r => r.status === 'rejected').length} rejected
            </span>
          </div>
        </FadeIn>

        {pending.length === 0 ? (
          <FadeIn className="text-center py-16">
            <motion.div
              initial={{ scale: 0.8 }}
              animate={{ scale: 1 }}
              transition={{ type: 'spring', stiffness: 200, damping: 15 }}
            >
              <CheckCircle2 className="w-12 h-12 text-claude-green mx-auto mb-3" />
            </motion.div>
            <p className="text-lg font-display font-medium">All clear</p>
            <p className="text-sm text-muted-foreground mt-1">No pending approvals at the moment</p>
          </FadeIn>
        ) : (
          <AnimatePresence mode="popLayout">
            {pending.map((item, idx) => {
              const Icon = typeIcons[item.type] || FileText;
              return (
                <motion.div
                  key={item.id}
                  layout
                  initial={{ opacity: 0, y: 12 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, x: -100, height: 0, marginBottom: 0, transition: { duration: 0.3 } }}
                  transition={{ delay: idx * 0.05, duration: 0.25 }}
                  className="mb-3"
                >
                  <Card className="bg-card border-border">
                    <CardContent className="p-4">
                      <div className="flex items-start gap-3">
                        <div className="w-8 h-8 rounded-lg bg-muted flex items-center justify-center shrink-0">
                          <Icon className="w-4 h-4 text-muted-foreground" />
                        </div>
                        <div className="flex-1 min-w-0">
                          <div className="flex items-center gap-2 flex-wrap mb-1">
                            <span className="text-sm font-medium">{item.action}</span>
                            <Badge className={`text-[10px] h-5 px-1.5 border ${riskColors[item.risk]}`}>{item.risk} risk</Badge>
                            <SourceBadge source={item.type} />
                            <span className="text-[10px] font-mono text-muted-foreground">{relativeTime(item.timestamp)}</span>
                          </div>
                          <p className="text-xs text-muted-foreground mb-1">{item.target}</p>
                          <div className="bg-muted/50 rounded-md p-3 text-xs text-foreground/80 mb-2 border border-border/50 leading-relaxed">
                            {item.preview}
                          </div>
                          {item.reasoning && (
                            <p className="text-[10px] text-muted-foreground mb-2 italic">Reasoning: {item.reasoning}</p>
                          )}
                          <div className="flex items-center gap-2 mb-3 flex-wrap">
                            {item.evidence.length > 0 && (
                              <span className="text-[10px] text-primary flex items-center gap-0.5">
                                <Eye className="w-2.5 h-2.5" />{item.evidence.length} evidence linked
                              </span>
                            )}
                          </div>
                          <div className="flex gap-2 flex-wrap">
                            <Button size="sm" className="h-7 text-xs gap-1.5" onClick={() => handleAction(item.id, 'approved')}>
                              <CheckCircle2 className="w-3 h-3" />Approve
                            </Button>
                            <Button size="sm" variant="outline" className="h-7 text-xs gap-1.5 bg-transparent" onClick={() => toast.info('Opening editor...', { description: 'Edit the draft before approving' })}>
                              <Edit className="w-3 h-3" />Approve with Edits
                            </Button>
                            <Button size="sm" variant="outline" className="h-7 text-xs gap-1.5 bg-transparent text-destructive hover:text-destructive" onClick={() => handleAction(item.id, 'rejected')}>
                              <XCircle className="w-3 h-3" />Reject
                            </Button>
                            <Button size="sm" variant="ghost" className="h-7 text-xs gap-1.5" onClick={() => handleAction(item.id, 'deferred')}>
                              <Clock className="w-3 h-3" />Defer
                            </Button>
                          </div>
                        </div>
                      </div>
                    </CardContent>
                  </Card>
                </motion.div>
              );
            })}
          </AnimatePresence>
        )}

        {resolved.length > 0 && (
          <FadeIn delay={0.3} className="mt-8">
            <h2 className="text-sm font-display font-semibold mb-3 text-muted-foreground">Resolved ({resolved.length})</h2>
            <StaggerList className="space-y-2">
              {resolved.map(item => (
                <StaggerItem key={item.id}>
                  <Card className="bg-card border-border opacity-60">
                    <CardContent className="p-3 flex items-center justify-between">
                      <div className="flex items-center gap-2">
                        {item.status === 'approved' ? <CheckCircle2 className="w-3.5 h-3.5 text-claude-green" /> : item.status === 'rejected' ? <XCircle className="w-3.5 h-3.5 text-destructive" /> : <Clock className="w-3.5 h-3.5 text-muted-foreground" />}
                        <span className="text-xs">{item.action} &mdash; {item.target}</span>
                      </div>
                      <Badge variant="outline" className="text-[10px] h-4 px-1.5 capitalize">{item.status}</Badge>
                    </CardContent>
                  </Card>
                </StaggerItem>
              ))}
            </StaggerList>
          </FadeIn>
        )}
      </PageTransition>
    </AppLayout>
  );
}
