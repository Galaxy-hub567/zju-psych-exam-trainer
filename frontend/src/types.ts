export type CourseName = string;

export type AccentKind = 'mint' | 'coral' | 'sky' | 'amber' | 'rose';

export interface CourseItem {
  id: string;
  name: string;
  semester: string;
  weight_label: string;
  accent: AccentKind;
  subtitle: string;
  benefit: string;
  target_score: string;
  sort_order: number;
  lesson_count: number;
  question_count: number;
  glossary_count: number;
  video_count: number;
  first_topic: string;
}

export interface CourseVideo {
  id: string;
  course: string;
  topic: string;
  title: string;
  provider: 'bilibili' | 'youtube' | 'zju' | 'mp4' | 'link';
  url: string;
  embed_url: string;
  duration: string;
  note: string;
  created_at?: string;
}

export interface RuntimeInfo {
  is_desktop: boolean;
  app_version: string;
  data_dir: string;
  capabilities: {
    pdf: boolean;
    docx: boolean;
    pptx: boolean;
    txt: boolean;
    video_gen?: boolean;
  };
}

export interface GeneratedVideoInfo {
  id: string;
  url: string;
  poster: string;
  duration_sec?: number;
  size_kb?: number;
}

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

export interface CheatSheetsData {
  formulas: { course: CourseName; name: string; latex: string; note: string }[];
  paradigms: { course: CourseName; name: string; measures: string; key_result: string }[];
  exam_rules: { course: CourseName; title: string; detail: string }[];
  key_definitions: { course: CourseName; topic: string; zh: string; en: string; abbr: string; plain_def: string; exam_trap: string }[];
  senior_cha_highlights: { term: string; definition: string }[];
}

export interface SrsDueData {
  due_questions: (Question & { due_at?: string })[];
  due_glossary: (GlossaryTerm & { due_at?: string; last_rating?: number })[];
  counts: { questions: number; glossary: number };
  total_due: number;
}

export interface StarredItem {
  item_type: string;
  item_id: string;
  course: string;
  title: string;
  snippet: string;
  created_at: string;
}

export type AiProvider = 'auto' | 'chatgpt_sub' | 'openai_compat' | 'gemini';

export interface ChatGptSubStatus {
  installed: boolean;
  logged_in: boolean;
  mode: string;
  detail: string;
  binary: string;
}

export interface AiStatus {
  server_key_configured: boolean;
  default_provider?: 'chatgpt_sub' | 'gemini';
  default_model: string;
  supported_models: { id: string; label: string }[];
  chatgpt_sub_models?: { id: string; label: string }[];
  chatgpt_sub?: ChatGptSubStatus;
}

export interface AiGradeResult {
  matched_indices: number[];
  score: number;
  max_score: number;
  feedback: string;
  missing_keywords: string[];
  upgrade_sentence: string;
}

export interface TranscriptHeading {
  id: string;
  level: number;
  text: string;
}

export interface LectureTranscriptMeta {
  id: string;
  course: CourseName;
  lecture_no: number;
  date_label: string;
  period_label: string;
  teacher: string;
  kind: string;
  title: string;
  topic: string;
  topics: string[];
  summary: string;
  headings: TranscriptHeading[];
  char_count: number;
  read_minutes: number;
  source_file: string;
  is_custom?: boolean;
}

export interface LectureTranscriptDetail extends LectureTranscriptMeta {
  content_md: string;
}

export interface LectureDeckPage {
  page: number;
  title: string;
}

export interface LectureDeckMeta {
  available: boolean;
  transcript_id: string;
  filename: string;
  page_count: number;
  pages: LectureDeckPage[];
  source_kind: string;
}

export interface SeniorMindmapNode {
  id: string;
  label: string;
  children: SeniorMindmapNode[];
}

export interface SeniorMindmap {
  id: string;
  course: CourseName;
  chapter_no: string;
  title: string;
  subtitle: string;
  node_count: number;
  tree: SeniorMindmapNode;
}

export interface SeniorFillDrill {
  id: string;
  num: number;
  course: CourseName;
  chapter: string;
  prompt: string;
  answer: string;
  aliases: string[];
  hint: string;
}

export interface SeniorDefCard {
  id: string;
  course: CourseName;
  chapter: string;
  term: string;
  definition: string;
  source: string;
}

export interface SeniorFormulaCard {
  id: string;
  category: string;
  title: string;
  formula: string;
  steps: string[];
  trap: string;
}

export interface SeniorErrataItem {
  id: string;
  course: CourseName;
  source_doc: string;
  wrong: string;
  correct: string;
}

export interface SeniorDevTimelineItem {
  stage: string;
  age: string;
  piaget: string;
  erikson: string;
  language: string;
  social: string;
  exam_key: string;
}

export interface SeniorGuideItem {
  id: string;
  level: number;
  kind: 'group' | 'subhead' | 'item' | 'subitem' | 'note';
  marker: string;
  lead: string;
  body: string;
  text: string;
  page: number;
}

export interface SeniorGuideChapter {
  id: string;
  title: string;
  page_start?: number;
  page_end?: number;
  sections: {
    id: string;
    heading: string;
    page_start?: number;
    page_end?: number;
    points: string[];
    items?: SeniorGuideItem[];
  }[];
}

export interface SeniorGuide {
  id: string;
  course: CourseName;
  title: string;
  author: string;
  badge: string;
  why_pick: string;
  pdf_doc_id?: string;
  pdf_page_count?: number;
  chapter_count: number;
  point_count: number;
  chapters: SeniorGuideChapter[];
}

export interface SeniorDocMeta {
  available: boolean;
  doc_id: string;
  filename: string;
  page_count: number;
}

export interface SeniorVaultData {
  schema_version: number;
  curated_index: Record<
    string,
    {
      verdict: string;
      must_use: { name: string; role: string; reason: string }[];
      skip_or_secondary: string[];
    }
  >;
  errata: SeniorErrataItem[];
  mindmaps: SeniorMindmap[];
  dev_timeline: SeniorDevTimelineItem[];
  fill_drills: SeniorFillDrill[];
  def_cards: SeniorDefCard[];
  formula_cards: SeniorFormulaCard[];
  scale_matrix: {
    classic_attitude_scales: { name: string; level: string; method: string; key_feature: string }[];
    major_tests: { name: string; domain: string; core: string; exam_tip: string }[];
  };
  guides: SeniorGuide[];
}

export interface TranscriptSearchHit {
  id: string;
  course: CourseName;
  lecture_no: number;
  date_label: string;
  teacher: string;
  kind: string;
  title: string;
  topic: string;
  section_id?: string;
  section_heading: string;
  timestamp: string;
  snippet: string;
  match_count: number;
}

export interface TranscriptNote {
  id: string;
  course: CourseName;
  transcript_id: string;
  block_id: string;
  section_heading: string;
  timestamp: string;
  quote_text: string;
  note_text: string;
  color: string;
  card_id: string;
  created_at: string;
}

export interface LastStudyPosition {
  course: CourseName;
  topic: string;
  kind: 'lesson' | 'transcript' | 'practice' | 'exam';
  transcriptId?: string;
  transcriptTitle?: string;
  sectionId?: string;
  sectionHeading?: string;
  updatedAt: string;
}

export type ThemeMode = 'system' | 'light' | 'dark';
