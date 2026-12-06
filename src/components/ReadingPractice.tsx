import { useMemo, useState } from "react";
import type { AttemptRecord, ReadingSet } from "../types";
import { ratioToBand } from "../lib/scoring";
import { saveAttempt } from "../lib/storage";
import { ExamHeader } from "./ExamHeader";
import { CheckCircle2, ChevronLeft, ChevronRight, XCircle } from "lucide-react";

interface Props {
  set: ReadingSet;
  onBack: () => void;
  onFinished: (attempt: AttemptRecord) => void;
}

type ReadingPart = "ctw" | "daily" | "academic";

export function ReadingPractice({ set, onBack, onFinished }: Props) {
  const [activePart, setActivePart] = useState<ReadingPart>("ctw");
  const [gapAnswers, setGapAnswers] = useState<Record<string, string>>({});
  const [mcqAnswers, setMcqAnswers] = useState<Record<string, string>>({});
  const [submitted, setSubmitted] = useState(false);
  const [result, setResult] = useState<{ correct: number; total: number; band: number } | null>(
    null,
  );

  const stats = useMemo(() => {
    let total = 0;
    let answered = 0;
    for (const p of set.ctwPassages) {
      for (const g of p.gaps) {
        total++;
        if ((gapAnswers[g.id] || "").trim()) answered++;
      }
    }
    for (const dl of set.dailyLife) {
      for (const q of dl.questions) {
        total++;
        if (mcqAnswers[q.id]) answered++;
      }
    }
    for (const ac of set.academic) {
      for (const q of ac.questions) {
        total++;
        if (mcqAnswers[q.id]) answered++;
      }
    }
    return { total, answered };
  }, [set, gapAnswers, mcqAnswers]);

  async function handleSubmit() {
    let correct = 0;
    let total = 0;

    for (const p of set.ctwPassages) {
      for (const g of p.gaps) {
        total++;
        if ((gapAnswers[g.id] || "").trim().toLowerCase() === g.completion.toLowerCase()) {
          correct++;
        }
      }
    }
    for (const dl of set.dailyLife) {
      for (const q of dl.questions) {
        total++;
        if (mcqAnswers[q.id] === q.correctOptionId) correct++;
      }
    }
    for (const ac of set.academic) {
      for (const q of ac.questions) {
        total++;
        if (mcqAnswers[q.id] === q.correctOptionId) correct++;
      }
    }

    const band = ratioToBand(total > 0 ? correct / total : 0);
    setResult({ correct, total, band });
    setSubmitted(true);

    const attempt: AttemptRecord = {
      id: `att-${Date.now()}`,
      section: "reading",
      setId: set.id,
      title: set.title,
      createdAt: new Date().toISOString(),
      bandScore: band,
      rawScore: correct,
      maxScore: total,
      summaryText: `${correct}/${total} benar`,
    };
    await saveAttempt(attempt);
    onFinished(attempt);
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  return (
    <div className="practice-wrap">
      <ExamHeader
        sectionLabel="Reading"
        title={set.title}
        initialSeconds={set.timeLimitSec || 1200}
        progressLabel={`${stats.answered}/${stats.total} terjawab`}
        progressPercent={stats.total > 0 ? (stats.answered / stats.total) * 100 : 0}
        onBack={onBack}
        rightAction={
          !submitted ? (
            <button type="button" className="btn primary small" onClick={handleSubmit}>
              Selesai &amp; Nilai
            </button>
          ) : undefined
        }
      />

      {submitted && result && (
        <div className="card result-banner">
          <div>
            <h3>Hasil Reading</h3>
            <p className="muted">
              Skor benar: <strong>{result.correct}</strong> dari <strong>{result.total}</strong>{" "}
              soal
            </p>
          </div>
          <div className="band-circle">
            <span>Band</span>
            <strong className="tabular">{result.band.toFixed(1)}</strong>
          </div>
        </div>
      )}

      <nav className="exam-tabs" aria-label="Bagian Reading">
        <button
          type="button"
          className={`exam-tab ${activePart === "ctw" ? "active" : ""}`}
          onClick={() => setActivePart("ctw")}
        >
          1. Complete the Words{" "}
          <span className="tab-count">{set.ctwPassages.length}</span>
        </button>
        <button
          type="button"
          className={`exam-tab ${activePart === "daily" ? "active" : ""}`}
          onClick={() => setActivePart("daily")}
        >
          2. Daily Life <span className="tab-count">{set.dailyLife.length}</span>
        </button>
        <button
          type="button"
          className={`exam-tab ${activePart === "academic" ? "active" : ""}`}
          onClick={() => setActivePart("academic")}
        >
          3. Academic Passage <span className="tab-count">{set.academic.length}</span>
        </button>
      </nav>

      {activePart === "ctw" &&
        set.ctwPassages.map((passage, idx) => {
          const gapMap = Object.fromEntries(passage.gaps.map((g) => [g.id, g]));
          return (
            <div key={passage.id} className="card section-card">
              <h3>
                Complete the Words {idx + 1} — {passage.topic}
              </h3>
              <p className="muted small">Lengkapi huruf yang hilang pada kata yang terpotong.</p>
              <div className="ctw-passage">
                {passage.segments.map((seg, i) => {
                  if (seg.type === "text") {
                    return <span key={i}>{seg.text}</span>;
                  }
                  const gap = seg.gapId ? gapMap[seg.gapId] : undefined;
                  if (!gap) return null;
                  const val = gapAnswers[gap.id] || "";
                  const isCorrect = val.trim().toLowerCase() === gap.completion.toLowerCase();
                  return (
                    <span key={gap.id} className="ctw-gap-wrap">
                      <span className="ctw-prefix">{gap.prefix}</span>
                      <input
                        type="text"
                        className={`ctw-input ${
                          submitted ? (isCorrect ? "correct" : "wrong") : ""
                        }`}
                        style={{ width: `${Math.max(gap.blankLength, 3) * 12 + 16}px` }}
                        maxLength={gap.blankLength + 3}
                        disabled={submitted}
                        value={val}
                        onChange={(e) =>
                          setGapAnswers((prev) => ({ ...prev, [gap.id]: e.target.value }))
                        }
                        aria-label={`Lengkapi kata berawalan ${gap.prefix}`}
                      />
                      {submitted && !isCorrect && (
                        <span className="ctw-correction">({gap.prefix + gap.completion})</span>
                      )}
                    </span>
                  );
                })}
              </div>
            </div>
          );
        })}

      {activePart === "daily" &&
        set.dailyLife.map((dl, idx) => (
          <div key={dl.id} className="card section-card">
            <h3>
              Daily Life {idx + 1} — <span className="pill">{dl.genre}</span>
            </h3>
            <div className="split-grid">
              <pre className="passage-box">{dl.text}</pre>
              <div className="questions-col">
                {dl.questions.map((q, qi) => (
                  <div key={q.id} className="mcq-block">
                    <p className="mcq-stem">
                      {qi + 1}. {q.stem}
                    </p>
                    <div className="mcq-options">
                      {q.options.map((opt) => {
                        const chosen = mcqAnswers[q.id] === opt.id;
                        const isAns = opt.id === q.correctOptionId;
                        return (
                          <label
                            key={opt.id}
                            className={`mcq-opt ${chosen ? "selected" : ""} ${
                              submitted
                                ? isAns
                                  ? "correct"
                                  : chosen
                                    ? "wrong"
                                    : ""
                                : ""
                            }`}
                          >
                            <input
                              type="radio"
                              name={q.id}
                              value={opt.id}
                              disabled={submitted}
                              checked={chosen}
                              onChange={() =>
                                setMcqAnswers((prev) => ({ ...prev, [q.id]: opt.id }))
                              }
                            />
                            <span>
                              <strong>{opt.id.toUpperCase()}.</strong> {opt.text}
                            </span>
                            {submitted && isAns && (
                              <CheckCircle2 size={16} className="text-teal" />
                            )}
                            {submitted && chosen && !isAns && (
                              <XCircle size={16} className="text-red" />
                            )}
                          </label>
                        );
                      })}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        ))}

      {activePart === "academic" &&
        set.academic.map((ac, idx) => (
          <div key={ac.id} className="card section-card">
            <h3>
              Academic {idx + 1}: {ac.title} <span className="pill">{ac.discipline}</span>
            </h3>
            <div className="split-grid">
              <div className="passage-box">{ac.text}</div>
              <div className="questions-col">
                {ac.questions.map((q, qi) => (
                  <div key={q.id} className="mcq-block">
                    <p className="mcq-stem">
                      {qi + 1}. {q.stem}
                    </p>
                    <div className="mcq-options">
                      {q.options.map((opt) => {
                        const chosen = mcqAnswers[q.id] === opt.id;
                        const isAns = opt.id === q.correctOptionId;
                        return (
                          <label
                            key={opt.id}
                            className={`mcq-opt ${chosen ? "selected" : ""} ${
                              submitted
                                ? isAns
                                  ? "correct"
                                  : chosen
                                    ? "wrong"
                                    : ""
                                : ""
                            }`}
                          >
                            <input
                              type="radio"
                              name={q.id}
                              value={opt.id}
                              disabled={submitted}
                              checked={chosen}
                              onChange={() =>
                                setMcqAnswers((prev) => ({ ...prev, [q.id]: opt.id }))
                              }
                            />
                            <span>
                              <strong>{opt.id.toUpperCase()}.</strong> {opt.text}
                            </span>
                            {submitted && isAns && (
                              <CheckCircle2 size={16} className="text-teal" />
                            )}
                            {submitted && chosen && !isAns && (
                              <XCircle size={16} className="text-red" />
                            )}
                          </label>
                        );
                      })}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        ))}

      <div className="submit-bar">
        <button
          type="button"
          className="btn secondary"
          disabled={activePart === "ctw"}
          onClick={() => setActivePart(activePart === "academic" ? "daily" : "ctw")}
        >
          <ChevronLeft size={16} /> Sebelumnya
        </button>

        {activePart !== "academic" ? (
          <button
            type="button"
            className="btn primary"
            onClick={() => setActivePart(activePart === "ctw" ? "daily" : "academic")}
          >
            Bagian Berikutnya <ChevronRight size={16} />
          </button>
        ) : !submitted ? (
          <button type="button" className="btn primary large" onClick={handleSubmit}>
            Selesai &amp; Hitung Skor Reading
          </button>
        ) : null}
      </div>
    </div>
  );
}
