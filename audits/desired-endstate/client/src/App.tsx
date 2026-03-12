import { Toaster } from "@/components/ui/sonner";
import { TooltipProvider } from "@/components/ui/tooltip";
import NotFound from "@/pages/NotFound";
import { Route, Switch } from "wouter";
import ErrorBoundary from "./components/ErrorBoundary";
import { ThemeProvider } from "./contexts/ThemeContext";
import { WorkspaceProvider } from "./contexts/WorkspaceContext";
import CommandPalette from "./components/CommandPalette";
import Dashboard from "./pages/Dashboard";
import Timeline from "./pages/Timeline";
import Insights from "./pages/Insights";
import Runbooks from "./pages/Runbooks";
import Approvals from "./pages/Approvals";
import Meetings from "./pages/Meetings";
import Comms from "./pages/Comms";
import JiraHub from "./pages/JiraHub";
import NotionHub from "./pages/NotionHub";
import Reports from "./pages/Reports";
import Memory from "./pages/Memory";
import SettingsPage from "./pages/SettingsPage";
import ApiDocs from "./pages/ApiDocs";
import FileStorage from "./pages/FileStorage";
function Router() {
  // make sure to consider if you need authentication for certain routes
  return (
    <Switch>
      <Route path="/" component={Dashboard} />
      <Route path="/timeline" component={Timeline} />
      <Route path="/insights" component={Insights} />
      <Route path="/runbooks" component={Runbooks} />
      <Route path="/approvals" component={Approvals} />
      <Route path="/meetings" component={Meetings} />
      <Route path="/comms" component={Comms} />
      <Route path="/jira" component={JiraHub} />
      <Route path="/notion" component={NotionHub} />
      <Route path="/reports" component={Reports} />
      <Route path="/memory" component={Memory} />
      <Route path="/settings" component={SettingsPage} />
      <Route path="/files" component={FileStorage} />
      <Route path="/api-docs" component={ApiDocs} />
      <Route path="/404" component={NotFound} />
      <Route component={NotFound} />
    </Switch>
  );
}

function App() {
  return (
    <ErrorBoundary>
      <ThemeProvider defaultTheme="light" switchable>
        <WorkspaceProvider>
          <TooltipProvider>
            <Toaster />
            <CommandPalette />
            <Router />
          </TooltipProvider>
        </WorkspaceProvider>
      </ThemeProvider>
    </ErrorBoundary>
  );
}

export default App;
