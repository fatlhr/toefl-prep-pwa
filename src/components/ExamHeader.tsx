import { useEffect, useState } from "react";
import { ArrowLeft, Clock, Pause, Play } from "lucide-react";

interface ExamHeaderProps {
  sectionLabel: string;
  title: string;
  initialSeconds?: number;
  progressLabel?: string;
  progressPercent?: number;
  onBack: () => void;
  rightAction?: React.ReactNode;
}

function formatClock(sec: number): string {
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
}

export function ExamHeader({
  sectionLabel,
  title,
  initialSeconds = 1200,
  progressLabel,
  progressPercent,
  onBack,
  rightAction,
}: ExamHeaderProps) {
  const [secondsLeft, setSecondsLeft] = useState(initialSeconds);
  const [paused, setPaused] = useState(false);

  useEffect(() => {
    setSecondsLeft(initialSeconds);
  }, [initialSeconds]);

  useEffect(() => {
    if (paused || secondsLeft <= 0) return;
    const id = window.setInterval(() => {
      setSecondsLeft((prev) => (prev > 0 ? prev - 1 : 0));
    }, 1000);
    return () => window.clearInterval(id);
  }, [paused, secondsLeft]);

  const isLow = secondsLeft > 0 && secondsLeft <= 120;

  return (
    <div className="exam-header-wrap">
      <div className="exam-header">
        <div className="exam-header-left">
          <button type="button" className="btn ghost" onClick={onBack}>
            <ArrowLeft size={16} />
            <span>Keluar</span>
          </button>
          <div className="exam-title-group">
            <span className="pill">{sectionLabel}</span>
            <h2 className="exam-title">{title}</h2>
          </div>
        </div>

        <div className="exam-header-center">
          <div className={`exam-timer ${isLow ? "low" : ""}`} aria-live="off">
            <Clock size={15} />
            <span className="tabular">{formatClock(secondsLeft)}</span>
            <button
              type="button"
              className="timer-toggle"
              onClick={() => setPaused((p) => !p)}
              aria-label={paused ? "Lanjutkan timer" : "Jeda timer"}
              title={paused ? "Lanjutkan timer" : "Jeda timer"}
            >
              {paused ? <Play size={13} /> : <Pause size={13} />}
            </button>
          </div>
          {progressLabel && (
            <span className="exam-progress-text tabular">{progressLabel}</span>
          )}
        </div>

        <div className="exam-header-right">{rightAction}</div>
      </div>
      {typeof progressPercent === "number" && (
        <div className="exam-progress-track" aria-hidden="true">
          <div
            className="exam-progress-fill"
            style={{ width: `${Math.max(0, Math.min(100, progressPercent))}%` }}
          />
        </div>
      )}
    </div>
  );
}
