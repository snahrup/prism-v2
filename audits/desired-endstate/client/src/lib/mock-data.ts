// ============================================================
// PRISM — Comprehensive Mock Data Layer
// Rich, realistic data for every component and page
// ============================================================

// === TYPE DEFINITIONS ===

export type AvatarStatus = 'running'|'idle'|'listening'|'meeting'|'drafting'|'waiting'|'paused'|'error';
export interface AvatarState { status: AvatarStatus; focus: string; confidence: number; confidenceExplanation: string; triggerExplanation: string; lastUpdated: string; currentSources: SourceActivity[]; }
export interface SourceActivity { source: string; type: 'calendar'|'email'|'jira'|'notion'|'screen'|'meeting'|'agent'|'slack'; status: 'active'|'synced'|'stale'|'error'; lastSync: string; itemsProcessed: number; }
export interface Workspace { id: string; name: string; icon: string; clientSafe: boolean; integrations: string[]; }
export interface Entity { name: string; type: 'person'|'project'|'system'|'org'; }
export interface Evidence { id: string; type: 'transcript'|'ocr'|'jira'|'notion'|'email'|'note'|'screen'|'slack'|'calendar'; label: string; snippet: string; source: string; timestamp: string; confidence: number; }
export interface TimelineEvent { id: string; type: 'meeting'|'email'|'jira'|'notion'|'agent'|'screen'|'slack'|'calendar'; title: string; summary: string; timestamp: string; workspace: string; entities: Entity[]; evidence: Evidence[]; confidence: number; uncertainty?: string; sourceBlend?: string[]; }
export type InsightCategory = 'follow-up'|'risk'|'contradiction'|'bottleneck'|'relationship'|'focus-drift'|'process'|'pattern'|'behavioral'|'strategic';
export interface Insight { id: string; category: InsightCategory; summary: string; impact: 'high'|'medium'|'low'; recommendedActions: string[]; requiresApproval: boolean; evidenceIds: string[]; workspace: string; timestamp: string; convertToRunbook?: boolean; sourceTypes?: string[]; patternFrequency?: string; }
export interface RunbookStep { id: string; label: string; description: string; expectedOutput: string; status?: 'pending'|'running'|'complete'|'failed'|'skipped'; }
export interface Runbook { id: string; name: string; description: string; version: number; prerequisites: string[]; steps: RunbookStep[]; safetyLevel: 'read'|'draft'|'execute'|'bounded'; approvalRequired: boolean; lastRun?: string; workspace: string; executionCount?: number; avgDuration?: string; successRate?: number; }
export interface ExecutionStep { stepId: string; label: string; status: 'complete'|'failed'|'skipped'|'running'|'pending'; output?: string; receipt?: string; duration?: string; }
export interface ExecutionReport { id: string; runbookId: string; runbookName: string; startedAt: string; completedAt?: string; status: 'running'|'complete'|'failed'|'cancelled'; steps: ExecutionStep[]; triggeredBy?: string; }
export interface ApprovalItem { id: string; type: 'email'|'jira'|'calendar'|'comment'|'form'|'destructive'|'slack'|'notion'; action: string; target: string; preview: string; evidence: string[]; risk: 'low'|'medium'|'high'; workspace: string; timestamp: string; status: 'pending'|'approved'|'rejected'|'deferred'; reasoning?: string; }
export interface TranscriptEntry { speaker: string; text: string; timestamp: string; }
export interface MeetingAssist { id: string; type: 'correction'|'suggestion'|'fact-check'|'talking-point'|'divergence-alert'; content: string; evidence: string; confidence: number; urgency: 'low'|'medium'|'high'; }
export interface Meeting { id: string; title: string; startTime: string; endTime: string; attendees: string[]; agenda: string[]; openLoops: string[]; lastDecisions: string[]; status: 'upcoming'|'live'|'ended'; workspace: string; transcript?: TranscriptEntry[]; decisions?: string[]; actionItems?: string[]; unansweredQuestions?: string[]; meetingAssists?: MeetingAssist[]; sentiment?: string; keyMoments?: { timestamp: string; label: string; type: string }[]; }
export interface CommThread { id: string; type: 'email'|'slack'; subject: string; from: string; preview: string; needsResponse: boolean; draftResponse?: string; reasoning?: string; toneOptions?: string[]; evidence?: string[]; workspace: string; timestamp: string; lastContact?: string; urgency?: 'low'|'medium'|'high'; daysSinceContact?: number; }
export interface JiraTicket { id: string; key: string; title: string; status: 'todo'|'in-progress'|'review'|'done'; priority: 'critical'|'high'|'medium'|'low'; assignee: string; sprint: string; prismAnalysis?: string; recommendedActions?: string[]; evidenceLinks?: string[]; timeLogged: string; workspace: string; storyPoints?: number; blockedBy?: string; }
export interface NotionPage { id: string; title: string; type: 'meeting-summary'|'note'|'doc'|'wiki'|'template'|'decision-log'; lastEdited: string; editedBy: string; workspace: string; prismGenerated: boolean; wordCount?: number; linkedEntities?: string[]; }
export interface MemoryItem { id: string; type: 'fact'|'decision'|'preference'|'template'|'pattern'|'behavioral'; content: string; source: string; lastVerified: string; workspace: string; confidence?: number; usageCount?: number; }
export interface WeeklyReport { id: string; weekOf: string; completed: string[]; inProgress: string[]; blocked: string[]; risks: string[]; nextWeek: string[]; evidenceLinks: string[]; workspace: string; metrics?: { label: string; value: string; change: string; trend: 'up'|'down'|'flat' }[]; }
export interface AuditEntry { id: string; action: string; target: string; result: 'success'|'failed'|'pending'; actor: 'prism'|'user'; workspace: string; timestamp: string; details: string; }
export interface InterventionEntry { id: string; recommendation: string; decision: 'accepted'|'declined'|'modified'; outcome?: string; timestamp: string; workspace: string; category: InsightCategory; }
export interface SourceFusion { id: string; label: string; sources: { name: string; type: string; contribution: number }[]; output: string; timestamp: string; }

// === WORKSPACES ===

export const workspaces: Workspace[] = [
  { id:'personal', name:'Personal', icon:'◆', clientSafe:false, integrations:['calendar','email','jira','notion','screen','slack','github'] },
  { id:'client-a', name:'Acme Corp', icon:'▲', clientSafe:true, integrations:['jira','notion','email','slack'] },
  { id:'client-b', name:'Meridian Labs', icon:'●', clientSafe:true, integrations:['jira','notion'] },
];

// === AVATAR STATE ===

export const avatarState: AvatarState = {
  status:'running',
  focus:'Q1 Planning Sprint — cross-referencing Jira backlog with meeting decisions and email threads',
  confidence:0.87,
  confidenceExplanation:'High confidence based on 14 Jira tickets analyzed, 3 meeting transcripts processed, 7 email threads correlated, and 2 Notion docs cross-referenced in the last 4 hours',
  triggerExplanation:'Sprint 12 Planning meeting in 45 minutes — preparing context summary with open loops from 3 previous meetings',
  lastUpdated:'2026-02-14T10:32:00Z',
  currentSources: [
    { source:'Google Calendar', type:'calendar', status:'active', lastSync:'2026-02-14T10:30:00Z', itemsProcessed:12 },
    { source:'Gmail', type:'email', status:'active', lastSync:'2026-02-14T10:28:00Z', itemsProcessed:47 },
    { source:'Jira Cloud', type:'jira', status:'active', lastSync:'2026-02-14T10:31:00Z', itemsProcessed:14 },
    { source:'Notion', type:'notion', status:'synced', lastSync:'2026-02-14T10:15:00Z', itemsProcessed:8 },
    { source:'Screen OCR', type:'screen', status:'active', lastSync:'2026-02-14T10:32:00Z', itemsProcessed:23 },
    { source:'Slack', type:'slack', status:'synced', lastSync:'2026-02-14T10:20:00Z', itemsProcessed:31 },
    { source:'Zoom', type:'meeting', status:'synced', lastSync:'2026-02-14T09:50:00Z', itemsProcessed:3 },
    { source:'Prism Agents', type:'agent', status:'active', lastSync:'2026-02-14T10:32:00Z', itemsProcessed:5 },
  ],
};

// === TIMELINE EVENTS (expanded to 12+) ===

