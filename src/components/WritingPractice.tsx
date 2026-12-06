import { useState } from "react";
import type {
  AiEvaluationResult,
  AppSettings,
  AttemptRecord,
  WritingSet,
} from "../types";
import { evaluateWithDeepSeek } from "../lib/aiClient";
import { fiveScaleToBand, ratioToBand } from "../lib/scoring";
import { saveAttempt } from "../lib/storage";
import { AiReportCard } from "./AiReportCard";
import { ExamHeader } from "./ExamHeader";
import { CheckCircle2, RotateCcw, Sparkles, XCircle } from "lucide-react";

interface Props {
  set: WritingSet;
  settings: AppSettings;
  onBack: () => void;
  onFinished: (attempt: AttemptRecord) => void;
  onOpenSettings: () => void;
}

type WritingPart = "bas" | "email" | "discussion";

function countWords(text: string): number {
  return text.trim() ? text.trim().split(/\s+/).length : 0;
}

export function WritingPractice({ set, settings, onBack, onFinished, onOpenSettings }: Props) {
  const [activePart, setActivePart] = useState<WritingPart>("bas");

  // Part 1: Build a Sentence
  const [tileSelections, setTileSelections] = useState<Record<string, string[]>>({});
  const [basSubmitted, setBasSubmitted] = useState(false);
  const [basScore, setBasScore] = useState<{ correct: number; total: number } | null>(null);

  // Part 2: Email
  const [emailText, setEmailText] = useState("");
  const [emailLoading, setEmailLoading] = useState(false);
  const [emailError, setEmailError] = useState<string | null>(null);
  const [emailReport, setEmailReport] = useState<AiEvaluationResult | null>(null);

  // Part 3: Academic Discussion
  const [discText, setDiscText] = useState("");
  const [discLoading, setDiscLoading] = useState(false);
  const [discError, setDiscError] = useState<string | null>(null);
  const [discReport, setDiscReport] = useState<AiEvaluationResult | null>(null);

  function toggleTile(itemId: string, tile: string) {
    if (basSubmitted) return;
    setTileSelections((prev) => {
      const current = prev[itemId] || [];
      if (current.includes(tile)) {
        return { ...prev, [itemId]: current.filter((t) => t !== tile) };
      }
      return { ...prev, [itemId]: [...current, tile] };
    });
  }

  async function submitBuildASentence() {
    let correct = 0;
    const items = set.buildASentence.items;
    for (const item of items) {
      const chosen = (tileSelections[item.id] || []).join(" ").trim().toLowerCase();
      const matched = item.answers.some((ans) => ans.join(" ").trim().toLowerCase() === chosen);
      if (matched) correct++;
    }
    setBasScore({ correct, total: items.length });
    setBasSubmitted(true);

    const band = ratioToBand(items.length > 0 ? correct / items.length : 0);
    const attempt: AttemptRecord = {
      id: `att-${Date.now()}`,
      section: "writing",
      setId: set.id,
      title: `${set.title} (Build a Sentence)`,
      createdAt: new Date().toISOString(),
      bandScore: band,
      rawScore: correct,
      maxScore: items.length,
      summaryText: `${correct}/${items.length} kalimat benar`,
    };
    await saveAttempt(attempt);
    onFinished(attempt);
  }

  async function evaluateEssay(kind: "email" | "discussion") {
    const isEmail = kind === "email";
    const text = (isEmail ? emailText : discText).trim();
    const setLoading = isEmail ? setEmailLoading : setDiscLoading;
    const setError = isEmail ? setEmailError : setDiscError;
    const setReport = isEmail ? setEmailReport : setDiscReport;

    if (!text) {
      setError("Tulisan masih kosong.");
      return;
    }

    setLoading(true);
    setError(null);

    const promptText = isEmail
      ? `${set.email.scenario}\nTo: ${set.email.to}\nSubject: ${set.email.subject}\nRequired points:\n- ${set.email.bullets.join("\n- ")}`
      : `Course: ${set.academicDiscussion.courseTitle}\nProfessor ${set.academicDiscussion.professorName}: ${set.academicDiscussion.professorPost}`;

    try {
      const report = await evaluateWithDeepSeek(settings, {
        kind: "writing",
        taskType: isEmail ? "Write an Email" : "Academic Discussion",
        prompt: promptText,
        responseText: text,
      });
      setReport(report);

      const band = fiveScaleToBand(report.score);
      const attempt: AttemptRecord = {
        id: `att-${Date.now()}`,
        section: "writing",
        setId: set.id,
        title: `${set.title} (${isEmail ? "Email" : "Discussion"})`,
        createdAt: new Date().toISOString(),
        bandScore: band,
        rawScore: report.score,
        maxScore: 5,
        summaryText: `Skor AI ${report.score.toFixed(1)}/5.0`,
      };
      await saveAttempt(attempt);
      onFinished(attempt);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Gagal menghubungi AI Proxy.");
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="practice-wrap">
      <ExamHeader
        sectionLabel="Writing"
        title={set.title}
        initialSeconds={
          activePart === "bas"
            ? 400
            : activePart === "email"
              ? set.email.timeLimitSec || 420
              : set.academicDiscussion.timeLimitSec || 600
        }
        onBack={onBack}
      />

      <nav className="exam-tabs" aria-label="Bagian Writing">
        <button
          type="button"
          className={`exam-tab ${activePart === "bas" ? "active" : ""}`}
          onClick={() => setActivePart("bas")}
        >
          1. Build a Sentence{" "}
          <span className="tab-count">{set.buildASentence.items.length}</span>
        </button>
        <button
          type="button"
          className={`exam-tab ${activePart === "email" ? "active" : ""}`}
          onClick={() => setActivePart("email")}
        >
          2. Write an Email
        </button>
        <button
          type="button"
          className={`exam-tab ${activePart === "discussion" ? "active" : ""}`}
          onClick={() => setActivePart("discussion")}
        >
          3. Academic Discussion
        </button>
      </nav>

      {activePart === "bas" && (
        <div className="card section-card">
          <h3>Build a Sentence (Penilaian Lokal Gratis)</h3>
          <p className="muted small">Klik kata-kata di bawah ini sesuai urutan kalimat yang benar.</p>

          <div className="stack-list">
            {set.buildASentence.items.map((item, idx) => {
              const selected = tileSelections[item.id] || [];
              const chosenStr = selected.join(" ").trim().toLowerCase();
              const isCorrect = item.answers.some(
                (a) => a.join(" ").trim().toLowerCase() === chosenStr,
              );

              return (
                <div key={item.id} className="bas-item">
                  <p className="mcq-stem">
                    {idx + 1}. {item.prompt}
                  </p>
                  <p className="muted small">Pola: {item.frame}</p>

                  <div
                    className={`bas-answer-box ${basSubmitted ? (isCorrect ? "correct" : "wrong") : ""}`}
                  >
                    {selected.length === 0 ? (
                      <span className="muted small">
                        Klik kata di bawah untuk menyusun kalimat...
                      </span>
                    ) : (
                      selected.map((word, wi) => (
                        <button
                          key={`${word}-${wi}`}
                          type="button"
                          className="word-chip active"
                          onClick={() => toggleTile(item.id, word)}
                        >
                          {word}
                        </button>
                      ))
                    )}
                    {!basSubmitted && selected.length > 0 && (
                      <button
                        type="button"
                        className="icon-btn"
                        title="Reset"
                        aria-label="Reset susunan kata"
                        onClick={() => setTileSelections((p) => ({ ...p, [item.id]: [] }))}
                      >
                        <RotateCcw size={14} />
                      </button>
                    )}
                  </div>

                  <div className="bas-tiles">
                    {item.tiles.map((tile, ti) => {
                      const used = selected.includes(tile);
                      return (
                        <button
                          key={`${tile}-${ti}`}
                          type="button"
                          disabled={used || basSubmitted}
                          className={`word-chip ${used ? "used" : ""}`}
                          onClick={() => toggleTile(item.id, tile)}
                        >
                          {tile}
                        </button>
                      );
                    })}
                  </div>

                  {basSubmitted && (
                    <div className="bas-feedback">
                      {isCorrect ? (
                        <span className="text-teal">
                          <CheckCircle2 size={15} /> Benar!
                        </span>
                      ) : (
                        <span className="text-red">
                          <XCircle size={15} /> Jawaban benar: {item.answers[0]?.join(" ")}
                        </span>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>

          <div className="section-actions" style={{ marginTop: "1rem" }}>
            {!basSubmitted ? (
              <button type="button" className="btn primary" onClick={submitBuildASentence}>
                Cek Jawaban Build a Sentence
              </button>
            ) : (
              basScore && (
                <div className="status-banner ok">
                  Skor Build a Sentence: <strong>{basScore.correct}</strong> / {basScore.total}{" "}
                  benar
                </div>
              )
            )}
          </div>
        </div>
      )}

      {activePart === "email" && (
        <div className="card section-card">
          <h3>Write an Email</h3>
          <div className="split-grid">
            <div className="prompt-box">
              <p>{set.email.scenario}</p>
              <p>
                <strong>To:</strong> {set.email.to}
                <br />
                <strong>Subject:</strong> {set.email.subject}
              </p>
              <ul>
                {set.email.bullets.map((b, i) => (
                  <li key={i}>{b}</li>
                ))}
              </ul>
              {set.email.wordGuidance && <p className="muted small">{set.email.wordGuidance}</p>}
            </div>

            <div className="questions-col">
              <div className="field">
                <div className="field-row">
                  <label>Jawaban Email Kamu</label>
                  <span className="muted small tabular">{countWords(emailText)} kata</span>
                </div>
                <textarea
                  rows={10}
                  placeholder="Tulis email dalam Bahasa Inggris di sini..."
                  value={emailText}
                  onChange={(e) => setEmailText(e.target.value)}
                />
              </div>

              {emailError && (
                <div className="status-banner err">
                  <span>{emailError}</span>
                  {emailError.includes("Settings") && (
                    <button
                      type="button"
                      className="btn secondary small"
                      onClick={onOpenSettings}
                    >
                      Buka Settings
                    </button>
                  )}
                </div>
              )}

              <div>
                <button
                  type="button"
                  className="btn primary"
                  disabled={emailLoading}
                  onClick={() => evaluateEssay("email")}
                >
                  <Sparkles size={15} />
                  {emailLoading ? "Menilai dengan DeepSeek..." : "Nilai Email dengan DeepSeek"}
                </button>
              </div>
            </div>
          </div>

          {emailReport && <AiReportCard report={emailReport} />}
        </div>
      )}

      {activePart === "discussion" && (
        <div className="card section-card">
          <h3>Write for an Academic Discussion ({set.academicDiscussion.courseTitle})</h3>
          <div className="split-grid">
            <div className="prompt-box">
              <p>
                <strong>Prof. {set.academicDiscussion.professorName}:</strong>{" "}
                {set.academicDiscussion.professorPost}
              </p>
              {set.academicDiscussion.studentPosts.map((sp, i) => (
                <p key={i} className="student-post">
                  <strong>{sp.name}:</strong> {sp.text}
                </p>
              ))}
            </div>

            <div className="questions-col">
              <div className="field">
                <div className="field-row">
                  <label>
                    Jawaban Diskusi (min. ~{set.academicDiscussion.minWords || 100} kata)
                  </label>
                  <span className="muted small tabular">{countWords(discText)} kata</span>
                </div>
                <textarea
                  rows={11}
                  placeholder="Tulis kontribusi diskusimu dalam Bahasa Inggris..."
                  value={discText}
                  onChange={(e) => setDiscText(e.target.value)}
                />
              </div>

              {discError && (
                <div className="status-banner err">
                  <span>{discError}</span>
                  {discError.includes("Settings") && (
                    <button
                      type="button"
                      className="btn secondary small"
                      onClick={onOpenSettings}
                    >
                      Buka Settings
                    </button>
                  )}
                </div>
              )}

              <div>
                <button
                  type="button"
                  className="btn primary"
                  disabled={discLoading}
                  onClick={() => evaluateEssay("discussion")}
                >
                  <Sparkles size={15} />
                  {discLoading ? "Menilai dengan DeepSeek..." : "Nilai Diskusi dengan DeepSeek"}
                </button>
              </div>
            </div>
          </div>

          {discReport && <AiReportCard report={discReport} />}
        </div>
      )}
    </div>
  );
}
