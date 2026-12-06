import type {
  BuildASentenceItem,
  CtwPassage,
  ListeningModule,
  ListeningSet,
  McqQuestion,
  ReadingModule,
  ReadingSet,
  SectionKind,
  SpeakingSet,
  WritingSet,
} from "../types";

export interface ExamStep {
  id: string;
  section: SectionKind;
  taskLabel: string;
  left: {
    title?: string;
    subtitle?: string;
    passageLines?: string[];
    ctwPassage?: CtwPassage;
    audioSrc?: string;
    audioLabel?: string;
    imageSrc?: string;
    transcript?: Array<{ speaker?: string; text: string }> | string;
    promptText?: string;
    bullets?: string[];
    studentPosts?: Array<{ name: string; text: string }>;
  };
  right: {
    kind: "mcq" | "ctw" | "bas" | "speaking" | "essay";
    stem?: string;
    question?: McqQuestion;
    ctwPassage?: CtwPassage;
    basItem?: BuildASentenceItem;
    speakingPrompt?: string;
    referenceSentence?: string;
    responseWindowSec?: number;
    essayTaskType?: "Write an Email" | "Academic Discussion";
    essayPrompt?: string;
    essayMinWords?: number;
  };
}

function splitParagraphs(text: string): string[] {
  return text
    .split(/\n+/)
    .map((s) => s.trim())
    .filter(Boolean);
}

export function flattenReadingModule(mod: ReadingModule): ExamStep[] {
  const steps: ExamStep[] = [];

  for (const p of mod.ctwPassages) {
    steps.push({
      id: p.id,
      section: "reading",
      taskLabel: "Complete the Words",
      left: {
        title: `Complete the Words`,
        subtitle: p.topic,
        ctwPassage: p,
      },
      right: {
        kind: "ctw",
        stem: `Lengkapi ${p.gaps.length} kata yang terpotong pada teks di sebelah kiri.`,
        ctwPassage: p,
      },
    });
  }

  for (const dl of mod.dailyLife) {
    const lines = splitParagraphs(dl.text);
    for (const q of dl.questions) {
      steps.push({
        id: q.id,
        section: "reading",
        taskLabel: `Daily Life (${dl.genre})`,
        left: {
          title: `Daily Life — ${dl.genre}`,
          passageLines: lines,
        },
        right: {
          kind: "mcq",
          stem: q.stem,
          question: q,
        },
      });
    }
  }

  for (const ac of mod.academic) {
    const lines = splitParagraphs(ac.text);
    for (const q of ac.questions) {
      steps.push({
        id: q.id,
        section: "reading",
        taskLabel: `Academic (${ac.discipline})`,
        left: {
          title: ac.title,
          subtitle: ac.discipline,
          passageLines: lines,
        },
        right: {
          kind: "mcq",
          stem: q.stem,
          question: q,
        },
      });
    }
  }

  return steps;
}

export function flattenReadingSet(set: ReadingSet): ExamStep[] {
  return flattenReadingModule(set);
}

export function flattenListeningModule(mod: ListeningModule): ExamStep[] {
  const steps: ExamStep[] = [];

  mod.listenChoose.forEach((lc, idx) => {
    steps.push({
      id: lc.id,
      section: "listening",
      taskLabel: "Listen & Choose",
      left: {
        title: "Listen and Choose a Response",
        subtitle: "Putar audio di bawah ini, lalu pilih respons yang paling tepat.",
        audioSrc: `./data/audio/${lc.audio}`,
        audioLabel: `Audio Soal ${idx + 1} dari ${mod.listenChoose.length}`,
        transcript: lc.utterance,
      },
      right: {
        kind: "mcq",
        stem: "Pilih respons yang paling sesuai dengan audio yang kamu dengar.",
        question: {
          id: lc.id,
          stem: "Pilih respons yang paling tepat:",
          options: lc.options,
          correctOptionId: lc.correctOptionId,
          skill: lc.skill,
        },
      },
    });
  });

  const groups = [
    { label: "Conversation", items: mod.conversations },
    { label: "Announcement", items: mod.announcements },
    { label: "Academic Talk", items: mod.academicTalks },
  ];

  for (const grp of groups) {
    for (const item of grp.items) {
      for (const q of item.questions) {
        steps.push({
          id: q.id,
          section: "listening",
          taskLabel: grp.label,
          left: {
            title: grp.label,
            subtitle: item.setting || item.discipline,
            audioSrc: `./data/audio/${item.audio}`,
            transcript: item.transcript,
          },
          right: {
            kind: "mcq",
            stem: q.stem,
            question: q,
          },
        });
      }
    }
  }

  return steps;
}

