import { Button } from "@/components/ui/button";
import { AlertCircle, Home } from "lucide-react";
import { useLocation } from "wouter";

export default function NotFound() {
  const [, setLocation] = useLocation();

  return (
    <div className="min-h-screen w-full flex items-center justify-center bg-background">
      <div className="text-center max-w-md mx-4">
        <AlertCircle className="w-12 h-12 text-muted-foreground mx-auto mb-4" />
        <h1 className="text-4xl font-display font-bold text-foreground mb-2">404</h1>
        <p className="text-sm text-muted-foreground mb-6">
          This page doesn't exist. It may have been moved or you may have followed an old link.
        </p>
        <Button onClick={() => setLocation("/")} className="gap-2">
          <Home className="w-4 h-4" />Go to Dashboard
        </Button>
      </div>
    </div>
  );
}
