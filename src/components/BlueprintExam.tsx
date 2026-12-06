import { useEffect, useRef, useState } from "react";
import type {
  AiEvaluationResult,
  AppSettings,
  AttemptRecord,
  ListeningModule,
  ListeningSet,
  ReadingModule,
  ReadingSet,
  SectionKind,
  SpeakingSet,
  WritingSet,
} from "../types";
import {
  flattenListeningModule,
  flattenReadingModule,
  flattenSpeakingSet,
  flattenWritingSet,
  type ExamStep,
} from "../lib/examFlatten";
import { fiveScaleToBand, ratioToBand, roundHalf } from "../lib/scoring";
import { saveAttempt, saveRecording } from "../lib/storage";
import {
  evaluateWithDeepSeek,
  explainQuestionWithDeepSeek,
  isAiModeActive,
} from "../lib/aiClient";
import {
  isWebSpeechSupported,
  startRecordingWithTranscript,
  type SpeechRecorderSession,
} from "../lib/speech";
import { evaluateWordMatch } from "../lib/wordMatch";
import {
  clearActiveSession,
  saveActiveSession,
  type SavedExamSession,
} from "../lib/sessionStore";
import { AiReportCard } from "./AiReportCard";
import {
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  Eye,
  Flag,
  HelpCircle,
  LayoutGrid,
  Lock,
  Mic,
  RotateCcw,
  Sparkles,
  Square,
  Volume2,
  X,
  XCircle,
  ZoomIn,
} from "lucide-react";

export type AnySet = ReadingSet | ListeningSet | SpeakingSet | WritingSet;

interface SectionResult {
  section: SectionKind;
  title: string;
  band: number;
  detail: string;
}

interface Props {
  mode: "simulation" | "bank";
  sets: AnySet[];
  initialSession?: SavedExamSession | null;
  settings: AppSettings;
  onExit: () => void;
  onAttemptSaved: (attempt: AttemptRecord) => void;
  onOpenSettings: () => void;
}

function formatClock(sec: number): string {
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
}

function countWords(text: string): number {
  return text.trim() ? text.trim().split(/\s+/).length : 0;
}

function getDefaultTimeSec(set: AnySet): number {
  if (set.kind === "reading") return set.timeLimitSec || 1200;
  if (set.kind === "listening") return set.timeLimitSec || 1080;
  if (set.kind === "speaking") return 600;
  return 1200;
}

function scoreReadingModule(
  mod: ReadingModule,
  gapAnswers: Record<string, string>,
  mcqAnswers: Record<string, string>,
): { correct: number; total: number; breakdown: Record<string, { correct: number; total: number }> } {
  let correct = 0;
  let total = 0;
  const breakdown: Record<string, { correct: number; total: number }> = {
    "Complete the Words": { correct: 0, total: 0 },
    "Daily Life": { correct: 0, total: 0 },
    "Academic Reading": { correct: 0, total: 0 },
  };

  for (const p of mod.ctwPassages) {
    for (const g of p.gaps) {
      total++;
      breakdown["Complete the Words"].total++;
      if ((gapAnswers[g.id] || "").trim().toLowerCase() === g.completion.toLowerCase()) {
        correct++;
        breakdown["Complete the Words"].correct++;
      }
    }
  }
  for (const dl of mod.dailyLife) {
    for (const q of dl.questions) {
      total++;
      breakdown["Daily Life"].total++;
      if (mcqAnswers[q.id] === q.correctOptionId) {
        correct++;
        breakdown["Daily Life"].correct++;
      }
    }
  }
  for (const ac of mod.academic) {
    for (const q of ac.questions) {
      total++;
      breakdown["Academic Reading"].total++;
      if (mcqAnswers[q.id] === q.correctOptionId) {
        correct++;
        breakdown["Academic Reading"].correct++;
      }
    }
  }
  return { correct, total, breakdown };
}

function scoreListeningModule(
  mod: ListeningModule,
  mcqAnswers: Record<string, string>,
): { correct: number; total: number; breakdown: Record<string, { correct: number; total: number }> } {
  let correct = 0;
  let total = 0;
  const breakdown: Record<string, { correct: number; total: number }> = {
    "Listen & Choose": { correct: 0, total: 0 },
    Conversations: { correct: 0, total: 0 },
    Announcements: { correct: 0, total: 0 },
    "Academic Talks": { correct: 0, total: 0 },
  };

  for (const lc of mod.listenChoose) {
    total++;
    breakdown["Listen & Choose"].total++;
    if (mcqAnswers[lc.id] === lc.correctOptionId) {
      correct++;
      breakdown["Listen & Choose"].correct++;
    }
  }
  const map: Array<[string, ListeningModule["conversations"]]> = [
    ["Conversations", mod.conversations],
    ["Announcements", mod.announcements],
    ["Academic Talks", mod.academicTalks],
  ];
  for (const [label, list] of map) {
    for (const item of list) {
      for (const q of item.questions) {
        total++;
        breakdown[label].total++;
        if (mcqAnswers[q.id] === q.correctOptionId) {
          correct++;
          breakdown[label].correct++;
        }
      }
    }
  }
  return { correct, total, breakdown };
}

function mergeBreakdowns(
  a: Record<string, { correct: number; total: number }>,
  b: Record<string, { correct: number; total: number }>,
): Record<string, { correct: number; total: number }> {
  const out: Record<string, { correct: number; total: number }> = { ...a };
  for (const [k, v] of Object.entries(b)) {
    if (!out[k]) out[k] = { correct: 0, total: 0 };
    out[k] = { correct: out[k].correct + v.correct, total: out[k].total + v.total };
  }
  return out;
}