export function flattenListeningSet(set: ListeningSet): ExamStep[] {
  return flattenListeningModule(set);
}

export function flattenSpeakingSet(set: SpeakingSet): ExamStep[] {
  const steps: ExamStep[] = [];
  const lrItems = set.listenAndRepeat.items;

  lrItems.forEach((item, idx) => {
    steps.push({
      id: item.id,
      section: "speaking",
      taskLabel: `Listen & Repeat (${idx + 1}/${lrItems.length})`,
      left: {
        title: set.listenAndRepeat.scenarioTitle,
        subtitle: set.listenAndRepeat.scenarioDescription,
        audioSrc: `./data/audio/${item.audio}`,
        audioLabel: `Audio Kalimat ${idx + 1} dari ${lrItems.length}`,
        imageSrc: set.listenAndRepeat.imageFile
          ? `./data/${set.listenAndRepeat.imageFile}`
          : undefined,
        transcript: item.sentence,
      },
      right: {
        kind: "speaking",
        stem: `Kalimat ${idx + 1}: Dengarkan audio di sebelah kiri, lalu rekam ulang dalam ${item.responseWindowSec} detik.`,
        speakingPrompt: set.listenAndRepeat.scenarioDescription,
        referenceSentence: item.sentence,
        responseWindowSec: item.responseWindowSec,
      },
    });
  });

  const intQuestions = set.interview.questions;
  intQuestions.forEach((q, idx) => {
    steps.push({
      id: q.id,
      section: "speaking",
      taskLabel: `Take an Interview (${idx + 1}/${intQuestions.length})`,
      left: {
        title: set.interview.scenarioTitle,
        subtitle: set.interview.intro,
        audioSrc: `./data/audio/${q.audio}`,
        audioLabel: `Audio Pertanyaan ${idx + 1} dari ${intQuestions.length}`,
        transcript: q.question,
      },
      right: {
        kind: "speaking",
        stem: q.question,
        speakingPrompt: q.question,
        responseWindowSec: q.responseWindowSec,
      },
    });
  });

  return steps;
}

export function flattenWritingSet(set: WritingSet): ExamStep[] {
  const steps: ExamStep[] = [];

  for (const item of set.buildASentence.items) {
    steps.push({
      id: item.id,
      section: "writing",
      taskLabel: "Build a Sentence",
      left: {
        title: "Build a Sentence",
        subtitle: "Susun kata-kata menjadi kalimat yang benar secara tata bahasa.",
        promptText: item.prompt,
        passageLines: [`Pola kalimat: ${item.frame}`],
      },
      right: {
        kind: "bas",
        stem: item.prompt,
        basItem: item,
      },
    });
  }

  steps.push({
    id: set.email.id,
    section: "writing",
    taskLabel: "Write an Email",
    left: {
      title: `Write an Email`,
      subtitle: `To: ${set.email.to} • Subject: ${set.email.subject}`,
      promptText: set.email.scenario,
      bullets: set.email.bullets,
    },
    right: {
      kind: "essay",
      stem: set.email.wordGuidance || "Tulis email yang menjawab seluruh poin di sebelah kiri.",
      essayTaskType: "Write an Email",
      essayPrompt: `${set.email.scenario}\nTo: ${set.email.to}\nSubject: ${set.email.subject}\nRequired:\n- ${set.email.bullets.join("\n- ")}`,
      essayMinWords: 70,
    },
  });

  steps.push({
    id: set.academicDiscussion.id,
    section: "writing",
    taskLabel: "Academic Discussion",
    left: {
      title: set.academicDiscussion.courseTitle,
      subtitle: `Prof. ${set.academicDiscussion.professorName}`,
      promptText: set.academicDiscussion.professorPost,
      studentPosts: set.academicDiscussion.studentPosts,
    },
    right: {
      kind: "essay",
      stem: `Tulis kontribusi diskusimu (minimal ~${set.academicDiscussion.minWords || 100} kata).`,
      essayTaskType: "Academic Discussion",
      essayPrompt: `Course: ${set.academicDiscussion.courseTitle}\nProf. ${set.academicDiscussion.professorName}: ${set.academicDiscussion.professorPost}`,
      essayMinWords: set.academicDiscussion.minWords || 100,
    },
  });

  return steps;
}
