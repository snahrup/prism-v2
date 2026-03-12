import AppLayout from '@/components/AppLayout';
import { apiEndpoints, wsEndpoints, roles } from '@/lib/api-contracts';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';

const methodColors: Record<string, string> = {
  GET: 'bg-claude-green/10 text-claude-green border-claude-green/20',
  POST: 'bg-claude-blue/10 text-claude-blue border-claude-blue/20',
  DELETE: 'bg-destructive/10 text-destructive border-destructive/20',
  WS: 'bg-primary/10 text-primary border-primary/20',
  PUT: 'bg-amber-50 text-amber-700 border-amber-200 dark:bg-amber-900/20 dark:text-amber-400 dark:border-amber-700',
};

export default function ApiDocs() {
  return (
    <AppLayout title="API Documentation" subtitle="Endpoint contracts, WebSocket specs, and role definitions">
      <Tabs defaultValue="rest" className="max-w-4xl">
        <TabsList>
          <TabsTrigger value="rest">REST Endpoints</TabsTrigger>
          <TabsTrigger value="ws">WebSocket</TabsTrigger>
          <TabsTrigger value="roles">Roles</TabsTrigger>
        </TabsList>

        <TabsContent value="rest" className="mt-4 space-y-3">
          {apiEndpoints.map((ep, i) => (
            <Card key={i} className="bg-card border-border">
              <CardContent className="p-4">
                <div className="flex items-center gap-2 mb-2">
                  <Badge className={`text-[10px] h-5 px-2 font-mono border ${methodColors[ep.method] || 'bg-muted text-muted-foreground'}`}>
                    {ep.method}
                  </Badge>
                  <code className="text-sm font-mono text-foreground">{ep.path}</code>
                </div>
                <p className="text-xs text-muted-foreground mb-2">{ep.description}</p>
                {'params' in ep && ep.params && (
                  <div className="mb-2">
                    <span className="text-[10px] font-medium text-muted-foreground">Params: </span>
                    <code className="text-[10px] font-mono text-foreground/70">{ep.params}</code>
                  </div>
                )}
                {'body' in ep && ep.body && (
                  <div className="mb-2">
                    <span className="text-[10px] font-medium text-muted-foreground">Body: </span>
                    <code className="text-[10px] font-mono text-foreground/70">{ep.body}</code>
                  </div>
                )}
                <details className="mt-2">
                  <summary className="text-[10px] font-medium text-primary cursor-pointer">Response example</summary>
                  <pre className="mt-1 p-3 rounded-md bg-muted text-[10px] font-mono overflow-x-auto">{ep.response}</pre>
                </details>
              </CardContent>
            </Card>
          ))}
        </TabsContent>

        <TabsContent value="ws" className="mt-4 space-y-3">
          {wsEndpoints.map((ws, i) => (
            <Card key={i} className="bg-card border-border">
              <CardContent className="p-4">
                <div className="flex items-center gap-2 mb-1">
                  <Badge className="text-[10px] h-5 px-2 font-mono bg-primary/10 text-primary border border-primary/20">WS</Badge>
                  <code className="text-sm font-mono text-foreground">{ws.path}</code>
                </div>
                <p className="text-xs text-muted-foreground">{ws.description}</p>
              </CardContent>
            </Card>
          ))}
        </TabsContent>

        <TabsContent value="roles" className="mt-4 space-y-3">
          {roles.map((role, i) => (
            <Card key={i} className="bg-card border-border">
              <CardContent className="p-4">
                <h3 className="text-sm font-medium mb-1">{role.name}</h3>
                <p className="text-xs text-muted-foreground">{role.permissions}</p>
              </CardContent>
            </Card>
          ))}
        </TabsContent>
      </Tabs>
    </AppLayout>
  );
}
