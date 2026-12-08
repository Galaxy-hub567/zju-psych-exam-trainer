import type { ExamPaper, GlossaryTerm, MicroLesson, OverviewData, PastExamsPayload, Question, SlideItem, SnapshotItem, SubmitResult } from './types';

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
  getOverview: () => req<OverviewData>('/api/overview'),
  getMicroLessons: () => req<MicroLesson[]>('/api/micro-lessons'),
  getPastExams: () => req<PastExamsPayload>('/api/past-exams'),
  getGlossary: () => req<GlossaryTerm[]>('/api/glossary'),
  getSlides: () => req<SlideItem[]>('/api/slides'),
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
  getWrongQueue: () => req<{ items: { question_id: string; course: string; topic: string; wrong_count: number; last_wrong_at: string; question: Question }[] }>('/api/wrong-queue'),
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
