import { useLocation, Link } from 'wouter';
import { useWorkspace } from '@/contexts/WorkspaceContext';
import { motion, AnimatePresence } from 'framer-motion';
import {
  LayoutDashboard, Clock, Lightbulb, BookOpen, ShieldCheck, Video,
  Mail, Columns3, FileText, Brain, BarChart3, Settings, Search,
  ChevronLeft, ChevronRight, Triangle, Code, HardDrive,
} from 'lucide-react';
import { useState, useEffect } from 'react';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from '@/components/ui/select';

// Activity indicators — simulate background processing on certain sections
const activityMap: Record<string, boolean> = {
  '/': true, '/timeline': true, '/insights': true, '/meetings': true,
  '/comms': true, '/jira': true,
};

// Badge counts for nav items
const badgeCounts: Record<string, number> = {
  '/approvals': 4, '/insights': 3, '/comms': 2,
};

const navSections = [
  {
    label: 'Overview',
    items: [
      { path: '/', icon: LayoutDashboard, label: 'Dashboard' },
      { path: '/timeline', icon: Clock, label: 'Timeline' },
      { path: '/insights', icon: Lightbulb, label: 'Insights' },
    ],
  },
  {
    label: 'Workflows',
    items: [
      { path: '/runbooks', icon: BookOpen, label: 'Runbooks' },
      { path: '/approvals', icon: ShieldCheck, label: 'Approvals' },
    ],
  },
  {
    label: 'Context',
    items: [
      { path: '/meetings', icon: Video, label: 'Meetings' },
      { path: '/comms', icon: Mail, label: 'Comms' },
      { path: '/jira', icon: Columns3, label: 'Jira' },
      { path: '/notion', icon: FileText, label: 'Notion' },
    ],
  },
  {
    label: 'System',
    items: [
      { path: '/reports', icon: BarChart3, label: 'Reports' },
      { path: '/memory', icon: Brain, label: 'Memory' },
      { path: '/settings', icon: Settings, label: 'Settings' },
      { path: '/files', icon: HardDrive, label: 'Files' },
      { path: '/api-docs', icon: Code, label: 'API Docs' },
    ],
  },
];

