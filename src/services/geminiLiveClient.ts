import type { GoogleGenAI, LiveServerMessage } from '@google/genai';

export interface GeminiLiveCallbacks {
  onStatusChange: (status: 'idle' | 'connecting' | 'connected' | 'error', detail?: string) => void;
  onUserTranscript: (text: string) => void;
  onModelTranscript: (text: string, isFinal: boolean) => void;
}

interface SpeechRecognitionResultEvent {
  results: ArrayLike<ArrayLike<{ transcript: string }>>;
}

interface BrowserSpeechRecognition {
  lang: string;
  interimResults: boolean;
  maxAlternatives: number;
  start: () => void;
  stop: () => void;
  onresult: ((e: SpeechRecognitionResultEvent) => void) | null;
  onerror: ((e: { error?: string }) => void) | null;
  onend: (() => void) | null;
}

function float32ToPcm16Base64(float32: Float32Array): string {
  const pcm = new Int16Array(float32.length);
  for (let i = 0; i < float32.length; i++) {
    const clamped = Math.max(-1, Math.min(1, float32[i]));
    pcm[i] = clamped < 0 ? clamped * 0x8000 : clamped * 0x7fff;
  }
  const bytes = new Uint8Array(pcm.buffer);
  let bin = '';
  for (let i = 0; i < bytes.length; i++) {
    bin += String.fromCharCode(bytes[i]);
  }
  return btoa(bin);
}

function base64Pcm24ToFloat32(b64: string): Float32Array {
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) {
    bytes[i] = bin.charCodeAt(i);
  }
  const int16 = new Int16Array(bytes.buffer);
  const out = new Float32Array(int16.length);
  for (let i = 0; i < int16.length; i++) {
    out[i] = int16[i] / 0x8000;
  }
  return out;
}

function downsampleTo16k(input: Float32Array, inputRate: number): Float32Array {
  if (inputRate === 16000) return input;
  const ratio = inputRate / 16000;
  const outLen = Math.floor(input.length / ratio);
  const out = new Float32Array(outLen);
  for (let i = 0; i < outLen; i++) {
    out[i] = input[Math.floor(i * ratio)] ?? 0;
  }
  return out;
}

/**
 * Manages a direct client-to-Gemini-4-Live WebSocket session using a Worker-minted
 * Ephemeral Token (v1beta), with Push-to-Talk 16kHz PCM mic capture, 24kHz PCM playback
 * with interruption queue clearing, and on-demand JPEG screen frame streaming.
 */
export class GeminiLiveSessionManager {
  private session: Awaited<ReturnType<GoogleGenAI['live']['connect']>> | null = null;
  private playbackCtx: AudioContext | null = null;
  private nextPlayTime = 0;
  private activeSources: AudioBufferSourceNode[] = [];
  private micStream: MediaStream | null = null;
  private micCtx: AudioContext | null = null;
  private micProcessor: ScriptProcessorNode | null = null;
  private isTalking = false;
  private muted = false;
  private modelBuffer = '';

  setMuted(muted: boolean): void {
    this.muted = muted;
    if (muted) this.clearAudioQueue();
  }

  get connected(): boolean {
    return Boolean(this.session);
  }

