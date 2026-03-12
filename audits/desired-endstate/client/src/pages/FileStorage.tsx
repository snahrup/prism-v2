import { useState, useRef, useCallback } from 'react';
import { useAuth } from '@/_core/hooks/useAuth';
import { trpc } from '@/lib/trpc';
import AppLayout from '@/components/AppLayout';
import { motion, AnimatePresence } from 'framer-motion';
import { PageTransition, StaggerList, StaggerItem, AnimatedCounter, FadeIn } from '@/components/motion';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import {
  Upload, File, Image, FileText, Film, Music, Archive, Trash2,
  Download, Eye, FolderOpen, HardDrive, Search, Grid, List,
  MoreVertical, X, Check, Loader2, AlertCircle, Plus, Info,
} from 'lucide-react';
import { toast } from 'sonner';
import {
  Dialog, DialogContent, DialogHeader, DialogTitle,
} from '@/components/ui/dialog';
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';

// File type icon mapping
function getFileIcon(mimeType: string) {
  if (mimeType.startsWith('image/')) return Image;
  if (mimeType.startsWith('video/')) return Film;
  if (mimeType.startsWith('audio/')) return Music;
  if (mimeType.includes('pdf')) return FileText;
  if (mimeType.includes('zip') || mimeType.includes('tar') || mimeType.includes('gzip')) return Archive;
  return File;
}

// File type color mapping
function getFileColor(mimeType: string) {
  if (mimeType.startsWith('image/')) return 'text-claude-blue bg-blue-50 dark:bg-blue-950/30';
  if (mimeType.startsWith('video/')) return 'text-violet-600 bg-violet-50 dark:bg-violet-950/30';
  if (mimeType.startsWith('audio/')) return 'text-emerald-600 bg-emerald-50 dark:bg-emerald-950/30';
  if (mimeType.includes('pdf')) return 'text-red-600 bg-red-50 dark:bg-red-950/30';
  if (mimeType.includes('zip') || mimeType.includes('tar')) return 'text-amber-600 bg-amber-50 dark:bg-amber-950/30';
  return 'text-muted-foreground bg-muted';
}

// Format bytes
function formatBytes(bytes: number): string {
  if (bytes === 0) return '0 B';
  const k = 1024;
  const sizes = ['B', 'KB', 'MB', 'GB'];
  const i = Math.floor(Math.log(bytes) / Math.log(k));
  return `${parseFloat((bytes / Math.pow(k, i)).toFixed(1))} ${sizes[i]}`;
}

// Format date
function formatDate(date: Date | string): string {
  const d = new Date(date);
  return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
}

function formatTime(date: Date | string): string {
  const d = new Date(date);
  return d.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
}

