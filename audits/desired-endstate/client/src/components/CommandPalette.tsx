import { useEffect, useState } from 'react';
import { useLocation } from 'wouter';
import { CommandDialog, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList, CommandSeparator } from '@/components/ui/command';
import {
  LayoutDashboard, Clock, Lightbulb, BookOpen, ShieldCheck, Video,
  Mail, Columns3, FileText, Brain, BarChart3, Settings, Search,
  MessageSquare, Play, Pause, Zap, Code, RefreshCw, Download,
  Send, Eye, Moon, Sun, AlertCircle,
} from 'lucide-react';
import { toast } from 'sonner';

const navItems = [
  { label: 'Dashboard', path: '/', icon: LayoutDashboard, description: 'Overview and intelligence fusion' },
  { label: 'Timeline', path: '/timeline', icon: Clock, description: 'Unified event timeline' },
  { label: 'Insights', path: '/insights', icon: Lightbulb, description: 'AI-generated insights and patterns' },
  { label: 'Runbooks', path: '/runbooks', icon: BookOpen, description: 'Repeatable workflows' },
  { label: 'Approvals', path: '/approvals', icon: ShieldCheck, description: 'Pending actions queue' },
  { label: 'Meetings', path: '/meetings', icon: Video, description: 'Meeting center with live assist' },
  { label: 'Comms', path: '/comms', icon: Mail, description: 'Email and Slack communications' },
  { label: 'Jira', path: '/jira', icon: Columns3, description: 'Sprint boards and tickets' },
  { label: 'Notion', path: '/notion', icon: FileText, description: 'Documents and wikis' },
  { label: 'Reports', path: '/reports', icon: BarChart3, description: 'Weekly status reports' },
  { label: 'Memory', path: '/memory', icon: Brain, description: 'Facts, decisions, patterns' },
  { label: 'Settings', path: '/settings', icon: Settings, description: 'Configuration and integrations' },
  { label: 'API Docs', path: '/api-docs', icon: Code, description: 'API contract documentation' },
];

const quickActions = [
  { label: 'Summarize current context', icon: MessageSquare, action: () => toast.info('Generating summary...', { description: 'Analyzing 47 items across 8 sources' }) },
  { label: 'Start a runbook', icon: Play, action: () => toast.info('Opening runbook selector...', { description: '6 runbooks available' }) },
  { label: 'Pause Prism', icon: Pause, action: () => toast.info('Prism paused', { description: 'All background processing stopped' }) },
  { label: 'Resume Prism', icon: Zap, action: () => toast.success('Prism resumed', { description: 'Background processing restarted' }) },
  { label: 'Generate weekly report', icon: BarChart3, action: () => toast.info('Generating report...', { description: 'Compiling data from all sources' }) },
  { label: 'Regenerate weekly report', icon: RefreshCw, action: () => toast.info('Regenerating...', { description: 'Refreshing with latest data' }) },
  { label: 'Export report as PDF', icon: Download, action: () => toast.success('Exported as PDF', { description: 'Download starting...' }) },
  { label: 'Send report for review', icon: Send, action: () => toast.success('Sent to approval queue', { description: 'Your manager will review' }) },
  { label: 'Check all source connections', icon: Eye, action: () => toast.info('Checking connections...', { description: '8 sources being verified' }) },
  { label: 'Force sync all sources', icon: RefreshCw, action: () => toast.info('Syncing all sources...', { description: 'This may take a few moments' }) },
];

export default function CommandPalette() {
  const [open, setOpen] = useState(false);
  const [, setLocation] = useLocation();

  useEffect(() => {
    const down = (e: KeyboardEvent) => {
      if (e.key === 'k' && (e.metaKey || e.ctrlKey)) {
        e.preventDefault();
        setOpen(o => !o);
      }
    };
    document.addEventListener('keydown', down);
    return () => document.removeEventListener('keydown', down);
  }, []);

  return (
    <CommandDialog open={open} onOpenChange={setOpen}>
      <CommandInput placeholder="Search pages, actions, or ask Prism..." />
      <CommandList>
        <CommandEmpty>
          <div className="py-6 text-center">
            <AlertCircle className="w-8 h-8 text-muted-foreground mx-auto mb-2" />
            <p className="text-sm text-muted-foreground">No results found</p>
            <p className="text-xs text-muted-foreground mt-1">Try a different search term</p>
          </div>
        </CommandEmpty>
        <CommandGroup heading="Navigation">
          {navItems.map(item => (
            <CommandItem key={item.path} onSelect={() => { setLocation(item.path); setOpen(false); }}>
              <item.icon className="mr-2 h-4 w-4 shrink-0" />
              <div className="flex-1 min-w-0">
                <span>{item.label}</span>
                <span className="ml-2 text-xs text-muted-foreground">{item.description}</span>
              </div>
            </CommandItem>
          ))}
        </CommandGroup>
        <CommandSeparator />
        <CommandGroup heading="Quick Actions">
          {quickActions.map(item => (
            <CommandItem key={item.label} onSelect={() => { item.action(); setOpen(false); }}>
              <item.icon className="mr-2 h-4 w-4 shrink-0" />
              <span>{item.label}</span>
            </CommandItem>
          ))}
        </CommandGroup>
      </CommandList>
    </CommandDialog>
  );
}