export const timelineEvents: TimelineEvent[] = [
  {
    id:'tl-1', type:'meeting', title:'Product Sync — Q1 Priorities',
    summary:'Discussed Q1 roadmap priorities. Agreed to deprioritize analytics dashboard in favor of API v2. Sarah raised concerns about timeline for auth migration. Contractor onboarding confirmed for next week.',
    timestamp:'2026-02-14T09:00:00Z', workspace:'personal',
    entities:[{name:'Sarah Chen',type:'person'},{name:'David Kim',type:'person'},{name:'API v2',type:'project'},{name:'Auth Migration',type:'project'},{name:'Analytics Dashboard',type:'project'}],
    evidence:[
      {id:'ev-1',type:'transcript',label:'Meeting transcript — key decision',snippet:'"I think we should push analytics to Q2 and focus on getting API v2 shipped. The auth migration is already behind and that\'s blocking several downstream features."',source:'Zoom recording — Product Sync',timestamp:'2026-02-14T09:12:00Z',confidence:0.95},
      {id:'ev-2',type:'notion',label:'Q1 Roadmap updated',snippet:'API v2 moved to P0, Analytics Dashboard moved to Q2 backlog. Added note: "Per product sync Feb 14 — unanimous agreement to reprioritize."',source:'Notion — Product Roadmap',timestamp:'2026-02-14T09:45:00Z',confidence:0.98},
      {id:'ev-1b',type:'calendar',label:'Calendar context',snippet:'Product Sync — Q1 Priorities. Recurring weekly. Attendees: Sarah Chen, David Kim, You. Duration: 45 min.',source:'Google Calendar',timestamp:'2026-02-14T09:00:00Z',confidence:1.0},
    ],
    confidence:0.94, sourceBlend:['Zoom','Notion','Calendar'],
  },
  {
    id:'tl-2', type:'email', title:'Re: Contract renewal — Acme Corp',
    summary:'Legal team flagged two clauses in the renewal. Need response by Friday. Pricing increase of 12% proposed. David Park requesting call to discuss terms.',
    timestamp:'2026-02-14T08:15:00Z', workspace:'client-a',
    entities:[{name:'David Park',type:'person'},{name:'Acme Corp',type:'org'},{name:'Contract Renewal',type:'project'},{name:'Legal Team',type:'org'}],
    evidence:[
      {id:'ev-3',type:'email',label:'Email thread — legal flags',snippet:'Hi, our legal team has reviewed the renewal and flagged clauses 4.2 (liability cap) and 7.1 (termination notice period). The proposed 12% increase is above our typical 8% annual adjustment. Can we schedule a call this week?',source:'Email — David Park <david.park@acmecorp.com>',timestamp:'2026-02-14T08:15:00Z',confidence:0.99},
      {id:'ev-3b',type:'notion',label:'Acme Corp account history',snippet:'Acme Corp: 3-year client. Current ARR: $240K. Last renewal: Feb 2025 at 8% increase. NPS score: 72. Key stakeholder: David Park (VP Eng).',source:'Notion — Client Database',timestamp:'2026-02-13T10:00:00Z',confidence:0.97},
    ],
    confidence:0.97, sourceBlend:['Gmail','Notion'],
  },
  {
    id:'tl-3', type:'jira', title:'PRISM-142: Auth token refresh failing in staging',
    summary:'Critical bug: refresh tokens expiring prematurely in staging environment. Blocking QA for sprint 12. Root cause likely in PR #847 config change.',
    timestamp:'2026-02-14T07:30:00Z', workspace:'personal',
    entities:[{name:'Auth Service',type:'system'},{name:'Sprint 12',type:'project'},{name:'PR #847',type:'project'},{name:'QA Team',type:'org'}],
    evidence:[
      {id:'ev-4',type:'jira',label:'Jira ticket details',snippet:'Token refresh returns 401 after ~30 minutes instead of expected 24h TTL. Reproduced consistently in staging. Production unaffected. Bisected to PR #847 merge on Feb 12.',source:'Jira — PRISM-142',timestamp:'2026-02-14T07:30:00Z',confidence:0.92},
      {id:'ev-4b',type:'slack',label:'Slack thread — QA team',snippet:'@channel staging auth is broken again. All our Sprint 12 test cases are blocked. This is the 3rd time this sprint. Can someone please look at this urgently?',source:'Slack — #engineering',timestamp:'2026-02-14T07:15:00Z',confidence:0.96},
    ],
    confidence:0.88, uncertainty:'Root cause unclear — could be config issue or code regression from PR #847. Need to compare staging vs production auth middleware configs.',
    sourceBlend:['Jira','Slack','GitHub'],
  },
  {
    id:'tl-4', type:'notion', title:'Meridian Labs — Integration Spec Updated',
    summary:'Integration spec for Meridian webhook system updated with new payload format. Breaking change from v1. 30-day transition period proposed.',
    timestamp:'2026-02-13T16:00:00Z', workspace:'client-b',
    entities:[{name:'Meridian Labs',type:'org'},{name:'Webhook Integration',type:'project'},{name:'Alex Rivera',type:'person'}],
    evidence:[
      {id:'ev-5',type:'notion',label:'Integration spec v2',snippet:'Webhook payload v2 changes: event_type field renamed to type, timestamp now ISO 8601, added correlation_id field. Breaking change — v1 deprecated March 15.',source:'Notion — Meridian Integration Spec',timestamp:'2026-02-13T16:00:00Z',confidence:0.96},
    ],
    confidence:0.93, sourceBlend:['Notion'],
  },
  {
    id:'tl-5', type:'agent', title:'Automated: Weekly dependency audit completed',
    summary:'3 packages with known vulnerabilities detected. 1 critical (lodash prototype pollution), 2 moderate. Auto-created Jira tickets for critical findings.',
    timestamp:'2026-02-13T14:00:00Z', workspace:'personal',
    entities:[{name:'Security Audit',type:'system'},{name:'lodash',type:'system'},{name:'axios',type:'system'}],
    evidence:[
      {id:'ev-6',type:'note',label:'Audit report',snippet:'lodash@4.17.20 — CVE-2021-23337 (critical, prototype pollution). axios@0.21.0 — CVE-2021-3749 (moderate, ReDoS). express-validator@6.12.0 — CVE-2023-26159 (moderate, input bypass).',source:'Prism Security Agent',timestamp:'2026-02-13T14:00:00Z',confidence:0.99},
      {id:'ev-6b',type:'jira',label:'Auto-created ticket',snippet:'PRISM-155: Critical vulnerability in lodash@4.17.20 — upgrade to 4.17.21+. Auto-created by Prism Security Agent.',source:'Jira — PRISM-155',timestamp:'2026-02-13T14:05:00Z',confidence:1.0},
    ],
    confidence:0.99, sourceBlend:['Agent','GitHub','Jira'],
  },
  {
    id:'tl-6', type:'screen', title:'Screen session: Figma design review',
    summary:'Reviewed new dashboard mockups in Figma. Noted inconsistency in button styles between settings and main views. Captured 4 design tokens that need alignment.',
    timestamp:'2026-02-13T11:00:00Z', workspace:'personal',
    entities:[{name:'Dashboard Redesign',type:'project'},{name:'Design System',type:'project'}],
    evidence:[
      {id:'ev-7',type:'ocr',label:'Screen capture analysis',snippet:'Settings page uses rounded-lg buttons while dashboard uses rounded-md. Color tokens also differ: settings uses --blue-600, dashboard uses --primary. Font weight inconsistency: settings h2 is semibold, dashboard h2 is bold.',source:'Screen OCR — Figma',timestamp:'2026-02-13T11:15:00Z',confidence:0.82},
    ],
    confidence:0.78, uncertainty:'OCR confidence lower than usual — some text may be misread from Figma canvas. Manual verification recommended.',
    sourceBlend:['Screen OCR'],
  },
  {
    id:'tl-7', type:'slack', title:'Engineering standup summary',
    summary:'Daily standup captured from Slack. Marcus blocked on code review, Priya finishing notification fix, James starting API v2 research. Team velocity trending 15% below sprint target.',
    timestamp:'2026-02-14T09:30:00Z', workspace:'personal',
    entities:[{name:'Marcus Williams',type:'person'},{name:'Priya Patel',type:'person'},{name:'James Liu',type:'person'},{name:'Sprint 12',type:'project'}],
    evidence:[
      {id:'ev-8',type:'slack',label:'Standup thread',snippet:'Marcus: "Still waiting on review for PRs #851, #853, #855. Been 4 days now. Blocked." Priya: "Notification fix shipping today, just finishing edge case tests." James: "Starting API v2 endpoint research, will have proposal by EOD."',source:'Slack — #engineering-standup',timestamp:'2026-02-14T09:30:00Z',confidence:0.97},
    ],
    confidence:0.95, sourceBlend:['Slack'],
  },
  {
    id:'tl-8', type:'calendar', title:'1:1 with Sarah Chen — rescheduled',
    summary:'Weekly 1:1 moved from Tuesday to Thursday. Sarah added agenda items about contractor onboarding and API v2 timeline concerns.',
    timestamp:'2026-02-14T08:00:00Z', workspace:'personal',
    entities:[{name:'Sarah Chen',type:'person'}],
    evidence:[
      {id:'ev-9',type:'calendar',label:'Calendar update',snippet:'1:1 with Sarah Chen moved to Thu Feb 16, 2:00 PM. New agenda items added: "Contractor onboarding plan", "API v2 realistic timeline", "Sprint 12 capacity concerns".',source:'Google Calendar',timestamp:'2026-02-14T08:00:00Z',confidence:1.0},
    ],
    confidence:0.99, sourceBlend:['Calendar'],
  },
  {
    id:'tl-9', type:'email', title:'Quarterly board deck — feedback from CFO',
    summary:'CFO reviewed the Q4 board deck and requested three changes: updated ARR projections, customer churn breakdown by segment, and revised hiring plan timeline.',
    timestamp:'2026-02-13T17:30:00Z', workspace:'personal',
    entities:[{name:'Rachel Torres',type:'person'},{name:'Board Deck',type:'project'},{name:'Finance',type:'org'}],
    evidence:[
      {id:'ev-10',type:'email',label:'CFO feedback email',snippet:'The deck looks good overall. Three things: 1) ARR projections need to reflect the Meridian expansion deal closing in March. 2) Slide 14 churn data — can we break this down by enterprise vs SMB? 3) Hiring plan shows 4 eng hires in Q1 but we only have budget approved for 3.',source:'Email — Rachel Torres',timestamp:'2026-02-13T17:30:00Z',confidence:0.99},
    ],
    confidence:0.98, sourceBlend:['Gmail'],
  },
  {
    id:'tl-10', type:'agent', title:'Pattern detected: Meeting decisions not being tracked',
    summary:'Prism detected that 40% of decisions made in meetings over the past 2 weeks have no corresponding Jira ticket or Notion update within 48 hours. This is a recurring pattern.',
    timestamp:'2026-02-13T12:00:00Z', workspace:'personal',
    entities:[{name:'Process Improvement',type:'system'}],
    evidence:[
      {id:'ev-11',type:'note',label:'Pattern analysis',snippet:'Analyzed 8 meetings over 14 days. 12 decisions identified. 5 have corresponding Jira/Notion updates (42%). 7 have no tracking (58%). Worst offender: Sprint retrospective decisions (0% tracked). Best: Product syncs (80% tracked).',source:'Prism Pattern Engine',timestamp:'2026-02-13T12:00:00Z',confidence:0.91},
    ],
    confidence:0.91, sourceBlend:['Agent','Jira','Notion','Zoom'],
  },
  {
    id:'tl-11', type:'jira', title:'ACM-42: Acme webhook migration — blocked',
    summary:'Acme webhook v2 migration blocked by missing API documentation from their team. Sent follow-up 3 days ago with no response.',
    timestamp:'2026-02-13T10:00:00Z', workspace:'client-a',
    entities:[{name:'Acme Corp',type:'org'},{name:'Webhook Migration',type:'project'},{name:'David Park',type:'person'}],
    evidence:[
      {id:'ev-12',type:'jira',label:'Ticket update',snippet:'Status changed to Blocked. Comment: "Waiting on Acme team to provide updated API docs for v2 endpoints. Follow-up email sent Feb 11, no response yet."',source:'Jira — ACM-42',timestamp:'2026-02-13T10:00:00Z',confidence:0.95},
      {id:'ev-12b',type:'email',label:'Follow-up email sent',snippet:'Hi David, Following up on the API documentation for the webhook v2 migration. We need the updated endpoint specs to proceed. Could you share these by EOW?',source:'Email — sent to David Park',timestamp:'2026-02-11T14:00:00Z',confidence:1.0},
    ],
    confidence:0.93, sourceBlend:['Jira','Gmail'],
  },
  {
    id:'tl-12', type:'meeting', title:'Sprint 11 Retrospective',
    summary:'Team identified 3 improvement areas: code review bottleneck, flaky staging environment, and meeting overload. Agreed to implement review rotation and staging health checks.',
    timestamp:'2026-02-12T15:00:00Z', workspace:'personal',
    entities:[{name:'Sprint 11',type:'project'},{name:'Engineering Team',type:'org'}],
    evidence:[
      {id:'ev-13',type:'transcript',label:'Retro transcript — key themes',snippet:'Marcus: "Code reviews are taking too long. I\'ve had PRs sitting for 4+ days." Sarah: "We need a rotation system." Priya: "Staging has been down 3 times this sprint. We need automated health checks." James: "I\'m in 6 hours of meetings a day. When am I supposed to code?"',source:'Zoom recording — Sprint 11 Retro',timestamp:'2026-02-12T15:20:00Z',confidence:0.94},
      {id:'ev-13b',type:'notion',label:'Retro action items',snippet:'1. Implement code review rotation (owner: Sarah, due: Feb 17). 2. Set up staging health check cron (owner: Marcus, due: Feb 19). 3. Audit meeting calendar and propose cuts (owner: You, due: Feb 16).',source:'Notion — Sprint 11 Retro Notes',timestamp:'2026-02-12T16:00:00Z',confidence:0.98},
    ],
    confidence:0.96, sourceBlend:['Zoom','Notion'],
  },
];

// === INSIGHTS (expanded to 12+ with new categories) ===