export default function FileStorage() {
  const { user, loading: authLoading } = useAuth();
  const [viewMode, setViewMode] = useState<'grid' | 'list'>('grid');
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedFolder, setSelectedFolder] = useState<string | undefined>(undefined);
  const [previewFile, setPreviewFile] = useState<any>(null);
  const [uploading, setUploading] = useState(false);
  const [uploadProgress, setUploadProgress] = useState<string[]>([]);
  const [dragOver, setDragOver] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const utils = trpc.useUtils();
  const filesQuery = trpc.files.list.useQuery(
    selectedFolder ? { folder: selectedFolder } : undefined,
    { enabled: !!user }
  );
  const statsQuery = trpc.files.stats.useQuery(undefined, { enabled: !!user });
  const uploadMutation = trpc.files.upload.useMutation({
    onSuccess: () => {
      utils.files.list.invalidate();
      utils.files.stats.invalidate();
    },
  });
  const deleteMutation = trpc.files.delete.useMutation({
    onSuccess: () => {
      utils.files.list.invalidate();
      utils.files.stats.invalidate();
    },
  });

  const handleFileUpload = useCallback(async (fileList: FileList | null) => {
    if (!fileList || fileList.length === 0) return;

    setUploading(true);
    const progressSteps: string[] = [];

    for (let i = 0; i < fileList.length; i++) {
      const file = fileList[i];
      if (file.size > 10 * 1024 * 1024) {
        toast.error(`${file.name} exceeds 10MB limit`, { description: 'Please choose a smaller file' });
        continue;
      }

      progressSteps.push(`Uploading ${file.name}...`);
      setUploadProgress([...progressSteps]);

      try {
        // Read file as base64
        const base64 = await new Promise<string>((resolve, reject) => {
          const reader = new FileReader();
          reader.onload = () => {
            const result = reader.result as string;
            resolve(result.split(',')[1]); // Remove data URL prefix
          };
          reader.onerror = reject;
          reader.readAsDataURL(file);
        });

        await uploadMutation.mutateAsync({
          filename: file.name,
          mimeType: file.type || 'application/octet-stream',
          base64Data: base64,
          folder: selectedFolder || '/',
        });

        progressSteps[progressSteps.length - 1] = `Uploaded ${file.name}`;
        setUploadProgress([...progressSteps]);
        toast.success(`Uploaded ${file.name}`, { description: formatBytes(file.size) });
      } catch (error: any) {
        progressSteps[progressSteps.length - 1] = `Failed: ${file.name}`;
        setUploadProgress([...progressSteps]);
        toast.error(`Failed to upload ${file.name}`, { description: error.message });
      }
    }

    setUploading(false);
    setTimeout(() => setUploadProgress([]), 2000);
  }, [uploadMutation, selectedFolder]);

  const handleDelete = useCallback(async (fileId: number, filename: string) => {
    try {
      await deleteMutation.mutateAsync({ id: fileId });
      toast.success(`Deleted ${filename}`, { description: 'File removed from storage' });
    } catch (error: any) {
      toast.error(`Failed to delete ${filename}`, { description: error.message });
    }
  }, [deleteMutation]);

  const handleDrop = useCallback((e: React.DragEvent) => {
    e.preventDefault();
    setDragOver(false);
    handleFileUpload(e.dataTransfer.files);
  }, [handleFileUpload]);

  const filteredFiles = (filesQuery.data || []).filter(f =>
    f.filename.toLowerCase().includes(searchQuery.toLowerCase())
  );

  const stats = statsQuery.data;

  // If not authenticated, show login prompt
  if (!authLoading && !user) {
    return (
      <AppLayout title="File Storage" subtitle="Upload, organize, and manage your files">
        <PageTransition>
          <div className="flex flex-col items-center justify-center py-24 text-center">
            <HardDrive className="w-12 h-12 text-muted-foreground mb-4" />
            <h2 className="text-lg font-display font-semibold mb-2">Sign in to access File Storage</h2>
            <p className="text-sm text-muted-foreground mb-6 max-w-md">
              File Storage requires authentication. Sign in to upload, organize, and manage your files with S3-backed cloud storage.
            </p>
            <Button onClick={() => window.location.href = (window as any).__loginUrl || '/'}>
              Sign In
            </Button>
          </div>
        </PageTransition>
      </AppLayout>
    );
  }

  return (
    <AppLayout title="File Storage" subtitle="Upload, organize, and manage your files">
      <PageTransition className="space-y-6">
        {/* Stats bar */}
        <FadeIn>
          <div className="grid grid-cols-3 gap-4">
            <div className="border border-border rounded-lg p-4 bg-card">
              <p className="text-[10px] font-medium uppercase tracking-wider text-muted-foreground mb-1">Total Files</p>
              <p className="text-2xl font-display font-semibold">
                {stats ? <AnimatedCounter value={stats.totalFiles} /> : '—'}
              </p>
            </div>
            <div className="border border-border rounded-lg p-4 bg-card">
              <p className="text-[10px] font-medium uppercase tracking-wider text-muted-foreground mb-1">Storage Used</p>
              <p className="text-2xl font-display font-semibold">
                {stats ? formatBytes(stats.totalBytes) : '—'}
              </p>
            </div>
            <div className="border border-border rounded-lg p-4 bg-card">
              <p className="text-[10px] font-medium uppercase tracking-wider text-muted-foreground mb-1">Folders</p>
              <p className="text-2xl font-display font-semibold">
                {stats ? <AnimatedCounter value={stats.folders.length} /> : '—'}
              </p>
            </div>
          </div>
        </FadeIn>

        {/* Upload zone */}
        <FadeIn delay={0.1}>
          <div
            onDragOver={(e) => { e.preventDefault(); setDragOver(true); }}
            onDragLeave={() => setDragOver(false)}
            onDrop={handleDrop}
            className={`relative border-2 border-dashed rounded-lg p-8 text-center transition-all duration-200 ${
              dragOver
                ? 'border-primary bg-primary/5 scale-[1.01]'
                : 'border-border hover:border-primary/50 hover:bg-accent/30'
            }`}
          >
            <input
              ref={fileInputRef}
              type="file"
              multiple
              className="hidden"
              onChange={(e) => handleFileUpload(e.target.files)}
            />
            {uploading ? (
              <div className="space-y-3">
                <Loader2 className="w-8 h-8 text-primary mx-auto animate-spin" />
                <p className="text-sm font-medium">Uploading files...</p>
                <div className="space-y-1">
                  {uploadProgress.map((step, i) => (
                    <motion.p
                      key={i}
                      initial={{ opacity: 0, y: 4 }}
                      animate={{ opacity: 1, y: 0 }}
                      className="text-xs text-muted-foreground"
                    >
                      {step.startsWith('Failed') ? (
                        <span className="text-destructive">{step}</span>
                      ) : step.startsWith('Uploaded') ? (
                        <span className="flex items-center justify-center gap-1"><Check className="w-3 h-3 text-claude-green" />{step}</span>
                      ) : (
                        <span className="flex items-center justify-center gap-1"><Loader2 className="w-3 h-3 animate-spin" />{step}</span>
                      )}
                    </motion.p>
                  ))}
                </div>
              </div>
            ) : (
              <>
                <Upload className="w-8 h-8 text-muted-foreground mx-auto mb-3" />
                <p className="text-sm font-medium mb-1">Drop files here or click to upload</p>
                <p className="text-xs text-muted-foreground mb-4">Max 10MB per file. All file types supported.</p>
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => fileInputRef.current?.click()}
                  className="gap-2"
                >
                  <Plus className="w-3.5 h-3.5" />
                  Choose Files
                </Button>
              </>
            )}
          </div>
        </FadeIn>

        {/* Toolbar */}
        <FadeIn delay={0.15}>
          <div className="flex items-center gap-3">
            <div className="relative flex-1">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
              <Input
                placeholder="Search files..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="pl-9 h-9 text-sm"
              />
            </div>
            {stats && stats.folders.length > 1 && (
              <div className="flex items-center gap-1">
                <Button
                  variant={!selectedFolder ? 'default' : 'outline'}
                  size="sm"
                  className="h-9 text-xs"
                  onClick={() => setSelectedFolder(undefined)}
                >
                  All
                </Button>
                {stats.folders.map(f => (
                  <Button
                    key={f}
                    variant={selectedFolder === f ? 'default' : 'outline'}
                    size="sm"
                    className="h-9 text-xs gap-1"
                    onClick={() => setSelectedFolder(f)}
                  >
                    <FolderOpen className="w-3 h-3" />{f === '/' ? 'Root' : f}
                  </Button>
                ))}
              </div>
            )}
            <div className="flex items-center border border-border rounded-md">
              <button
                onClick={() => setViewMode('grid')}
                className={`p-1.5 ${viewMode === 'grid' ? 'bg-accent text-foreground' : 'text-muted-foreground hover:text-foreground'}`}
              >
                <Grid className="w-4 h-4" />
              </button>
              <button
                onClick={() => setViewMode('list')}
                className={`p-1.5 ${viewMode === 'list' ? 'bg-accent text-foreground' : 'text-muted-foreground hover:text-foreground'}`}
              >
                <List className="w-4 h-4" />
              </button>
            </div>
          </div>
        </FadeIn>

        {/* File list */}
        {filesQuery.isLoading ? (
          <div className="flex items-center justify-center py-12">
            <Loader2 className="w-6 h-6 text-muted-foreground animate-spin" />
          </div>
        ) : filteredFiles.length === 0 ? (
          <FadeIn className="flex flex-col items-center justify-center py-16 text-center">
            <FolderOpen className="w-10 h-10 text-muted-foreground mb-3" />
            <p className="text-sm font-medium text-foreground mb-1">
              {searchQuery ? 'No files match your search' : 'No files yet'}
            </p>
            <p className="text-xs text-muted-foreground">
              {searchQuery ? 'Try a different search term' : 'Upload your first file to get started'}
            </p>
          </FadeIn>
        ) : viewMode === 'grid' ? (
          <StaggerList className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 gap-3">
            {filteredFiles.map(file => {
              const FileIcon = getFileIcon(file.mimeType);
              const colorClass = getFileColor(file.mimeType);
              const isImage = file.mimeType.startsWith('image/');

              return (
                <StaggerItem key={file.id}>
                  <motion.div
                    whileHover={{ y: -2, boxShadow: '0 4px 12px rgba(0,0,0,0.08)' }}
                    className="border border-border rounded-lg overflow-hidden bg-card group cursor-pointer"
                    onClick={() => setPreviewFile(file)}
                  >
                    {/* Preview area */}
                    <div className={`aspect-square flex items-center justify-center ${isImage ? '' : colorClass}`}>
                      {isImage ? (
                        <img
                          src={file.url}
                          alt={file.filename}
                          className="w-full h-full object-cover"
                          loading="lazy"
                        />
                      ) : (
                        <FileIcon className="w-10 h-10" />
                      )}
                    </div>
                    {/* Info */}
                    <div className="p-2.5">
                      <p className="text-xs font-medium truncate text-foreground">{file.filename}</p>
                      <div className="flex items-center justify-between mt-1">
                        <p className="text-[10px] text-muted-foreground">{formatBytes(file.sizeBytes)}</p>
                        <p className="text-[10px] text-muted-foreground">{formatDate(file.createdAt)}</p>
                      </div>
                    </div>
                    {/* Hover actions */}
                    <div className="absolute top-2 right-2 opacity-0 group-hover:opacity-100 transition-opacity">
                      <DropdownMenu>
                        <DropdownMenuTrigger asChild>
                          <button
                            className="p-1 rounded-md bg-card/80 backdrop-blur-sm border border-border shadow-sm"
                            onClick={(e) => e.stopPropagation()}
                          >
                            <MoreVertical className="w-3.5 h-3.5" />
                          </button>
                        </DropdownMenuTrigger>
                        <DropdownMenuContent align="end">
                          <DropdownMenuItem onClick={(e) => { e.stopPropagation(); setPreviewFile(file); }}>
                            <Eye className="w-3.5 h-3.5 mr-2" />Preview
                          </DropdownMenuItem>
                          <DropdownMenuItem onClick={(e) => { e.stopPropagation(); window.open(file.url, '_blank'); }}>
                            <Download className="w-3.5 h-3.5 mr-2" />Download
                          </DropdownMenuItem>
                          <DropdownMenuItem
                            className="text-destructive"
                            onClick={(e) => { e.stopPropagation(); handleDelete(file.id, file.filename); }}
                          >
                            <Trash2 className="w-3.5 h-3.5 mr-2" />Delete
                          </DropdownMenuItem>
                        </DropdownMenuContent>
                      </DropdownMenu>
                    </div>
                  </motion.div>
                </StaggerItem>
              );
            })}
          </StaggerList>
        ) : (
          <StaggerList className="space-y-1">
            {filteredFiles.map(file => {
              const FileIcon = getFileIcon(file.mimeType);
              const colorClass = getFileColor(file.mimeType);

              return (
                <StaggerItem key={file.id}>
                  <motion.div
                    whileHover={{ backgroundColor: 'var(--accent)' }}
                    className="flex items-center gap-3 px-3 py-2.5 rounded-lg cursor-pointer group"
                    onClick={() => setPreviewFile(file)}
                  >
                    <div className={`w-9 h-9 rounded-lg flex items-center justify-center shrink-0 ${colorClass}`}>
                      <FileIcon className="w-4.5 h-4.5" />
                    </div>
                    <div className="flex-1 min-w-0">
                      <p className="text-sm font-medium truncate text-foreground">{file.filename}</p>
                      {file.description && (
                        <p className="text-xs text-muted-foreground truncate">{file.description}</p>
                      )}
                    </div>
                    <div className="flex items-center gap-4 text-xs text-muted-foreground shrink-0">
                      <span>{formatBytes(file.sizeBytes)}</span>
                      <span className="w-20 text-right">{formatDate(file.createdAt)}</span>
                      <span className="w-16 text-right">{formatTime(file.createdAt)}</span>
                    </div>
                    <div className="opacity-0 group-hover:opacity-100 transition-opacity flex items-center gap-1">
                      <button
                        className="p-1.5 rounded-md hover:bg-background"
                        onClick={(e) => { e.stopPropagation(); window.open(file.url, '_blank'); }}
                        title="Download"
                      >
                        <Download className="w-3.5 h-3.5 text-muted-foreground" />
                      </button>
                      <button
                        className="p-1.5 rounded-md hover:bg-background"
                        onClick={(e) => { e.stopPropagation(); handleDelete(file.id, file.filename); }}
                        title="Delete"
                      >
                        <Trash2 className="w-3.5 h-3.5 text-destructive" />
                      </button>
                    </div>
                  </motion.div>
                </StaggerItem>
              );
            })}
          </StaggerList>
        )}

        {/* Preview dialog */}
        <Dialog open={!!previewFile} onOpenChange={() => setPreviewFile(null)}>
          <DialogContent className="max-w-2xl">
            <DialogHeader>
              <DialogTitle className="flex items-center gap-2 text-base">
                {previewFile && (() => {
                  const Icon = getFileIcon(previewFile.mimeType);
                  return <Icon className="w-4 h-4" />;
                })()}
                {previewFile?.filename}
              </DialogTitle>
            </DialogHeader>
            {previewFile && (
              <div className="space-y-4">
                {/* Preview content */}
                <div className="rounded-lg overflow-hidden bg-muted/50 flex items-center justify-center min-h-[200px]">
                  {previewFile.mimeType.startsWith('image/') ? (
                    <img
                      src={previewFile.url}
                      alt={previewFile.filename}
                      className="max-w-full max-h-[400px] object-contain"
                    />
                  ) : previewFile.mimeType.startsWith('video/') ? (
                    <video
                      src={previewFile.url}
                      controls
                      className="max-w-full max-h-[400px]"
                    />
                  ) : previewFile.mimeType.startsWith('audio/') ? (
                    <div className="p-8">
                      <audio src={previewFile.url} controls className="w-full" />
                    </div>
                  ) : previewFile.mimeType === 'application/pdf' ? (
                    <iframe
                      src={previewFile.url}
                      className="w-full h-[400px]"
                      title={previewFile.filename}
                    />
                  ) : (
                    <div className="p-12 text-center">
                      {(() => {
                        const Icon = getFileIcon(previewFile.mimeType);
                        return <Icon className="w-16 h-16 text-muted-foreground mx-auto mb-3" />;
                      })()}
                      <p className="text-sm text-muted-foreground">Preview not available for this file type</p>
                    </div>
                  )}
                </div>

                {/* File details */}
                <div className="grid grid-cols-2 gap-3 text-xs">
                  <div>
                    <p className="text-muted-foreground mb-0.5">Type</p>
                    <p className="text-foreground font-mono">{previewFile.mimeType}</p>
                  </div>
                  <div>
                    <p className="text-muted-foreground mb-0.5">Size</p>
                    <p className="text-foreground">{formatBytes(previewFile.sizeBytes)}</p>
                  </div>
                  <div>
                    <p className="text-muted-foreground mb-0.5">Uploaded</p>
                    <p className="text-foreground">{formatDate(previewFile.createdAt)} at {formatTime(previewFile.createdAt)}</p>
                  </div>
                  <div>
                    <p className="text-muted-foreground mb-0.5">Folder</p>
                    <p className="text-foreground">{previewFile.folder || '/'}</p>
                  </div>
                </div>

                {previewFile.description && (
                  <div className="text-xs">
                    <p className="text-muted-foreground mb-0.5">Description</p>
                    <p className="text-foreground">{previewFile.description}</p>
                  </div>
                )}

                {/* Actions */}
                <div className="flex items-center gap-2 pt-2 border-t border-border">
                  <Button
                    variant="outline"
                    size="sm"
                    className="gap-2"
                    onClick={() => window.open(previewFile.url, '_blank')}
                  >
                    <Download className="w-3.5 h-3.5" />Download
                  </Button>
                  <Button
                    variant="outline"
                    size="sm"
                    className="gap-2 text-destructive hover:text-destructive"
                    onClick={() => { handleDelete(previewFile.id, previewFile.filename); setPreviewFile(null); }}
                  >
                    <Trash2 className="w-3.5 h-3.5" />Delete
                  </Button>
                </div>
              </div>
            )}
          </DialogContent>
        </Dialog>
      </PageTransition>
    </AppLayout>
  );
}
