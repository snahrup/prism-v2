/**
 * useActions — Action cards and directive execution feedback.
 *
 * v2 adapter: Subscribes to agent bus messages for action cards
 * instead of dedicated onActionCard/onDirectiveResult channels.
 */
import { useState, useRef, useEffect, useCallback } from 'react';

export interface ActionCard {
  id: string;
  type: string;
  title: string;
  description: string;
  risk: string;
  payload: unknown;
  timestamp: number;
  status: 'pending' | 'approved' | 'rejected';
}

export interface DirectiveToast {
  id: string;
  directive: string;
  success: boolean;
  detail: string;
  timestamp: number;
}

interface UseActionsOpts {
  addSuggestion: (text: string) => void;
  addChatResponse: (text: string) => void;
  addChatMessage: (msg: { id: string; role: 'system'; content: string; timestamp: number; source?: string }) => void;
}

function mkId(prefix = 'dir'): string {
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
}

export function useActions({ addSuggestion, addChatResponse, addChatMessage }: UseActionsOpts) {
  const [actionCards, setActionCards] = useState<ActionCard[]>([]);
  const [directiveToasts, setDirectiveToasts] = useState<DirectiveToast[]>([]);

  const actionCardsRef = useRef(actionCards);
  useEffect(() => { actionCardsRef.current = actionCards; }, [actionCards]);

  const getActionCardsRef = useCallback(() => actionCardsRef.current, []);

  // v2: Subscribe to agent bus messages for action-related events
  useEffect(() => {
    const disposers = [
      window.prism.agents.onMessage((msg: unknown) => {
        const m = msg as Record<string, unknown>;

        // Action card from agent bus
        if (m.type === 'action:card') {
          const data = m.card as ActionCard;
          if (data.type === 'nexus-message' || data.type === 'nexus-memory') return;

          setActionCards((prev) => [...prev, { ...data, status: 'pending' as const }]);
          const riskLabel = data.risk === 'critical' ? 'CRITICAL' : data.risk === 'high' ? 'HIGH' : data.risk;
          const inlineMsg = `[ACTION PENDING] ${data.title}\n${data.description}\nRisk: ${riskLabel} -- Reply "approve" or "reject"`;
          addChatResponse(inlineMsg);
          addSuggestion(inlineMsg);
        }

        // Directive execution result
        if (m.type === 'directive:result') {
          const data = m as { success?: boolean; directive?: string; detail?: string };
          const status = data.success ? 'SUCCESS' : 'FAIL';
          const inlineDirective = `[DIRECTIVE:${status}:${data.directive || 'unknown'}] ${data.detail || ''}`;
          addChatResponse(inlineDirective);
          addSuggestion(inlineDirective);
          addChatMessage({
            id: mkId('msg-dir'),
            role: 'system' as const,
            content: inlineDirective,
            timestamp: Date.now(),
            source: 'directive',
          });

          const toast: DirectiveToast = {
            id: mkId(),
            directive: data.directive || 'unknown',
            success: !!data.success,
            detail: data.detail || '',
            timestamp: Date.now(),
          };
          setDirectiveToasts((prev) => [...prev.slice(-4), toast]);
          setTimeout(() => {
            setDirectiveToasts((prev) => prev.filter((t) => t.id !== toast.id));
          }, data.success ? 3000 : 6000);
        }
      }),
    ];

    return () => disposers.forEach((d) => d());
  }, [addSuggestion, addChatResponse, addChatMessage]);

  const handleApproveAction = useCallback(async (id: string) => {
    setActionCards((prev) => prev.map((c) => (c.id === id ? { ...c, status: 'approved' as const } : c)));
  }, []);

  const handleRejectAction = useCallback(async (id: string) => {
    setActionCards((prev) => prev.map((c) => (c.id === id ? { ...c, status: 'rejected' as const } : c)));
  }, []);

  return {
    actionCards, setActionCards,
    directiveToasts, setDirectiveToasts,
    getActionCardsRef,
    handleApproveAction, handleRejectAction,
  } as const;
}
