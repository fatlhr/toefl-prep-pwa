export type SectionKind = "reading" | "listening" | "speaking" | "writing";

export interface McqOption {
  id: string;
  text: string;
}

export interface McqQuestion {
  id: string;
  stem: string;
  options: McqOption[];
  correctOptionId: string;
  skill?: string;
}

// --- READING ---
export interface CtwSegment {
  type: "text" | "gap";
  text?: string;
  gapId?: string;
}

export interface CtwGap {
  id: string;
  prefix: string;
  completion: string;
  blankLength: number;
}

export interface CtwPassage {
  id: string;
  topic: string;
  segments: CtwSegment[];
  gaps: CtwGap[];
}

export interface DailyLifeItem {
  id: string;
  genre: string;
  text: string;
  questions: McqQuestion[];
}

export interface AcademicPassage {
  id: string;
  title: string;
  discipline: string;
  text: string;
  questions: McqQuestion[];
}

export interface ReadingModule {
  timeLimitSec: number;
  ctwPassages: CtwPassage[];
  dailyLife: DailyLifeItem[];
  academic: AcademicPassage[];
}

export interface ReadingSet extends ReadingModule {
  id: string;
  kind: "reading";
  title: string;
  lowerModule?: ReadingModule;
  upperModule?: ReadingModule;
}

// --- LISTENING ---
export interface ListenChooseItem {
  id: string;
  audio: string;
  utterance: string;
  options: McqOption[];
  correctOptionId: string;
  skill?: string;
}

export interface ListeningStimulusItem {
  id: string;
  audio: string;
  setting?: string;
  discipline?: string;
  transcript: Array<{ speaker?: string; text: string }> | string;
  questions: McqQuestion[];
}

export interface ListeningModule {
  timeLimitSec: number;
  listenChoose: ListenChooseItem[];
  conversations: ListeningStimulusItem[];
  announcements: ListeningStimulusItem[];
  academicTalks: ListeningStimulusItem[];
}

export interface ListeningSet extends ListeningModule {
  id: string;
  kind: "listening";
  title: string;
  lowerModule?: ListeningModule;
  upperModule?: ListeningModule;
}

// --- SPEAKING ---
export interface ListenRepeatItem {
  id: string;
  sentence: string;
  audio: string;
  responseWindowSec: number;
}

export interface InterviewQuestion {
  id: string;
  type: string;
  question: string;
  audio: string;
  responseWindowSec: number;
}

export interface SpeakingSet {
  id: string;
  kind: "speaking";
  title: string;
  listenAndRepeat: {
    scenarioTitle: string;
    scenarioDescription: string;
    introAudio: string;
    imageFile?: string;
    items: ListenRepeatItem[];
  };
  interview: {
    scenarioTitle: string;
    intro: string;
    introAudio: string;
    questions: InterviewQuestion[];
  };
}

// --- WRITING ---
export interface BuildASentenceItem {
  id: string;
  prompt: string;
  frame: string;
  tiles: string[];
  answers: string[][];
  timeLimitSec: number;
}

export interface EmailTask {
  id: string;
  scenario: string;
  to: string;
  subject: string;
  bullets: string[];
  timeLimitSec: number;
  wordGuidance?: string;
}

export interface AcademicDiscussionTask {
  id: string;
  courseTitle: string;
  professorName: string;
  professorPost: string;
  studentPosts: Array<{ name: string; text: string }>;
  timeLimitSec: number;
  minWords?: number;
}

export interface WritingSet {
  id: string;
  kind: "writing";
  title: string;
  buildASentence: {
    items: BuildASentenceItem[];
  };
  email: EmailTask;
  academicDiscussion: AcademicDiscussionTask;
}

export interface SetManifestEntry {
  id: string;
  kind: SectionKind;
  title: string;
  subtitle?: string;
  file: string;
}

// --- SETTINGS & EVALUATION ---
export interface AppSettings {
  workerUrl: string;
  accessPin: string;
  targetBand: number;
}

export interface AiDeduction {
  quote: string;
  issue: string;
  fix: string;
}

export interface AiEvaluationResult {
  score: number; // 0 - 5
  summary: string;
  strengths: string[];
  deductions: AiDeduction[];
  modelRewrite: string;
}

export interface AttemptRecord {
  id: string;
  section: SectionKind;
  setId: string;
  title: string;
  createdAt: string;
  bandScore: number; // 1.0 - 6.0 (TOEFL 2026 scale)
  rawScore: number;
  maxScore: number;
  summaryText?: string;
  categoryBreakdown?: Record<string, { correct: number; total: number }>;
}