export const insights: Insight[] = [
  { id:'ins-1', category:'follow-up', summary:'Contract renewal response needed for Acme Corp by Friday — legal flagged 2 clauses', impact:'high', recommendedActions:['Draft response addressing clauses 4.2 (liability cap) and 7.1 (termination notice)','Schedule call with David Park before Thursday','Review pricing proposal with finance — 12% vs typical 8%','Pull Acme account history for negotiation context'], requiresApproval:true, evidenceIds:['ev-3','ev-3b'], workspace:'client-a', timestamp:'2026-02-14T08:30:00Z', sourceTypes:['email','notion'] },
  { id:'ins-2', category:'risk', summary:'Auth token bug (PRISM-142) may delay Sprint 12 QA by 2-3 days — blocking 8 test cases', impact:'high', recommendedActions:['Escalate PRISM-142 to P0 immediately','Compare staging vs production auth middleware configs','Assign Marcus as backup — he authored PR #847','Notify QA lead Priya of potential 2-day delay'], requiresApproval:false, evidenceIds:['ev-4','ev-4b'], workspace:'personal', timestamp:'2026-02-14T07:45:00Z', sourceTypes:['jira','slack'] },
  { id:'ins-3', category:'contradiction', summary:'Q1 roadmap says API v2 ships March 15, but sprint velocity data suggests April 2 at earliest', impact:'medium', recommendedActions:['Review sprint velocity trends (last 4 sprints averaging 82% completion)','Discuss realistic timeline with Sarah Chen in Thursday 1:1','Update roadmap with revised date if confirmed','Consider scope reduction to meet March deadline'], requiresApproval:false, evidenceIds:['ev-1','ev-2','ev-8'], workspace:'personal', timestamp:'2026-02-14T09:50:00Z', sourceTypes:['meeting','notion','jira'] },
  { id:'ins-4', category:'bottleneck', summary:'Code review bottleneck: 3 PRs waiting on Marcus for 4+ days, blocking 2 team members', impact:'medium', recommendedActions:['Ping Marcus about pending reviews (#851, #853, #855)','Implement the review rotation agreed in Sprint 11 retro','Consider assigning Sarah as backup reviewer for urgent PRs'], requiresApproval:false, evidenceIds:['ev-8','ev-13'], workspace:'personal', timestamp:'2026-02-14T06:00:00Z', sourceTypes:['slack','jira','meeting'] },
  { id:'ins-5', category:'relationship', summary:'No contact with Meridian Labs PM (Alex Rivera) in 12 days — pending integration questions unresolved', impact:'medium', recommendedActions:['Send check-in email to Alex Rivera','Ask about webhook v2 migration timeline and blockers','Mention the 30-day transition period deadline (March 15)','Offer to schedule a 15-min sync call'], requiresApproval:true, evidenceIds:['ev-5','ev-12b'], workspace:'client-b', timestamp:'2026-02-14T10:00:00Z', sourceTypes:['email','notion'], patternFrequency:'Contact gaps >10 days have correlated with project delays 73% of the time' },
  { id:'ins-6', category:'process', summary:'40% of meeting decisions have no follow-up tracking within 48 hours — recurring pattern over 2 weeks', impact:'medium', recommendedActions:['Create automated post-meeting closeout runbook','Set up Prism to auto-generate Jira tickets from meeting decisions','Implement 24-hour reminder for untracked decisions','Start with product sync meetings (already 80% tracked)'], requiresApproval:false, evidenceIds:['ev-11','ev-13b'], workspace:'personal', timestamp:'2026-02-13T18:00:00Z', convertToRunbook:true, sourceTypes:['agent','jira','notion','meeting'], patternFrequency:'Detected across 8 meetings over 14 days' },
  { id:'ins-7', category:'pattern', summary:'Sprint velocity declining: 94% → 88% → 82% over last 3 sprints. Primary cause: unplanned work and meeting overload', impact:'high', recommendedActions:['Audit team calendar — James reported 6h/day in meetings','Reserve 2 "no meeting" afternoons per week for deep work','Track unplanned work ratio (currently ~25% of sprint capacity)','Discuss in Sprint 12 planning today'], requiresApproval:false, evidenceIds:['ev-8','ev-13'], workspace:'personal', timestamp:'2026-02-14T06:30:00Z', sourceTypes:['jira','slack','calendar','meeting'], patternFrequency:'3 consecutive sprints' },
  { id:'ins-8', category:'behavioral', summary:'You tend to defer pricing discussions to calls instead of email — this has led to 2x longer negotiation cycles', impact:'low', recommendedActions:['Consider addressing Acme pricing directly in email with specific counter-proposal','Prepare 3 pricing scenarios before the call as fallback','Review past negotiation outcomes: email-first resolved 40% faster'], requiresApproval:false, evidenceIds:['ev-3'], workspace:'personal', timestamp:'2026-02-14T08:45:00Z', sourceTypes:['email','agent'], patternFrequency:'Observed in 4 of last 6 client negotiations' },
  { id:'ins-9', category:'strategic', summary:'Acme Corp renewal + Meridian expansion could increase Q1 ARR by 18% — but both have blockers', impact:'high', recommendedActions:['Prioritize Acme renewal response (deadline Friday)','Unblock Meridian webhook migration (waiting on their API docs)','Prepare combined revenue impact analysis for board deck','Flag to CFO Rachel Torres for Q1 projection update'], requiresApproval:false, evidenceIds:['ev-3','ev-5','ev-10'], workspace:'personal', timestamp:'2026-02-14T10:10:00Z', sourceTypes:['email','notion','jira'] },
  { id:'ins-10', category:'focus-drift', summary:'You\'ve context-switched 14 times today across 5 projects — 3x above your productive baseline', impact:'medium', recommendedActions:['Block 2 hours for deep work on PRISM-142 (highest priority)','Batch email responses to 2 windows: 11 AM and 4 PM','Defer non-urgent Slack messages until after Sprint 12 planning','Consider enabling "Focus Mode" in Prism settings'], requiresApproval:false, evidenceIds:['ev-7','ev-8','ev-9'], workspace:'personal', timestamp:'2026-02-14T10:30:00Z', sourceTypes:['screen','calendar','slack'], patternFrequency:'Today is 2.3σ above your 30-day average' },
  { id:'ins-11', category:'follow-up', summary:'CFO board deck feedback has 3 action items — none started, presentation is in 5 days', impact:'high', recommendedActions:['Update ARR projections with Meridian expansion deal','Break down churn data by enterprise vs SMB segments','Correct hiring plan to reflect 3 approved positions (not 4)','Send updated deck to Rachel by Wednesday for re-review'], requiresApproval:false, evidenceIds:['ev-10'], workspace:'personal', timestamp:'2026-02-14T09:00:00Z', sourceTypes:['email'] },
  { id:'ins-12', category:'risk', summary:'Staging environment has been down 3 times this sprint — no automated health checks in place', impact:'medium', recommendedActions:['Fast-track Marcus\'s staging health check implementation','Set up PagerDuty alerts for staging downtime','Consider temporary manual check schedule until automation is ready'], requiresApproval:false, evidenceIds:['ev-4b','ev-13'], workspace:'personal', timestamp:'2026-02-13T16:00:00Z', sourceTypes:['slack','meeting'] },
];

// === RUNBOOKS (expanded to 6) ===

export const runbooks: Runbook[] = [
  { id:'rb-1', name:'Post-Meeting Closeout', description:'Automated workflow for processing meeting recordings, generating summaries, creating follow-up tasks, and publishing notes to Notion.', version:3, prerequisites:['Meeting recording available','Notion workspace connected','Jira integration active'], steps:[{id:'rb1-s1',label:'Transcribe recording',description:'Process meeting audio through transcription service with speaker diarization',expectedOutput:'Full transcript with speaker labels and timestamps'},{id:'rb1-s2',label:'Extract decisions & action items',description:'Analyze transcript for decisions made, action items assigned, and unanswered questions',expectedOutput:'Structured list of decisions, action items with owners, and open questions'},{id:'rb1-s3',label:'Generate summary',description:'Create concise meeting summary with key points, organized by agenda item',expectedOutput:'Meeting summary document (300-500 words)'},{id:'rb1-s4',label:'Create Jira tasks',description:'Convert action items to Jira tickets with proper assignees, labels, and sprint assignment',expectedOutput:'Jira ticket IDs for each action item'},{id:'rb1-s5',label:'Publish to Notion',description:'Publish summary, transcript, and action items to workspace Notion page',expectedOutput:'Notion page URL with formatted content'}], safetyLevel:'draft', approvalRequired:true, lastRun:'2026-02-14T09:50:00Z', workspace:'personal', executionCount:23, avgDuration:'5m 30s', successRate:0.96 },
  { id:'rb-2', name:'Weekly Dependency Audit', description:'Scan all project dependencies for known vulnerabilities, classify by severity, generate report, and create tickets for critical issues.', version:5, prerequisites:['Repository access configured','Security advisory database updated'], steps:[{id:'rb2-s1',label:'Scan dependencies',description:'Run vulnerability scanner across all repositories and lock files',expectedOutput:'Raw vulnerability report with CVE details'},{id:'rb2-s2',label:'Classify findings',description:'Categorize by severity (critical/high/moderate/low) and exploitability score',expectedOutput:'Classified vulnerability list with risk scores'},{id:'rb2-s3',label:'Create tickets',description:'Generate Jira tickets for critical and high findings with remediation steps',expectedOutput:'Jira ticket IDs with linked CVEs'},{id:'rb2-s4',label:'Notify team',description:'Send summary to #engineering Slack channel with action items',expectedOutput:'Slack notification sent confirmation'}], safetyLevel:'bounded', approvalRequired:false, lastRun:'2026-02-13T14:00:00Z', workspace:'personal', executionCount:47, avgDuration:'3m 15s', successRate:0.98 },
  { id:'rb-3', name:'Client Status Report', description:'Compile weekly status report for client workspace with evidence links, progress metrics, and risk assessment.', version:2, prerequisites:['Jira data synced','Meeting notes available','Email threads accessible'], steps:[{id:'rb3-s1',label:'Gather Jira metrics',description:'Pull sprint progress, velocity, ticket status, and time logged',expectedOutput:'Sprint metrics summary with charts'},{id:'rb3-s2',label:'Compile meeting outcomes',description:'Summarize key decisions and action items from the week\'s meetings',expectedOutput:'Decision log with evidence links'},{id:'rb3-s3',label:'Assess risks & blockers',description:'Identify current blockers and potential risks from all sources',expectedOutput:'Risk assessment with mitigation suggestions'},{id:'rb3-s4',label:'Draft report',description:'Generate formatted status report following client template',expectedOutput:'Status report draft in client format'},{id:'rb3-s5',label:'Review & send',description:'Submit for approval before sending to client stakeholders',expectedOutput:'Approved report ready for delivery'}], safetyLevel:'draft', approvalRequired:true, workspace:'client-a', executionCount:12, avgDuration:'4m 45s', successRate:0.92 },
  { id:'rb-4', name:'New Sprint Setup', description:'Automate sprint kickoff: carry over incomplete tickets, set sprint goals, create standup template, and notify team.', version:4, prerequisites:['Previous sprint closed','Sprint goals defined','Team capacity confirmed'], steps:[{id:'rb4-s1',label:'Carry over tickets',description:'Move incomplete tickets from previous sprint with updated estimates',expectedOutput:'Carried tickets list with new estimates'},{id:'rb4-s2',label:'Set sprint goals',description:'Define sprint goals based on roadmap priorities and team capacity',expectedOutput:'Sprint goal document'},{id:'rb4-s3',label:'Create standup template',description:'Generate daily standup template with sprint context',expectedOutput:'Standup template in Slack'},{id:'rb4-s4',label:'Notify team',description:'Send sprint kickoff notification with goals, capacity, and key dates',expectedOutput:'Team notification sent'}], safetyLevel:'execute', approvalRequired:true, lastRun:'2026-02-10T09:00:00Z', workspace:'personal', executionCount:11, avgDuration:'2m 20s', successRate:1.0 },
  { id:'rb-5', name:'Incident Response Triage', description:'Automated triage for production incidents: gather context, assess impact, notify stakeholders, and create incident channel.', version:2, prerequisites:['Monitoring alerts configured','PagerDuty integration active'], steps:[{id:'rb5-s1',label:'Gather context',description:'Pull recent deployments, error logs, and affected services',expectedOutput:'Incident context summary'},{id:'rb5-s2',label:'Assess impact',description:'Determine blast radius, affected users, and severity level',expectedOutput:'Impact assessment with severity classification'},{id:'rb5-s3',label:'Create incident channel',description:'Create dedicated Slack channel with relevant team members',expectedOutput:'Incident channel URL'},{id:'rb5-s4',label:'Notify stakeholders',description:'Alert engineering lead, product owner, and affected client teams',expectedOutput:'Notification delivery confirmation'},{id:'rb5-s5',label:'Start timeline',description:'Begin incident timeline documentation with initial findings',expectedOutput:'Incident timeline document'}], safetyLevel:'execute', approvalRequired:false, workspace:'personal', executionCount:3, avgDuration:'1m 45s', successRate:1.0 },
  { id:'rb-6', name:'Email Response Workflow', description:'Process incoming emails needing response: analyze context, draft response with appropriate tone, and queue for approval.', version:3, prerequisites:['Email integration active','Contact database synced'], steps:[{id:'rb6-s1',label:'Analyze context',description:'Review email thread, sender history, and related conversations',expectedOutput:'Context analysis with key points'},{id:'rb6-s2',label:'Determine tone',description:'Select appropriate tone based on sender relationship and content',expectedOutput:'Tone recommendation with reasoning'},{id:'rb6-s3',label:'Draft response',description:'Generate response addressing all points with evidence where relevant',expectedOutput:'Draft email text'},{id:'rb6-s4',label:'Queue for approval',description:'Add to approval queue with draft, reasoning, and tone options',expectedOutput:'Approval queue entry'}], safetyLevel:'draft', approvalRequired:true, lastRun:'2026-02-14T08:30:00Z', workspace:'personal', executionCount:89, avgDuration:'45s', successRate:0.94 },
];

