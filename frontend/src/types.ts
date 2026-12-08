export type CourseName = '认知心理学' | '发展心理学' | '心理测量';

export interface CourseStat {
  course: CourseName;
  total_questions: number;
  blind_questions: number;
  practiced_questions: number;
  wrong_due: number;
  first_accuracy: number;
  first_total: number;
  retest_accuracy: number;
  retest_total: number;
  mastered_topics: number;
  total_topics: number;
}

export interface TopicHeatmapItem {
  course: CourseName;
  topic: string;
  day_assigned: number;
  exam_priority: string;
  status: 'unseen' | 'needs_review' | 'practicing' | 'mastered';
  wrong_due: number;
  distinct_correct_count: number;
}

export interface PlanProgressItem {
  day_num: number;
  slot_idx: number;
  done: boolean;
}

export interface OverviewData {
  courses: CourseStat[];
  topic_heatmap: TopicHeatmapItem[];
  plan_progress: PlanProgressItem[];
  total_practiced_unique: number;
  total_wrong_due: number;
}

export interface MicroLesson {
  id: string;
  course: CourseName;
  topic: string;
  day_assigned: number;
  exam_priority: string;
  est_minutes: number;
  plain_summary: string;
  bilingual_key_points: string[];
  confusable_pairs: { a: string; b: string; diff: string }[];
  exam_template: string;
  worked_example: {
    prompt: string;
    analysis_steps: string[];
    reference_answer: string;
    rubric: string[];
    source: string;
  };
  interactive_widget_id: string | null;
  slide_ids: string[];
  source_refs: string[];
}

export interface GlossaryTerm {
  id: string;
  course: CourseName;
  topic: string;
  zh: string;
  en: string;
  abbr: string;
  plain_def: string;
  exam_trap: string;
  example: string;
  mastery_state?: 'unseen' | 'learning' | 'known';
}

export interface SlideItem {
  id: string;
  course: CourseName;
  course_code: string;
  topic: string;
  file: string;
  url: string;
  caption: string;
  ocr_snippet: string;
  source_lecture: string;
  source_page: number;
}

export interface Question {
  id: string;
  course: CourseName;
  topic: string;
  type: 'choice' | 'judge' | 'fill' | 'short';
  difficulty?: string;
  blind_test?: boolean;
  prompt: string;
  options?: string[];
  source: { kind: string; reference: string };
}

export interface SubmitResult {
  question_id: string;
  type: 'choice' | 'judge' | 'fill' | 'short';
  needs_self_grade: boolean;
  is_correct?: boolean;
  answer_index?: number;
  reference_answer?: string;
  rubric?: string[];
  accepted_synonyms?: string[];
  calc_steps?: string[];
  explanation: string;
  source: { kind: string; reference: string };
  micro_lesson?: MicroLesson | null;
  mastery_status?: string;
  user_answer?: string;
}

export interface ExamPaper {
  id: string;
  course: CourseName;
  kind: 'past' | 'blind';
  title: string;
  duration_minutes: number;
  sections: {
    name: string;
    required_count: number;
    points_each: number;
    question_ids: string[];
    questions: Question[];
  }[];
}

export interface SnapshotItem {
  id: number;
  label: string;
  created_at: string;
  question_count: number;
}

export interface PastExamBlock {
  type: 'heading' | 'text' | 'image' | 'divider';
  text?: string;
  url?: string;
  caption?: string;
  page?: number;
}

export interface PastExamImage {
  url: string;
  caption: string;
  page?: number;
}

export interface PastExamArchive {
  id: string;
  course: CourseName;
  year_label: string;
  title: string;
  structure_summary: string;
  highlights: string[];
  char_count: number;
  image_count?: number;
  images?: PastExamImage[];
  blocks?: PastExamBlock[];
  content: string;
}

export interface PastExamsPayload {
  archives: PastExamArchive[];
  questions: Question[];
  topic_hits: Record<string, number>;
  stats: {
    archive_count: number;
    real_question_count: number;
    total_images?: number;
  };
}
