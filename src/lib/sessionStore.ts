import type { AnySet } from "../components/BlueprintExam";

const ACTIVE_SESSION_KEY = "toefl_pwa_active_session_v1";

export interface SavedExamSession {
  mode: "simulation" | "bank";
  sets: AnySet[];
  sectionIdx: number;
  stepIdx: number;
  adaptiveStage: "router" | "adaptive";
  adaptiveBranch?: "lower" | "upper";
  secondsLeft: number;
  mcqAnswers: Record<string, string>;
  gapAnswers: Record<string, string>;
  basAnswers: Record<string, string[]>;
  essayAnswers: Record<string, string>;
  speakingTranscripts: Record<string, string>;
  flagged: Record<string, boolean>;
  struck: Record<string, boolean>;
  savedAt: string;
}

export function saveActiveSession(session: SavedExamSession): void {
  try {
    localStorage.setItem(ACTIVE_SESSION_KEY, JSON.stringify(session));
  } catch {
    // Ignore storage quota errors
  }
}

export function loadActiveSession(): SavedExamSession | null {
  try {
    const raw = localStorage.getItem(ACTIVE_SESSION_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as SavedExamSession;
    if (!parsed || !Array.isArray(parsed.sets) || parsed.sets.length === 0) return null;
    return parsed;
  } catch {
    return null;
  }
}

export function clearActiveSession(): void {
  localStorage.removeItem(ACTIVE_SESSION_KEY);
}