// === EXECUTION REPORTS (expanded to 4) ===

export const executionReports: ExecutionReport[] = [
  { id:'exec-1', runbookId:'rb-1', runbookName:'Post-Meeting Closeout', startedAt:'2026-02-14T09:50:00Z', completedAt:'2026-02-14T09:55:30Z', status:'complete', triggeredBy:'Product Sync — Q1 Priorities ended', steps:[
    {stepId:'rb1-s1',label:'Transcribe recording',status:'complete',output:'Transcript generated: 4,231 words, 3 speakers identified (Sarah Chen, David Kim, You)',receipt:'transcript-20260214-product-sync.md',duration:'2m 48s'},
    {stepId:'rb1-s2',label:'Extract decisions & action items',status:'complete',output:'3 decisions extracted, 3 action items with owners assigned, 2 unanswered questions flagged',receipt:'decisions-20260214.json',duration:'38s'},
    {stepId:'rb1-s3',label:'Generate summary',status:'complete',output:'Summary generated: 287 words covering 4 agenda items. Key decision: API v2 prioritized as P0.',receipt:'summary-20260214-product-sync.md',duration:'25s'},
    {stepId:'rb1-s4',label:'Create Jira tasks',status:'complete',output:'Created PRISM-156 (Sarah: onboard contractor), PRISM-157 (You: finalize API v2 spec), PRISM-158 (David: update roadmap)',receipt:'jira-batch-20260214.log',duration:'52s'},
    {stepId:'rb1-s5',label:'Publish to Notion',status:'complete',output:'Published: "Product Sync Notes — Feb 14" with transcript, summary, decisions, and action items',receipt:'https://notion.so/product-sync-feb14',duration:'18s'},
  ]},
  { id:'exec-2', runbookId:'rb-2', runbookName:'Weekly Dependency Audit', startedAt:'2026-02-13T14:00:00Z', completedAt:'2026-02-13T14:03:15Z', status:'complete', triggeredBy:'Scheduled: Every Thursday 2:00 PM', steps:[
    {stepId:'rb2-s1',label:'Scan dependencies',status:'complete',output:'Scanned 3 repositories, 847 packages total. Found 3 vulnerabilities.',receipt:'vuln-scan-20260213.json',duration:'1m 42s'},
    {stepId:'rb2-s2',label:'Classify findings',status:'complete',output:'1 critical (lodash CVE-2021-23337), 2 moderate (axios, express-validator). 0 high.',receipt:'classified-vulns-20260213.json',duration:'12s'},
    {stepId:'rb2-s3',label:'Create tickets',status:'complete',output:'Created PRISM-155 for critical lodash vulnerability. Moderate issues added to backlog.',receipt:'jira-security-20260213.log',duration:'35s'},
    {stepId:'rb2-s4',label:'Notify team',status:'complete',output:'Posted to #engineering: "⚠️ 1 critical vulnerability found in lodash. Ticket PRISM-155 created. Please upgrade ASAP."',receipt:'slack-notification-20260213.png',duration:'8s'},
  ]},
  { id:'exec-3', runbookId:'rb-6', runbookName:'Email Response Workflow', startedAt:'2026-02-14T08:30:00Z', completedAt:'2026-02-14T08:31:15Z', status:'complete', triggeredBy:'New email from David Park requiring response', steps:[
    {stepId:'rb6-s1',label:'Analyze context',status:'complete',output:'Email thread: 4 messages. Sender: David Park (VP Eng, Acme Corp). Relationship: 3-year client, key stakeholder. Context: contract renewal with legal concerns.',receipt:'context-analysis-acme.json',duration:'18s'},
    {stepId:'rb6-s2',label:'Determine tone',status:'complete',output:'Recommended: Professional with collaborative undertone. Reasoning: Legal matter requires precision, but long relationship supports warmth.',receipt:'tone-analysis.json',duration:'8s'},
    {stepId:'rb6-s3',label:'Draft response',status:'complete',output:'Draft generated: 127 words addressing both flagged clauses with specific proposals. Pricing discussion deferred to call.',receipt:'draft-acme-renewal.md',duration:'22s'},
    {stepId:'rb6-s4',label:'Queue for approval',status:'complete',output:'Added to approval queue as APPR-1 with medium risk rating. Tone options: Professional, Friendly, Firm.',receipt:'approval-queue-entry.json',duration:'5s'},
  ]},
  { id:'exec-4', runbookId:'rb-4', runbookName:'New Sprint Setup', startedAt:'2026-02-10T09:00:00Z', completedAt:'2026-02-10T09:02:20Z', status:'complete', triggeredBy:'Sprint 11 closed', steps:[
    {stepId:'rb4-s1',label:'Carry over tickets',status:'complete',output:'4 tickets carried over: PRISM-135 (review), PRISM-138 (in-progress), PRISM-142 (new — escalated), ACM-42 (blocked)',receipt:'carryover-sprint12.json',duration:'32s'},
    {stepId:'rb4-s2',label:'Set sprint goals',status:'complete',output:'Sprint 12 goals: 1) Ship API v2 design spec, 2) Resolve auth token bug, 3) Complete Acme webhook migration',receipt:'sprint12-goals.md',duration:'18s'},
    {stepId:'rb4-s3',label:'Create standup template',status:'complete',output:'Standup template posted to #engineering-standup with sprint context and key blockers',receipt:'standup-template-sprint12.md',duration:'12s'},
    {stepId:'rb4-s4',label:'Notify team',status:'complete',output:'Sprint 12 kickoff notification sent to 5 team members with goals, capacity (85%), and key dates',receipt:'sprint12-kickoff-notification.png',duration:'8s'},
  ]},
];

// === APPROVAL QUEUE (expanded to 8) ===

export const approvalQueue: ApprovalItem[] = [
  { id:'appr-1', type:'email', action:'Send email response', target:'David Park <david.park@acmecorp.com>', preview:'Hi David,\n\nThank you for the detailed review. Regarding the flagged clauses:\n\n• Clause 4.2 (Liability Cap): We propose increasing the cap to 2x annual contract value, which aligns with industry standard for accounts of this size.\n• Clause 7.1 (Termination): We\'re comfortable with 90-day notice but would like to add a mutual termination clause for symmetry.\n\nRegarding the 12% pricing increase — we\'d like to discuss this further. Could we schedule a call Thursday afternoon?\n\nBest regards', evidence:['ev-3','ev-3b'], risk:'medium', workspace:'client-a', timestamp:'2026-02-14T10:15:00Z', status:'pending', reasoning:'Response addresses both legal flags with specific proposals. Pricing deferred to call for better negotiation dynamics. Tone: professional with collaborative undertone.' },
  { id:'appr-2', type:'jira', action:'Escalate ticket priority', target:'PRISM-142: Auth token refresh failing', preview:'Change priority from High → Critical. Add labels: "sprint-blocker", "p0". Add comment: "Escalated per Prism analysis — blocking 8 QA test cases and 2 team members. Root cause likely in PR #847 config change."', evidence:['ev-4','ev-4b'], risk:'low', workspace:'personal', timestamp:'2026-02-14T07:50:00Z', status:'pending', reasoning:'QA team blocked for 6+ hours. Sprint 12 timeline at risk. Low risk action — priority change is easily reversible.' },
  { id:'appr-3', type:'calendar', action:'Create calendar event', target:'Sprint 12 Retrospective — Friday 2:00 PM', preview:'Schedule 45-minute retro for Friday Feb 16, 2:00 PM EST. Invite: Sarah Chen, Marcus Williams, Priya Patel, James Liu, You. Agenda: Sprint 12 outcomes, velocity trend discussion, process improvements.', evidence:[], risk:'low', workspace:'personal', timestamp:'2026-02-14T09:00:00Z', status:'pending' },
  { id:'appr-4', type:'email', action:'Send check-in email', target:'Alex Rivera <alex@meridianlabs.com>', preview:'Hi Alex,\n\nHope all is well! Wanted to check in on the webhook v2 migration timeline. We noticed the spec was updated with some breaking changes, and we want to make sure we\'re aligned on the March 15 transition deadline.\n\nA few quick questions:\n1. Are you planning to support both v1 and v2 during the transition?\n2. Do you have updated API docs for the new endpoints?\n3. Would a 15-min sync call be helpful?\n\nLooking forward to hearing from you.\n\nBest', evidence:['ev-5'], risk:'low', workspace:'client-b', timestamp:'2026-02-14T10:05:00Z', status:'pending', reasoning:'12 days since last contact. Integration questions unresolved. Proactive check-in to prevent project delays.' },
  { id:'appr-5', type:'slack', action:'Post to #engineering', target:'Slack — #engineering channel', preview:'📋 Sprint 12 Planning Prep\n\nKey items for today\'s planning session (11:00 AM):\n• PRISM-142 (auth bug) — needs P0 discussion\n• API v2 spec review — design phase starting\n• 4 tickets carried from Sprint 11\n• Team capacity: 85% (James OOO Friday)\n\nPlease review the sprint backlog before the meeting.', evidence:['ev-8'], risk:'low', workspace:'personal', timestamp:'2026-02-14T10:20:00Z', status:'pending' },
  { id:'appr-6', type:'notion', action:'Publish meeting notes', target:'Notion — Sprint 11 Retro Notes', preview:'Publishing formatted retro notes with 3 action items, improvement themes, and team sentiment analysis. Auto-generated from Zoom transcript.', evidence:['ev-13','ev-13b'], risk:'low', workspace:'personal', timestamp:'2026-02-12T16:30:00Z', status:'approved' },
  { id:'appr-7', type:'jira', action:'Create Jira tickets from meeting', target:'3 new tickets from Product Sync', preview:'PRISM-156: Onboard frontend contractor (Sarah, Sprint 12)\nPRISM-157: Finalize API v2 spec (You, Sprint 12)\nPRISM-158: Update Q1 roadmap in Notion (David Kim, Sprint 12)', evidence:['ev-1','ev-2'], risk:'low', workspace:'personal', timestamp:'2026-02-14T09:55:00Z', status:'approved' },
  { id:'appr-8', type:'destructive', action:'Archive stale Jira tickets', target:'7 tickets with no activity for 30+ days', preview:'Archive the following tickets: PRISM-98, PRISM-101, PRISM-104, PRISM-109, PRISM-112, PRISM-118, PRISM-121. All have been inactive for 30+ days with no assignee updates.', evidence:[], risk:'high', workspace:'personal', timestamp:'2026-02-13T09:00:00Z', status:'deferred', reasoning:'Bulk archive of 7 tickets. High risk due to irreversibility — recommend reviewing each ticket before confirming.' },
];

