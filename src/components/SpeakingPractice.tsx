import { useRef, useState } from "react";
import type {
  AiEvaluationResult,
  AppSettings,
  AttemptRecord,
  SpeakingSet,
} from "../types";
import {
  isWebSpeechSupported,
  startRecordingWithTranscript,
  type SpeechRecorderSession,
} from "../lib/speech";
import { evaluateWithDeepSeek } from "../lib/aiClient";
import { fiveScaleToBand } from "../lib/scoring";
import { saveAttempt, saveRecording } from "../lib/storage";
import { AiReportCard } from "./AiReportCard";
import { ExamHeader } from "./ExamHeader";
import { Mic, Square, Sparkles, Volume2, AlertTriangle } from "lucide-react";

interface Props {
  set: SpeakingSet;
  settings: AppSettings;
  onBack: () => void;
  onFinished: (attempt: AttemptRecord) => void;
  onOpenSettings: () => void;
}

interface ItemState {
  recording: boolean;
  audioUrl?: string;
  transcript: string;
  evaluating: boolean;
  report?: AiEvaluationResult;
  error?: string;
}

type SpeakingPart = "repeat" | "interview";

export function SpeakingPractice({ set, settings, onBack, onFinished, onOpenSettings }: Props) {
  const [activePart, setActivePart] = useState<SpeakingPart>("repeat");
  const [states, setStates] = useState<Record<string, ItemState>>({});
  const sessionRef = useRef<Record<string, SpeechRecorderSession>>({});
  const speechSupported = isWebSpeechSupported();

  function updateItem(id: string, patch: Partial<ItemState>) {
    setStates((prev) => {
      const existing: ItemState = prev[id] ?? {
        recording: false,
        transcript: "",
        evaluating: false,
      };
      return {
        ...prev,
        [id]: {
          ...existing,
          ...patch,
        },
      };
    });
  }

  async function toggleRecord(id: string) {
    const cur = states[id];
    if (cur?.recording) {
      const sess = sessionRef.current[id];
      if (!sess) return;
      const res = await sess.stop();
      delete sessionRef.current[id];
      if (res.audioBlob) {
        await saveRecording(`${set.id}-${id}`, res.audioBlob);
      }
      updateItem(id, {
        recording: false,
        audioUrl: res.audioUrl || cur.audioUrl,
        transcript: res.transcript || cur.transcript,
      });
    } else {
      try {
        updateItem(id, { recording: true, error: undefined });
        const sess = await startRecordingWithTranscript((liveText) => {
          updateItem(id, { transcript: liveText });
        });
        sessionRef.current[id] = sess;
      } catch (err) {
        updateItem(id, {
          recording: false,
          error: err instanceof Error ? err.message : "Gagal memulai mikrofon",
        });
      }
    }
  }

  async function evaluateItem(
    id: string,
    taskType: string,
    prompt: string,
    referenceSentence?: string,
  ) {
    const cur = states[id];
    const text = (cur?.transcript || "").trim();
    if (!text) {
      updateItem(id, {
        error: "Transkrip masih kosong. Rekam suara atau ketik jawabanmu terlebih dahulu.",
      });
      return;
    }
    updateItem(id, { evaluating: true, error: undefined });
    try {
      const report = await evaluateWithDeepSeek(settings, {
        kind: "speaking",
        taskType,
        prompt,
        responseText: text,
        referenceSentence,
      });
      updateItem(id, { evaluating: false, report });

      const band = fiveScaleToBand(report.score);
      const attempt: AttemptRecord = {
        id: `att-${Date.now()}`,
        section: "speaking",
        setId: set.id,
        title: `${set.title} (${taskType})`,
        createdAt: new Date().toISOString(),
        bandScore: band,
        rawScore: report.score,
        maxScore: 5,
        summaryText: `Skor AI ${report.score.toFixed(1)}/5.0`,
      };
      await saveAttempt(attempt);
      onFinished(attempt);
    } catch (err) {
      updateItem(id, {
        evaluating: false,
        error: err instanceof Error ? err.message : "Gagal menghubungi AI Proxy.",
      });
    }
  }

  return (
    <div className="practice-wrap">
      <ExamHeader
        sectionLabel="Speaking"
        title={set.title}
        initialSeconds={600}
        onBack={onBack}
      />

      {!speechSupported && (
        <div className="status-banner err">
          <AlertTriangle size={16} />
          <span>
            Browser ini tidak mendukung Web Speech API untuk transkripsi otomatis. Gunakan Chrome
            atau Edge, atau ketik transkrip secara manual setelah merekam.
          </span>
        </div>
      )}

      <nav className="exam-tabs" aria-label="Bagian Speaking">
        <button
          type="button"
          className={`exam-tab ${activePart === "repeat" ? "active" : ""}`}
          onClick={() => setActivePart("repeat")}
        >
          1. Listen &amp; Repeat{" "}
          <span className="tab-count">{set.listenAndRepeat.items.length}</span>
        </button>
        <button
          type="button"
          className={`exam-tab ${activePart === "interview" ? "active" : ""}`}
          onClick={() => setActivePart("interview")}
        >
          2. Take an Interview{" "}
          <span className="tab-count">{set.interview.questions.length}</span>
        </button>
      </nav>

      {activePart === "repeat" && (
        <div className="card section-card">
          <h3>Listen &amp; Repeat: {set.listenAndRepeat.scenarioTitle}</h3>
          <p className="muted">{set.listenAndRepeat.scenarioDescription}</p>

          {set.listenAndRepeat.imageFile && (
            <div className="scene-img-wrap">
              <img
                src={`./data/${set.listenAndRepeat.imageFile}`}
                alt={set.listenAndRepeat.scenarioTitle}
                className="scene-img"
              />
            </div>
          )}

          <div className="stack-list">
            {set.listenAndRepeat.items.map((item, idx) => {
              const st = states[item.id];
              return (
                <div key={item.id} className="speaking-item">
                  <div className="audio-row">
                    <span className="audio-label">
                      <Volume2 size={16} /> Kalimat {idx + 1} ({item.responseWindowSec}s)
                    </span>
                    <audio controls preload="none" src={`./data/audio/${item.audio}`} />
                  </div>

                  <div className="record-controls">
                    <button
                      type="button"
                      className={`btn ${st?.recording ? "danger" : "primary"}`}
                      onClick={() => toggleRecord(item.id)}
                    >
                      {st?.recording ? <Square size={15} /> : <Mic size={15} />}
                      {st?.recording ? "Stop Rekam" : "Mulai Rekam"}
                    </button>

                    {st?.audioUrl && <audio controls src={st.audioUrl} />}
                  </div>

                  <div className="field">
                    <label className="small muted">
                      Transkrip Suara (otomatis via Web Speech API, bisa diedit):
                    </label>
                    <textarea
                      rows={2}
                      placeholder="Hasil transkrip akan muncul di sini saat kamu berbicara..."
                      value={st?.transcript || ""}
                      onChange={(e) => updateItem(item.id, { transcript: e.target.value })}
                    />
                  </div>

                  <details className="transcript-box">
                    <summary>Lihat Kalimat Asli (Kunci)</summary>
                    <p>{item.sentence}</p>
                  </details>

                  {st?.error && (
                    <div className="status-banner err">
                      <span>{st.error}</span>
                      {st.error.includes("Settings") && (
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
                      className="btn secondary"
                      disabled={st?.evaluating || st?.recording}
                      onClick={() =>
                        evaluateItem(
                          item.id,
                          "Listen and Repeat",
                          set.listenAndRepeat.scenarioDescription,
                          item.sentence,
                        )
                      }
                    >
                      <Sparkles size={15} />
                      {st?.evaluating ? "Menilai dengan DeepSeek..." : "Nilai dengan DeepSeek"}
                    </button>
                  </div>

                  {st?.report && <AiReportCard report={st.report} />}
                </div>
              );
            })}
          </div>
        </div>
      )}

      {activePart === "interview" && (
        <div className="card section-card">
          <h3>Take an Interview: {set.interview.scenarioTitle}</h3>
          <p className="muted">{set.interview.intro}</p>
          {set.interview.introAudio && (
            <div className="audio-row">
              <span className="audio-label">
                <Volume2 size={16} /> Intro
              </span>
              <audio controls preload="none" src={`./data/audio/${set.interview.introAudio}`} />
            </div>
          )}

          <div className="stack-list">
            {set.interview.questions.map((q, idx) => {
              const st = states[q.id];
              return (
                <div key={q.id} className="speaking-item">
                  <div className="audio-row">
                    <span className="audio-label">
                      <Volume2 size={16} /> Pertanyaan {idx + 1} ({q.responseWindowSec}s)
                    </span>
                    <audio controls preload="none" src={`./data/audio/${q.audio}`} />
                  </div>

                  <details className="transcript-box">
                    <summary>Lihat Teks Pertanyaan</summary>
                    <p>{q.question}</p>
                  </details>

                  <div className="record-controls">
                    <button
                      type="button"
                      className={`btn ${st?.recording ? "danger" : "primary"}`}
                      onClick={() => toggleRecord(q.id)}
                    >
                      {st?.recording ? <Square size={15} /> : <Mic size={15} />}
                      {st?.recording ? "Stop Rekam" : "Mulai Rekam"}
                    </button>
                    {st?.audioUrl && <audio controls src={st.audioUrl} />}
                  </div>

                  <div className="field">
                    <label className="small muted">
                      Transkrip Jawaban (otomatis via Web Speech API):
                    </label>
                    <textarea
                      rows={3}
                      placeholder="Hasil transkrip akan muncul di sini saat kamu berbicara..."
                      value={st?.transcript || ""}
                      onChange={(e) => updateItem(q.id, { transcript: e.target.value })}
                    />
                  </div>

                  {st?.error && (
                    <div className="status-banner err">
                      <span>{st.error}</span>
                      {st.error.includes("Settings") && (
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
                      className="btn secondary"
                      disabled={st?.evaluating || st?.recording}
                      onClick={() => evaluateItem(q.id, "Interview Question", q.question)}
                    >
                      <Sparkles size={15} />
                      {st?.evaluating ? "Menilai dengan DeepSeek..." : "Nilai dengan DeepSeek"}
                    </button>
                  </div>

                  {st?.report && <AiReportCard report={st.report} />}
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}
