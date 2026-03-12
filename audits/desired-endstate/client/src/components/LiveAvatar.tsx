import { useState, useEffect } from 'react';
import { avatarState, relativeTime } from '@/lib/mock-data';
import type { AvatarStatus, SourceActivity } from '@/lib/mock-data';
import { motion, AnimatePresence } from 'framer-motion';
import { ChevronDown, ChevronUp, Zap, Pause, Play, MessageSquare, FileText, ListTodo, BookOpen, RotateCcw, Wifi, WifiOff, AlertCircle } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { toast } from 'sonner';

const statusLabels: Record<AvatarStatus, string> = {
  running: 'Running', idle: 'Idle', listening: 'Listening', meeting: 'In Meeting',
  drafting: 'Drafting', waiting: 'Waiting for Approval', paused: 'Paused', error: 'Error',
};

const statusColors: Record<AvatarStatus, string> = {
  running: 'bg-claude-green', idle: 'bg-muted-foreground', listening: 'bg-claude-blue',
  meeting: 'bg-primary', drafting: 'bg-amber-500', waiting: 'bg-amber-500',
  paused: 'bg-muted-foreground', error: 'bg-destructive',
};

const sourceStatusColors: Record<string, string> = {
  active: 'bg-claude-green', synced: 'bg-claude-blue', stale: 'bg-amber-500', error: 'bg-destructive',
};

