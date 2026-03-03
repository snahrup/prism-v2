/**
 * useWindowMode — Window mode management (main, widget, bar, pin, theme).
 *
 * v2 adapter: Uses window.prism.window.setMode() instead of legacy
 * window.prism.setWidgetMode/setBarMode.
 */
import { useState, useCallback, useEffect } from 'react';

const IS_CHAT_WIDGET = new URLSearchParams(window.location.search).get('mode') === 'chat-widget';

export function useWindowMode() {
  const [widgetMode, setWidgetMode] = useState(IS_CHAT_WIDGET);
  const [widgetCollapsed, setWidgetCollapsed] = useState(IS_CHAT_WIDGET);
  const [barMode, setBarMode] = useState(false);
  const [barExpanded, setBarExpanded] = useState(false);
  const [isPinned, setIsPinned] = useState(false);
  const [theme, setTheme] = useState<'dark' | 'light'>('light');

  // Theme effect
  useEffect(() => {
    document.documentElement.classList.toggle('dark', theme === 'dark');
    document.documentElement.classList.toggle('light', theme === 'light');
  }, [theme]);

  const togglePin = useCallback(() => {
    const next = !isPinned;
    setIsPinned(next);
    // v2: no direct pin IPC yet, will be added when window management is wired
  }, [isPinned]);

  const toggleWidgetCollapse = useCallback(() => {
    const next = !widgetCollapsed;
    setWidgetCollapsed(next);
    window.prism.window.setWidgetExpanded(!next);
  }, [widgetCollapsed]);

  const exitWidgetMode = useCallback(() => {
    setWidgetMode(false);
    setWidgetCollapsed(false);
    window.prism.window.setMode('main');
  }, []);

  const enterWidgetMode = useCallback(() => {
    if (barMode) {
      setBarMode(false);
      setBarExpanded(false);
    }
    setWidgetMode(true);
    setWidgetCollapsed(true);
    window.prism.window.setMode('widget');
  }, [barMode]);

  const enterBarMode = useCallback(() => {
    if (widgetMode) {
      setWidgetMode(false);
      setWidgetCollapsed(false);
    }
    setBarMode(true);
    setBarExpanded(false);
    window.prism.window.setMode('bar');
  }, [widgetMode]);

  const exitBarMode = useCallback(() => {
    setBarMode(false);
    setBarExpanded(false);
    window.prism.window.setMode('main');
  }, []);

  const toggleBarExpand = useCallback(() => {
    setBarExpanded((prev) => !prev);
  }, []);

  return {
    widgetMode, widgetCollapsed, barMode, barExpanded, isPinned, theme,
    setTheme,
    togglePin, toggleWidgetCollapse,
    exitWidgetMode, enterWidgetMode,
    enterBarMode, exitBarMode, toggleBarExpand,
    IS_CHAT_WIDGET,
  } as const;
}
