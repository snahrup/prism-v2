/**
 * ChatInput — Rich input component for all Prism chat surfaces.
 * Supports: auto-resizing textarea, clipboard paste (images), file upload,
 * drag-and-drop, attachment strip with thumbnails.
 *
 * v2: Uses design-system CSS variables and classes.
 */
import React, { useState, useRef, useCallback, useEffect } from 'react';
import type { ChatPayload } from '@shared/types';
import { CHAT_LIMITS } from '@shared/types';

const MAX_TEXT_LENGTH = 32_000;

// Language detection from file extension
const EXTENSION_MAP: Record<string, string> = {
  '.ts': 'typescript', '.tsx': 'typescript', '.js': 'javascript', '.jsx': 'javascript',
  '.py': 'python', '.rs': 'rust', '.go': 'go', '.java': 'java',
  '.css': 'css', '.html': 'html', '.json': 'json', '.yaml': 'yaml', '.yml': 'yaml',
  '.md': 'markdown', '.sql': 'sql', '.sh': 'bash', '.bat': 'batch',
  '.cs': 'csharp', '.cpp': 'cpp', '.c': 'c', '.rb': 'ruby', '.swift': 'swift',
  '.xml': 'xml', '.toml': 'toml', '.env': 'env', '.cfg': 'ini',
};

function detectLanguage(filename: string): string | undefined {
  const dot = filename.lastIndexOf('.');
  if (dot < 0) return undefined;
  return EXTENSION_MAP[filename.substring(dot).toLowerCase()];
}

// Image resize helper
const MAX_IMAGE_DIMENSION = 1920;

function resizeImageIfNeeded(base64: string, mediaType: string): Promise<string> {
  return new Promise((resolve) => {
    const img = new window.Image();
    img.onload = () => {
      if (img.width <= MAX_IMAGE_DIMENSION && img.height <= MAX_IMAGE_DIMENSION) {
        resolve(base64);
        return;
      }
      const scale = Math.min(MAX_IMAGE_DIMENSION / img.width, MAX_IMAGE_DIMENSION / img.height);
      const canvas = document.createElement('canvas');
      canvas.width = Math.round(img.width * scale);
      canvas.height = Math.round(img.height * scale);
      const ctx = canvas.getContext('2d');
      if (!ctx) { resolve(base64); return; }
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
      const outType = mediaType === 'image/png' ? 'image/png' : 'image/jpeg';
      const result = canvas.toDataURL(outType, 0.9).split(',')[1];
      resolve(result);
    };
    img.onerror = () => resolve(base64);
    img.src = `data:${mediaType};base64,${base64}`;
  });
}

interface PendingAttachment {
  id: string;
  type: 'image' | 'file';
  filename: string;
  base64: string;
  content: string;
  mediaType: string;
  sizeBytes: number;
  previewUrl?: string;
}

interface ChatInputProps {
  onSubmit: (payload: ChatPayload) => void;
  placeholder?: string;
  disabled?: boolean;
  compact?: boolean;
  className?: string;
}

const FILE_ACCEPT = 'image/*,.ts,.tsx,.js,.jsx,.py,.json,.md,.txt,.css,.html,.sql,.yaml,.yml,.rs,.go,.java,.cs,.cpp,.c,.rb,.swift,.xml,.toml,.env,.cfg,.sh,.bat';

