/**
 * Audio capture utilities for Prism v2.
 * Captures mic audio, converts to 16-bit PCM,
 * and provides a callback for each audio buffer chunk.
 *
 * Uses AudioWorkletNode (off-main-thread) with ScriptProcessorNode fallback.
 * pause()/resume() keep the mic stream alive to avoid re-calling
 * getUserMedia (which can crash the renderer on Windows + Electron).
 * destroy() fully tears down everything.
 *
 * v2 adapter: sends data via window.prism.audio.sendData() instead of
 * the legacy window.prism.sendAudioData().
 */

export interface AudioCapture {
  start: () => void;
  pause: () => void;
  resume: () => void;
  destroy: () => void;
}

/** Convert Float32 audio samples to Int16 (Linear16 PCM) */
function float32ToInt16(float32: Float32Array): Int16Array {
  const int16 = new Int16Array(float32.length);
  for (let i = 0; i < float32.length; i++) {
    const s = Math.max(-1, Math.min(1, float32[i]));
    int16[i] = s < 0 ? s * 0x8000 : s * 0x7fff;
  }
  return int16;
}

// AudioWorklet processor code (runs on audio thread, not main thread)
// Batch AudioWorklet messages — accumulate 4096 samples before posting
const WORKLET_CODE = `
class PCMProcessor extends AudioWorkletProcessor {
  constructor() {
    super();
    this._buffer = new Float32Array(4096);
    this._offset = 0;
  }
  process(inputs) {
    const input = inputs[0]?.[0];
    if (input && input.length > 0) {
      const remaining = this._buffer.length - this._offset;
      if (input.length >= remaining) {
        this._buffer.set(input.subarray(0, remaining), this._offset);
        this.port.postMessage(new Float32Array(this._buffer));
        this._offset = 0;
        if (input.length > remaining) {
          this._buffer.set(input.subarray(remaining), 0);
          this._offset = input.length - remaining;
        }
      } else {
        this._buffer.set(input, this._offset);
        this._offset += input.length;
      }
    }
    return true;
  }
}
registerProcessor('pcm-processor', PCMProcessor);
`;

/**
 * Set up full audio capture pipeline.
 * Call start() once after creation.
 * Use pause()/resume() to toggle data flow without killing the mic.
 * Call destroy() only when completely done (app closing).
 */
export async function createAudioCapture(
  onAudioData: (buffer: ArrayBuffer) => void,
  deviceId?: string
): Promise<AudioCapture> {
  const audioConstraints: MediaTrackConstraints = {
    echoCancellation: true,
    noiseSuppression: true,
    autoGainControl: true,
    sampleRate: 16000,
  };
  if (deviceId) {
    audioConstraints.deviceId = { exact: deviceId };
  }
  const micStream = await navigator.mediaDevices.getUserMedia({
    audio: audioConstraints,
  });

  const audioCtx = new AudioContext({ sampleRate: 16000 });
  const micSource = audioCtx.createMediaStreamSource(micStream);

  let running = false;
  let processorNode: AudioNode | null = null;
  let useWorklet = false;

  // Try AudioWorklet first (off-main-thread, preferred) with ScriptProcessor fallback
  try {
    const blob = new Blob([WORKLET_CODE], { type: 'application/javascript' });
    const workletUrl = URL.createObjectURL(blob);
    await audioCtx.audioWorklet.addModule(workletUrl);
    URL.revokeObjectURL(workletUrl);

    const workletNode = new AudioWorkletNode(audioCtx, 'pcm-processor');
    workletNode.port.onmessage = (e: MessageEvent<Float32Array>) => {
      if (!running) return;
      const int16 = float32ToInt16(e.data);
      onAudioData(int16.buffer as ArrayBuffer);
    };

    processorNode = workletNode;
    useWorklet = true;
    console.log('[Audio] Using AudioWorkletNode (off-main-thread)');
  } catch {
    // Fallback to ScriptProcessorNode (deprecated but works everywhere)
    console.warn('[Audio] AudioWorklet unavailable, falling back to ScriptProcessorNode');
    const scriptProcessor = audioCtx.createScriptProcessor(4096, 1, 1);
    scriptProcessor.onaudioprocess = (e) => {
      if (!running) return;
      const float32 = e.inputBuffer.getChannelData(0);
      const int16 = float32ToInt16(float32);
      onAudioData(int16.buffer as ArrayBuffer);
    };
    processorNode = scriptProcessor;
  }

  let connected = false;

  // Use a silent GainNode(0) as sink — prevents audio feedback
  const silentSink = audioCtx.createGain();
  silentSink.gain.value = 0;
  silentSink.connect(audioCtx.destination);

  return {
    start() {
      running = true;
      if (!connected && processorNode) {
        micSource.connect(processorNode);
        processorNode.connect(silentSink);
        connected = true;
      }
    },
    pause() {
      running = false;
    },
    resume() {
      running = true;
      if (audioCtx.state === 'suspended') {
        audioCtx.resume();
      }
    },
    destroy() {
      running = false;
      try {
        if (processorNode) {
          processorNode.disconnect();
          if (useWorklet) {
            (processorNode as AudioWorkletNode).port.close();
          }
        }
        micSource.disconnect();
        micStream.getTracks().forEach((t) => t.stop());
        audioCtx.close();
      } catch {
        // ignore cleanup errors
      }
    },
  };
}
