import type { ReactNode } from 'react';
import AppSidebar from './AppSidebar';
import LiveAvatar from './LiveAvatar';
import { motion } from 'framer-motion';
import { Search, Command } from 'lucide-react';

interface AppLayoutProps {
  children: ReactNode;
  title?: string;
  subtitle?: string;
  actions?: ReactNode;
}

export default function AppLayout({ children, title, subtitle, actions }: AppLayoutProps) {
  return (
    <div className="flex h-screen overflow-hidden bg-background">
      <AppSidebar />
      <div className="flex-1 flex flex-col overflow-hidden">
        <LiveAvatar />
        {/* Page header */}
        {title && (
          <motion.div
            initial={{ opacity: 0, y: -4 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.2, ease: 'easeOut' }}
            className="px-6 pt-5 pb-3 flex items-start justify-between"
          >
            <div>
              <h1 className="text-xl font-display font-semibold tracking-tight text-foreground">{title}</h1>
              {subtitle && (
                <motion.p
                  initial={{ opacity: 0 }}
                  animate={{ opacity: 1 }}
                  transition={{ delay: 0.1 }}
                  className="text-sm text-muted-foreground mt-0.5"
                >
                  {subtitle}
                </motion.p>
              )}
            </div>
            <div className="flex items-center gap-2">
              {actions}
              <motion.button
                whileHover={{ scale: 1.02 }}
                whileTap={{ scale: 0.98 }}
                className="flex items-center gap-2 px-3 py-1.5 rounded-md border border-border bg-card text-xs text-muted-foreground hover:text-foreground hover:border-foreground/20 transition-colors"
                onClick={() => {
                  const event = new KeyboardEvent('keydown', { key: 'k', metaKey: true });
                  document.dispatchEvent(event);
                }}
              >
                <Search className="w-3.5 h-3.5" />
                <span>Search</span>
                <kbd className="ml-2 flex items-center gap-0.5 text-[10px] font-mono text-muted-foreground">
                  <Command className="w-2.5 h-2.5" />K
                </kbd>
              </motion.button>
            </div>
          </motion.div>
        )}
        {/* Page content */}
        <main className="flex-1 overflow-y-auto px-6 pb-6">
          {children}
        </main>
      </div>
    </div>
  );
}
