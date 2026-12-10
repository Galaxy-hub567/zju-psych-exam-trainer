import type {
  AiGradeResult,
  AiProvider,
  AiStatus,
  CheatSheetsData,
  CourseItem,
  CourseVideo,
  ExamPaper,
  GeneratedVideoInfo,
  GlossaryTerm,
  LectureDeckMeta,
  LectureTranscriptDetail,
  LectureTranscriptMeta,
  MicroLesson,
  OverviewData,
  PastExamsPayload,
  Question,
  RuntimeInfo,
  SeniorDocMeta,
  SeniorVaultData,
  SlideItem,
  SnapshotItem,
  SrsDueData,
  StarredItem,
  SubmitResult,
  TranscriptNote,
  TranscriptSearchHit,
} from './types';

export interface StoredAiPrefs {
  provider: AiProvider;
  apiKey: string;
  model: string;
  baseUrl: string;
  subModel: string;
  openaiBaseUrl: string;
  openaiModel: string;
  openaiKey: string;
}

export function getStoredAiPrefs(): StoredAiPrefs {
  try {
    let savedModel = localStorage.getItem('psystudio.gemini_model') || 'gemini-3.8-flash';
    if (savedModel === 'gemini-4-argon') {
      savedModel = 'gemini-4-carbon';
      localStorage.setItem('psystudio.gemini_model', savedModel);
    }
    const rawProv = (localStorage.getItem('psystudio.ai_provider') || 'auto') as AiProvider;
    const provider: AiProvider = ['auto', 'chatgpt_sub', 'openai_compat', 'gemini'].includes(rawProv) ? rawProv : 'auto';
    const savedSubRaw = localStorage.getItem('psystudio.chatgpt_sub_model');
    // Upgrade legacy default 'chatgpt-sub-fast' unless user explicitly chose v2 tier
    const subModel =
      localStorage.getItem('psystudio.chatgpt_sub_v2') === '1' && savedSubRaw
        ? savedSubRaw
        : 'chatgpt-sub-balanced';
    return {
      provider,
      apiKey: localStorage.getItem('psystudio.gemini_key') || '',
      model: savedModel,
      baseUrl: localStorage.getItem('psystudio.gemini_base_url') || '',
      subModel,
      openaiBaseUrl: localStorage.getItem('psystudio.openai_base_url') || 'http://127.0.0.1:11434/v1',
      openaiModel: localStorage.getItem('psystudio.openai_model') || 'gpt-4o-mini',
      openaiKey: localStorage.getItem('psystudio.openai_key') || '',
    };
  } catch {
    return {
      provider: 'auto',
      apiKey: '',
      model: 'gemini-3.8-flash',
      baseUrl: '',
      subModel: 'chatgpt-sub-balanced',
      openaiBaseUrl: 'http://127.0.0.1:11434/v1',
      openaiModel: 'gpt-4o-mini',
      openaiKey: '',
    };
  }
}

function getPreferredModel(prefs: StoredAiPrefs): string {
  if (prefs.provider === 'chatgpt_sub') return prefs.subModel;
  if (prefs.provider === 'openai_compat') return prefs.openaiModel;
  if (prefs.provider === 'gemini') return prefs.model;
  // In 'auto' mode, send subModel if chatgpt_sub is active on server (backend ignores chatgpt-sub* if falling back to gemini)
  return prefs.subModel || prefs.model;
}

function aiHeaders(overrideProvider?: AiProvider): Record<string, string> {
  const prefs = getStoredAiPrefs();
  const provider = overrideProvider || prefs.provider;
  const h: Record<string, string> = { 'X-Ai-Provider': provider };
  if (provider === 'openai_compat') {
    if (prefs.openaiKey.trim()) h['X-Ai-Api-Key'] = prefs.openaiKey.trim();
    if (prefs.openaiBaseUrl.trim()) h['X-Ai-Base-Url'] = prefs.openaiBaseUrl.trim();
  } else {
    if (prefs.apiKey.trim()) {
      h['X-Gemini-Api-Key'] = prefs.apiKey.trim();
      h['X-Ai-Api-Key'] = prefs.apiKey.trim();
    }
    if (prefs.baseUrl.trim()) {
      h['X-Gemini-Base-Url'] = prefs.baseUrl.trim();
      h['X-Ai-Base-Url'] = prefs.baseUrl.trim();
    }
  }
  return h;
}

