/**
 * Vision Bridge — Real ScreenshotService implementation using Electron's desktopCapturer.
 *
 * Replaces the MockScreenshotService from core/integrations/screenshot.ts with a
 * production implementation that captures actual screen content via Electron's
 * desktopCapturer API.
 *
 * Architecture:
 *   - Implements the ScreenshotService interface from core/agents/vision-agent.ts
 *   - Uses desktopCapturer.getSources() with 'screen' type for multi-monitor capture
 *   - Returns base64 data URLs (PNG) sized to native resolution
 *   - Provides monitor enumeration via Electron's screen module
 *
 * This bridge is injected into the VisionAgent at boot, replacing the mock service
 * so the agent can analyze real screen content.
 */

import { desktopCapturer, screen } from 'electron';
import type {
  ScreenshotResult,
  ScreenshotService,
  MonitorInfo,
} from '../core/integrations/screenshot';

// ── ElectronScreenshotService ──────────────────────────────────────

export class ElectronScreenshotService implements ScreenshotService {
  /**
   * Capture all connected displays and return screenshots as base64 data URLs.
   *
   * Uses desktopCapturer.getSources() with type 'screen' to grab each monitor.
   * Each source's thumbnail is converted to a PNG data URL.
   */
  async captureAll(): Promise<ScreenshotResult[]> {
    const displays = screen.getAllDisplays();

    const sources = await desktopCapturer.getSources({
      types: ['screen'],
      thumbnailSize: {
        // Capture at native resolution for best OCR quality
        width: Math.max(...displays.map((d) => d.size.width)),
        height: Math.max(...displays.map((d) => d.size.height)),
      },
    });

    const results: ScreenshotResult[] = [];

    for (let i = 0; i < sources.length; i++) {
      const source = sources[i];
      const display = displays[i] ?? displays[0];

      // Skip sources with empty thumbnails (can happen if display is disconnected mid-capture)
      if (source.thumbnail.isEmpty()) {
        console.warn(`[vision-bridge] Empty thumbnail for source "${source.name}" — skipping`);
        continue;
      }

      const dataUrl = source.thumbnail.toDataURL();

      results.push({
        monitorIndex: i,
        width: display.size.width,
        height: display.size.height,
        dataUrl,
        timestamp: Date.now(),
      });
    }

    return results;
  }

  /**
   * Capture a specific monitor by index.
   *
   * Falls back to the first available source if the requested index
   * is out of range (e.g., monitor disconnected).
   */
  async capture(monitorIndex: number): Promise<ScreenshotResult> {
    const displays = screen.getAllDisplays();
    const targetDisplay = displays[monitorIndex] ?? displays[0];

    const sources = await desktopCapturer.getSources({
      types: ['screen'],
      thumbnailSize: {
        width: targetDisplay.size.width,
        height: targetDisplay.size.height,
      },
    });

    const source = sources[monitorIndex] ?? sources[0];
    if (!source || source.thumbnail.isEmpty()) {
      // Return empty result rather than throwing — agent handles gracefully
      return {
        monitorIndex,
        width: targetDisplay.size.width,
        height: targetDisplay.size.height,
        dataUrl: '',
        timestamp: Date.now(),
      };
    }

    return {
      monitorIndex,
      width: targetDisplay.size.width,
      height: targetDisplay.size.height,
      dataUrl: source.thumbnail.toDataURL(),
      timestamp: Date.now(),
    };
  }

  /**
   * List all connected monitors with their dimensions and names.
   */
  async getMonitors(): Promise<MonitorInfo[]> {
    const displays = screen.getAllDisplays();

    return displays.map((display, index) => ({
      index,
      width: display.size.width,
      height: display.size.height,
      name: display.label || (index === 0 ? 'Primary' : `Display ${index + 1}`),
    }));
  }
}

// ── Factory ────────────────────────────────────────────────────────

/**
 * Create and return a real ScreenshotService backed by Electron's desktopCapturer.
 * This is called during bootstrap in main/index.ts to replace the mock.
 */
export function createScreenshotService(): ScreenshotService {
  return new ElectronScreenshotService();
}