// === MEETINGS (expanded to 5) ===

export const meetings: Meeting[] = [
  {
    id:'mtg-1', title:'Sprint 12 Planning', startTime:'2026-02-14T11:00:00Z', endTime:'2026-02-14T12:00:00Z',
    attendees:['You','Sarah Chen','Marcus Williams','Priya Patel','James Liu'],
    agenda:['Review Sprint 11 outcomes & velocity','Discuss PRISM-142 escalation','Assign Sprint 12 tickets','Capacity planning (James OOO Friday)','API v2 design phase kickoff'],
    openLoops:['Auth migration timeline still TBD from last 3 meetings','API v2 scope refinement — no consensus yet','Code review rotation not implemented despite retro agreement'],
    lastDecisions:['Analytics dashboard deprioritized to Q2','API v2 is now P0','Hired contractor for frontend work','Staging health checks to be implemented'],
    status:'upcoming', workspace:'personal',
    meetingAssists:[
      {id:'ma-1',type:'divergence-alert',content:'Discussion is drifting toward analytics features — this was explicitly deprioritized in last week\'s sync. Suggest redirecting to Sprint 12 ticket assignment.',evidence:'Product Sync Feb 14: "Agreed to deprioritize analytics dashboard in favor of API v2"',confidence:0.92,urgency:'medium'},
      {id:'ma-2',type:'fact-check',content:'Marcus mentioned PR #847 was merged "last week" — it was actually merged Feb 12 (2 days ago). The timeline matters for root cause analysis.',evidence:'GitHub: PR #847 merged Feb 12, 2026 at 3:42 PM',confidence:0.98,urgency:'low'},
      {id:'ma-3',type:'talking-point',content:'Sprint velocity has declined 3 consecutive sprints (94% → 88% → 82%). This should be raised during capacity planning.',evidence:'Jira sprint reports: Sprint 9 (94%), Sprint 10 (88%), Sprint 11 (82%)',confidence:0.95,urgency:'high'},
      {id:'ma-4',type:'suggestion',content:'James mentioned being in 6h of meetings daily during retro. Consider proposing "no-meeting afternoons" during capacity discussion.',evidence:'Sprint 11 Retro transcript: "I\'m in 6 hours of meetings a day. When am I supposed to code?"',confidence:0.89,urgency:'medium'},
    ],
  },
  {
    id:'mtg-2', title:'Product Sync — Q1 Priorities', startTime:'2026-02-14T09:00:00Z', endTime:'2026-02-14T09:45:00Z',
    attendees:['You','Sarah Chen','David Kim'],
    agenda:['Q1 roadmap review','Resource allocation','Risk assessment','Contractor onboarding plan'],
    openLoops:[], lastDecisions:[],
    status:'ended', workspace:'personal',
    transcript:[
      {speaker:'You',text:'Let\'s start with the roadmap. Where are we on the Q1 priorities?',timestamp:'09:02'},
      {speaker:'Sarah Chen',text:'I think we should push analytics to Q2 and focus on getting API v2 shipped. The auth migration is already behind and that\'s blocking several downstream features.',timestamp:'09:04'},
      {speaker:'You',text:'Agreed. The auth migration is the critical path right now. What\'s the realistic timeline?',timestamp:'09:06'},
      {speaker:'David Kim',text:'If we focus the team, I think we can have API v2 design spec done by end of Sprint 12 and implementation started in Sprint 13.',timestamp:'09:08'},
      {speaker:'Sarah Chen',text:'That\'s optimistic. We still have the auth bug blocking QA. And sprint velocity has been declining.',timestamp:'09:10'},
      {speaker:'You',text:'Fair point. Let\'s be conservative in the roadmap but aggressive in execution. What about the contractor?',timestamp:'09:12'},
      {speaker:'Sarah Chen',text:'I\'ll onboard them next week. They can start with the settings page redesign — it\'s self-contained and a good ramp-up project.',timestamp:'09:14'},
      {speaker:'David Kim',text:'Sounds good. I\'ll update the roadmap in Notion today with the revised priorities.',timestamp:'09:16'},
      {speaker:'You',text:'Perfect. Let\'s also flag the velocity trend in Sprint 12 planning today. Three consecutive declines is a pattern we need to address.',timestamp:'09:18'},
    ],
    decisions:['API v2 prioritized as P0 for Q1','Analytics dashboard moved to Q2 backlog','Contractor starts frontend work next week (settings page redesign)','Roadmap to be updated with conservative timelines'],
    actionItems:['Sarah: Onboard contractor by Monday Feb 17','You: Finalize API v2 spec by end of Sprint 12','David: Update Q1 roadmap in Notion today','You: Raise velocity trend in Sprint 12 planning'],
    unansweredQuestions:['What is the exact timeline for auth migration completion?','Do we need additional QA resources for Sprint 12?','Should we hire a second contractor for API v2 frontend work?'],
    sentiment:'Productive and aligned. Slight tension around timeline realism.',
    keyMoments:[{timestamp:'09:04',label:'Key decision: Analytics deprioritized',type:'decision'},{timestamp:'09:10',label:'Velocity concern raised',type:'risk'},{timestamp:'09:14',label:'Contractor plan confirmed',type:'action'}],
  },
  {
    id:'mtg-3', title:'Sprint 11 Retrospective', startTime:'2026-02-12T15:00:00Z', endTime:'2026-02-12T15:45:00Z',
    attendees:['You','Sarah Chen','Marcus Williams','Priya Patel','James Liu'],
    agenda:['What went well','What didn\'t go well','Action items for improvement'],
    openLoops:[], lastDecisions:[],
    status:'ended', workspace:'personal',
    transcript:[
      {speaker:'You',text:'Let\'s start with what went well this sprint.',timestamp:'15:02'},
      {speaker:'Priya Patel',text:'The notification system rewrite shipped on time. Really happy with the new architecture.',timestamp:'15:04'},
      {speaker:'Marcus Williams',text:'Dashboard performance PR is ready for review. Got a 40% improvement on initial load.',timestamp:'15:06'},
      {speaker:'You',text:'Great work both of you. Now, what didn\'t go well?',timestamp:'15:08'},
      {speaker:'Marcus Williams',text:'Code reviews are taking too long. I\'ve had PRs sitting for 4+ days. It\'s really frustrating and blocking my flow.',timestamp:'15:10'},
      {speaker:'Sarah Chen',text:'We need a rotation system. I\'ll set one up this week.',timestamp:'15:12'},
      {speaker:'Priya Patel',text:'Staging has been down 3 times this sprint. We need automated health checks. I can\'t run my test suites reliably.',timestamp:'15:14'},
      {speaker:'James Liu',text:'I\'m in 6 hours of meetings a day. When am I supposed to code? I had 2 days this sprint where I wrote zero lines of code.',timestamp:'15:16'},
      {speaker:'You',text:'That\'s a serious problem. Let\'s address all three. Sarah — review rotation. Marcus — staging health checks. I\'ll audit our meeting calendar.',timestamp:'15:18'},
    ],
    decisions:['Implement code review rotation system','Set up automated staging health checks','Audit and reduce meeting load for engineering team'],
    actionItems:['Sarah: Set up code review rotation by Feb 17','Marcus: Implement staging health check cron by Feb 19','You: Audit meeting calendar and propose cuts by Feb 16','James: Document which meetings are optional vs required'],
    unansweredQuestions:['Should we adopt a formal SLA for code reviews (e.g., 24-hour turnaround)?','Can we get budget for a dedicated staging environment?'],
    sentiment:'Frustrated but constructive. Team clearly feeling the pressure of declining velocity.',
    keyMoments:[{timestamp:'15:10',label:'Review bottleneck surfaced',type:'problem'},{timestamp:'15:16',label:'Meeting overload flagged',type:'problem'},{timestamp:'15:18',label:'3 action items assigned',type:'action'}],
  },
  {
    id:'mtg-4', title:'Acme Corp — Quarterly Business Review', startTime:'2026-02-14T14:00:00Z', endTime:'2026-02-14T15:00:00Z',
    attendees:['You','David Park','Lisa Chen (Acme)','Tom Bradley (Acme)'],
    agenda:['Q4 delivery review','Contract renewal discussion','2026 roadmap alignment','Webhook v2 migration status'],
    openLoops:['Pricing discussion from last QBR unresolved','API rate limiting concerns raised in December'],
    lastDecisions:['Webhook v1 to be maintained through Q1','Monthly sync cadence agreed'],
    status:'upcoming', workspace:'client-a',
    meetingAssists:[
      {id:'ma-5',type:'talking-point',content:'Acme\'s NPS score dropped from 78 to 72 last quarter. Proactively address this — likely related to the API rate limiting issues they raised in December.',evidence:'Notion — Client Database: Acme NPS Q3: 78, Q4: 72',confidence:0.88,urgency:'high'},
      {id:'ma-6',type:'fact-check',content:'If pricing comes up, note: their current contract is $240K ARR with 8% annual increase. The proposed 12% is 50% above their historical rate.',evidence:'Notion — Acme account history',confidence:0.97,urgency:'medium'},
    ],
  },
  {
    id:'mtg-5', title:'1:1 with Sarah Chen', startTime:'2026-02-16T14:00:00Z', endTime:'2026-02-16T14:30:00Z',
    attendees:['You','Sarah Chen'],
    agenda:['Contractor onboarding plan','API v2 realistic timeline','Sprint 12 capacity concerns','Career development check-in'],
    openLoops:['Sarah mentioned burnout concerns 2 weeks ago','Promotion discussion from January still pending'],
    lastDecisions:['Sarah to lead API v2 design phase','Weekly 1:1 moved to Thursdays'],
    status:'upcoming', workspace:'personal',
    meetingAssists:[
      {id:'ma-7',type:'suggestion',content:'Sarah mentioned feeling burned out 2 weeks ago. Consider opening with a genuine check-in before diving into work topics.',evidence:'1:1 notes Jan 30: "Sarah expressed feeling stretched thin across too many projects"',confidence:0.85,urgency:'medium'},
    ],
  },
];

