import AppLayout from '@/components/AppLayout';
import { useWorkspace } from '@/contexts/WorkspaceContext';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Switch } from '@/components/ui/switch';
import { Label } from '@/components/ui/label';
import { Badge } from '@/components/ui/badge';
import { PageTransition, StaggerList, StaggerItem, FadeIn, motion } from '@/components/motion';
import { Settings, Shield, Bell, Plug, Eye, Moon, Sun, Brain, Zap, Clock, Globe, Lock, Activity } from 'lucide-react';
import { useTheme } from '@/contexts/ThemeContext';
import { toast } from 'sonner';

export default function SettingsPage() {
  const { current } = useWorkspace();
  const { theme, toggleTheme } = useTheme();

  const integrations = [
    { name: 'Google Calendar', connected: true, description: 'Calendar events and scheduling', itemsProcessed: 12 },
    { name: 'Gmail', connected: true, description: 'Email monitoring and draft generation', itemsProcessed: 47 },
    { name: 'Jira Cloud', connected: true, description: 'Sprint boards, tickets, and analysis', itemsProcessed: 14 },
    { name: 'Notion', connected: true, description: 'Documents, wikis, and meeting notes', itemsProcessed: 8 },
    { name: 'Slack', connected: true, description: 'Channel monitoring and message drafts', itemsProcessed: 31 },
    { name: 'Zoom', connected: true, description: 'Meeting transcription and analysis', itemsProcessed: 3 },
    { name: 'GitHub', connected: false, description: 'Repository monitoring and PR analysis', itemsProcessed: 0 },
    { name: 'Linear', connected: false, description: 'Issue tracking alternative to Jira', itemsProcessed: 0 },
  ];

  return (
    <AppLayout title="Settings" subtitle="Configure Prism behavior, safety controls, and integrations">
      <PageTransition>
        <div className="max-w-2xl">
          <StaggerList className="space-y-4">
            {/* Appearance */}
            <StaggerItem>
              <Card className="bg-card border-border">
                <CardHeader className="pb-2">
                  <CardTitle className="text-sm font-display font-semibold flex items-center gap-2">
                    {theme === 'dark' ? <Moon className="w-4 h-4" /> : <Sun className="w-4 h-4" />}
                    Appearance
                  </CardTitle>
                </CardHeader>
                <CardContent>
                  <div className="flex items-center justify-between">
                    <div>
                      <Label className="text-sm">Dark Mode</Label>
                      <p className="text-xs text-muted-foreground">Switch between light and dark themes</p>
                    </div>
                    <Switch checked={theme === 'dark'} onCheckedChange={() => toggleTheme?.()} />
                  </div>
                </CardContent>
              </Card>
            </StaggerItem>

            {/* Agent Behavior */}
            <StaggerItem>
              <Card className="bg-card border-border">
                <CardHeader className="pb-2">
                  <CardTitle className="text-sm font-display font-semibold flex items-center gap-2">
                    <Brain className="w-4 h-4" />Agent Behavior
                  </CardTitle>
                </CardHeader>
                <CardContent className="space-y-4">
                  {[
                    { label: 'Proactive insights', description: 'Generate insights without being asked', defaultChecked: true, icon: Zap },
                    { label: 'Meeting assist (live)', description: 'Provide real-time suggestions during meetings', defaultChecked: true, icon: Activity },
                    { label: 'Focus drift detection', description: 'Alert when conversations diverge from agenda', defaultChecked: true, icon: Eye },
                    { label: 'Behavioral pattern learning', description: 'Learn from your work patterns to improve recommendations', defaultChecked: true, icon: Brain },
                    { label: 'Auto-draft responses', description: 'Automatically draft email and Slack responses', defaultChecked: false, icon: Zap },
                    { label: 'Scheduled report generation', description: 'Auto-generate weekly status reports every Friday', defaultChecked: true, icon: Clock },
                  ].map((setting, idx) => (
                    <motion.div
                      key={setting.label}
                      initial={{ opacity: 0, x: -4 }}
                      animate={{ opacity: 1, x: 0 }}
                      transition={{ delay: idx * 0.04 }}
                      className="flex items-center justify-between"
                    >
                      <div className="flex items-start gap-2">
                        <setting.icon className="w-3.5 h-3.5 text-muted-foreground mt-0.5" />
                        <div>
                          <Label className="text-sm">{setting.label}</Label>
                          <p className="text-xs text-muted-foreground">{setting.description}</p>
                        </div>
                      </div>
                      <Switch defaultChecked={setting.defaultChecked} onCheckedChange={(checked) => toast.success(`${setting.label} ${checked ? 'enabled' : 'disabled'}`)} />
                    </motion.div>
                  ))}
                </CardContent>
              </Card>
            </StaggerItem>

            {/* Safety */}
            <StaggerItem>
              <Card className="bg-card border-border">
                <CardHeader className="pb-2">
                  <CardTitle className="text-sm font-display font-semibold flex items-center gap-2">
                    <Shield className="w-4 h-4" />Safety &amp; Permissions
                  </CardTitle>
                </CardHeader>
                <CardContent className="space-y-4">
                  {[
                    { label: 'Require approval for emails', description: 'All outbound emails need explicit approval', defaultChecked: true, icon: Lock },
                    { label: 'Require approval for Jira changes', description: 'Ticket updates need approval before execution', defaultChecked: true, icon: Lock },
                    { label: 'Require approval for calendar changes', description: 'Meeting creation/modification needs approval', defaultChecked: true, icon: Lock },
                    { label: 'Allow autonomous read operations', description: 'Prism can read data without approval', defaultChecked: true, icon: Eye },
                    { label: 'Allow autonomous draft creation', description: 'Prism can create drafts without approval', defaultChecked: false, icon: Zap },
                    { label: 'Client-safe mode enforcement', description: 'Prevent cross-workspace data leakage', defaultChecked: true, icon: Globe },
                    { label: 'Audit all agent actions', description: 'Log every action for transparency and review', defaultChecked: true, icon: Activity },
                  ].map((setting, idx) => (
                    <motion.div
                      key={setting.label}
                      initial={{ opacity: 0, x: -4 }}
                      animate={{ opacity: 1, x: 0 }}
                      transition={{ delay: idx * 0.04 }}
                      className="flex items-center justify-between"
                    >
                      <div className="flex items-start gap-2">
                        <setting.icon className="w-3.5 h-3.5 text-muted-foreground mt-0.5" />
                        <div>
                          <Label className="text-sm">{setting.label}</Label>
                          <p className="text-xs text-muted-foreground">{setting.description}</p>
                        </div>
                      </div>
                      <Switch defaultChecked={setting.defaultChecked} onCheckedChange={(checked) => toast.success(`${setting.label} ${checked ? 'enabled' : 'disabled'}`)} />
                    </motion.div>
                  ))}
                </CardContent>
              </Card>
            </StaggerItem>

            {/* Notifications */}
            <StaggerItem>
              <Card className="bg-card border-border">
                <CardHeader className="pb-2">
                  <CardTitle className="text-sm font-display font-semibold flex items-center gap-2">
                    <Bell className="w-4 h-4" />Notifications
                  </CardTitle>
                </CardHeader>
                <CardContent className="space-y-4">
                  {[
                    { label: 'High-priority insights', defaultChecked: true },
                    { label: 'Approval queue updates', defaultChecked: true },
                    { label: 'Meeting pre-briefs (15 min before)', defaultChecked: true },
                    { label: 'Focus drift alerts (live)', defaultChecked: true },
                    { label: 'Runbook completions', defaultChecked: true },
                    { label: 'Weekly report ready', defaultChecked: true },
                    { label: 'Source sync failures', defaultChecked: true },
                    { label: 'Pattern detection alerts', defaultChecked: false },
                  ].map((setting, idx) => (
                    <motion.div
                      key={setting.label}
                      initial={{ opacity: 0, x: -4 }}
                      animate={{ opacity: 1, x: 0 }}
                      transition={{ delay: idx * 0.04 }}
                      className="flex items-center justify-between"
                    >
                      <Label className="text-sm">{setting.label}</Label>
                      <Switch defaultChecked={setting.defaultChecked} onCheckedChange={(checked) => toast.success(`${setting.label} notifications ${checked ? 'enabled' : 'disabled'}`)} />
                    </motion.div>
                  ))}
                </CardContent>
              </Card>
            </StaggerItem>

            {/* Integrations */}
            <StaggerItem>
              <Card className="bg-card border-border">
                <CardHeader className="pb-2">
                  <CardTitle className="text-sm font-display font-semibold flex items-center gap-2">
                    <Plug className="w-4 h-4" />Integrations
                    <span className="text-[10px] font-mono text-muted-foreground font-normal">
                      {integrations.filter(i => i.connected).length}/{integrations.length} connected
                    </span>
                  </CardTitle>
                </CardHeader>
                <CardContent className="space-y-3">
                  {integrations.map((int, idx) => (
                    <motion.div
                      key={int.name}
                      initial={{ opacity: 0, x: -4 }}
                      animate={{ opacity: 1, x: 0 }}
                      transition={{ delay: idx * 0.04 }}
                      className="flex items-center justify-between py-1"
                    >
                      <div>
                        <div className="flex items-center gap-2">
                          <span className="text-sm font-medium">{int.name}</span>
                          <Badge variant={int.connected ? 'default' : 'outline'} className={`text-[10px] h-4 px-1.5 ${int.connected ? 'bg-claude-green/10 text-claude-green border-0' : ''}`}>
                            {int.connected ? 'Connected' : 'Not connected'}
                          </Badge>
                          {int.connected && int.itemsProcessed > 0 && (
                            <span className="text-[10px] text-muted-foreground">{int.itemsProcessed} items</span>
                          )}
                        </div>
                        <p className="text-xs text-muted-foreground">{int.description}</p>
                      </div>
                      <Switch checked={int.connected} onCheckedChange={() => toast.info(int.connected ? `Disconnecting ${int.name}...` : `Connecting ${int.name}...`, { description: 'This would open the OAuth flow' })} />
                    </motion.div>
                  ))}
                </CardContent>
              </Card>
            </StaggerItem>
          </StaggerList>
        </div>
      </PageTransition>
    </AppLayout>
  );
}
