import { useCallback, useEffect, useRef, useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  Pause,
  Play,
  RotateCcw,
  Volume2,
  VolumeX,
  Zap,
} from 'lucide-react';
import { LIVE_STAGES } from '../services/liveMatchMath';
import type { LiveStageId } from '../types/api';

export interface HeroActionSpec {
  urgency: 'normal' | 'calm' | 'warning' | 'critical';
  badge: string;
  headline: string;
  subtext?: string;
  ctaLabel?: string;
  onCtaClick?: () => void;
}

interface RealtimeMatchBarProps {
  stage: LiveStageId;
  level: number;
  gold: number;
  hp: number;
  streak?: number;
  onStageChange: (stage: LiveStageId) => void;
  onLevelChange: (level: number) => void;
  onGoldChange: (gold: number) => void;
  onHpChange: (hp: number) => void;
  onStreakChange?: (streak: number) => void;
  heroAction: HeroActionSpec;
  rightControls?: React.ReactNode;
  extraBadges?: React.ReactNode;
}

const DEFAULT_ROUND_SECONDS = 30;

function playSoftTick(urgent: boolean): void {
  try {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.value = urgent ? 880 : 580;
    gain.gain.value = 0.04;
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + (urgent ? 0.11 : 0.07));
    window.setTimeout(() => {
      void ctx.close().catch(() => {});
    }, 220);
  } catch {
    // Ignore audio context errors when autoplay is blocked
  }
}