  async connect(
    ephemeralToken: string,
    model: string,
    callbacks: GeminiLiveCallbacks
  ): Promise<void> {
    this.disconnect();
    callbacks.onStatusChange('connecting', 'Đang kết nối Gemini 4 Live...');

    const { GoogleGenAI: GenAICtor, Modality } = await import('@google/genai');
    const ai = new GenAICtor({
      apiKey: ephemeralToken,
      httpOptions: { apiVersion: 'v1beta' },
    });

    this.playbackCtx = new AudioContext({ sampleRate: 24000 });
    this.nextPlayTime = this.playbackCtx.currentTime;

    this.session = await ai.live.connect({
      model: model || 'gemini-4-live',
      config: {
        responseModalities: [Modality.AUDIO],
        inputAudioTranscription: {},
        outputAudioTranscription: {},
      },
      callbacks: {
        onopen: () => {
          callbacks.onStatusChange('connected', 'Đã kết nối Gemini 4 Live (giọng nói 2 chiều)');
        },
        onmessage: (msg: LiveServerMessage) => {
          const content = msg.serverContent;
          if (!content) return;

          if (content.interrupted) {
            this.clearAudioQueue();
          }

          if (content.inputTranscription?.text) {
            callbacks.onUserTranscript(content.inputTranscription.text);
          }

          if (content.outputTranscription?.text) {
            this.modelBuffer += content.outputTranscription.text;
            callbacks.onModelTranscript(this.modelBuffer, false);
          }

          if (content.modelTurn?.parts) {
            for (const part of content.modelTurn.parts) {
              if (part.inlineData?.data && !this.muted) {
                this.enqueuePcm24(part.inlineData.data);
              }
            }
          }

          if (content.turnComplete && this.modelBuffer.trim()) {
            callbacks.onModelTranscript(this.modelBuffer.trim(), true);
            this.modelBuffer = '';
          }
        },
        onerror: (e: ErrorEvent) => {
          callbacks.onStatusChange('error', e.message || 'Lỗi kết nối WebSocket Gemini 4 Live');
        },
        onclose: () => {
          this.session = null;
          callbacks.onStatusChange('idle', 'Đã ngắt kết nối phiên Gemini 4 Live');
        },
      },
    });
  }

  async startPushToTalk(): Promise<void> {
    if (!this.session || this.isTalking) return;
    if (!this.micStream) {
      this.micStream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
          channelCount: 1,
        },
      });
    }

    this.micCtx = new AudioContext();
    const source = this.micCtx.createMediaStreamSource(this.micStream);
    this.micProcessor = this.micCtx.createScriptProcessor(4096, 1, 1);
    const sampleRate = this.micCtx.sampleRate;

    this.isTalking = true;
    this.micProcessor.onaudioprocess = (ev) => {
      if (!this.isTalking || !this.session) return;
      const input = ev.inputBuffer.getChannelData(0);
      const down = downsampleTo16k(input, sampleRate);
      const b64 = float32ToPcm16Base64(down);
      this.session.sendRealtimeInput({
        audio: { data: b64, mimeType: 'audio/pcm;rate=16000' },
      });
    };

    source.connect(this.micProcessor);
    this.micProcessor.connect(this.micCtx.destination);
  }

  stopPushToTalk(): void {
    if (!this.isTalking) return;
    this.isTalking = false;
    if (this.micProcessor) {
      this.micProcessor.disconnect();
      this.micProcessor = null;
    }
    if (this.micCtx) {
      void this.micCtx.close();
      this.micCtx = null;
    }
    if (this.session) {
      this.session.sendRealtimeInput({ audioStreamEnd: true });
    }
  }

  sendTextTurn(text: string): void {
    if (!this.session || !text.trim()) return;
    this.session.sendRealtimeInput({ text: text.trim() });
  }

  sendJpegFrame(base64JpegNoPrefix: string): void {
    if (!this.session || !base64JpegNoPrefix) return;
    this.session.sendRealtimeInput({
      video: { data: base64JpegNoPrefix, mimeType: 'image/jpeg' },
    });
  }

  private enqueuePcm24(b64: string): void {
    if (!this.playbackCtx) return;
    if (this.playbackCtx.state === 'suspended') {
      void this.playbackCtx.resume();
    }
    const samples = base64Pcm24ToFloat32(b64);
    const buffer = this.playbackCtx.createBuffer(1, samples.length, 24000);
    buffer.copyToChannel(new Float32Array(samples), 0);

    const src = this.playbackCtx.createBufferSource();
    src.buffer = buffer;
    src.connect(this.playbackCtx.destination);

    const now = this.playbackCtx.currentTime;
    const startAt = Math.max(now + 0.02, this.nextPlayTime);
    src.start(startAt);
    this.nextPlayTime = startAt + buffer.duration;
    this.activeSources.push(src);
    src.onended = () => {
      this.activeSources = this.activeSources.filter((s) => s !== src);
    };
  }

  private clearAudioQueue(): void {
    for (const s of this.activeSources) {
      try {
        s.stop();
      } catch {
        // Ignore already stopped
      }
    }
    this.activeSources = [];
    if (this.playbackCtx) {
      this.nextPlayTime = this.playbackCtx.currentTime;
    }
  }

  disconnect(): void {
    this.stopPushToTalk();
    this.clearAudioQueue();
    if (this.micStream) {
      for (const track of this.micStream.getTracks()) track.stop();
      this.micStream = null;
    }
    if (this.playbackCtx) {
      void this.playbackCtx.close();
      this.playbackCtx = null;
    }
    if (this.session) {
      try {
        this.session.close();
      } catch {
        // Ignore
      }
      this.session = null;
    }
    this.modelBuffer = '';
  }
}