export default function LiveAvatar() {
  const [expanded, setExpanded] = useState(false);
  const [state] = useState(avatarState);
  const [pulseIndex, setPulseIndex] = useState(0);

  // Simulate background activity — cycle through sources
  useEffect(() => {
    const interval = setInterval(() => {
      setPulseIndex(prev => (prev + 1) % state.currentSources.length);
    }, 3000);
    return () => clearInterval(interval);
  }, [state.currentSources.length]);

  const quickActions = [
    { icon: MessageSquare, label: 'Summarize', action: () => {
      toast.info('Generating summary...', { description: 'Analyzing 47 items across 8 sources' });
    }},
    { icon: FileText, label: 'Draft', action: () => {
      toast.info('Starting draft...', { description: 'Opening draft editor with context' });
    }},
    { icon: ListTodo, label: 'Create Task', action: () => {
      toast.info('Creating task...', { description: 'Pre-filling from current context' });
    }},
    { icon: BookOpen, label: 'Start Runbook', action: () => {
      toast.info('Opening runbook selector...', { description: '6 runbooks available' });
    }},
    { icon: Pause, label: 'Pause', action: () => {
      toast.info('Prism paused', { description: 'All background processing stopped. Click Resume to continue.' });
    }},
  ];

  const activeSources = state.currentSources.filter(s => s.status === 'active').length;
  const totalItems = state.currentSources.reduce((sum, s) => sum + s.itemsProcessed, 0);

  return (
    <div className="border-b border-border bg-card">
      {/* Compact bar */}
      <button
        onClick={() => setExpanded(!expanded)}
        className="w-full flex items-center gap-3 px-4 py-2.5 hover:bg-accent/50 transition-colors duration-150"
      >
        {/* Status dot with animated ring */}
        <div className="relative">
          <motion.div
            className={`w-2 h-2 rounded-full ${statusColors[state.status]}`}
            animate={state.status === 'running' ? { scale: [1, 1.2, 1] } : {}}
            transition={{ duration: 2, repeat: Infinity, ease: 'easeInOut' }}
          />
          {state.status === 'running' && (
            <motion.div
              className={`absolute inset-[-3px] rounded-full border ${statusColors[state.status].replace('bg-', 'border-')}`}
              animate={{ opacity: [0.5, 0, 0.5], scale: [1, 1.5, 1] }}
              transition={{ duration: 2, repeat: Infinity, ease: 'easeInOut' }}
            />
          )}
        </div>

        <div className="flex-1 text-left min-w-0">
          <div className="flex items-center gap-2">
            <motion.span
              key={state.status}
              initial={{ opacity: 0, y: -4 }}
              animate={{ opacity: 1, y: 0 }}
              className="text-xs font-medium text-foreground"
            >
              {statusLabels[state.status]}
            </motion.span>
            <span className="text-xs text-muted-foreground truncate">&middot; {state.focus}</span>
          </div>
        </div>

        {/* Source activity dots */}
        <div className="flex items-center gap-1 mr-2">
          {state.currentSources.slice(0, 6).map((src, idx) => (
            <motion.div
              key={src.source}
              className={`w-1.5 h-1.5 rounded-full ${sourceStatusColors[src.status]}`}
              animate={idx === pulseIndex ? { scale: [1, 1.6, 1], opacity: [0.6, 1, 0.6] } : { scale: 1, opacity: 0.5 }}
              transition={{ duration: 0.8 }}
              title={`${src.source}: ${src.status}`}
            />
          ))}
        </div>

        {/* Confidence bar */}
        <div className="flex items-center gap-1.5">
          <div className="w-16 h-1.5 rounded-full bg-muted overflow-hidden">
            <motion.div
              className="h-full rounded-full bg-primary"
              initial={{ width: 0 }}
              animate={{ width: `${state.confidence * 100}%` }}
              transition={{ duration: 1, ease: 'easeOut' }}
            />
          </div>
          <span className="text-[10px] font-mono text-muted-foreground w-7 text-right">{Math.round(state.confidence * 100)}%</span>
        </div>

        <motion.div
          animate={{ rotate: expanded ? 180 : 0 }}
          transition={{ duration: 0.2 }}
        >
          <ChevronDown className="w-3.5 h-3.5 text-muted-foreground" />
        </motion.div>
      </button>

      {/* Expanded detail */}
      <AnimatePresence>
        {expanded && (
          <motion.div
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: 'auto', opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
            transition={{ duration: 0.2, ease: 'easeInOut' }}
            className="overflow-hidden"
          >
            <div className="px-4 pb-3 space-y-3">
              {/* Confidence & Trigger */}
              <div className="grid grid-cols-2 gap-3 text-xs">
                <motion.div initial={{ opacity: 0, y: 4 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.05 }}>
                  <p className="text-muted-foreground mb-0.5">Confidence</p>
                  <p className="text-foreground leading-relaxed">{state.confidenceExplanation}</p>
                </motion.div>
                <motion.div initial={{ opacity: 0, y: 4 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.1 }}>
                  <p className="text-muted-foreground mb-0.5">Current Trigger</p>
                  <p className="text-foreground flex items-start gap-1 leading-relaxed"><Zap className="w-3 h-3 text-primary mt-0.5 shrink-0" />{state.triggerExplanation}</p>
                </motion.div>
              </div>

              {/* Source activity grid */}
              <motion.div initial={{ opacity: 0, y: 4 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.15 }}>
                <p className="text-[10px] font-medium text-muted-foreground mb-1.5">Active Sources ({activeSources}/{state.currentSources.length}) &middot; {totalItems} items processed</p>
                <div className="grid grid-cols-4 gap-1.5">
                  {state.currentSources.map((src, idx) => (
                    <motion.div
                      key={src.source}
                      initial={{ opacity: 0, scale: 0.9 }}
                      animate={{ opacity: 1, scale: 1 }}
                      transition={{ delay: 0.15 + idx * 0.03 }}
                      className="flex items-center gap-1.5 p-1.5 rounded-md bg-muted/50 text-[10px]"
                    >
                      <div className={`w-1.5 h-1.5 rounded-full shrink-0 ${sourceStatusColors[src.status]}`} />
                      <span className="truncate text-foreground">{src.source}</span>
                      <span className="text-muted-foreground ml-auto shrink-0">{src.itemsProcessed}</span>
                    </motion.div>
                  ))}
                </div>
              </motion.div>

              {/* Quick actions */}
              <motion.div
                initial={{ opacity: 0, y: 4 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ delay: 0.25 }}
                className="flex items-center gap-1.5 flex-wrap"
              >
                {quickActions.map((qa, idx) => (
                  <motion.div
                    key={qa.label}
                    initial={{ opacity: 0, scale: 0.9 }}
                    animate={{ opacity: 1, scale: 1 }}
                    transition={{ delay: 0.25 + idx * 0.04 }}
                    whileTap={{ scale: 0.95 }}
                  >
                    <Button variant="outline" size="sm" className="h-7 text-xs gap-1.5 bg-transparent" onClick={(e) => { e.stopPropagation(); qa.action(); }}>
                      <qa.icon className="w-3 h-3" />{qa.label}
                    </Button>
                  </motion.div>
                ))}
              </motion.div>

              <p className="text-[10px] font-mono text-muted-foreground">Last updated {relativeTime(state.lastUpdated)}</p>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