async function req<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, {
    headers: { 'Content-Type': 'application/json', ...(init?.headers || {}) },
    ...init,
  });
  const data = await res.json();
  if (!res.ok) {
    throw new Error(data?.error || `HTTP ${res.status}`);
  }
  return data as T;
}

export const api = {
  getRuntime: () => req<RuntimeInfo>('/api/runtime'),
  getGeneratedVideos: () => req<Record<string, GeneratedVideoInfo>>('/api/generated-videos'),
  generateLessonVideo: (payload: { lesson_id?: string; course?: string; topic?: string }) =>
    req<{ ok: boolean; id: string; url: string; poster: string; duration_sec: number; size_kb: number }>('/api/video/generate', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  openDesktopDataDir: () =>
    req<{ ok: boolean; path: string }>('/api/desktop/open-data-dir', { method: 'POST', body: JSON.stringify({}) }),
  ingestStudioFile: (payload: {
    mode: 'lecture' | 'past_exam';
    course: string;
    topic?: string;
    year_label?: string;
    title?: string;
    structure_summary?: string;
    filename: string;
    content_b64: string;
    auto_create_lesson?: boolean;
  }) =>
    req<{
      ok: boolean;
      mode: string;
      topic?: string;
      title?: string;
      format?: string;
      page_count?: number;
      slide_ids?: string[];
      image_count?: number;
      char_count?: number;
      text?: string;
      lesson?: MicroLesson | null;
    }>('/api/studio/ingest-file', { method: 'POST', body: JSON.stringify(payload) }),
  getOverview: () => req<OverviewData>('/api/overview'),
  getCourses: () => req<CourseItem[]>('/api/courses'),
  createCourse: (payload: {
    name: string;
    semester: string;
    weight_label: string;
    accent: string;
    subtitle: string;
    benefit: string;
    target_score?: string;
    starter_topic?: string;
  }) => req<{ ok: boolean; id: string; name: string }>('/api/courses/create', { method: 'POST', body: JSON.stringify(payload) }),
  deleteCourse: (name: string) =>
    req<{ ok: boolean; deleted: string }>('/api/courses/delete', { method: 'POST', body: JSON.stringify({ name }) }),
  exportCoursePack: (course: string) =>
    req<Record<string, unknown>>(`/api/courses/export-pack?course=${encodeURIComponent(course)}`),
  importCoursePack: (pack: unknown) =>
    req<{ ok: boolean; course: string; micro_lessons: number; glossary: number; questions: number; videos: number; past_exams: number }>(
      '/api/courses/import-pack',
      { method: 'POST', body: JSON.stringify(pack) }
    ),
  createLesson: (payload: {
    course: string;
    topic: string;
    day_assigned?: number;
    plain_summary: string;
    bilingual_key_points: string[] | string;
    exam_template: string;
  }) => req<{ ok: boolean; lesson: MicroLesson }>('/api/lessons/create', { method: 'POST', body: JSON.stringify(payload) }),
  createPastExam: (payload: { course: string; year_label: string; title: string; structure_summary?: string; content: string }) =>
    req<{ ok: boolean; id: string }>('/api/past-exams/create', { method: 'POST', body: JSON.stringify(payload) }),
  getVideos: (course?: string, topic?: string) => {
    const q = new URLSearchParams();
    if (course) q.set('course', course);
    if (topic) q.set('topic', topic);
    const qs = q.toString();
    return req<CourseVideo[]>(`/api/videos${qs ? `?${qs}` : ''}`);
  },
  createVideo: (payload: { course: string; topic: string; title: string; url: string; duration?: string; note?: string }) =>
    req<{ ok: boolean; id: string; provider: string; embed_url: string }>('/api/videos/create', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  deleteVideo: (id: string) =>
    req<{ ok: boolean }>('/api/videos/delete', { method: 'POST', body: JSON.stringify({ id }) }),
  aiBootstrapUnit: (payload: { course: string; topic: string; raw_notes: string; model?: string; slide_ids?: string[] }) => {
    const prefs = getStoredAiPrefs();
    return req<{ ok: boolean; lesson: MicroLesson; glossary_added: number; questions_added: number }>('/api/ai/bootstrap-unit', {
      method: 'POST',
      headers: aiHeaders(),
      body: JSON.stringify({ provider: prefs.provider, model: getPreferredModel(prefs), ...payload }),
    });
  },
  getMicroLessons: () => req<MicroLesson[]>('/api/micro-lessons'),
  getPastExams: () => req<PastExamsPayload>('/api/past-exams'),
  getCheatsheets: () => req<CheatSheetsData>('/api/cheatsheets'),
  getSeniorVault: () => req<SeniorVaultData>('/api/senior-vault'),
  getSeniorDocMeta: (docId: string) =>
    req<SeniorDocMeta>(`/api/senior-doc/meta?doc_id=${encodeURIComponent(docId)}`),
  getSeniorDocPageUrl: (docId: string, page: number, quality: 'thumb' | 'hd' = 'hd') =>
    `/api/senior-doc/page?doc_id=${encodeURIComponent(docId)}&page=${page}&w=${quality}`,
  getGlossary: () => req<GlossaryTerm[]>('/api/glossary'),
  getSlides: () => req<SlideItem[]>('/api/slides'),
  getTranscripts: (course?: string, topic?: string) => {
    const q = new URLSearchParams();
    if (course) q.set('course', course);
    if (topic) q.set('topic', topic);
    const qs = q.toString();
    return req<LectureTranscriptMeta[]>(`/api/transcripts${qs ? `?${qs}` : ''}`);
  },
  getTranscript: (id: string, signal?: AbortSignal) =>
    req<LectureTranscriptDetail>(`/api/transcript?id=${encodeURIComponent(id)}`, { signal }),
  getTranscriptDeck: (id: string, signal?: AbortSignal) =>
    req<LectureDeckMeta>(`/api/transcript/deck?id=${encodeURIComponent(id)}`, { signal }),
  getTranscriptSlideUrl: (id: string, page: number, quality: 'thumb' | 'hd' = 'thumb', rev = 0) =>
    `/api/transcript/slide?id=${encodeURIComponent(id)}&page=${page}&w=${quality}${rev ? `&v=${rev}` : ''}`,
  getTranscriptSlideText: (id: string, page: number) =>
    req<{ transcript_id: string; page: number; page_count: number; title: string; text: string }>(
      `/api/transcript/slide-text?id=${encodeURIComponent(id)}&page=${page}`
    ),
  uploadTranscriptDeck: (payload: {
    transcript_id: string;
    course?: string;
    filename: string;
    content_b64: string;
  }) =>
    req<LectureDeckMeta & { ok: boolean }>('/api/transcript/deck/upload', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  searchTranscripts: (query: string, course?: string, signal?: AbortSignal) => {
    const q = new URLSearchParams({ q: query });
    if (course) q.set('course', course);
    return req<{ query: string; hits: TranscriptSearchHit[]; total_lectures: number }>(
      `/api/transcripts/search?${q.toString()}`,
      { signal }
    );
  },
  getNotes: (params?: { transcript_id?: string; course?: string }) => {
    const q = new URLSearchParams();
    if (params?.transcript_id) q.set('transcript_id', params.transcript_id);
    if (params?.course) q.set('course', params.course);
    const qs = q.toString();
    return req<TranscriptNote[]>(`/api/notes${qs ? `?${qs}` : ''}`);
  },
  createNote: (payload: {
    course: string;
    transcript_id: string;
    block_id?: string;
    section_heading?: string;
    timestamp?: string;
    quote_text: string;
    note_text?: string;
    color?: string;
    client_req_id?: string;
  }) =>
    req<{ ok: boolean; note: TranscriptNote; deduped?: boolean }>('/api/notes/create', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  deleteNote: (id: string) =>
    req<{ ok: boolean }>('/api/notes/delete', {
      method: 'POST',
      body: JSON.stringify({ id }),
    }),
  noteToCard: (payload: {
    course: string;
    topic?: string;
    front: string;
    back: string;
    en?: string;
    exam_trap?: string;
    source_ref?: string;
    note_id?: string;
  }) =>
    req<{ ok: boolean; card_id: string; term: GlossaryTerm }>('/api/notes/to-card', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  createTranscript: (payload: {
    course: string;
    title: string;
    content_md: string;
    topic?: string;
    teacher?: string;
    date_label?: string;
    kind?: string;
    source_file?: string;
  }) =>
    req<{ ok: boolean; id: string; lecture_no: number; headings_count: number }>('/api/transcripts/create', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  deleteTranscript: (id: string) =>
    req<{ ok: boolean }>('/api/transcripts/delete', {
      method: 'POST',
      body: JSON.stringify({ id }),
    }),
  getSrsDue: () => req<SrsDueData>('/api/srs/due'),
  reviewSrs: (item_type: 'question' | 'glossary', item_id: string, rating: 1 | 2 | 3 | 4) =>
    req<{ interval_days: number; due_at: string }>('/api/srs/review', {
      method: 'POST',
      body: JSON.stringify({ item_type, item_id, rating }),
    }),
  getStars: () => req<StarredItem[]>('/api/stars'),
  toggleStar: (payload: { item_type: string; item_id: string; course: string; title: string; snippet?: string }) =>
    req<{ starred: boolean }>('/api/star/toggle', { method: 'POST', body: JSON.stringify(payload) }),
  exportProgress: () => req<Record<string, unknown>>('/api/progress/export'),
  restoreProgress: (bundle: Record<string, unknown>) =>
    req<{ ok: boolean }>('/api/progress/restore', { method: 'POST', body: JSON.stringify(bundle) }),
  syncPush: (code?: string) =>
    req<{ ok: boolean; code: string; updated_at: string }>('/api/sync/push', {
      method: 'POST',
      body: JSON.stringify({ code: code || '' }),
    }),
  syncPull: (code: string) =>
    req<{ ok: boolean; code: string; updated_at: string; bundle: Record<string, unknown> }>(
      `/api/sync/pull?code=${encodeURIComponent(code)}`
    ),
  getAiStatus: (refresh?: boolean) => req<AiStatus>(refresh ? '/api/ai/status?refresh=1' : '/api/ai/status'),
  aiChat: (payload: { message: string; context?: string; model?: string; provider?: AiProvider; previous_interaction_id?: string }) => {
    const prefs = getStoredAiPrefs();
    return req<{
      reply: string;
      interaction_id: string;
      model: string;
      provider?: string;
      reasoning?: string;
      elapsed_sec?: number;
      key_source: string;
    }>('/api/ai/chat', {
      method: 'POST',
      headers: aiHeaders(payload.provider),
      body: JSON.stringify({ provider: prefs.provider, model: getPreferredModel(prefs), ...payload }),
    });
  },
  aiChatStream: async (
    payload: { message: string; context?: string; model?: string; provider?: AiProvider; previous_interaction_id?: string },
    callbacks?: { onStatus?: (msg: string) => void; onReasoning?: (txt: string) => void; signal?: AbortSignal }
  ): Promise<{
    reply: string;
    interaction_id: string;
    model: string;
    provider?: string;
    reasoning?: string;
    elapsed_sec?: number;
  }> => {
    const prefs = getStoredAiPrefs();
    const res = await fetch('/api/ai/chat-stream', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...aiHeaders(payload.provider) },
      body: JSON.stringify({ provider: prefs.provider, model: getPreferredModel(prefs), ...payload }),
      signal: callbacks?.signal,
    });
    const ct = res.headers.get('content-type') || '';
    if (!res.ok) {
      let msg = `HTTP ${res.status}`;
      try {
        const j = await res.json();
        if (j?.error) msg = j.error;
      } catch {}
      throw new Error(msg);
    }
    if (!ct.includes('text/event-stream') || !res.body) {
      const data = await res.json();
      return data;
    }

    const reader = res.body.getReader();
    const decoder = new TextDecoder('utf-8');
    let buffer = '';
    let finalRes: any = null;

    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      const chunks = buffer.split('\n\n');
      buffer = chunks.pop() || '';
      for (const rawChunk of chunks) {
        const line = rawChunk
          .split('\n')
          .find((l) => l.startsWith('data:'));
        if (!line) continue;
        const jsonStr = line.slice(5).trim();
        if (!jsonStr) continue;
        let ev: any = null;
        try {
          ev = JSON.parse(jsonStr);
        } catch {
          continue;
        }
        if (ev.type === 'status' && ev.message) {
          callbacks?.onStatus?.(ev.message);
        } else if (ev.type === 'reasoning' && ev.text) {
          callbacks?.onReasoning?.(ev.text);
        } else if (ev.type === 'error') {
          throw new Error(ev.error || 'AI 调用失败');
        } else if (ev.type === 'done') {
          finalRes = ev;
        }
      }
    }
    if (!finalRes) {
      throw new Error('流式响应意外中断，请重试');
    }
    return finalRes;
  },
  aiGrade: (payload: { question_id: string; user_answer: string; model?: string }) => {
    const prefs = getStoredAiPrefs();
    return req<AiGradeResult>('/api/ai/grade', {
      method: 'POST',
      headers: aiHeaders(),
      body: JSON.stringify({ provider: prefs.provider, model: getPreferredModel(prefs), ...payload }),
    });
  },
  aiGenerateVariant: (payload: { course: string; topic: string; base_prompt?: string; model?: string }) => {
    const prefs = getStoredAiPrefs();
    return req<{ ok: boolean; draft: any }>('/api/ai/generate-variant', {
      method: 'POST',
      headers: aiHeaders(),
      body: JSON.stringify({ provider: prefs.provider, model: getPreferredModel(prefs), ...payload }),
    });
  },
  getNextQuestion: (params: { course?: string; topic?: string; mode?: string }) => {
    const q = new URLSearchParams();
    if (params.course) q.set('course', params.course);
    if (params.topic) q.set('topic', params.topic);
    if (params.mode) q.set('mode', params.mode);
    return req<{ question: Question | null }>(`/api/next-question?${q.toString()}`);
  },
  getVariant: (course: string, topic: string, excludeId: string) => {
    const q = new URLSearchParams({ course, topic, exclude_id: excludeId });
    return req<{ question: Question | null }>(`/api/variant?${q.toString()}`);
  },
  submitAnswer: (payload: { question_id: string; answer: string | number; mode: string }) =>
    req<SubmitResult>('/api/submit', { method: 'POST', body: JSON.stringify(payload) }),
  selfGrade: (payload: { question_id: string; checked_indices: number[]; mode: string; user_answer?: string }) =>
    req<{ score: number; max_score: number; is_correct: boolean; micro_lesson?: MicroLesson | null; mastery_status: string }>(
      '/api/self-grade',
      { method: 'POST', body: JSON.stringify(payload) }
    ),
  getWrongQueue: () =>
    req<{ items: { question_id: string; course: string; topic: string; wrong_count: number; last_wrong_at: string; question: Question }[] }>(
      '/api/wrong-queue'
    ),
  togglePlan: (dayNum: number, slotIdx: number, done: boolean) =>
    req<{ ok: boolean }>('/api/plan/toggle', { method: 'POST', body: JSON.stringify({ day_num: dayNum, slot_idx: slotIdx, done }) }),
  markGlossary: (id: string, mastery_state: 'unseen' | 'learning' | 'known') =>
    req<{ ok: boolean }>('/api/glossary/mark', { method: 'POST', body: JSON.stringify({ id, mastery_state }) }),
  getExamPaper: (course: string, kind: 'past' | 'blind') =>
    req<ExamPaper>(`/api/exam-paper?course=${encodeURIComponent(course)}&kind=${kind}`),
  submitExam: (payload: { question_ids: string[]; answers: Record<string, string | number> }) =>
    req<{ results: any[] }>('/api/exam-submit', { method: 'POST', body: JSON.stringify(payload) }),
  importBank: (payload: unknown) =>
    req<{ added: number; duplicate: number; conflict: number; conflict_ids: string[]; failed: number }>(
      '/api/admin/import',
      { method: 'POST', body: JSON.stringify(payload) }
    ),
  exportBank: () => req<unknown>('/api/admin/export'),
  getSample: () => req<unknown>('/api/admin/sample'),
  getSnapshots: () => req<SnapshotItem[]>('/api/admin/snapshots'),
  rollbackSnapshot: (snapshot_id: number) =>
    req<{ restored_snapshot_id: number; question_count: number }>('/api/admin/rollback', {
      method: 'POST',
      body: JSON.stringify({ snapshot_id }),
    }),
};