// === COMM THREADS (expanded to 6) ===

export const commThreads: CommThread[] = [
  { id:'comm-1', type:'email', subject:'Re: Contract renewal — Acme Corp', from:'David Park', preview:'Our legal team has reviewed the renewal and flagged clauses 4.2 (liability cap) and 7.1 (termination notice period). The proposed 12% pricing increase is above our typical annual adjustment. Can we schedule a call this week to discuss?', needsResponse:true, draftResponse:'Hi David,\n\nThank you for the detailed review. Regarding the flagged clauses:\n\n• Clause 4.2 (Liability Cap): We propose increasing the cap to 2x annual contract value, which aligns with industry standard for accounts of this size.\n• Clause 7.1 (Termination): We\'re comfortable with 90-day notice but would like to add a mutual termination clause for symmetry.\n\nRegarding the 12% pricing increase — we\'d like to discuss this further. Could we schedule a call Thursday afternoon?\n\nBest regards', reasoning:'Response addresses both flagged clauses with specific, reasonable proposals. Pricing discussion strategically deferred to call where nuance is easier. Tone calibrated for long-term client relationship (3 years, $240K ARR).', toneOptions:['Professional','Friendly','Firm'], evidence:['ev-3','ev-3b'], workspace:'client-a', timestamp:'2026-02-14T08:15:00Z', lastContact:'2026-02-14T08:15:00Z', urgency:'high', daysSinceContact:0 },
  { id:'comm-2', type:'email', subject:'Quick question about webhook payload format', from:'Alex Rivera', preview:'Hey, just wanted to confirm — are you planning to support both v1 and v2 payload formats during the transition period? Also, do you have an ETA on the updated API docs?', needsResponse:true, draftResponse:'Hi Alex,\n\nGreat questions. Yes, we plan to support both v1 and v2 formats during a 30-day transition period (through March 15). We\'ll send deprecation notices for v1 starting March 1.\n\nThe updated API docs are in progress — I expect to have them ready by end of next week. Would it help to schedule a quick 15-min sync to walk through the key changes?\n\nBest', reasoning:'Confirms backward compatibility and provides specific timeline. Offers proactive support call to strengthen relationship after 12-day contact gap.', toneOptions:['Casual','Professional'], evidence:['ev-5'], workspace:'client-b', timestamp:'2026-02-13T15:30:00Z', lastContact:'2026-02-02T10:00:00Z', urgency:'medium', daysSinceContact:12 },
  { id:'comm-3', type:'slack', subject:'Staging environment down — again', from:'Marcus Williams', preview:'Hey, staging seems to be down again. Getting 502 errors on all endpoints. This is the 3rd time this sprint. My PR #851 review is blocked because I can\'t test against staging.', needsResponse:true, draftResponse:'Hey Marcus, looking into it now. I can see the 502s in the logs — looks like the auth middleware is crashing on token refresh (related to PRISM-142). As a workaround, you can test against the local dev environment with `AUTH_BYPASS=true`. I\'m escalating PRISM-142 to P0 right now.', reasoning:'Acknowledges frustration, provides immediate workaround, and connects to the root cause (PRISM-142). Shows action being taken.', toneOptions:['Casual','Direct'], workspace:'personal', timestamp:'2026-02-14T07:00:00Z', lastContact:'2026-02-14T07:00:00Z', urgency:'high', daysSinceContact:0 },
  { id:'comm-4', type:'email', subject:'Board deck feedback — 3 items to address', from:'Rachel Torres (CFO)', preview:'The deck looks good overall. Three things: 1) ARR projections need to reflect the Meridian expansion. 2) Slide 14 churn — break down by enterprise vs SMB. 3) Hiring plan shows 4 eng hires but budget is for 3.', needsResponse:true, draftResponse:'Hi Rachel,\n\nThank you for the thorough review. I\'ll address all three items:\n\n1. ARR projections: Will update to include the Meridian expansion deal (expected close March). This should add ~$85K to Q1 projections.\n2. Churn breakdown: I\'ll segment by enterprise vs SMB. Quick preview: enterprise churn is 2.1%, SMB is 8.4%.\n3. Hiring plan: Corrected — will show 3 approved positions with a note about the 4th pending Q2 budget review.\n\nI\'ll have the updated deck to you by Wednesday EOD for re-review.\n\nBest', reasoning:'Addresses each point specifically with data where available. Commits to clear timeline. Professional tone appropriate for CFO communication.', toneOptions:['Professional','Concise'], evidence:['ev-10'], workspace:'personal', timestamp:'2026-02-13T17:30:00Z', lastContact:'2026-02-13T17:30:00Z', urgency:'high', daysSinceContact:1 },
  { id:'comm-5', type:'email', subject:'Contractor onboarding — IT access request', from:'HR Team', preview:'The frontend contractor (Alex Kim) is confirmed to start Monday Feb 17. We need the following from you: 1) GitHub org invite, 2) Jira project access, 3) Notion workspace access, 4) Slack channel invites. Please submit access requests by Friday.', needsResponse:true, draftResponse:'Hi HR Team,\n\nThanks for confirming. I\'ll submit the access requests today:\n\n1. GitHub: Will invite to prism-eng org with contributor role\n2. Jira: Adding to PRISM project with developer permissions\n3. Notion: Inviting to Engineering workspace (read/write)\n4. Slack: Adding to #engineering, #frontend, #standup channels\n\nSarah Chen will be the onboarding buddy — she\'ll handle the first-week orientation.\n\nBest', reasoning:'Prompt response with specific details for each access request. Identifies onboarding buddy proactively.', toneOptions:['Professional','Friendly'], workspace:'personal', timestamp:'2026-02-14T09:15:00Z', lastContact:'2026-02-14T09:15:00Z', urgency:'medium', daysSinceContact:0 },
  { id:'comm-6', type:'slack', subject:'API v2 design question', from:'James Liu', preview:'Hey, quick question about the API v2 design. Should we use REST or GraphQL for the new endpoints? I\'ve been researching both and have some thoughts. Want to sync before I write up the proposal?', needsResponse:true, workspace:'personal', timestamp:'2026-02-14T10:00:00Z', lastContact:'2026-02-14T10:00:00Z', urgency:'low', daysSinceContact:0 },
];

// === JIRA TICKETS (expanded to 14) ===

export const jiraTickets: JiraTicket[] = [
  { id:'jt-1', key:'PRISM-142', title:'Auth token refresh failing in staging', status:'in-progress', priority:'critical', assignee:'You', sprint:'Sprint 12', prismAnalysis:'Root cause identified: Token TTL configuration mismatch between staging and production environments. Introduced in PR #847 which updated the auth middleware but only modified production config. Staging still using old 30-minute TTL instead of 24-hour.', recommendedActions:['Compare auth middleware config: staging vs production','Update staging config to match production TTL settings','Add config validation to CI pipeline to prevent future mismatches','Notify QA team once fix is deployed'], evidenceLinks:['ev-4','ev-4b'], timeLogged:'2h 30m', workspace:'personal', storyPoints:3 },
  { id:'jt-2', key:'PRISM-148', title:'API v2: Design endpoint schema', status:'todo', priority:'high', assignee:'You', sprint:'Sprint 12', prismAnalysis:'Based on meeting decisions, this is the critical path item for Q1. Recommend starting with auth and user endpoints, then expanding to data APIs. Reference the existing v1 schema for backward compatibility considerations.', recommendedActions:['Review v1 API schema for migration path','Draft OpenAPI spec for core endpoints','Schedule design review with Sarah and James'], timeLogged:'0m', workspace:'personal', storyPoints:8 },
  { id:'jt-3', key:'PRISM-149', title:'API v2: Implement auth endpoints', status:'todo', priority:'high', assignee:'Sarah Chen', sprint:'Sprint 12', timeLogged:'0m', workspace:'personal', storyPoints:5, blockedBy:'PRISM-148' },
  { id:'jt-4', key:'PRISM-150', title:'Settings page redesign', status:'todo', priority:'medium', assignee:'Contractor (Alex Kim)', sprint:'Sprint 12', prismAnalysis:'Good onboarding task for new contractor. Self-contained scope with clear design specs in Figma. Note: button style inconsistency detected between settings and main views — address in this ticket.', recommendedActions:['Share Figma mockups with contractor on day 1','Align button styles with main dashboard (use rounded-md, --primary)','Include dark mode support'], timeLogged:'0m', workspace:'personal', storyPoints:5 },
  { id:'jt-5', key:'PRISM-135', title:'Dashboard performance optimization', status:'review', priority:'medium', assignee:'Marcus Williams', sprint:'Sprint 12', prismAnalysis:'PR shows 40% improvement on initial load time. However, the PR has been in review for 4 days — contributing to the code review bottleneck identified in Sprint 11 retro.', recommendedActions:['Prioritize review — this has been waiting 4 days','Check for memory leak in the new virtualized list implementation','Run lighthouse audit before and after merge'], evidenceLinks:['ev-8'], timeLogged:'6h 15m', workspace:'personal', storyPoints:5 },
  { id:'jt-6', key:'PRISM-138', title:'Fix notification delivery delays', status:'done', priority:'high', assignee:'Priya Patel', sprint:'Sprint 12', prismAnalysis:'Completed successfully. New notification architecture reduces delivery latency from 4.2s to 0.3s average. Well-tested with 98% coverage.', timeLogged:'4h 45m', workspace:'personal', storyPoints:3 },
  { id:'jt-7', key:'ACM-42', title:'Acme webhook integration — v2 migration', status:'in-progress', priority:'high', assignee:'You', sprint:'Sprint 3', prismAnalysis:'Blocked by missing API documentation from Acme team. Follow-up email sent Feb 11 with no response. Consider escalating through David Park in the upcoming QBR.', recommendedActions:['Raise in QBR meeting today at 2 PM','Ask David Park to expedite API docs from their team','Prepare migration plan assuming v2 spec from Notion'], evidenceLinks:['ev-12','ev-12b'], timeLogged:'3h 10m', workspace:'client-a', storyPoints:8, blockedBy:'Waiting on Acme API docs' },
  { id:'jt-8', key:'MER-18', title:'Meridian payload format update', status:'todo', priority:'medium', assignee:'You', sprint:'Sprint 2', prismAnalysis:'Blocked by missing API docs from Meridian. Alex Rivera last contacted 12 days ago. Spec in Notion has been updated but may not reflect latest changes.', recommendedActions:['Follow up with Alex Rivera','Review Notion spec for latest changes','Plan migration with 30-day transition period'], timeLogged:'0m', workspace:'client-b', storyPoints:5 },
  { id:'jt-9', key:'PRISM-151', title:'Implement code review rotation', status:'todo', priority:'medium', assignee:'Sarah Chen', sprint:'Sprint 12', prismAnalysis:'Action item from Sprint 11 retro. Currently 3 PRs blocked for 4+ days. Rotation system should reduce average review time from 3.2 days to under 1 day.', timeLogged:'0m', workspace:'personal', storyPoints:2 },
  { id:'jt-10', key:'PRISM-152', title:'Set up staging health checks', status:'todo', priority:'medium', assignee:'Marcus Williams', sprint:'Sprint 12', prismAnalysis:'Action item from Sprint 11 retro. Staging has been down 3 times this sprint. Automated health checks would catch issues within 5 minutes.', timeLogged:'0m', workspace:'personal', storyPoints:3 },
  { id:'jt-11', key:'PRISM-153', title:'Audit meeting calendar', status:'in-progress', priority:'medium', assignee:'You', sprint:'Sprint 12', prismAnalysis:'James reported 6h/day in meetings. Initial audit shows team average is 4.2h/day. Recommend cutting 3 recurring meetings and introducing no-meeting afternoons.', recommendedActions:['Identify meetings that can be async','Propose no-meeting Wednesday/Friday afternoons','Get team buy-in at Sprint 12 planning'], timeLogged:'1h 15m', workspace:'personal', storyPoints:2 },
  { id:'jt-12', key:'PRISM-155', title:'Critical: Upgrade lodash (CVE-2021-23337)', status:'todo', priority:'critical', assignee:'Priya Patel', sprint:'Sprint 12', prismAnalysis:'Auto-created by security audit. Prototype pollution vulnerability. Upgrade from 4.17.20 to 4.17.21+. Low effort, high impact.', recommendedActions:['Run npm audit fix','Verify no breaking changes in lodash 4.17.21','Update lock file and run test suite'], timeLogged:'0m', workspace:'personal', storyPoints:1 },
  { id:'jt-13', key:'PRISM-156', title:'Onboard frontend contractor', status:'todo', priority:'high', assignee:'Sarah Chen', sprint:'Sprint 12', prismAnalysis:'Contractor Alex Kim starts Monday Feb 17. Access requests submitted. Sarah is onboarding buddy. First task: settings page redesign (PRISM-150).', timeLogged:'0m', workspace:'personal', storyPoints:2 },
  { id:'jt-14', key:'ACM-45', title:'Acme API rate limiting review', status:'todo', priority:'medium', assignee:'You', sprint:'Sprint 3', prismAnalysis:'Raised by Acme in December QBR. Their NPS dropped from 78 to 72, likely related. Should be addressed proactively in today QBR.', recommendedActions:['Review current rate limits vs Acme usage patterns','Propose tiered rate limiting for enterprise clients','Prepare data for QBR discussion'], timeLogged:'0m', workspace:'client-a', storyPoints:5 },
];