export function RealtimeMatchBar({
  stage,
  level,
  gold,
  hp,
  streak,
  onStageChange,
  onLevelChange,
  onGoldChange,
  onHpChange,
  onStreakChange,
  heroAction,
  rightControls,
  extraBadges,
}: RealtimeMatchBarProps) {
  const [secondsLeft, setSecondsLeft] = useState<number>(DEFAULT_ROUND_SECONDS);
  const [timerRunning, setTimerRunning] = useState<boolean>(false);
  const [soundEnabled, setSoundEnabled] = useState<boolean>(true);
  const [stagePickerOpen, setStagePickerOpen] = useState<boolean>(false);
  const stageMenuRef = useRef<HTMLDivElement | null>(null);

  const stageIndex = Math.max(0, LIVE_STAGES.indexOf(stage));

  const stepStage = useCallback(
    (delta: number) => {
      const nextIdx = Math.max(0, Math.min(LIVE_STAGES.length - 1, stageIndex + delta));
      onStageChange(LIVE_STAGES[nextIdx]);
      setSecondsLeft(DEFAULT_ROUND_SECONDS);
    },
    [stageIndex, onStageChange]
  );

  // Close stage jump popover on outside click
  useEffect(() => {
    if (!stagePickerOpen) return;
    const onDocClick = (e: MouseEvent) => {
      if (stageMenuRef.current && !stageMenuRef.current.contains(e.target as Node)) {
        setStagePickerOpen(false);
      }
    };
    window.addEventListener('mousedown', onDocClick);
    return () => window.removeEventListener('mousedown', onDocClick);
  }, [stagePickerOpen]);

  // Live planning-phase countdown timer
  useEffect(() => {
    if (!timerRunning) return;
    const id = window.setInterval(() => {
      setSecondsLeft((prev) => {
        if (prev <= 1) {
          if (soundEnabled) playSoftTick(true);
          // Auto-reset to 30s and advance stage if not at last stage
          const nextIdx = Math.min(LIVE_STAGES.length - 1, stageIndex + 1);
          if (nextIdx !== stageIndex) {
            onStageChange(LIVE_STAGES[nextIdx]);
          }
          return DEFAULT_ROUND_SECONDS;
        }
        if (soundEnabled && prev <= 6) {
          playSoftTick(prev <= 3);
        }
        return prev - 1;
      });
    }, 1000);
    return () => window.clearInterval(id);
  }, [timerRunning, soundEnabled, stageIndex, onStageChange]);

  // Tactile match hotkeys (Alt+Left / Alt+Right for stage, Alt+T for timer)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable)
      ) {
        return;
      }
      if (e.altKey && e.key === 'ArrowRight') {
        e.preventDefault();
        stepStage(1);
      } else if (e.altKey && e.key === 'ArrowLeft') {
        e.preventDefault();
        stepStage(-1);
      } else if (e.altKey && (e.key === 't' || e.key === 'T')) {
        e.preventDefault();
        setTimerRunning((r) => !r);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [stepStage]);

  const timerPct = Math.max(0, Math.min(100, (secondsLeft / DEFAULT_ROUND_SECONDS) * 100));
  const timerState =
    secondsLeft <= 5 ? 'critical' : secondsLeft <= 10 ? 'warning' : 'normal';

  return (
    <section className="rt-command-shell" aria-label="Thanh điều khiển trận đấu thời gian thực">
      {/* Compact Row 1: Stage Stepper · Live 30s Round Timer · 1-Tap Lv/Gold/HP · Actions */}
      <div className="rt-top-row">
        <div className="rt-controls-cluster">
          {/* Stage Stepper with quick jump popover */}
          <div className="rt-stage-wrap" ref={stageMenuRef}>
            <div className="rt-stepper" role="group" aria-label="Chuyển vòng đấu">
              <button
                type="button"
                className="rt-step-btn"
                onClick={() => stepStage(-1)}
                disabled={stageIndex === 0}
                aria-label="Vòng trước (Alt+←)"
                title="Vòng trước (Alt+←)"
              >
                <ChevronLeft size={14} aria-hidden="true" />
              </button>
              <button
                type="button"
                className="rt-stage-current mono"
                onClick={() => setStagePickerOpen((o) => !o)}
                aria-expanded={stagePickerOpen}
                title="Bấm để nhảy nhanh sang vòng khác"
              >
                <span className="rt-step-lbl">Vòng</span>
                <strong>{stage}</strong>
              </button>
              <button
                type="button"
                className="rt-step-btn"
                onClick={() => stepStage(1)}
                disabled={stageIndex === LIVE_STAGES.length - 1}
                aria-label="Vòng tiếp theo (Alt+→)"
                title="Vòng tiếp theo (Alt+→)"
              >
                <ChevronRight size={14} aria-hidden="true" />
              </button>
            </div>

            {stagePickerOpen && (
              <div className="rt-stage-popover" role="group" aria-label="Chọn nhanh vòng đấu">
                {LIVE_STAGES.map((st) => (
                  <button
                    key={st}
                    type="button"
                    className={`stage-chip-btn mono ${stage === st ? 'active' : ''}`}
                    onClick={() => {
                      onStageChange(st);
                      setSecondsLeft(DEFAULT_ROUND_SECONDS);
                      setStagePickerOpen(false);
                    }}
                  >
                    {st}
                  </button>
                ))}
              </div>
            )}
          </div>

          {/* Live 30s Round Planning Timer */}
          <div className={`rt-timer-pill timer-${timerState} ${timerRunning ? 'running' : ''}`}>
            <button
              type="button"
              className="rt-timer-toggle"
              onClick={() => setTimerRunning((r) => !r)}
              title={timerRunning ? 'Tạm dừng đếm ngược (Alt+T)' : 'Bắt đầu đếm 30s vòng xếp bài (Alt+T)'}
              aria-label={timerRunning ? 'Tạm dừng bộ đếm vòng' : 'Bắt đầu bộ đếm 30 giây'}
            >
              {timerRunning ? <Pause size={12} aria-hidden="true" /> : <Play size={12} aria-hidden="true" />}
              <span className="mono rt-timer-num">{secondsLeft}s</span>
            </button>
            <div className="rt-timer-bar" aria-hidden="true">
              <div className="rt-timer-fill" style={{ width: `${timerPct}%` }} />
            </div>
            <button
              type="button"
              className="rt-icon-mini"
              onClick={() => setSecondsLeft(DEFAULT_ROUND_SECONDS)}
              title="Đặt lại 30s"
              aria-label="Đặt lại 30 giây"
            >
              <RotateCcw size={11} aria-hidden="true" />
            </button>
            <button
              type="button"
              className="rt-icon-mini"
              onClick={() => setSoundEnabled((s) => !s)}
              title={soundEnabled ? 'Tắt tiếng nhắc 5s cuối' : 'Bật tiếng nhắc 5s cuối'}
              aria-label={soundEnabled ? 'Tắt tiếng nhắc' : 'Bật tiếng nhắc'}
            >
              {soundEnabled ? <Volume2 size={11} aria-hidden="true" /> : <VolumeX size={11} aria-hidden="true" />}
            </button>
          </div>

          {/* Tactile 1-Tap Steppers: Level, Gold, HP */}
          <div className="rt-stepper" role="group" aria-label="Chỉnh cấp độ">
            <button
              type="button"
              className="rt-step-btn"
              onClick={() => onLevelChange(Math.max(4, level - 1))}
              disabled={level <= 4}
              aria-label="Giảm cấp"
            >
              −
            </button>
            <span className="rt-step-val mono">
              <span className="rt-step-lbl">Lv</span>
              <strong>{level}</strong>
            </span>
            <button
              type="button"
              className="rt-step-btn"
              onClick={() => onLevelChange(Math.min(10, level + 1))}
              disabled={level >= 10}
              aria-label="Tăng cấp"
            >
              +
            </button>
          </div>

          <div className="rt-stepper" role="group" aria-label="Chỉnh số vàng">
            <button
              type="button"
              className="rt-step-btn"
              onClick={() => onGoldChange(Math.max(0, gold - 2))}
              disabled={gold <= 0}
              aria-label="Giảm 2 vàng"
              title="Giảm 2 vàng"
            >
              −
            </button>
            <label className="rt-step-val mono" title="Nhập trực tiếp số vàng hiện tại">
              <input
                type="number"
                min={0}
                max={120}
                className="rt-gold-input mono"
                value={gold}
                onChange={(e) =>
                  onGoldChange(Math.max(0, Math.min(120, Math.round(Number(e.target.value) || 0))))
                }
                aria-label="Số vàng hiện tại"
              />
              <span style={{ color: 'var(--accent)', fontWeight: 700 }}>G</span>
            </label>
            <button
              type="button"
              className="rt-step-btn"
              onClick={() => onGoldChange(Math.min(120, gold + 2))}
              disabled={gold >= 120}
              aria-label="Tăng 2 vàng"
              title="Tăng 2 vàng"
            >
              +
            </button>
          </div>

          <div
            className={`rt-stepper ${hp <= 30 ? 'rt-stepper-danger' : ''}`}
            role="group"
            aria-label="Chỉnh máu linh thú"
          >
            <button
              type="button"
              className="rt-step-btn"
              onClick={() => onHpChange(Math.max(5, hp - 5))}
              disabled={hp <= 5}
              aria-label="Giảm 5 máu"
            >
              −
            </button>
            <span className="rt-step-val mono">
              <strong>{hp}</strong>
              <span className="rt-step-lbl">HP</span>
            </span>
            <button
              type="button"
              className="rt-step-btn"
              onClick={() => onHpChange(Math.min(100, hp + 5))}
              disabled={hp >= 100}
              aria-label="Tăng 5 máu"
            >
              +
            </button>
          </div>

          {typeof streak === 'number' && onStreakChange && (
            <div
              className={`rt-stepper ${
                streak >= 2
                  ? 'rt-stepper-win'
                  : streak <= -2
                    ? 'rt-stepper-danger'
                    : ''
              }`}
              role="group"
              aria-label="Chỉnh chuỗi thắng hoặc chuỗi thua"
              title="Chuỗi hiện tại (dương = chuỗi thắng, âm = chuỗi thua, 0 = đều)"
            >
              <button
                type="button"
                className="rt-step-btn"
                onClick={() => onStreakChange(Math.max(-5, streak - 1))}
                disabled={streak <= -5}
                aria-label="Giảm chuỗi (chuỗi thua)"
              >
                −
              </button>
              <span className="rt-step-val mono">
                <span className="rt-step-lbl">
                  {streak > 0 ? 'Thắng' : streak < 0 ? 'Thua' : 'Chuỗi'}
                </span>
                <strong>{streak > 0 ? `+${streak}` : streak}</strong>
              </span>
              <button
                type="button"
                className="rt-step-btn"
                onClick={() => onStreakChange(Math.min(5, streak + 1))}
                disabled={streak >= 5}
                aria-label="Tăng chuỗi (chuỗi thắng)"
              >
                +
              </button>
            </div>
          )}

          {extraBadges}
        </div>

        {rightControls && <div className="rt-right-actions">{rightControls}</div>}
      </div>

      {/* Compact Row 2: Single Crystal-Clear Priority Action Callout (0ms Realtime) */}
      <div
        className={`rt-hero-callout urgency-${heroAction.urgency}`}
        role="status"
        aria-live="polite"
      >
        <div className="rt-hero-main">
          <span className={`rt-hero-badge urgency-${heroAction.urgency}`}>
            <Zap size={12} aria-hidden="true" />
            <span>{heroAction.badge}</span>
          </span>
          <strong className="rt-hero-text">{heroAction.headline}</strong>
          {heroAction.subtext && <span className="rt-hero-sub">{heroAction.subtext}</span>}
        </div>

        {heroAction.ctaLabel && heroAction.onCtaClick && (
          <button
            type="button"
            className="btn btn-primary btn-sm rt-hero-cta"
            onClick={heroAction.onCtaClick}
          >
            {heroAction.ctaLabel}
          </button>
        )}
      </div>
    </section>
  );
}
