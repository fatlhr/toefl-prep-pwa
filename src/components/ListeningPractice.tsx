import { useMemo, useState } from "react";
import type { AttemptRecord, ListeningSet, ListeningStimulusItem } from "../types";
import { ratioToBand } from "../lib/scoring";
import { saveAttempt } from "../lib/storage";
import { ExamHeader } from "./ExamHeader";
import { CheckCircle2, ChevronLeft, ChevronRight, Volume2, XCircle } from "lucide-react";

interface Props {
  set: ListeningSet;
  onBack: () => void;
  onFinished: (attempt: AttemptRecord) => void;
}

type ListeningPart = "lc" | "conv" | "ann" | "talk";

export function ListeningPractice({ set, onBack, onFinished }: Props) {
  const [activePart, setActivePart] = useState<ListeningPart>("lc");
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const [submitted, setSubmitted] = useState(false);
  const [result, setResult] = useState<{ correct: number; total: number; band: number } | null>(
    null,
  );

  const stimuliGroups: Array<{
    key: ListeningPart;
    label: string;
    items: ListeningStimulusItem[];
  }> = [
    { key: "conv", label: "Conversations", items: set.conversations },
    { key: "ann", label: "Announcements", items: set.announcements },
    { key: "talk", label: "Academic Talks", items: set.academicTalks },
  ];

  const stats = useMemo(() => {
    let total = set.listenChoose.length;
    let answered = set.listenChoose.filter((lc) => Boolean(answers[lc.id])).length;
    for (const grp of [set.conversations, set.announcements, set.academicTalks]) {
      for (const item of grp) {
        for (const q of item.questions) {
          total++;
          if (answers[q.id]) answered++;
        }
      }
    }
    return { total, answered };
  }, [set, answers]);

  async function handleSubmit() {
    let correct = 0;
    let total = 0;

    for (const lc of set.listenChoose) {
      total++;
      if (answers[lc.id] === lc.correctOptionId) correct++;
    }
    for (const grp of stimuliGroups) {
      for (const item of grp.items) {
        for (const q of item.questions) {
          total++;
          if (answers[q.id] === q.correctOptionId) correct++;
        }
      }
    }

    const band = ratioToBand(total > 0 ? correct / total : 0);
    setResult({ correct, total, band });
    setSubmitted(true);

    const attempt: AttemptRecord = {
      id: `att-${Date.now()}`,
      section: "listening",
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

  const partsOrder: ListeningPart[] = ["lc", "conv", "ann", "talk"];
  const curIdx = partsOrder.indexOf(activePart);

  return (
    <div className="practice-wrap">
      <ExamHeader
        sectionLabel="Listening"
        title={set.title}
        initialSeconds={set.timeLimitSec || 1080}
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
            <h3>Hasil Listening</h3>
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

      <nav className="exam-tabs" aria-label="Bagian Listening">
        <button
          type="button"
          className={`exam-tab ${activePart === "lc" ? "active" : ""}`}
          onClick={() => setActivePart("lc")}
        >
          1. Listen &amp; Choose <span className="tab-count">{set.listenChoose.length}</span>
        </button>
        <button
          type="button"
          className={`exam-tab ${activePart === "conv" ? "active" : ""}`}
          onClick={() => setActivePart("conv")}
        >
          2. Conversations <span className="tab-count">{set.conversations.length}</span>
        </button>
        <button
          type="button"
          className={`exam-tab ${activePart === "ann" ? "active" : ""}`}
          onClick={() => setActivePart("ann")}
        >
          3. Announcements <span className="tab-count">{set.announcements.length}</span>
        </button>
        <button
          type="button"
          className={`exam-tab ${activePart === "talk" ? "active" : ""}`}
          onClick={() => setActivePart("talk")}
        >
          4. Academic Talks <span className="tab-count">{set.academicTalks.length}</span>
        </button>
      </nav>

      {activePart === "lc" && (
        <div className="card section-card">
          <h3>Listen and Choose a Response</h3>
          <p className="muted small">Putar audio lalu pilih respons yang paling tepat.</p>
          <div className="stack-list">
            {set.listenChoose.map((lc, idx) => (
              <div key={lc.id} className="mcq-block">
                <div className="audio-row">
                  <span className="audio-label">
                    <Volume2 size={16} /> Soal {idx + 1}
                  </span>
                  <audio controls preload="none" src={`./data/audio/${lc.audio}`} />
                </div>
                {submitted && (
                  <p className="transcript-reveal">
                    <strong>Audio:</strong> "{lc.utterance}"
                  </p>
                )}
                <div className="mcq-options">
                  {lc.options.map((opt) => {
                    const chosen = answers[lc.id] === opt.id;
                    const isAns = opt.id === lc.correctOptionId;
                    return (
                      <label
                        key={opt.id}
                        className={`mcq-opt ${chosen ? "selected" : ""} ${
                          submitted ? (isAns ? "correct" : chosen ? "wrong" : "") : ""
                        }`}
                      >
                        <input
                          type="radio"
                          name={lc.id}
                          value={opt.id}
                          disabled={submitted}
                          checked={chosen}
                          onChange={() => setAnswers((prev) => ({ ...prev, [lc.id]: opt.id }))}
                        />
                        <span>
                          <strong>{opt.id.toUpperCase()}.</strong> {opt.text}
                        </span>
                        {submitted && isAns && <CheckCircle2 size={16} className="text-teal" />}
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
      )}

      {stimuliGroups
        .filter((grp) => grp.key === activePart)
        .map((grp) =>
          grp.items.map((item, idx) => (
            <div key={item.id} className="card section-card">
              <h3>
                {grp.label} {idx + 1}{" "}
                {(item.setting || item.discipline) && (
                  <span className="pill">{item.setting || item.discipline}</span>
                )}
              </h3>
              <div className="audio-row">
                <Volume2 size={18} />
                <audio controls preload="none" src={`./data/audio/${item.audio}`} />
              </div>

              {submitted && item.transcript && (
                <details className="transcript-box">
                  <summary>Lihat Transkrip Audio</summary>
                  {Array.isArray(item.transcript) ? (
                    <div className="transcript-lines">
                      {item.transcript.map((line, i) => (
                        <p key={i}>
                          {line.speaker && <strong>{line.speaker}: </strong>}
                          {line.text}
                        </p>
                      ))}
                    </div>
                  ) : (
                    <p>{item.transcript}</p>
                  )}
                </details>
              )}

              <div className="questions-col">
                {item.questions.map((q, qi) => (
                  <div key={q.id} className="mcq-block">
                    <p className="mcq-stem">
                      {qi + 1}. {q.stem}
                    </p>
                    <div className="mcq-options">
                      {q.options.map((opt) => {
                        const chosen = answers[q.id] === opt.id;
                        const isAns = opt.id === q.correctOptionId;
                        return (
                          <label
                            key={opt.id}
                            className={`mcq-opt ${chosen ? "selected" : ""} ${
                              submitted ? (isAns ? "correct" : chosen ? "wrong" : "") : ""
                            }`}
                          >
                            <input
                              type="radio"
                              name={q.id}
                              value={opt.id}
                              disabled={submitted}
                              checked={chosen}
                              onChange={() =>
                                setAnswers((prev) => ({ ...prev, [q.id]: opt.id }))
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
          )),
        )}

      <div className="submit-bar">
        <button
          type="button"
          className="btn secondary"
          disabled={curIdx <= 0}
          onClick={() => setActivePart(partsOrder[curIdx - 1])}
        >
          <ChevronLeft size={16} /> Sebelumnya
        </button>

        {curIdx < partsOrder.length - 1 ? (
          <button
            type="button"
            className="btn primary"
            onClick={() => setActivePart(partsOrder[curIdx + 1])}
          >
            Bagian Berikutnya <ChevronRight size={16} />
          </button>
        ) : !submitted ? (
          <button type="button" className="btn primary large" onClick={handleSubmit}>
            Selesai &amp; Hitung Skor Listening
          </button>
        ) : null}
      </div>
    </div>
  );
}