// === NOTION PAGES (expanded to 10) ===

export const notionPages: NotionPage[] = [
  { id:'np-1', title:'Product Sync Notes \u2014 Feb 14', type:'meeting-summary', lastEdited:'2026-02-14T09:50:00Z', editedBy:'Prism', workspace:'personal', prismGenerated:true, wordCount:287, linkedEntities:['API v2','Analytics Dashboard','Sarah Chen','David Kim'] },
  { id:'np-2', title:'API v2 Specification', type:'doc', lastEdited:'2026-02-13T17:00:00Z', editedBy:'You', workspace:'personal', prismGenerated:false, wordCount:2840, linkedEntities:['API v2','Auth Service','REST endpoints'] },
  { id:'np-3', title:'Sprint 11 Retrospective', type:'meeting-summary', lastEdited:'2026-02-12T16:00:00Z', editedBy:'Prism', workspace:'personal', prismGenerated:true, wordCount:412, linkedEntities:['Sprint 11','Code Review','Staging','Meeting Overload'] },
  { id:'np-4', title:'Acme Corp \u2014 Integration Guide', type:'wiki', lastEdited:'2026-02-11T10:00:00Z', editedBy:'You', workspace:'client-a', prismGenerated:false, wordCount:1560, linkedEntities:['Acme Corp','Webhook v2','API Docs'] },
  { id:'np-5', title:'Meridian Labs \u2014 Webhook Spec v2', type:'doc', lastEdited:'2026-02-13T16:00:00Z', editedBy:'Alex Rivera', workspace:'client-b', prismGenerated:false, wordCount:890, linkedEntities:['Meridian Labs','Webhook v2','Payload Format'] },
  { id:'np-6', title:'Q1 2026 Product Roadmap', type:'doc', lastEdited:'2026-02-14T09:45:00Z', editedBy:'David Kim', workspace:'personal', prismGenerated:false, wordCount:1200, linkedEntities:['API v2','Analytics Dashboard','Auth Migration','Hiring Plan'] },
  { id:'np-7', title:'Engineering Team Handbook', type:'wiki', lastEdited:'2026-02-10T14:00:00Z', editedBy:'Sarah Chen', workspace:'personal', prismGenerated:false, wordCount:4200, linkedEntities:['Onboarding','Code Review','CI/CD','Deployment'] },
  { id:'np-8', title:'Decision Log \u2014 Q1 2026', type:'decision-log', lastEdited:'2026-02-14T09:55:00Z', editedBy:'Prism', workspace:'personal', prismGenerated:true, wordCount:680, linkedEntities:['API v2','Analytics Dashboard','Contractor','Sprint 12'] },
  { id:'np-9', title:'Acme Corp \u2014 Account History', type:'wiki', lastEdited:'2026-02-13T10:00:00Z', editedBy:'You', workspace:'client-a', prismGenerated:false, wordCount:950, linkedEntities:['Acme Corp','David Park','Contract Renewal','NPS'] },
  { id:'np-10', title:'Meeting Template \u2014 Sprint Planning', type:'template', lastEdited:'2026-01-20T09:00:00Z', editedBy:'You', workspace:'personal', prismGenerated:false, wordCount:320, linkedEntities:['Sprint Planning','Agenda','Capacity'] },
];

// === MEMORY ITEMS (expanded to 15) ===

export const memoryItems: MemoryItem[] = [
  { id:'mem-1', type:'decision', content:'API v2 is P0 for Q1 2026. Analytics dashboard deprioritized to Q2.', source:'Product Sync \u2014 Feb 14', lastVerified:'2026-02-14T09:45:00Z', workspace:'personal', confidence:0.98, usageCount:4 },
  { id:'mem-2', type:'fact', content:'Acme Corp contract renewal deadline: February 21, 2026. Current ARR: $240K. Last renewal at 8% increase.', source:'Email \u2014 David Park + Notion Account DB', lastVerified:'2026-02-14T08:15:00Z', workspace:'client-a', confidence:0.99, usageCount:6 },
  { id:'mem-3', type:'preference', content:'Prefer 45-minute meetings over 60-minute. Always include agenda. No meetings before 9 AM.', source:'User setting', lastVerified:'2026-01-15T10:00:00Z', workspace:'personal', confidence:1.0, usageCount:23 },
  { id:'mem-4', type:'fact', content:'Meridian Labs uses webhook payload v2 format starting March 15, 2026. 30-day transition period.', source:'Notion \u2014 Meridian Spec', lastVerified:'2026-02-13T16:00:00Z', workspace:'client-b', confidence:0.96, usageCount:3 },
  { id:'mem-5', type:'template', content:'Weekly status report format: Completed / In Progress / Blocked / Risks / Next Week / Metrics', source:'User created', lastVerified:'2026-02-07T10:00:00Z', workspace:'personal', confidence:1.0, usageCount:47 },
  { id:'mem-6', type:'decision', content:'Contractor (Alex Kim) hired for frontend work. Starts Feb 17. First task: settings page redesign.', source:'Product Sync \u2014 Feb 14', lastVerified:'2026-02-14T09:20:00Z', workspace:'personal', confidence:0.98, usageCount:2 },
  { id:'mem-7', type:'pattern', content:'Sprint velocity declining: 94% to 88% to 82% over last 3 sprints. Primary drivers: unplanned work (25% of capacity) and meeting overload.', source:'Jira Sprint Reports + Retro Analysis', lastVerified:'2026-02-14T06:30:00Z', workspace:'personal', confidence:0.91, usageCount:5 },
  { id:'mem-8', type:'behavioral', content:'You tend to defer pricing discussions to calls instead of email. This has led to 2x longer negotiation cycles in 4 of last 6 client negotiations.', source:'Prism Behavioral Analysis', lastVerified:'2026-02-14T08:45:00Z', workspace:'personal', confidence:0.84, usageCount:2 },
  { id:'mem-9', type:'fact', content:'Sarah Chen expressed burnout concerns on Jan 30. Promotion discussion from January still pending.', source:'1:1 Notes \u2014 Jan 30', lastVerified:'2026-01-30T14:30:00Z', workspace:'personal', confidence:0.92, usageCount:3 },
  { id:'mem-10', type:'preference', content:'Email tone for Acme Corp: Professional with collaborative undertone. For Meridian Labs: Casual and direct.', source:'Communication history analysis', lastVerified:'2026-02-14T08:30:00Z', workspace:'personal', confidence:0.88, usageCount:12 },
  { id:'mem-11', type:'fact', content:'Code review average turnaround: 3.2 days. Target after rotation: under 1 day. Marcus has 3 PRs waiting 4+ days.', source:'Jira + Slack analysis', lastVerified:'2026-02-14T06:00:00Z', workspace:'personal', confidence:0.93, usageCount:4 },
  { id:'mem-12', type:'decision', content:'Board deck presentation scheduled for Feb 19. CFO requested 3 changes on Feb 13. None started yet.', source:'Email \u2014 Rachel Torres', lastVerified:'2026-02-13T17:30:00Z', workspace:'personal', confidence:0.99, usageCount:2 },
  { id:'mem-13', type:'pattern', content:'40% of meeting decisions have no follow-up tracking within 48 hours. Sprint retro decisions worst (0% tracked), product syncs best (80%).', source:'Prism Pattern Engine', lastVerified:'2026-02-13T12:00:00Z', workspace:'personal', confidence:0.91, usageCount:3 },
  { id:'mem-14', type:'fact', content:'James Liu averaging 6 hours of meetings per day. Team average: 4.2 hours. He had 2 zero-code days in Sprint 11.', source:'Calendar + Slack analysis', lastVerified:'2026-02-12T15:16:00Z', workspace:'personal', confidence:0.95, usageCount:4 },
  { id:'mem-15', type:'preference', content:'Sprint retrospectives should use Start/Stop/Continue format. Keep to 45 minutes. Action items must have owners and due dates.', source:'User setting', lastVerified:'2026-02-01T10:00:00Z', workspace:'personal', confidence:1.0, usageCount:11 },
];

// === WEEKLY REPORT (expanded with metrics) ===