export function captureVideoFrameJpeg(
  video: HTMLVideoElement,
  maxWidth = 768,
  quality = 0.72
): string | null {
  if (!video.videoWidth || !video.videoHeight) return null;
  const scale = Math.min(1, maxWidth / video.videoWidth);
  const w = Math.max(1, Math.round(video.videoWidth * scale));
  const h = Math.max(1, Math.round(video.videoHeight * scale));
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  ctx.drawImage(video, 0, 0, w, h);
  const dataUrl = canvas.toDataURL('image/jpeg', quality);
  return dataUrl.replace(/^data:image\/jpeg;base64,/, '');
}

export function isBrowserSpeechSupported(): boolean {
  const w = window as unknown as {
    SpeechRecognition?: new () => BrowserSpeechRecognition;
    webkitSpeechRecognition?: new () => BrowserSpeechRecognition;
  };
  return Boolean(w.SpeechRecognition || w.webkitSpeechRecognition);
}

export function listenOnceVietnameseSpeech(): Promise<string> {
  return new Promise((resolve, reject) => {
    const w = window as unknown as {
      SpeechRecognition?: new () => BrowserSpeechRecognition;
      webkitSpeechRecognition?: new () => BrowserSpeechRecognition;
    };
    const Ctor = w.SpeechRecognition || w.webkitSpeechRecognition;
    if (!Ctor) {
      reject(new Error('Trình duyệt không hỗ trợ nhận diện giọng nói Web Speech (dùng Chrome/Edge).'));
      return;
    }

    const rec = new Ctor();
    rec.lang = 'vi-VN';
    rec.interimResults = false;
    rec.maxAlternatives = 1;
    let gotResult = false;

    rec.onresult = (ev) => {
      const text = ev.results?.[0]?.[0]?.transcript?.trim() || '';
      if (text) {
        gotResult = true;
        resolve(text);
      }
    };
    rec.onerror = (ev) => {
      reject(new Error(ev.error === 'not-allowed' ? 'Bạn chưa cấp quyền Micro cho trình duyệt.' : `Lỗi nhận giọng: ${ev.error || 'unknown'}`));
    };
    rec.onend = () => {
      if (!gotResult) {
        reject(new Error('Không nghe thấy giọng nói rõ ràng. Hãy thử lại.'));
      }
    };
    rec.start();
  });
}

export function speakShortVietnamese(text: string): void {
  if (typeof window === 'undefined' || !('speechSynthesis' in window) || !text.trim()) return;
  try {
    window.speechSynthesis.cancel();
    const utter = new SpeechSynthesisUtterance(text);
    utter.lang = 'vi-VN';
    utter.rate = 1.08;
    window.speechSynthesis.speak(utter);
  } catch {
    // Ignore TTS errors on restricted browsers
  }
}
