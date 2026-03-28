# Prism v2: SOUL.md Self-Identity + memU Hierarchical Memory

**Spec ID**: PRISM-SOUL-001
**Date**: 2026-03-18
**Author**: Steve Nahrup
**Inspired by**: [Conway Research / Automaton](https://github.com/Conway-Research/automaton) (SOUL.md pattern) + [NevaMind-AI / memU](https://github.com/NevaMind-AI/memU) (hierarchical proactive memory)
**Status**: Draft — ready for implementation

---

## Problem Statement

Prism v2's memory-agent runs on a 5-minute consolidation cycle with 15 memory blocks, importance scoring, and temporal decay. This is solid infrastructure. But two things are missing:

1. **No self-model** — the memory-agent knows facts about Steve and projects, but has no coherent self-portrait. It can't answer "what am I good at?" or "what mistakes have I made?" Context is assembled reactively from scattered blocks rather than from a curated identity document.

2. **Flat memory hierarchy** — memories are category+key pairs in PersistentStore. There's no automatic extraction of patterns from raw data, no auto-categorization, and no proactive surfacing of relevant context before it's needed. The agent searches its memory; it should have memory **delivered** to it.

## Inspiration

**Automaton's SOUL.md**: Each agent maintains a living self-portrait — written BY the agent, not TO the agent. It evolves as the agent learns, makes mistakes, and adapts.

**memU's three-layer hierarchy**: Resources (raw data) → Items (extracted facts) → Categories (auto-organized topics). Proactive assembly means context is pre-loaded based on anticipated need, not searched on demand.

---

## Spec Part 1: SOUL.md — Agent Self-Identity

### 1. Soul Document Structure

Each Prism agent gets a soul document stored in PersistentStore under category `soul`:

```typescript
interface SoulDocument {
  agentId: AgentId;
  version: number;
  lastUpdated: number;

  // Who am I?
  identity: {
    role: string;           // "I am Prism's memory consolidation agent"
    capabilities: string[]; // What I'm good at
    limitations: string[];  // What I struggle with
  };

  // What do I know about my user?
  userModel: {
    summary: string;        // Compressed understanding of Steve
    workPatterns: string[];  // "Works across 5-7 concurrent sessions"
    preferences: string[];  // "Direct communication, no fluff"
    expertise: string[];    // "Deep in trading, Fabric, AI agents"
  };

  // What have I learned?
  learnings: {
    corrections: string[];  // Mistakes I've been corrected on
    validations: string[];  // Approaches that were confirmed good
    patterns: string[];     // Recurring patterns I've noticed
  };

  // How have I evolved?
  evolution: {
    created: number;
    milestones: Array<{
      date: number;
      event: string;        // "First learned Steve prefers terse responses"
    }>;
  };
}
```

### 2. Soul Maintenance Cycle

The memory-agent's existing 5-minute consolidation cycle gains a new phase:

```
[Existing] Consolidate blocks → Score importance → Prune stale → Cross-reference
[New]      → Update soul document → Reflect on learnings → Evolve identity
```

The soul update runs every 3rd cycle (~15 minutes) to avoid excessive self-reflection:

```typescript
// In memory-agent.ts consolidation cycle
if (cycleCount % 3 === 0) {
  await this.updateSoul();
}

private async updateSoul(): Promise<void> {
  const currentSoul = await this.persistentStore.get('soul', this.agentId);
  const recentObservations = await this.observationLog.getRecent(50);
  const recentCorrections = this.extractCorrections(recentObservations);
  const recentValidations = this.extractValidations(recentObservations);

  // LLM call: "Given your current self-portrait and these recent observations,
  // update your soul document. What have you learned? What should you do differently?"
  const updatedSoul = await this.query({
    system: SOUL_UPDATE_PROMPT,
    messages: [
      { role: 'user', content: JSON.stringify({ currentSoul, recentCorrections, recentValidations }) }
    ],
  });

  await this.persistentStore.upsert('soul', this.agentId, updatedSoul);
}
```

### 3. Soul as Priority Context

In `context-budget.ts`, the soul document becomes the **highest-priority context section** — always loaded, never evicted:

```typescript
// In ContextBudget.assemble()
const sections: ContextSection[] = [
  {
    label: 'soul',
    content: await this.getSoulSummary(),
    priority: 100,  // Maximum — never evicted
    tokens: estimateTokens(soulContent),
  },
  // ... other sections with lower priority
];
```

### 4. Cross-Agent Souls

All 6 agents get soul documents, but only the memory-agent actively maintains them. Other agents' souls are bootstrapped from their system prompts and updated by the memory-agent based on observed behavior:

| Agent | Soul Maintained By | Key Identity Traits |
|-------|-------------------|-------------------|
| chat-agent | memory-agent | Communication style learned from Steve |
| listener-agent | memory-agent | Meeting detection accuracy, false positive patterns |
| memory-agent | **self** | Consolidation patterns, correction history |
| summary-agent | memory-agent | Digest quality preferences |
| task-agent | memory-agent | Jira patterns, task extraction accuracy |
| vision-agent | memory-agent | App detection accuracy, screen context quality |

---

## Spec Part 2: memU-Style Hierarchical Memory

### 5. Three-Layer Memory Architecture

Extend PersistentStore with a hierarchical structure that maps to memU's model:

```
Layer 1: Resources (raw data)
  └─ Existing: session transcripts, chat history, observation log
  └─ Already in: SessionStore (Tier 2 storage)

Layer 2: Items (extracted facts, preferences, skills)
  └─ New: Extracted by memory-agent from Resources
  └─ Stored in: PersistentStore with type='item'
  └─ Schema: { fact, confidence, source, extractedFrom, reinforceCount }

Layer 3: Categories (auto-organized topic clusters)
  └─ New: Auto-generated by memory-agent when items cluster
  └─ Stored in: PersistentStore with type='category'
  └─ Schema: { topic, itemIds[], summary, lastAssembled }
```

### 6. Item Extraction Pipeline

During each consolidation cycle, the memory-agent extracts items from raw resources:

```typescript
interface MemoryItem {
  id: string;
  fact: string;              // "Steve prefers Zustand over Redux"
  type: 'preference' | 'fact' | 'skill' | 'pattern' | 'correction';
  confidence: number;        // 0.0–1.0, increases with reinforcement
  source: string;            // Which resource this was extracted from
  extractedAt: number;
  reinforceCount: number;    // How many times this has been confirmed
  contradicts?: string[];    // IDs of items this conflicts with
  tags: string[];
}

// Extraction prompt pattern:
// "Given this conversation transcript, extract discrete facts, preferences,
//  skills, and patterns. For each, rate confidence 0-1. Flag any that
//  contradict existing items."
```

### 7. Auto-Categorization

When 3+ related items accumulate, the memory-agent auto-creates a category:

```typescript
interface MemoryCategory {
  id: string;
  topic: string;             // "Trading Preferences"
  summary: string;           // Compressed narrative of all items
  itemIds: string[];         // Items belonging to this category
  lastAssembled: number;     // When the summary was last rebuilt
  proactiveFor: AgentId[];   // Which agents should receive this proactively
}

// Category creation trigger:
// Every 5th cycle, cluster items by semantic similarity.
// If a cluster has 3+ items and no matching category exists, create one.
// If a category's items have changed since lastAssembled, rebuild summary.
```

### 8. Proactive Context Assembly

The key innovation — context is **delivered** to agents, not searched by them:

```typescript
class ProactiveAssembler {
  // Called BEFORE an agent processes a request
  // Returns pre-assembled context relevant to the anticipated task
  assembleFor(agentId: AgentId, trigger: AssemblyTrigger): ContextPacket;
}

interface AssemblyTrigger {
  type: 'user_message' | 'scheduled_cycle' | 'event' | 'meeting_start';
  content?: string;    // The user message or event description
  timestamp: number;
}

interface ContextPacket {
  soul: SoulDocument;                    // Always included
  relevantCategories: MemoryCategory[];  // Matched by trigger content
  recentItems: MemoryItem[];             // High-confidence, recently reinforced
  contradictions: MemoryItem[][];        // Conflicting items for resolution
  tokenBudget: number;                   // How many tokens this packet uses
}
```

Assembly logic:
1. **Soul** — always loaded (priority 100)
2. **Trigger matching** — embed the trigger content, find top-3 matching categories
3. **Recency boost** — include items reinforced in the last 24h
4. **Contradiction surfacing** — if conflicting items exist, include both for resolution
5. **Budget fitting** — trim to fit the agent's token budget

### 9. Token Efficiency

The hierarchy achieves compression at each layer:

| Layer | Avg Tokens per Entry | Count | Total Budget |
|-------|---------------------|-------|--------------|
| Resources (raw) | ~2000 | hundreds | NOT loaded directly |
| Items (extracted) | ~50 | dozens | ~2,500 tokens |
| Categories (summaries) | ~200 | 5-15 | ~3,000 tokens |
| Soul | ~500 | 1 | ~500 tokens |
| **Total context packet** | | | **~6,000 tokens** |

Compare to loading raw conversation history: **~60,000+ tokens** for the same information density.

---

## Implementation Plan

### Phase 1: Soul Documents (1 session)
1. Define `SoulDocument` interface in `shared/types.ts`
2. Add soul storage to PersistentStore (category='soul')
3. Add `updateSoul()` method to memory-agent consolidation cycle
4. Create `SOUL_UPDATE_PROMPT` system prompt
5. Wire soul as priority-100 section in ContextBudget
6. Bootstrap initial souls for all 6 agents

### Phase 2: Item Extraction (1 session)
1. Define `MemoryItem` interface
2. Add item extraction to memory-agent consolidation cycle
3. Create extraction prompt that identifies facts, preferences, patterns
4. Store items in PersistentStore with type='item'
5. Implement reinforcement counting (same fact extracted again → increment)
6. Implement contradiction detection

### Phase 3: Auto-Categorization (1 session)
1. Define `MemoryCategory` interface
2. Add clustering logic to memory-agent (every 5th cycle)
3. Implement category summary generation
4. Implement category rebuild on item changes
5. Add `proactiveFor` agent assignment logic

### Phase 4: Proactive Assembly (1 session)
1. Create `ProactiveAssembler` class
2. Implement trigger-based category matching (semantic similarity)
3. Wire assembler into agent `query()` calls — context packet injected before user content
4. Implement token budget fitting
5. Add assembly metrics to observation log
6. Dashboard view in MemoryExplorer for category/item inspection

---

## Files Created/Modified

| File | Action |
|------|--------|
| `src/shared/types.ts` | MODIFY — add SoulDocument, MemoryItem, MemoryCategory interfaces |
| `src/core/agents/memory-agent.ts` | MODIFY — add updateSoul(), item extraction, categorization |
| `src/core/agents/context-budget.ts` | MODIFY — soul as priority-100 section |
| `src/core/storage/persistent-store.ts` | MODIFY — add item/category type support |
| `src/core/memory/proactive-assembler.ts` | NEW — proactive context assembly |
| `src/core/memory/soul-prompts.ts` | NEW — soul update + extraction prompts |
| `src/dashboard/views/MemoryExplorer.tsx` | MODIFY — category/item visualization |

---

## Relationship to Existing memU Spec

This spec **supersedes** `phantomx/specs/PRISM-MEMU-INTEGRATION-SPEC.md` (which was a preliminary sketch). This version:
- Adds the SOUL.md concept from Automaton
- Provides concrete interfaces and implementation phases
- Integrates with Prism's existing memory-agent cycle rather than adding a parallel system
- Specifies the proactive assembly mechanism in detail

---

## Success Criteria

- [ ] All 6 agents have soul documents that update every ~15 minutes
- [ ] Memory-agent's soul reflects actual corrections and learnings
- [ ] Items are extracted from raw transcripts with confidence scoring
- [ ] Categories auto-form when 3+ related items cluster
- [ ] Context packets are assembled proactively before agent queries
- [ ] Total context packet stays under 6,000 tokens (10x compression)
- [ ] Soul document is never evicted from context budget
- [ ] Contradicting items are surfaced for resolution
- [ ] MemoryExplorer dashboard shows the full hierarchy