export function ChatInput({ onSubmit, placeholder, disabled, compact, className }: ChatInputProps) {
  const [text, setText] = useState('');
  const [attachments, setAttachments] = useState<PendingAttachment[]>([]);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [isDragOver, setIsDragOver] = useState(false);
  const mountedRef = useRef(true);

  // Track attachments in a ref so readFileAsAttachment always sees current count
  const attachmentsRef = useRef(attachments);
  attachmentsRef.current = attachments;

  // Revoke all outstanding object URLs on unmount
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      attachmentsRef.current.forEach(a => {
        if (a.previewUrl) URL.revokeObjectURL(a.previewUrl);
      });
    };
  }, []);

  // Auto-resize textarea
  useEffect(() => {
    const ta = textareaRef.current;
    if (!ta) return;
    ta.style.height = 'auto';
    const maxH = compact ? 80 : 150;
    ta.style.height = Math.min(ta.scrollHeight, maxH) + 'px';
  }, [text, compact]);

  const readFileAsAttachment = useCallback(async (file: File, type: 'image' | 'file') => {
    const maxSize = type === 'image' ? CHAT_LIMITS.MAX_IMAGE_BYTES : CHAT_LIMITS.MAX_FILE_BYTES;
    if (file.size > maxSize) return;

    // Use ref to read current attachment counts (avoids stale closure)
    const current = attachmentsRef.current;
    const currentImages = current.filter(a => a.type === 'image').length;
    const currentFiles = current.filter(a => a.type === 'file').length;
    if (type === 'image' && currentImages >= CHAT_LIMITS.MAX_IMAGES_PER_MESSAGE) return;
    if (type === 'file' && currentFiles >= CHAT_LIMITS.MAX_FILES_PER_MESSAGE) return;

    const id = `att-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;

    if (type === 'image') {
      const reader = new FileReader();
      reader.onload = async () => {
        if (!mountedRef.current) return;
        const dataUrl = reader.result as string;
        let base64 = dataUrl.split(',')[1];
        base64 = await resizeImageIfNeeded(base64, file.type || 'image/png');
        if (!mountedRef.current) return;
        const previewUrl = URL.createObjectURL(file);
        setAttachments(prev => {
          // Re-check limit inside updater to handle concurrent adds
          if (prev.filter(a => a.type === 'image').length >= CHAT_LIMITS.MAX_IMAGES_PER_MESSAGE) {
            URL.revokeObjectURL(previewUrl);
            return prev;
          }
          return [...prev, {
            id, type: 'image', filename: file.name || 'clipboard-paste.png',
            base64, content: '', mediaType: file.type || 'image/png',
            sizeBytes: file.size, previewUrl,
          }];
        });
      };
      reader.onerror = () => {
        console.warn('[ChatInput] Failed to read image file:', file.name);
      };
      reader.readAsDataURL(file);
    } else {
      const textReader = new FileReader();
      textReader.onload = () => {
        if (!mountedRef.current) return;
        setAttachments(prev => {
          // Re-check limit inside updater to handle concurrent adds
          if (prev.filter(a => a.type === 'file').length >= CHAT_LIMITS.MAX_FILES_PER_MESSAGE) {
            return prev;
          }
          return [...prev, {
            id, type: 'file', filename: file.name,
            base64: '', content: textReader.result as string,
            mediaType: file.type || 'text/plain', sizeBytes: file.size,
          }];
        });
      };
      textReader.onerror = () => {
        console.warn('[ChatInput] Failed to read text file:', file.name);
      };
      textReader.readAsText(file);
    }
  }, []);

  const handlePaste = useCallback((e: React.ClipboardEvent) => {
    const items = e.clipboardData.items;
    for (let i = 0; i < items.length; i++) {
      const item = items[i];
      if (item.type.startsWith('image/')) {
        e.preventDefault();
        const blob = item.getAsFile();
        if (blob) readFileAsAttachment(blob, 'image');
        return;
      }
    }
  }, [readFileAsAttachment]);

  const handleDragOver = useCallback((e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragOver(true);
  }, []);

  const handleDragLeave = useCallback((e: React.DragEvent) => {
    e.preventDefault();
    setIsDragOver(false);
  }, []);

  const handleDrop = useCallback((e: React.DragEvent) => {
    e.preventDefault();
    setIsDragOver(false);
    const files = Array.from(e.dataTransfer.files);
    for (const file of files) {
      const type = file.type.startsWith('image/') ? 'image' : 'file';
      readFileAsAttachment(file, type);
    }
  }, [readFileAsAttachment]);

  const handleFileSelect = useCallback((e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || []);
    for (const file of files) {
      const type = file.type.startsWith('image/') ? 'image' : 'file';
      readFileAsAttachment(file, type);
    }
    if (fileInputRef.current) fileInputRef.current.value = '';
  }, [readFileAsAttachment]);

  const removeAttachment = useCallback((id: string) => {
    setAttachments(prev => {
      const removed = prev.find(a => a.id === id);
      if (removed?.previewUrl) URL.revokeObjectURL(removed.previewUrl);
      return prev.filter(a => a.id !== id);
    });
  }, []);

  const handleSubmit = useCallback(() => {
    const trimmed = text.trim();
    if (!trimmed && attachments.length === 0) return;
    if (disabled) return;
    if (trimmed.length > MAX_TEXT_LENGTH) return;

    const payload: ChatPayload = { text: trimmed };
    const images = attachments.filter(a => a.type === 'image');
    const files = attachments.filter(a => a.type === 'file');

    if (images.length > 0) {
      payload.images = images.map(img => ({
        base64: img.base64, mediaType: img.mediaType, filename: img.filename,
      }));
    }
    if (files.length > 0) {
      payload.files = files.map(f => ({
        filename: f.filename, content: f.content, language: detectLanguage(f.filename),
      }));
    }

    onSubmit(payload);
    setText('');
    // Revoke object URLs before clearing — use current state (in dependency array)
    attachments.forEach(a => { if (a.previewUrl) URL.revokeObjectURL(a.previewUrl); });
    setAttachments([]);
  }, [text, attachments, onSubmit, disabled]);

  const handleKeyDown = useCallback((e: React.KeyboardEvent) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      handleSubmit();
    }
  }, [handleSubmit]);

  const hasContent = text.trim().length > 0 || attachments.length > 0;

  return (
    <div
      className={`relative ${className || ''}`}
      onDragOver={handleDragOver}
      onDragLeave={handleDragLeave}
      onDrop={handleDrop}
    >
      {/* Drag overlay */}
      {isDragOver && (
        <div style={{
          position: 'absolute', inset: 0, zIndex: 10,
          display: 'flex', alignItems: 'center', justifyContent: 'center',
          borderRadius: 'var(--radius-md)', border: '2px dashed var(--accent-primary)',
          background: 'var(--accent-primary-muted)', backdropFilter: 'blur(4px)',
        }}>
          <span className="ui-text" style={{ fontSize: '0.75rem', color: 'var(--accent-primary)', fontWeight: 500 }}>
            Drop images or files here
          </span>
        </div>
      )}

      {/* Attachment strip */}
      {attachments.length > 0 && (
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.375rem', padding: '0.5rem 0.5rem 0.25rem' }}>
          {attachments.map(att => (
            <div key={att.id} style={{ position: 'relative' }}>
              {att.type === 'image' && att.previewUrl ? (
                <div style={{ position: 'relative' }}>
                  <img
                    src={att.previewUrl} alt={att.filename}
                    style={{
                      height: '3rem', width: '3rem', borderRadius: 'var(--radius-sm)',
                      objectFit: 'cover', border: '1px solid var(--border-subtle)',
                    }}
                  />
                  <button
                    onClick={() => removeAttachment(att.id)}
                    style={{
                      position: 'absolute', top: '-0.375rem', right: '-0.375rem',
                      width: '1rem', height: '1rem', borderRadius: '50%',
                      background: 'var(--accent-error)', color: 'white',
                      display: 'flex', alignItems: 'center', justifyContent: 'center',
                      fontSize: '0.625rem', border: 'none', cursor: 'pointer',
                    }}
                  >x</button>
                </div>
              ) : (
                <div style={{
                  display: 'flex', alignItems: 'center', gap: '0.375rem',
                  padding: '0.25rem 0.5rem', borderRadius: 'var(--radius-sm)',
                  background: 'var(--bg-tertiary)', border: '1px solid var(--border-subtle)',
                  fontSize: '0.625rem',
                }}>
                  <span className="mono-text" style={{ color: 'var(--text-secondary)', maxWidth: '7.5rem', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                    {att.filename}
                  </span>
                  <span style={{ color: 'var(--text-tertiary)' }}>{(att.sizeBytes / 1024).toFixed(1)}KB</span>
                  <button
                    onClick={() => removeAttachment(att.id)}
                    style={{
                      width: '0.875rem', height: '0.875rem', borderRadius: '50%',
                      background: 'var(--accent-error)', color: 'white',
                      fontSize: '0.5rem', border: 'none', cursor: 'pointer',
                      display: 'flex', alignItems: 'center', justifyContent: 'center',
                    }}
                  >x</button>
                </div>
              )}
            </div>
          ))}
        </div>
      )}

      {/* Input row */}
      <div style={{ display: 'flex', alignItems: 'flex-end', gap: '0.375rem', padding: '0.5rem' }}>
        {/* File upload button */}
        <button
          type="button"
          onClick={() => fileInputRef.current?.click()}
          style={{
            flexShrink: 0, padding: '0.375rem', borderRadius: 'var(--radius-sm)',
            color: 'var(--text-tertiary)', background: 'transparent', border: 'none',
            cursor: 'pointer', fontSize: '0.875rem',
          }}
          title="Attach file or image"
          aria-label="Attach file or image"
        >+</button>
        <input
          ref={fileInputRef} type="file" accept={FILE_ACCEPT}
          multiple style={{ display: 'none' }} onChange={handleFileSelect}
        />

        {/* Textarea */}
        <textarea
          ref={textareaRef}
          value={text}
          onChange={e => {
            const v = e.target.value;
            if (v.length <= MAX_TEXT_LENGTH) setText(v);
          }}
          onKeyDown={handleKeyDown}
          onPaste={handlePaste}
          placeholder={placeholder || 'Ask anything... (paste images with Ctrl+V)'}
          disabled={disabled}
          rows={1}
          className="ui-text"
          aria-label="Chat message input"
          maxLength={MAX_TEXT_LENGTH}
          style={{
            flex: 1, resize: 'none', background: 'transparent',
            border: 'none', outline: 'none', fontSize: '0.8125rem',
            color: 'var(--text-primary)', lineHeight: 1.6,
            minHeight: '1.5rem', maxHeight: compact ? '5rem' : '9.375rem',
          }}
        />

        {/* Send button */}
        <button
          type="button"
          onClick={handleSubmit}
          disabled={disabled || !hasContent}
          style={{
            flexShrink: 0, padding: '0.375rem 0.625rem',
            borderRadius: 'var(--radius-sm)', border: 'none',
            cursor: hasContent && !disabled ? 'pointer' : 'not-allowed',
            background: hasContent && !disabled ? 'var(--accent-primary)' : 'transparent',
            color: hasContent && !disabled ? 'white' : 'var(--text-tertiary)',
            fontSize: '0.75rem', fontWeight: 500, fontFamily: 'var(--font-ui)',
            transition: 'all var(--duration-fast) var(--ease-default)',
          }}
          title="Send (Enter)"
          aria-label="Send message"
        >Send</button>
      </div>
    </div>
  );
}