export function BlueprintExam({
  mode,
  sets,
  initialSession,
  settings,
  onExit,
  onAttemptSaved,
  onOpenSettings,
}: Props) {
  const aiActive = isAiModeActive(settings);

  const [sectionIdx, setSectionIdx] = useState(initialSession?.sectionIdx ?? 0);
  const [stepIdx, setStepIdx] = useState(initialSession?.stepIdx ?? 0);
  const [adaptiveStage, setAdaptiveStage] = useState<"router" | "adaptive">(
    initialSession?.adaptiveStage ?? "router",
  );
  const [adaptiveBranch, setAdaptiveBranch] = useState<"lower" | "upper" | undefined>(
    initialSession?.adaptiveBranch,
  );
  const [routerStats, setRouterStats] = useState<{
    correct: number;
    total: number;
    breakdown: Record<string, { correct: number; total: number }>;
  } | null>(null);

  const [zoomLarge, setZoomLarge] = useState(false);
  const [showGrid, setShowGrid] = useState(false);
  const [mobilePane, setMobilePane] = useState<"stimulus" | "question">("stimulus");
  const [toast, setToast] = useState<string | null>(null);
  const toastTimerRef = useRef<number | null>(null);
  const [flagged, setFlagged] = useState<Record<string, boolean>>(initialSession?.flagged ?? {});
  const [struck, setStruck] = useState<Record<string, boolean>>(initialSession?.struck ?? {});
  const [revealKey, setRevealKey] = useState(false);

  const [mcqAnswers, setMcqAnswers] = useState<Record<string, string>>(
    initialSession?.mcqAnswers ?? {},
  );
  const [gapAnswers, setGapAnswers] = useState<Record<string, string>>(
    initialSession?.gapAnswers ?? {},
  );
  const [basAnswers, setBasAnswers] = useState<Record<string, string[]>>(
    initialSession?.basAnswers ?? {},
  );
  const [essayAnswers, setEssayAnswers] = useState<Record<string, string>>(
    initialSession?.essayAnswers ?? {},
  );
  const [speakingTranscripts, setSpeakingTranscripts] = useState<Record<string, string>>(
    initialSession?.speakingTranscripts ?? {},
  );
  const [speakingAudioUrls, setSpeakingAudioUrls] = useState<Record<string, string>>({});
  const [speechStatus, setSpeechStatus] = useState<
    Record<string, { type: "listening" | "warn"; message: string } | null>
  >({});
  const [recordingId, setRecordingId] = useState<string | null>(null);
  const recorderRef = useRef<SpeechRecorderSession | null>(null);

  // AI evaluation & explanation states
  const [aiReports, setAiReports] = useState<Record<string, AiEvaluationResult>>({});
  const [aiLoadingId, setAiLoadingId] = useState<string | null>(null);
  const [aiError, setAiError] = useState<Record<string, string>>({});
  const [aiExplanations, setAiExplanations] = useState<Record<string, string>>({});
  const [explainLoadingId, setExplainLoadingId] = useState<string | null>(null);

  const [phase, setPhase] = useState<"running" | "adaptive-break" | "section-break" | "finished">(
    "running",
  );
  const [sectionResults, setSectionResults] = useState<SectionResult[]>([]);

  const currentSet = sets[sectionIdx];

  const [secondsLeft, setSecondsLeft] = useState(() =>
    initialSession?.secondsLeft ?? (currentSet ? getDefaultTimeSec(currentSet) : 1200),
  );

  // Build steps for the current set + adaptiveStage
  const steps: ExamStep[] = (() => {
    if (!currentSet) return [];
    if (currentSet.kind === "reading") {
      if (adaptiveStage === "adaptive") {
        const mod =
          adaptiveBranch === "upper" ? currentSet.upperModule : currentSet.lowerModule;
        if (mod) return flattenReadingModule(mod);
      }
      return flattenReadingModule(currentSet);
    }
    if (currentSet.kind === "listening") {
      if (adaptiveStage === "adaptive") {
        const mod =
          adaptiveBranch === "upper" ? currentSet.upperModule : currentSet.lowerModule;
        if (mod) return flattenListeningModule(mod);
      }
      return flattenListeningModule(currentSet);
    }
    if (currentSet.kind === "speaking") return flattenSpeakingSet(currentSet);
    return flattenWritingSet(currentSet);
  })();

  const currentStep = steps[stepIdx];

  // Auto-save active session on state change
  useEffect(() => {
    if (phase !== "running" || !currentSet) return;
    saveActiveSession({
      mode,
      sets,
      sectionIdx,
      stepIdx,
      adaptiveStage,
      adaptiveBranch,
      secondsLeft,
      mcqAnswers,
      gapAnswers,
      basAnswers,
      essayAnswers,
      speakingTranscripts,
      flagged,
      struck,
      savedAt: new Date().toISOString(),
    });
  }, [
    phase,
    mode,
    sets,
    sectionIdx,
    stepIdx,
    adaptiveStage,
    adaptiveBranch,
    mcqAnswers,
    gapAnswers,
    basAnswers,
    essayAnswers,
    speakingTranscripts,
    flagged,
    struck,
  ]);

  useEffect(() => {
    if (phase !== "running" || secondsLeft <= 0) return;
    const t = window.setInterval(() => {
      setSecondsLeft((prev) => (prev > 0 ? prev - 1 : 0));
    }, 1000);
    return () => window.clearInterval(t);
  }, [phase, secondsLeft]);

  if (!currentSet || !currentStep) {
    return (
      <div className="main-container">
        <div className="card">
          <p>Paket soal tidak ditemukan.</p>
          <button type="button" className="btn primary" onClick={onExit}>
            Kembali
          </button>
        </div>
      </div>
    );
  }

  function isStepAnswered(step: ExamStep): boolean {
    if (step.right.kind === "mcq" && step.right.question) {
      return Boolean(mcqAnswers[step.right.question.id]);
    }
    if (step.right.kind === "ctw" && step.right.ctwPassage) {
      return step.right.ctwPassage.gaps.some((g) => Boolean((gapAnswers[g.id] || "").trim()));
    }
    if (step.right.kind === "bas" && step.right.basItem) {
      return (basAnswers[step.right.basItem.id] || []).length > 0;
    }
    if (step.right.kind === "speaking") {
      return Boolean((speakingTranscripts[step.id] || "").trim() || speakingAudioUrls[step.id]);
    }
    if (step.right.kind === "essay") {
      return Boolean((essayAnswers[step.id] || "").trim());
    }
    return false;
  }

  async function finishCurrentSection() {
    // Handle Adaptive Stage 1 -> Stage 2 for Reading & Listening in Real Simulation
    if (
      mode === "simulation" &&
      adaptiveStage === "router" &&
      (currentSet.kind === "reading" || currentSet.kind === "listening")
    ) {
      const hasAdaptive = Boolean(currentSet.lowerModule || currentSet.upperModule);
      if (hasAdaptive) {
        const stats =
          currentSet.kind === "reading"
            ? scoreReadingModule(currentSet, gapAnswers, mcqAnswers)
            : scoreListeningModule(currentSet, mcqAnswers);
        const ratio = stats.total > 0 ? stats.correct / stats.total : 0;
        const branch: "lower" | "upper" =
          ratio >= 0.65 && currentSet.upperModule
            ? "upper"
            : currentSet.lowerModule
              ? "lower"
              : "upper";
        setRouterStats(stats);
        setAdaptiveBranch(branch);
        setPhase("adaptive-break");
        return;
      }
    }

    let band = 3.5;
    let raw = 0;
    let max = 1;
    let detail = "";
    let categoryBreakdown: Record<string, { correct: number; total: number }> | undefined;

    if (currentSet.kind === "reading") {
      if (adaptiveStage === "adaptive" && routerStats) {
        const mod =
          adaptiveBranch === "upper" ? currentSet.upperModule : currentSet.lowerModule;
        const stage2 = mod
          ? scoreReadingModule(mod, gapAnswers, mcqAnswers)
          : { correct: 0, total: 0, breakdown: {} };
        raw = routerStats.correct + stage2.correct;
        max = routerStats.total + stage2.total;
        categoryBreakdown = mergeBreakdowns(routerStats.breakdown, stage2.breakdown);
        band = ratioToBand(max > 0 ? raw / max : 0);
        detail = `${raw}/${max} benar (Router + ${adaptiveBranch === "upper" ? "Upper" : "Lower"} Module)`;
      } else {
        const s = scoreReadingModule(currentSet, gapAnswers, mcqAnswers);
        raw = s.correct;
        max = s.total;
        categoryBreakdown = s.breakdown;
        band = ratioToBand(max > 0 ? raw / max : 0);
        detail = `${raw}/${max} benar`;
      }
    } else if (currentSet.kind === "listening") {
      if (adaptiveStage === "adaptive" && routerStats) {
        const mod =
          adaptiveBranch === "upper" ? currentSet.upperModule : currentSet.lowerModule;
        const stage2 = mod
          ? scoreListeningModule(mod, mcqAnswers)
          : { correct: 0, total: 0, breakdown: {} };
        raw = routerStats.correct + stage2.correct;
        max = routerStats.total + stage2.total;
        categoryBreakdown = mergeBreakdowns(routerStats.breakdown, stage2.breakdown);
        band = ratioToBand(max > 0 ? raw / max : 0);
        detail = `${raw}/${max} benar (Router + ${adaptiveBranch === "upper" ? "Upper" : "Lower"} Module)`;
      } else {
        const s = scoreListeningModule(currentSet, mcqAnswers);
        raw = s.correct;
        max = s.total;
        categoryBreakdown = s.breakdown;
        band = ratioToBand(max > 0 ? raw / max : 0);
        detail = `${raw}/${max} benar`;
      }
    } else if (currentSet.kind === "speaking") {
      const scores = steps
        .map((s) => aiReports[s.id]?.score)
        .filter((v): v is number => v !== undefined);
      if (scores.length > 0) {
        const avg = scores.reduce((a, b) => a + b, 0) / scores.length;
        raw = Number(avg.toFixed(1));
        max = 5;
        band = fiveScaleToBand(avg);
        detail = `Rata-rata AI ${avg.toFixed(1)}/5.0 (${scores.length} dinilai)`;
      } else {
        // Compute local Word-Match average for Listen & Repeat
        const lrMatches = steps
          .filter((s) => s.right.referenceSentence && speakingTranscripts[s.id])
          .map(
            (s) =>
              evaluateWordMatch(s.right.referenceSentence!, speakingTranscripts[s.id])
                .accuracyPercent,
          );
        const recorded = steps.filter((s) => isStepAnswered(s)).length;
        raw = recorded;
        max = steps.length;
        if (lrMatches.length > 0) {
          const avgPct = lrMatches.reduce((a, b) => a + b, 0) / lrMatches.length / 100;
          band = ratioToBand(avgPct);
          detail = `${recorded}/${steps.length} direkam • Word-Match ${Math.round(avgPct * 100)}%`;
        } else {
          band = ratioToBand(steps.length > 0 ? recorded / steps.length : 0);
          detail = `${recorded}/${steps.length} direkam (Mode Guest)`;
        }
      }
    } else if (currentSet.kind === "writing") {
      let basCorrect = 0;
      for (const item of currentSet.buildASentence.items) {
        const chosen = (basAnswers[item.id] || []).join(" ").trim().toLowerCase();
        if (item.answers.some((a) => a.join(" ").trim().toLowerCase() === chosen)) basCorrect++;
      }
      const basTotal = currentSet.buildASentence.items.length;
      categoryBreakdown = {
        "Build a Sentence": { correct: basCorrect, total: basTotal },
      };
      const essayScores = steps
        .filter((s) => s.right.kind === "essay")
        .map((s) => aiReports[s.id]?.score)
        .filter((v): v is number => v !== undefined);

      if (essayScores.length > 0) {
        const avgEssay = essayScores.reduce((a, b) => a + b, 0) / essayScores.length;
        const basRatio = basTotal > 0 ? basCorrect / basTotal : 0;
        const combined = (avgEssay / 5) * 0.7 + basRatio * 0.3;
        raw = Number((combined * 5).toFixed(1));
        max = 5;
        band = ratioToBand(combined);
        detail = `BAS ${basCorrect}/${basTotal} • Esai AI ${avgEssay.toFixed(1)}/5.0`;
      } else {
        raw = basCorrect;
        max = basTotal;
        band = ratioToBand(max > 0 ? basCorrect / max : 0);
        detail = `Build a Sentence ${basCorrect}/${max} benar`;
      }
    }

    const res: SectionResult = {
      section: currentSet.kind,
      title: currentSet.title,
      band,
      detail,
    };
    setSectionResults((prev) => [...prev, res]);

    const attempt: AttemptRecord = {
      id: `att-${Date.now()}-${currentSet.kind}`,
      section: currentSet.kind,
      setId: currentSet.id,
      title:
        mode === "simulation"
          ? `[Simulasi] ${currentSet.kind.toUpperCase()}: ${currentSet.title}`
          : currentSet.title,
      createdAt: new Date().toISOString(),
      bandScore: band,
      rawScore: raw,
      maxScore: max,
      summaryText: detail,
      categoryBreakdown,
    };
    await saveAttempt(attempt);
    onAttemptSaved(attempt);

    if (mode === "simulation" && sectionIdx < sets.length - 1) {
      setPhase("section-break");
    } else {
      clearActiveSession();
      setPhase("finished");
    }
  }

  function showToast(msg: string) {
    setToast(msg);
    if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(() => setToast(null), 2000);
  }

  function goToStep(nextIdx: number, fromProceed = false) {
    if (nextIdx < 0 || nextIdx >= steps.length) return;
    if (mode === "bank") setRevealKey(false);
    setStepIdx(nextIdx);
    window.scrollTo({ top: 0, behavior: "smooth" });
    if (fromProceed) {
      showToast(`Tersimpan • Pindah ke Soal ${nextIdx + 1} dari ${steps.length}`);
    }
  }

  function handleProceed() {
    if (stepIdx < steps.length - 1) {
      goToStep(stepIdx + 1, true);
    } else {
      void finishCurrentSection();
    }
  }

  async function toggleRecord(stepId: string) {
    if (recordingId === stepId && recorderRef.current) {
      const res = await recorderRef.current.stop();
      recorderRef.current = null;
      setRecordingId(null);
      if (res.audioBlob) {
        await saveRecording(`${currentSet.id}-${stepId}`, res.audioBlob);
      }
      if (res.audioUrl) {
        setSpeakingAudioUrls((p) => ({ ...p, [stepId]: res.audioUrl! }));
      }
      if (res.transcript) {
        setSpeakingTranscripts((p) => ({ ...p, [stepId]: res.transcript }));
      }
      setSpeechStatus((p) => (p[stepId]?.type === "listening" ? { ...p, [stepId]: null } : p));
    } else if (!recordingId) {
      try {
        setRecordingId(stepId);
        setSpeechStatus((p) => ({ ...p, [stepId]: null }));
        setAiError((p) => ({ ...p, [stepId]: "" }));
        const sess = await startRecordingWithTranscript(
          (live) => {
            setSpeakingTranscripts((p) => ({ ...p, [stepId]: live }));
          },
          (st) => {
            setSpeechStatus((p) => ({ ...p, [stepId]: st }));
          },
        );
        recorderRef.current = sess;
      } catch (err) {
        setRecordingId(null);
        setAiError((p) => ({
          ...p,
          [stepId]: err instanceof Error ? err.message : "Gagal mengakses mikrofon",
        }));
      }
    }
  }

  async function evaluateStepWithAi(step: ExamStep) {
    const isSpeaking = step.right.kind === "speaking";
    const text = (isSpeaking ? speakingTranscripts[step.id] : essayAnswers[step.id]) || "";
    if (!text.trim()) {
      setAiError((p) => ({
        ...p,
        [step.id]: isSpeaking
          ? "Transkrip masih kosong. Rekam suara atau ketik transkripnya dulu."
          : "Tulisan masih kosong.",
      }));
      return;
    }

    setAiLoadingId(step.id);
    setAiError((p) => ({ ...p, [step.id]: "" }));
    try {
      const report = await evaluateWithDeepSeek(settings, {
        kind: isSpeaking ? "speaking" : "writing",
        taskType: isSpeaking ? step.taskLabel : step.right.essayTaskType || "Writing",
        prompt: isSpeaking ? step.right.speakingPrompt || "" : step.right.essayPrompt || "",
        responseText: text.trim(),
        referenceSentence: step.right.referenceSentence,
      });
      setAiReports((p) => ({ ...p, [step.id]: report }));
    } catch (err) {
      setAiError((p) => ({
        ...p,
        [step.id]: err instanceof Error ? err.message : "Gagal menghubungi AI Proxy",
      }));
    } finally {
      setAiLoadingId(null);
    }
  }

  async function handleExplainStep(step: ExamStep) {
    if (!step.right.question) return;
    setExplainLoadingId(step.id);
    try {
      const q = step.right.question;
      const stimulus = step.left.passageLines
        ? step.left.passageLines.join("\n")
        : Array.isArray(step.left.transcript)
          ? step.left.transcript.map((t) => `${t.speaker || ""}: ${t.text}`).join("\n")
          : step.left.transcript || "";
      const correctOpt = q.options.find((o) => o.id === q.correctOptionId);
      const userOpt = q.options.find((o) => o.id === mcqAnswers[q.id]);

      const exp = await explainQuestionWithDeepSeek(settings, {
        section: currentSet.kind,
        stimulus,
        question: q.stem,
        options: q.options,
        correctAnswer: correctOpt
          ? `${correctOpt.id.toUpperCase()}. ${correctOpt.text}`
          : q.correctOptionId,
        userAnswer: userOpt ? `${userOpt.id.toUpperCase()}. ${userOpt.text}` : undefined,
      });
      setAiExplanations((p) => ({ ...p, [step.id]: exp }));
    } catch (err) {
      setAiExplanations((p) => ({
        ...p,
        [step.id]: `Gagal memuat penjelasan: ${err instanceof Error ? err.message : "Error"}`,
      }));
    } finally {
      setExplainLoadingId(null);
    }
  }

  // --- ADAPTIVE STAGE 2 TRANSITION ---
  if (phase === "adaptive-break") {
    const isUpper = adaptiveBranch === "upper";
    return (
      <div className="main-container">
        <div className="card" style={{ maxWidth: 580, margin: "2rem auto", textAlign: "center" }}>
          <span className="pill">Adaptive Stage 2</span>
          <h2 style={{ marginTop: "0.75rem" }}>Router Module Selesai</h2>
          <p className="muted">
            Berdasarkan hasil Router Module (
            <strong>
              {routerStats?.correct}/{routerStats?.total}
            </strong>{" "}
            benar), kamu diarahkan ke{" "}
            <strong>{isUpper ? "Upper Module (Lebih Menantang)" : "Lower Module"}</strong>.
          </p>
          <button
            type="button"
            className="btn primary large"
            style={{ marginTop: "0.75rem" }}
            onClick={() => {
              const modTime =
                currentSet.kind === "reading"
                  ? (isUpper ? currentSet.upperModule?.timeLimitSec : currentSet.lowerModule?.timeLimitSec) || 600
                  : currentSet.kind === "listening"
                    ? (isUpper ? currentSet.upperModule?.timeLimitSec : currentSet.lowerModule?.timeLimitSec) || 540
                    : 600;
              setAdaptiveStage("adaptive");
              setStepIdx(0);
              setSecondsLeft(modTime);
              setPhase("running");
            }}
          >
            Mulai Stage 2 →
          </button>
        </div>
      </div>
    );
  }

  // --- SECTION BREAK SCREEN (Real Simulation) ---
  if (phase === "section-break") {
    const lastRes = sectionResults[sectionResults.length - 1];
    const nextSet = sets[sectionIdx + 1];
    return (
      <div className="main-container">
        <div className="card" style={{ maxWidth: 600, margin: "2rem auto", textAlign: "center" }}>
          <span className="pill">Seksi Selesai</span>
          <h2 style={{ marginTop: "0.75rem" }}>{lastRes?.section.toUpperCase()} Selesai!</h2>
          <p className="muted">
            Estimasi Band Seksi ini: <strong>{lastRes?.band.toFixed(1)}</strong> ({lastRes?.detail})
          </p>
          <hr className="divider" />
          <p style={{ margin: "1rem 0" }}>
            Berikutnya: <strong>{nextSet?.kind.toUpperCase()}</strong> — {nextSet?.title}
          </p>
          <div style={{ display: "flex", gap: "0.75rem", justifyContent: "center" }}>
            <button type="button" className="btn secondary" onClick={onExit}>
              Keluar (Tersimpan)
            </button>
            <button
              type="button"
              className="btn primary large"
              onClick={() => {
                setSectionIdx((i) => i + 1);
                setAdaptiveStage("router");
                setAdaptiveBranch(undefined);
                setRouterStats(null);
                setStepIdx(0);
                setSecondsLeft(nextSet ? getDefaultTimeSec(nextSet) : 600);
                setPhase("running");
              }}
            >
              Lanjut ke {nextSet?.kind.toUpperCase()} →
            </button>
          </div>
        </div>
      </div>
    );
  }

  // --- FINAL REPORT SCREEN ---
  if (phase === "finished") {
    const overall =
      sectionResults.length > 0
        ? roundHalf(sectionResults.reduce((a, b) => a + b.band, 0) / sectionResults.length)
        : 0;
    return (
      <div className="main-container">
        <div className="card" style={{ maxWidth: 680, margin: "1.5rem auto" }}>
          <div
            style={{
              display: "flex",
              justifyContent: "space-between",
              alignItems: "center",
              flexWrap: "wrap",
              gap: "1rem",
            }}
          >
            <div>
              <span className="pill">
                {mode === "simulation" ? "Simulasi Real Selesai" : "Latihan Selesai"}
              </span>
              <h2 style={{ margin: "0.4rem 0 0" }}>Laporan Hasil TOEFL iBT</h2>
            </div>
            <div className="band-box">
              <span className="muted small">Overall Band</span>
              <div className="band-big tabular">{overall.toFixed(1)}</div>
            </div>
          </div>

          <div className="history-list" style={{ margin: "1.25rem 0" }}>
            {sectionResults.map((r, i) => (
              <div key={i} className="history-row">
                <div>
                  <span className="pill">{r.section}</span> <strong>{r.title}</strong>
                  <div className="muted small">{r.detail}</div>
                </div>
                <div className="band-pill tabular">Band {r.band.toFixed(1)}</div>
              </div>
            ))}
          </div>

          <div style={{ display: "flex", gap: "0.75rem", justifyContent: "flex-end", flexWrap: "wrap" }}>
            {mode === "bank" && (
              <button
                type="button"
                className="btn secondary"
                onClick={() => {
                  setPhase("running");
                  setRevealKey(true);
                  setStepIdx(0);
                }}
              >
                <Eye size={16} /> Review Jawaban
              </button>
            )}
            <button type="button" className="btn primary" onClick={onExit}>
              Kembali ke Beranda
            </button>
          </div>
        </div>
      </div>
    );
  }

  const stageLabel =
    mode === "simulation" && (currentSet.kind === "reading" || currentSet.kind === "listening")
      ? adaptiveStage === "adaptive"
        ? ` (${adaptiveBranch === "upper" ? "Upper" : "Lower"})`
        : " (Router)"
      : "";

  const examTitle =
    mode === "simulation"
      ? `TOEFL iBT Real Simulation — ${currentSet.kind.toUpperCase()}${stageLabel}`
      : `${currentSet.kind.toUpperCase()}: ${currentSet.title}`;

  const useMobilePaneToggle =
    (currentSet.kind === "reading" && currentStep.right.kind === "mcq") ||
    (currentSet.kind === "writing" && currentStep.right.kind === "essay");

  // Word-Match preview for Speaking Listen & Repeat
  const wordMatch =
    currentStep.right.kind === "speaking" &&
    currentStep.right.referenceSentence &&
    (speakingTranscripts[currentStep.id] || "").trim()
      ? evaluateWordMatch(
          currentStep.right.referenceSentence,
          speakingTranscripts[currentStep.id],
        )
      : null;

  return (
    <div className="bp-shell">
      <header className="bp-topbar">
        <div className="bp-topbar-left">
          <span className="bp-exam-title">{examTitle}</span>
          <div className="bp-tools">
            <button
              type="button"
              className={`bp-tool-btn ${zoomLarge ? "active" : ""}`}
              onClick={() => setZoomLarge((z) => !z)}
              title="Perbesar Teks"
              aria-label="Perbesar Teks"
              aria-pressed={zoomLarge}
            >
              <ZoomIn size={16} />
            </button>
            <button
              type="button"
              className={`bp-tool-btn ${flagged[currentStep.id] ? "flagged-active" : ""}`}
              onClick={() =>
                setFlagged((p) => ({ ...p, [currentStep.id]: !p[currentStep.id] }))
              }
              title="Tandai Soal"
              aria-label="Tandai Soal"
              aria-pressed={Boolean(flagged[currentStep.id])}
            >
              <Flag
                size={16}
                fill={flagged[currentStep.id] ? "currentColor" : "none"}
              />
            </button>
            <button
              type="button"
              className="bp-tool-btn"
              onClick={() => setShowGrid(true)}
              title="Daftar Soal"
              aria-label="Daftar Soal"
            >
              <LayoutGrid size={16} />
            </button>
          </div>
        </div>

        <div className="bp-topbar-right">
          {mode === "bank" && (
            <button
              type="button"
              className={`bp-tool-btn bp-key-btn ${revealKey ? "active" : ""}`}
              onClick={() => setRevealKey((r) => !r)}
              title={revealKey ? "Sembunyikan Kunci" : "Lihat Kunci"}
              aria-label={revealKey ? "Sembunyikan Kunci" : "Lihat Kunci"}
            >
              <Eye size={16} />
              <span className="desktop-only" style={{ marginLeft: "0.35rem", fontSize: "0.82rem", fontWeight: 600 }}>
                {revealKey ? "Tutup Kunci" : "Lihat Kunci"}
              </span>
            </button>
          )}
          <div className={`bp-timer tabular ${secondsLeft <= 120 ? "low" : ""}`}>
            {formatClock(secondsLeft)}
          </div>
          <button type="button" className="bp-exit-btn" onClick={onExit}>
            Exit
          </button>
        </div>
      </header>

      {/* Mobile 1-tap Switcher for Reading MCQ & Writing Essay (Zero nested scroll) */}
      {useMobilePaneToggle && (
        <div className="bp-mobile-switcher" role="tablist" aria-label="Pilih Tampilan">
          <button
            type="button"
            role="tab"
            aria-selected={mobilePane === "stimulus"}
            className={`bp-ms-btn ${mobilePane === "stimulus" ? "active" : ""}`}
            onClick={() => setMobilePane("stimulus")}
          >
            {currentSet.kind === "reading" ? "Bacaan" : "Prompt"}
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={mobilePane === "question"}
            className={`bp-ms-btn ${mobilePane === "question" ? "active" : ""}`}
            onClick={() => setMobilePane("question")}
          >
            {currentSet.kind === "reading"
              ? `Pertanyaan (${stepIdx + 1}/${steps.length})`
              : "Tulis Jawaban"}
          </button>
        </div>
      )}

      <div className="bp-split">
        {/* LEFT PANE */}
        <section
          className={`bp-pane bp-pane-left ${
            useMobilePaneToggle && mobilePane !== "stimulus" ? "mobile-pane-hidden" : ""
          }`}
          aria-label="Materi Soal"
        >
          <div className={`bp-pane-body ${zoomLarge ? "zoom-lg" : ""}`}>
            <span className="pill" style={{ marginBottom: "0.6rem" }}>
              {currentStep.taskLabel}
            </span>
            {currentStep.left.title && (
              <h3 className="bp-passage-title">{currentStep.left.title}</h3>
            )}
            {currentStep.left.subtitle && (
              <p className="muted" style={{ marginTop: "-0.5rem", marginBottom: "1rem" }}>
                {currentStep.left.subtitle}
              </p>
            )}

            {currentStep.left.ctwPassage && (
              <div className="ctw-passage">
                {(() => {
                  const gapMap = Object.fromEntries(
                    currentStep.left.ctwPassage.gaps.map((g) => [g.id, g]),
                  );
                  return currentStep.left.ctwPassage.segments.map((seg, i) => {
                    if (seg.type === "text") return <span key={i}>{seg.text}</span>;
                    const gap = seg.gapId ? gapMap[seg.gapId] : undefined;
                    if (!gap) return null;
                    const val = gapAnswers[gap.id] || "";
                    const isCorrect =
                      val.trim().toLowerCase() === gap.completion.toLowerCase();
                    return (
                      <span key={gap.id} className="ctw-gap-wrap">
                        <span className="ctw-prefix">{gap.prefix}</span>
                        <input
                          type="text"
                          className={`ctw-input ${
                            revealKey ? (isCorrect ? "correct" : "wrong") : ""
                          }`}
                          style={{ width: `${Math.max(gap.blankLength, 3) * 11 + 14}px` }}
                          maxLength={gap.blankLength + 3}
                          value={val}
                          onChange={(e) =>
                            setGapAnswers((p) => ({ ...p, [gap.id]: e.target.value }))
                          }
                          aria-label={`Lengkapi kata ${gap.prefix}`}
                        />
                        {revealKey && !isCorrect && (
                          <span className="ctw-correction">({gap.prefix + gap.completion})</span>
                        )}
                      </span>
                    );
                  });
                })()}
              </div>
            )}

            {currentStep.left.passageLines && (
              <div className="bp-passage-lines">
                {currentStep.left.passageLines.map((line, i) => (
                  <div key={i} className="bp-line-row">
                    <span className="bp-line-num">{i + 1}</span>
                    <span>{line}</span>
                  </div>
                ))}
              </div>
            )}

            {currentStep.left.promptText && (
              <p style={{ marginTop: 0 }}>{currentStep.left.promptText}</p>
            )}
            {currentStep.left.bullets && (
              <ul>
                {currentStep.left.bullets.map((b, i) => (
                  <li key={i}>{b}</li>
                ))}
              </ul>
            )}
            {currentStep.left.studentPosts && (
              <div style={{ marginTop: "1rem" }}>
                {currentStep.left.studentPosts.map((sp, i) => (
                  <p key={i} className="student-post">
                    <strong>{sp.name}:</strong> {sp.text}
                  </p>
                ))}
              </div>
            )}

            {currentStep.left.imageSrc && (
              <div style={{ marginBottom: "1rem" }}>
                <img
                  src={currentStep.left.imageSrc}
                  alt={currentStep.left.title || "Scenario"}
                  className="scene-img"
                />
              </div>
            )}

            {currentStep.left.audioSrc && (
              <div className="audio-card">
                <div
                  style={{ display: "flex", alignItems: "center", gap: "0.45rem", fontWeight: 600 }}
                >
                  <Volume2 size={17} /> {currentStep.left.audioLabel || "Putar Audio Stimulus"}
                </div>
                <audio key={currentStep.left.audioSrc} controls src={currentStep.left.audioSrc} />
              </div>
            )}

            {mode === "bank" && revealKey && currentStep.left.transcript && (
              <details className="transcript-box" open>
                <summary>Transkrip / Kunci Audio</summary>
                {Array.isArray(currentStep.left.transcript) ? (
                  currentStep.left.transcript.map((t, i) => (
                    <p key={i} style={{ margin: "0.35rem 0" }}>
                      {t.speaker && <strong>{t.speaker}: </strong>}
                      {t.text}
                    </p>
                  ))
                ) : (
                  <p style={{ margin: "0.35rem 0" }}>{currentStep.left.transcript}</p>
                )}
              </details>
            )}
          </div>

          <div className="bp-pane-footer">
            <button
              type="button"
              className="bp-nav-arrow"
              disabled={stepIdx === 0}
              onClick={() => setStepIdx((i) => Math.max(0, i - 1))}
              aria-label="Soal Sebelumnya"
            >
              <ArrowLeft size={18} />
            </button>
            <span className="muted small">
              {currentSet.kind.toUpperCase()}
              {stageLabel} • Seksi {sectionIdx + 1}/{sets.length}
            </span>
          </div>
        </section>

        {/* RIGHT PANE */}
        <section
          className={`bp-pane bp-pane-right ${
            useMobilePaneToggle && mobilePane !== "question" ? "mobile-pane-hidden" : ""
          } ${currentStep.right.kind === "ctw" ? "mobile-ctw-compact" : ""}`}
          aria-label="Pertanyaan"
        >
          <div className={`bp-pane-body ${zoomLarge ? "zoom-lg" : ""}`}>
            <div className="bp-q-head">
              <span className="bp-q-label">
                Question {stepIdx + 1} of {steps.length}
              </span>
              <button
                type="button"
                className={`bp-flag-btn ${flagged[currentStep.id] ? "flagged" : ""}`}
                onClick={() =>
                  setFlagged((p) => ({ ...p, [currentStep.id]: !p[currentStep.id] }))
                }
                aria-label="Tandai pertanyaan"
                aria-pressed={Boolean(flagged[currentStep.id])}
              >
                <Flag
                  size={15}
                  fill={flagged[currentStep.id] ? "currentColor" : "none"}
                />
              </button>
            </div>

            {currentStep.right.stem && <p className="bp-q-stem">{currentStep.right.stem}</p>}

            {/* MCQ */}
            {currentStep.right.kind === "mcq" && currentStep.right.question && (
              <>
                <div className="bp-options">
                  {currentStep.right.question.options.map((opt) => {
                    const qId = currentStep.right.question!.id;
                    const selected = mcqAnswers[qId] === opt.id;
                    const isAns = opt.id === currentStep.right.question!.correctOptionId;
                    const strikeKey = `${qId}:${opt.id}`;
                    const isStruck = Boolean(struck[strikeKey]);

                    return (
                      <div
                        key={opt.id}
                        className={`bp-opt-row ${selected ? "selected" : ""} ${
                          revealKey ? (isAns ? "correct" : selected ? "wrong" : "") : ""
                        }`}
                      >
                        <button
                          type="button"
                          className={`bp-opt-main ${isStruck ? "struck" : ""}`}
                          onClick={() => setMcqAnswers((p) => ({ ...p, [qId]: opt.id }))}
                        >
                          <span className="bp-radio">
                            {selected && <span className="bp-radio-dot" />}
                          </span>
                          <span>
                            <strong>{opt.id.toUpperCase()}.</strong> {opt.text}
                          </span>
                        </button>

                        {revealKey && isAns && <CheckCircle2 size={16} className="text-teal" />}
                        {revealKey && selected && !isAns && (
                          <XCircle size={16} className="text-red" />
                        )}

                        <button
                          type="button"
                          className="bp-strike-btn"
                          title="Coret opsi ini"
                          aria-label={`Coret opsi ${opt.id.toUpperCase()}`}
                          onClick={() =>
                            setStruck((p) => ({ ...p, [strikeKey]: !p[strikeKey] }))
                          }
                        >
                          <s>S</s>
                        </button>
                      </div>
                    );
                  })}
                </div>

                {/* AI Explain in Bank Mode */}
                {mode === "bank" && revealKey && (
                  <div style={{ marginBottom: "1.1rem" }}>
                    {aiActive ? (
                      <>
                        <button
                          type="button"
                          className="btn secondary small"
                          disabled={explainLoadingId === currentStep.id}
                          onClick={() => handleExplainStep(currentStep)}
                        >
                          <HelpCircle size={14} />
                          {explainLoadingId === currentStep.id
                            ? "Membuat penjelasan AI..."
                            : "Jelaskan Jawaban (AI)"}
                        </button>
                        {aiExplanations[currentStep.id] && (
                          <div className="status-banner ok" style={{ marginTop: "0.6rem" }}>
                            <span>{aiExplanations[currentStep.id]}</span>
                          </div>
                        )}
                      </>
                    ) : (
                      <div className="muted small">
                        <Lock size={13} style={{ verticalAlign: "middle" }} /> Penjelasan AI
                        tersedia di Mode PIN.
                      </div>
                    )}
                  </div>
                )}
              </>
            )}

            {/* CTW */}
            {currentStep.right.kind === "ctw" && currentStep.right.ctwPassage && (
              <div style={{ marginBottom: "1.25rem" }}>
                <p className="muted small">
                  Isi semua kolom kata yang terpotong langsung pada teks di sebelah kiri.
                </p>
                <div className="status-banner ok">
                  Terisi:{" "}
                  <strong>
                    {
                      currentStep.right.ctwPassage.gaps.filter((g) =>
                        Boolean((gapAnswers[g.id] || "").trim()),
                      ).length
                    }
                  </strong>{" "}
                  / {currentStep.right.ctwPassage.gaps.length} kata
                </div>
              </div>
            )}

            {/* Build a Sentence */}
            {currentStep.right.kind === "bas" &&
              currentStep.right.basItem &&
              (() => {
                const item = currentStep.right.basItem;
                const selected = basAnswers[item.id] || [];
                const chosenStr = selected.join(" ").trim().toLowerCase();
                const isCorrect = item.answers.some(
                  (a) => a.join(" ").trim().toLowerCase() === chosenStr,
                );

                return (
                  <div>
                    <div
                      className={`bas-answer-box ${
                        revealKey ? (isCorrect ? "correct" : "wrong") : ""
                      }`}
                    >
                      {selected.length === 0 ? (
                        <span className="muted small">
                          Klik kata di bawah untuk menyusun...
                        </span>
                      ) : (
                        selected.map((w, wi) => (
                          <button
                            key={`${w}-${wi}`}
                            type="button"
                            className="word-chip active"
                            onClick={() =>
                              setBasAnswers((p) => ({
                                ...p,
                                [item.id]: (p[item.id] || []).filter((t) => t !== w),
                              }))
                            }
                          >
                            {w}
                          </button>
                        ))
                      )}
                      {selected.length > 0 && (
                        <button
                          type="button"
                          className="icon-btn"
                          aria-label="Reset"
                          onClick={() => setBasAnswers((p) => ({ ...p, [item.id]: [] }))}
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
                            disabled={used}
                            className={`word-chip ${used ? "used" : ""}`}
                            onClick={() =>
                              setBasAnswers((p) => ({
                                ...p,
                                [item.id]: [...(p[item.id] || []), tile],
                              }))
                            }
                          >
                            {tile}
                          </button>
                        );
                      })}
                    </div>

                    {revealKey && (
                      <p className={isCorrect ? "text-teal small" : "text-red small"}>
                        {isCorrect
                          ? "Benar!"
                          : `Jawaban benar: ${item.answers[0]?.join(" ")}`}
                      </p>
                    )}
                  </div>
                );
              })()}

            {/* Speaking */}
            {currentStep.right.kind === "speaking" && (
              <div
                style={{
                  display: "flex",
                  flexDirection: "column",
                  gap: "0.85rem",
                  marginBottom: "1rem",
                }}
              >
                <div className="record-controls">
                  <button
                    type="button"
                    className={`btn ${recordingId === currentStep.id ? "danger" : "primary"}`}
                    onClick={() => toggleRecord(currentStep.id)}
                  >
                    {recordingId === currentStep.id ? <Square size={15} /> : <Mic size={15} />}
                    {recordingId === currentStep.id ? "Stop Rekam" : "Mulai Rekam"}
                  </button>
                  {speakingAudioUrls[currentStep.id] && (
                    <audio controls src={speakingAudioUrls[currentStep.id]} />
                  )}
                </div>

                <div className="field">
                  <label className="small muted">
                    Transkrip ({isWebSpeechSupported() ? "otomatis Web Speech API" : "manual"}):
                  </label>
                  <textarea
                    rows={3}
                    placeholder="Transkrip suaramu akan muncul di sini..."
                    value={speakingTranscripts[currentStep.id] || ""}
                    onChange={(e) =>
                      setSpeakingTranscripts((p) => ({
                        ...p,
                        [currentStep.id]: e.target.value,
                      }))
                    }
                  />
                  {speechStatus[currentStep.id] && (
                    <div
                      className={`status-banner ${
                        speechStatus[currentStep.id]?.type === "listening" ? "ok" : "err"
                      }`}
                    >
                      <span>{speechStatus[currentStep.id]?.message}</span>
                    </div>
                  )}
                </div>

                {/* Free Local Word-Match for Listen & Repeat */}
                {wordMatch && (
                  <div className="word-match-box">
                    <div
                      style={{
                        display: "flex",
                        justifyContent: "space-between",
                        fontSize: "0.85rem",
                        marginBottom: "0.4rem",
                      }}
                    >
                      <strong>Word-Match Lokal (Gratis)</strong>
                      <span className="tabular">
                        {wordMatch.matchedCount}/{wordMatch.totalWords} kata (
                        {wordMatch.accuracyPercent}%)
                      </span>
                    </div>
                    <div style={{ display: "flex", flexWrap: "wrap", gap: "0.3rem" }}>
                      {wordMatch.tokens.map((t, i) => (
                        <span
                          key={i}
                          className={`wm-token ${t.matched ? "hit" : "miss"}`}
                        >
                          {t.word}
                        </span>
                      ))}
                    </div>
                  </div>
                )}

                {aiError[currentStep.id] && (
                  <div className="status-banner err">
                    <span>{aiError[currentStep.id]}</span>
                  </div>
                )}

                {aiActive ? (
                  <div>
                    <button
                      type="button"
                      className="btn secondary"
                      disabled={aiLoadingId === currentStep.id || recordingId === currentStep.id}
                      onClick={() => evaluateStepWithAi(currentStep)}
                    >
                      <Sparkles size={15} />
                      {aiLoadingId === currentStep.id
                        ? "Menilai dengan DeepSeek..."
                        : "Nilai dengan DeepSeek"}
                    </button>
                  </div>
                ) : (
                  <div className="guest-ai-note">
                    <Lock size={14} />
                    <span>
                      Mode Guest: Penilaian AI DeepSeek dinonaktifkan.{" "}
                      <button type="button" className="link-btn" onClick={onOpenSettings}>
                        Masukkan PIN
                      </button>
                    </span>
                  </div>
                )}

                {aiReports[currentStep.id] && <AiReportCard report={aiReports[currentStep.id]} />}
              </div>
            )}

            {/* Writing Essay */}
            {currentStep.right.kind === "essay" && (
              <div
                style={{
                  display: "flex",
                  flexDirection: "column",
                  gap: "0.85rem",
                  marginBottom: "1rem",
                }}
              >
                <div className="field">
                  <div className="field-row">
                    <label>Jawaban Kamu</label>
                    <span className="muted small tabular">
                      {countWords(essayAnswers[currentStep.id] || "")} kata
                    </span>
                  </div>
                  <textarea
                    rows={10}
                    placeholder="Tulis jawabanmu dalam Bahasa Inggris..."
                    value={essayAnswers[currentStep.id] || ""}
                    onChange={(e) =>
                      setEssayAnswers((p) => ({ ...p, [currentStep.id]: e.target.value }))
                    }
                  />
                </div>

                {aiError[currentStep.id] && (
                  <div className="status-banner err">
                    <span>{aiError[currentStep.id]}</span>
                  </div>
                )}

                {aiActive ? (
                  <div>
                    <button
                      type="button"
                      className="btn secondary"
                      disabled={aiLoadingId === currentStep.id}
                      onClick={() => evaluateStepWithAi(currentStep)}
                    >
                      <Sparkles size={15} />
                      {aiLoadingId === currentStep.id
                        ? "Menilai dengan DeepSeek..."
                        : "Nilai dengan DeepSeek"}
                    </button>
                  </div>
                ) : (
                  <div className="guest-ai-note">
                    <Lock size={14} />
                    <span>
                      Mode Guest: Tulisan tersimpan lokal.{" "}
                      <button type="button" className="link-btn" onClick={onOpenSettings}>
                        Masukkan PIN
                      </button>{" "}
                      untuk skor &amp; koreksi AI DeepSeek.
                    </span>
                  </div>
                )}

                {aiReports[currentStep.id] && <AiReportCard report={aiReports[currentStep.id]} />}
              </div>
            )}

            <div className="bp-action-row">
              {mode === "bank" && (
                <button
                  type="button"
                  className="btn secondary"
                  onClick={() => setRevealKey((r) => !r)}
                >
                  <Eye size={15} /> {revealKey ? "Tutup Kunci" : "Cek Jawaban"}
                </button>
              )}
              <button type="button" className="bp-proceed-btn" onClick={handleProceed}>
                {stepIdx < steps.length - 1
                  ? `Lanjut ke Soal ${stepIdx + 2} →`
                  : mode === "simulation" &&
                      adaptiveStage === "router" &&
                      (currentSet.kind === "reading" || currentSet.kind === "listening") &&
                      (currentSet.lowerModule || currentSet.upperModule)
                    ? "Selesai Router & Lanjut Stage 2 →"
                    : mode === "simulation" && sectionIdx < sets.length - 1
                      ? "Selesai Seksi & Lanjut →"
                      : "Selesai & Lihat Skor"}
              </button>
            </div>
          </div>

          <div className="bp-pane-footer">
            <span className="muted small">
              {steps.filter((s) => isStepAnswered(s)).length}/{steps.length} terjawab
            </span>
            <button
              type="button"
              className="bp-nav-arrow"
              disabled={stepIdx >= steps.length - 1}
              onClick={() => goToStep(stepIdx + 1)}
              aria-label="Soal Berikutnya"
            >
              <ArrowRight size={18} />
            </button>
          </div>
        </section>
      </div>

      {/* Transition Toast */}
      {toast && (
        <div className="bp-toast" role="status" aria-live="polite">
          <CheckCircle2 size={15} />
          <span>{toast}</span>
        </div>
      )}

      {/* Mobile Sticky Bottom Exam Dock */}
      <nav className="bp-mobile-dock" aria-label="Navigasi Ujian Mobile">
        <button
          type="button"
          className="bp-dock-nav-btn"
          disabled={stepIdx === 0}
          onClick={() => goToStep(stepIdx - 1)}
          aria-label="Soal Sebelumnya"
        >
          <ArrowLeft size={18} />
        </button>

        <button
          type="button"
          className="bp-dock-center"
          onClick={() => setShowGrid(true)}
          aria-label="Buka Navigator Soal"
        >
          <LayoutGrid size={14} />
          <span className="tabular">
            {stepIdx + 1} / {steps.length}
          </span>
        </button>

        <button type="button" className="bp-dock-proceed" onClick={handleProceed}>
          <span>
            {stepIdx < steps.length - 1
              ? `Soal ${stepIdx + 2}`
              : mode === "simulation" &&
                  adaptiveStage === "router" &&
                  (currentSet.kind === "reading" || currentSet.kind === "listening") &&
                  (currentSet.lowerModule || currentSet.upperModule)
                ? "Stage 2"
                : mode === "simulation" && sectionIdx < sets.length - 1
                  ? "Next Sec"
                  : "Selesai"}
          </span>
          <ArrowRight size={16} />
        </button>
      </nav>

      {/* Question Navigator Modal */}
      {showGrid && (
        <div className="nav-grid-overlay" onClick={() => setShowGrid(false)}>
          <div className="nav-grid-card" onClick={(e) => e.stopPropagation()}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
              <h3 style={{ margin: 0 }}>Navigator Soal ({currentSet.kind.toUpperCase()})</h3>
              <button
                type="button"
                className="icon-btn"
                onClick={() => setShowGrid(false)}
                aria-label="Tutup Navigator"
              >
                <X size={18} />
              </button>
            </div>
            <p className="muted small" style={{ margin: "0.25rem 0 0" }}>
              Biru = sudah diisi • Titik oranye = ditandai
            </p>
            <div className="nav-grid-items">
              {steps.map((s, idx) => (
                <button
                  key={s.id}
                  type="button"
                  className={`nav-cell ${isStepAnswered(s) ? "answered" : ""} ${
                    idx === stepIdx ? "current" : ""
                  } ${flagged[s.id] ? "flagged" : ""}`}
                  onClick={() => {
                    setStepIdx(idx);
                    setShowGrid(false);
                  }}
                >
                  {idx + 1}
                </button>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