export const weeklyReport: WeeklyReport = {
  id:'wr-1', weekOf:'2026-02-10',
  completed:[
    'PRISM-138: Fixed notification delivery delays (latency: 4.2s to 0.3s)',
    'Published API v2 draft specification to Notion (2,840 words)',
    'Completed Acme Corp Q4 billing reconciliation',
    'Sprint 11 retrospective \u2014 3 action items assigned',
    'Weekly dependency audit \u2014 1 critical vulnerability found and ticketed',
    'Product Sync \u2014 Q1 priorities realigned (API v2 now P0)',
  ],
  inProgress:[
    'PRISM-142: Auth token refresh bug (critical, blocking QA)',
    'API v2 endpoint schema design',
    'Acme Corp contract renewal negotiation (deadline: Feb 21)',
    'Meridian Labs webhook v2 migration (blocked on their API docs)',
    'Meeting calendar audit (James at 6h/day)',
    'Board deck updates per CFO feedback (3 items)',
  ],
  blocked:[
    'QA testing blocked by staging auth issues (PRISM-142)',
    'Contractor onboarding waiting on IT provisioning (starts Feb 17)',
    'Acme webhook migration waiting on their API documentation',
    'Code review backlog: 3 PRs waiting 4+ days on Marcus',
  ],
  risks:[
    'Sprint 12 timeline at risk if PRISM-142 not resolved by Wednesday',
    'Acme Corp renewal deadline Friday \u2014 legal review still pending',
    'Sprint velocity declining 3 consecutive sprints (94% to 88% to 82%)',
    'Board deck presentation Feb 19 \u2014 3 CFO changes not started',
    'lodash critical vulnerability (CVE-2021-23337) not yet patched',
  ],
  nextWeek:[
    'Sprint 12 planning and kickoff (today)',
    'Resolve PRISM-142 and unblock QA pipeline',
    'Finalize Acme Corp contract response',
    'Begin API v2 implementation phase',
    'Onboard frontend contractor (Alex Kim)',
    'Submit updated board deck to CFO by Wednesday',
    'Implement code review rotation system',
  ],
  evidenceLinks:['ev-1','ev-3','ev-4','ev-5','ev-8','ev-10','ev-11','ev-13'],
  workspace:'personal',
  metrics:[
    { label:'Sprint Velocity', value:'82%', change:'-6%', trend:'down' },
    { label:'Tickets Completed', value:'8', change:'+2', trend:'up' },
    { label:'Avg Review Time', value:'3.2d', change:'+0.8d', trend:'down' },
    { label:'Meeting Hours/Day', value:'4.2h', change:'+0.5h', trend:'down' },
    { label:'Open Blockers', value:'4', change:'+1', trend:'down' },
    { label:'Client NPS (Acme)', value:'72', change:'-6', trend:'down' },
    { label:'Insights Generated', value:'12', change:'+4', trend:'up' },
    { label:'Approvals Processed', value:'14', change:'+3', trend:'up' },
  ],
};

// === AUDIT LOG ===

export const auditLog: AuditEntry[] = [
  { id:'aud-1', action:'Published meeting notes', target:'Notion \u2014 Product Sync Feb 14', result:'success', actor:'prism', workspace:'personal', timestamp:'2026-02-14T09:55:00Z', details:'Auto-published after Post-Meeting Closeout runbook completed. 287 words, 3 decisions, 3 action items.' },
  { id:'aud-2', action:'Created Jira tickets', target:'PRISM-156, PRISM-157, PRISM-158', result:'success', actor:'prism', workspace:'personal', timestamp:'2026-02-14T09:55:00Z', details:'3 tickets created from Product Sync meeting action items. Assigned to Sarah, You, David Kim.' },
  { id:'aud-3', action:'Drafted email response', target:'David Park \u2014 Acme renewal', result:'pending', actor:'prism', workspace:'client-a', timestamp:'2026-02-14T08:30:00Z', details:'Draft generated and queued for approval (APPR-1). Medium risk. Addresses clauses 4.2 and 7.1.' },
  { id:'aud-4', action:'Security scan completed', target:'3 repositories', result:'success', actor:'prism', workspace:'personal', timestamp:'2026-02-13T14:03:00Z', details:'Found 1 critical, 2 moderate vulnerabilities. Created PRISM-155 for critical finding.' },
  { id:'aud-5', action:'Pattern detected', target:'Meeting decision tracking', result:'success', actor:'prism', workspace:'personal', timestamp:'2026-02-13T12:00:00Z', details:'Analyzed 8 meetings over 14 days. 40% of decisions lack follow-up tracking within 48 hours.' },
  { id:'aud-6', action:'Sprint setup completed', target:'Sprint 12', result:'success', actor:'prism', workspace:'personal', timestamp:'2026-02-10T09:02:00Z', details:'4 tickets carried over, goals set, standup template created, team notified.' },
  { id:'aud-7', action:'Email draft rejected', target:'Follow-up to Lisa Chen (Acme)', result:'failed', actor:'user', workspace:'client-a', timestamp:'2026-02-12T11:00:00Z', details:'User rejected draft \u2014 tone was too formal for the relationship. Prism adjusted tone model for Acme contacts.' },
  { id:'aud-8', action:'Behavioral insight generated', target:'Pricing negotiation pattern', result:'success', actor:'prism', workspace:'personal', timestamp:'2026-02-14T08:45:00Z', details:'Detected pattern: pricing discussions deferred to calls lead to 2x longer negotiation cycles.' },
];

// === INTERVENTION LEDGER ===

export const interventionLedger: InterventionEntry[] = [
  { id:'int-1', recommendation:'Escalate PRISM-142 to Critical priority', decision:'accepted', outcome:'Priority changed, QA team notified. Fix deployed within 4 hours.', timestamp:'2026-02-13T08:00:00Z', workspace:'personal', category:'risk' },
  { id:'int-2', recommendation:'Send proactive check-in to Alex Rivera (Meridian)', decision:'modified', outcome:'User modified tone from Professional to Casual. Email sent, response received within 2 hours.', timestamp:'2026-02-10T10:00:00Z', workspace:'client-b', category:'relationship' },
  { id:'int-3', recommendation:'Archive 7 stale Jira tickets (30+ days inactive)', decision:'declined', outcome:'User wanted to review each ticket individually before archiving.', timestamp:'2026-02-13T09:30:00Z', workspace:'personal', category:'process' },
  { id:'int-4', recommendation:'Create automated post-meeting closeout runbook', decision:'accepted', outcome:'Runbook created (rb-1). Has run 23 times with 96% success rate.', timestamp:'2026-01-20T14:00:00Z', workspace:'personal', category:'process' },
  { id:'int-5', recommendation:'Block 2 hours for deep work on auth bug', decision:'accepted', outcome:'Calendar block created. PRISM-142 root cause identified during focus time.', timestamp:'2026-02-14T07:00:00Z', workspace:'personal', category:'focus-drift' },
  { id:'int-6', recommendation:'Adjust email tone for Acme Corp contacts', decision:'accepted', outcome:'Tone model updated. Next 3 Acme drafts rated appropriate by user.', timestamp:'2026-02-12T11:30:00Z', workspace:'client-a', category:'behavioral' },
];

// === SOURCE FUSION EXAMPLES ===

export const sourceFusions: SourceFusion[] = [
  { id:'sf-1', label:'Sprint 12 readiness assessment', sources:[{name:'Jira',type:'jira',contribution:35},{name:'Slack standup',type:'slack',contribution:20},{name:'Sprint 11 retro',type:'meeting',contribution:25},{name:'Calendar',type:'calendar',contribution:10},{name:'Screen activity',type:'screen',contribution:10}], output:'Sprint 12 at 65% readiness. Key risks: auth bug blocking QA, 3 PRs in review limbo, team capacity at 85%. Recommend resolving PRISM-142 before sprint planning.', timestamp:'2026-02-14T10:00:00Z' },
  { id:'sf-2', label:'Acme Corp relationship health', sources:[{name:'Email threads',type:'email',contribution:30},{name:'Jira tickets',type:'jira',contribution:20},{name:'Notion account DB',type:'notion',contribution:25},{name:'Meeting history',type:'meeting',contribution:15},{name:'NPS data',type:'agent',contribution:10}], output:'Relationship health: 72/100 (declining). NPS dropped 6 points. Contract renewal at risk due to pricing disagreement. Webhook migration blocked. Recommend proactive engagement in QBR today.', timestamp:'2026-02-14T09:00:00Z' },
  { id:'sf-3', label:'API v2 project status', sources:[{name:'Jira backlog',type:'jira',contribution:30},{name:'Notion spec',type:'notion',contribution:25},{name:'Meeting decisions',type:'meeting',contribution:20},{name:'Slack discussions',type:'slack',contribution:15},{name:'GitHub PRs',type:'agent',contribution:10}], output:'API v2 is P0 but behind schedule. Design spec 70% complete. Auth endpoints blocked by PRISM-148. Sprint velocity suggests April 2 delivery vs March 15 target. Gap: 18 days.', timestamp:'2026-02-14T10:15:00Z' },
  { id:'sf-4', label:'Team health and capacity', sources:[{name:'Calendar analysis',type:'calendar',contribution:25},{name:'Slack sentiment',type:'slack',contribution:20},{name:'Jira velocity',type:'jira',contribution:25},{name:'Retro feedback',type:'meeting',contribution:20},{name:'1:1 notes',type:'agent',contribution:10}], output:'Team health: Moderate concern. Velocity declining 3 sprints. James at 6h meetings/day. Sarah showing burnout signs. Marcus frustrated by review bottleneck. Priya performing well. Contractor joining next week should help.', timestamp:'2026-02-14T10:30:00Z' },
];

// === UTILITY FUNCTIONS ===

export function relativeTime(timestamp: string): string {
  const now = new Date('2026-02-14T10:45:00Z');
  const then = new Date(timestamp);
  const diffMs = now.getTime() - then.getTime();
  const diffMins = Math.floor(diffMs / 60000);
  const diffHours = Math.floor(diffMins / 60);
  const diffDays = Math.floor(diffHours / 24);
  if (diffMins < 1) return 'just now';
  if (diffMins < 60) return `${diffMins}m ago`;
  if (diffHours < 24) return `${diffHours}h ago`;
  if (diffDays < 7) return `${diffDays}d ago`;
  return then.toLocaleDateString('en-US', { month:'short', day:'numeric' });
}

export function formatTime(ts: string): string {
  return new Date(ts).toLocaleTimeString('en-US', { hour:'numeric', minute:'2-digit', hour12:true });
}

export function formatDate(ts: string): string {
  return new Date(ts).toLocaleDateString('en-US', { weekday:'short', month:'short', day:'numeric' });
}

export const categoryLabels: Record<InsightCategory, string> = {
  'follow-up':'Follow-up Needed','risk':'Risk Alert','contradiction':'Contradiction','bottleneck':'Bottleneck','relationship':'Relationship','focus-drift':'Focus Drift','process':'Process Improvement','pattern':'Pattern Detected','behavioral':'Behavioral Insight','strategic':'Strategic Opportunity',
};

export const categoryColors: Record<InsightCategory, string> = {
  'follow-up':'text-primary','risk':'text-destructive','contradiction':'text-amber-600 dark:text-amber-400','bottleneck':'text-claude-blue','relationship':'text-claude-green','focus-drift':'text-muted-foreground','process':'text-claude-blue','pattern':'text-violet-600 dark:text-violet-400','behavioral':'text-pink-600 dark:text-pink-400','strategic':'text-emerald-600 dark:text-emerald-400',
};