export default function AppSidebar() {
  const [location] = useLocation();
  const { current, all, setCurrent } = useWorkspace();
  const [collapsed, setCollapsed] = useState(false);

  return (
    <aside className={`${collapsed ? 'w-16' : 'w-56'} shrink-0 h-screen sticky top-0 flex flex-col bg-sidebar border-r border-sidebar-border transition-all duration-200`}>
      {/* Logo + workspace */}
      <div className="px-3 pt-4 pb-2">
        <div className="flex items-center gap-2 mb-3">
          <motion.div
            className="w-7 h-7 rounded-lg bg-primary flex items-center justify-center shrink-0"
            whileHover={{ scale: 1.05 }}
            whileTap={{ scale: 0.95 }}
          >
            <Triangle className="w-3.5 h-3.5 text-primary-foreground fill-primary-foreground" />
          </motion.div>
          <AnimatePresence>
            {!collapsed && (
              <motion.span
                initial={{ opacity: 0, x: -8 }}
                animate={{ opacity: 1, x: 0 }}
                exit={{ opacity: 0, x: -8 }}
                className="font-display font-semibold text-sm tracking-tight"
              >
                Prism
              </motion.span>
            )}
          </AnimatePresence>
        </div>
        <AnimatePresence>
          {!collapsed && (
            <motion.div
              initial={{ opacity: 0, height: 0 }}
              animate={{ opacity: 1, height: 'auto' }}
              exit={{ opacity: 0, height: 0 }}
              transition={{ duration: 0.15 }}
            >
              <Select value={current.id} onValueChange={setCurrent}>
                <SelectTrigger className="h-8 text-xs bg-sidebar-accent border-sidebar-border">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {all.map(w => (
                    <SelectItem key={w.id} value={w.id}>
                      <span className="flex items-center gap-2">
                        <span className="text-xs">{w.icon}</span>
                        <span>{w.name}</span>
                        {w.clientSafe && <span className="text-[10px] px-1 py-0 rounded bg-muted text-muted-foreground">safe</span>}
                      </span>
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </motion.div>
          )}
        </AnimatePresence>
      </div>

      {/* Navigation */}
      <nav className="flex-1 overflow-y-auto px-2 py-2 space-y-4">
        {navSections.map(section => (
          <div key={section.label}>
            <AnimatePresence>
              {!collapsed && (
                <motion.p
                  initial={{ opacity: 0 }}
                  animate={{ opacity: 1 }}
                  exit={{ opacity: 0 }}
                  className="px-2 mb-1 text-[10px] font-medium uppercase tracking-wider text-muted-foreground"
                >
                  {section.label}
                </motion.p>
              )}
            </AnimatePresence>
            <div className="space-y-0.5">
              {section.items.map(item => {
                const isActive = location === item.path || (item.path !== '/' && location.startsWith(item.path));
                const hasActivity = activityMap[item.path] && !isActive;
                const badgeCount = badgeCounts[item.path];

                const linkContent = (
                  <Link
                    key={item.path}
                    href={item.path}
                    className={`relative flex items-center gap-2.5 px-2.5 py-1.5 rounded-md text-sm transition-colors duration-150 ${
                      isActive
                        ? 'bg-sidebar-accent text-sidebar-accent-foreground font-medium'
                        : 'text-sidebar-foreground/70 hover:text-sidebar-foreground hover:bg-sidebar-accent/50'
                    }`}
                  >
                    <div className="relative">
                      <item.icon className={`w-4 h-4 shrink-0 ${isActive ? 'text-sidebar-primary' : ''}`} />
                      {/* Background activity dot */}
                      {hasActivity && (
                        <motion.div
                          className="absolute -top-0.5 -right-0.5 w-1.5 h-1.5 rounded-full bg-claude-green"
                          animate={{ opacity: [0.4, 1, 0.4] }}
                          transition={{ duration: 2, repeat: Infinity, ease: 'easeInOut' }}
                        />
                      )}
                    </div>
                    {!collapsed && <span>{item.label}</span>}
                    {!collapsed && badgeCount && (
                      <motion.span
                        initial={{ scale: 0 }}
                        animate={{ scale: 1 }}
                        className="ml-auto text-[10px] font-medium px-1.5 py-0.5 rounded-full bg-primary/10 text-primary"
                      >
                        {badgeCount}
                      </motion.span>
                    )}
                    {/* Active indicator bar */}
                    {isActive && (
                      <motion.div
                        layoutId="sidebar-active"
                        className="absolute left-0 top-1/2 -translate-y-1/2 w-0.5 h-4 rounded-full bg-sidebar-primary"
                        transition={{ type: 'spring', stiffness: 350, damping: 30 }}
                      />
                    )}
                  </Link>
                );

                if (collapsed) {
                  return (
                    <Tooltip key={item.path} delayDuration={0}>
                      <TooltipTrigger asChild>{linkContent}</TooltipTrigger>
                      <TooltipContent side="right" className="text-xs">
                        {item.label}
                        {badgeCount ? ` (${badgeCount})` : ''}
                      </TooltipContent>
                    </Tooltip>
                  );
                }
                return <div key={item.path}>{linkContent}</div>;
              })}
            </div>
          </div>
        ))}
      </nav>

      {/* Collapse toggle */}
      <div className="p-2 border-t border-sidebar-border">
        <motion.button
          onClick={() => setCollapsed(!collapsed)}
          className="w-full flex items-center justify-center gap-2 px-2 py-1.5 rounded-md text-xs text-muted-foreground hover:text-foreground hover:bg-sidebar-accent/50 transition-colors"
          whileTap={{ scale: 0.97 }}
        >
          {collapsed ? <ChevronRight className="w-4 h-4" /> : <><ChevronLeft className="w-4 h-4" /><span>Collapse</span></>}
        </motion.button>
      </div>
    </aside>
  );
}
