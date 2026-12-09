import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  FileCheck2,
  Lock,
  Play,
  RotateCcw,
  ShieldAlert,
  Sparkles,
  XCircle,
} from 'lucide-react';
import { api } from '../api';
import { MathText } from '../components/MathText';
import { useToast } from '../components/Toast';
import type { CourseItem, CourseName, ExamPaper, GlossaryTerm, Question } from '../types';

interface ExamViewProps {
  courses?: CourseItem[];
  initialCourse?: CourseName;
  glossary: GlossaryTerm[];
  onRefresh: () => void;
  onOpenLesson: (course: string, topic: string) => void;
}

const DEFAULT_COURSES: CourseName[] = ['认知心理学', '发展心理学', '心理测量'];

export const ExamView: React.FC<ExamViewProps> = ({
  courses = [],
  initialCourse,
  glossary,
  onRefresh,
  onOpenLesson,
}) => {
  const toast = useToast();
  const courseList = useMemo<CourseName[]>(
    () => (courses.length > 0 ? courses.map((c) => c.name) : DEFAULT_COURSES),
    [courses]
  );
  const [course, setCourse] = useState<CourseName>(initialCourse || courseList[0] || '认知心理学');
  const [kind, setKind] = useState<'past' | 'blind'>('past');
  const [paper, setPaper] = useState<ExamPaper | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [answers, setAnswers] = useState<Record<string, string | number>>({});
  const [secondsLeft, setSecondsLeft] = useState(0);
  const [timerRunning, setTimerRunning] = useState(false);
  const [restoredDraftInfo, setRestoredDraftInfo] = useState<string>('');
  const [draftSavedAt, setDraftSavedAt] = useState<string>('');

  const [submitting, setSubmitting] = useState(false);
  const [examResults, setExamResults] = useState<any[] | null>(null);
  const [selfChecks, setSelfChecks] = useState<Record<string, number[]>>({});
  const [selfGradedMap, setSelfGradedMap] = useState<Record<string, { score: number; max_score: number; is_correct: boolean }>>({});

  const draftKey = (c: CourseName, k: 'past' | 'blind') => `psystudio.exam_draft:${c}:${k}`;

  const loadPaper = async (targetCourse: CourseName, targetKind: 'past' | 'blind', forceReset = false) => {
    setLoading(true);
    setError(null);
    setExamResults(null);
    setSelfChecks({});
    setSelfGradedMap({});
    setRestoredDraftInfo('');
    if (forceReset) {
      try { localStorage.removeItem(draftKey(targetCourse, targetKind)); } catch {}
    }
    try {
      const data = await api.getExamPaper(targetCourse, targetKind);
      setPaper(data);
      const defaultSec = (data.duration_minutes || 90) * 60;
      let restoredAns: Record<string, string | number> = {};
      let restoredSec = defaultSec;
      if (!forceReset) {
        try {
          const raw = localStorage.getItem(draftKey(targetCourse, targetKind));
          if (raw) {
            const parsed = JSON.parse(raw);
            if (parsed && parsed.paperId === data.id && parsed.answers && Object.keys(parsed.answers).length > 0) {
              restoredAns = parsed.answers;
              restoredSec = typeof parsed.secondsLeft === 'number' && parsed.secondsLeft > 0 ? parsed.secondsLeft : defaultSec;
              setRestoredDraftInfo(`已自动恢复上次未交卷草稿（已答 ${Object.keys(restoredAns).length} 题）`);
            }
          }
        } catch {}
      }
      setAnswers(restoredAns);
      setSecondsLeft(restoredSec);
      // Do not silently burn timer until user clicks start or resumes typing
      setTimerRunning(false);
    } catch (e: any) {
      setError(e.message || '加载试卷失败');
      setPaper(null);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (initialCourse && courseList.includes(initialCourse)) {
      setCourse(initialCourse);
    }
  }, [initialCourse, courseList]);

  useEffect(() => {
    loadPaper(course, kind);
  }, [course, kind]);

  useEffect(() => {
    if (!timerRunning || secondsLeft <= 0 || examResults) return;
    const t = setInterval(() => {
      setSecondsLeft((s) => (s > 0 ? s - 1 : 0));
    }, 1000);
    return () => clearInterval(t);
  }, [timerRunning, secondsLeft, examResults]);

  // Persist exam draft locally on every answer update so refresh / exit never loses work
  useEffect(() => {
    if (!paper || examResults) return;
    const count = Object.keys(answers).length;
    if (count === 0) return;
    try {
      localStorage.setItem(
        draftKey(course, kind),
        JSON.stringify({ paperId: paper.id, answers, secondsLeft, updatedAt: new Date().toISOString() })
      );
      setDraftSavedAt(new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' }));
    } catch {}
  }, [answers, secondsLeft, paper, course, kind, examResults]);

  const formatTimer = (sec: number) => {
    const m = Math.floor(sec / 60);
    const s = sec % 60;
    return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  };

  const isAnswered = (val: string | number | undefined) => {
    if (val === undefined || val === null) return false;
    if (typeof val === 'number') return true;
    return String(val).trim().length > 0;
  };

  const sectionAnsweredCount = (questions: Question[]) =>
    questions.filter((q) => isAnswered(answers[q.id])).length;

  const setQuestionAnswer = (
    q: Question,
    sectionQuestions: Question[],
    requiredCount: number,
    val: string | number
  ) => {
    const currentlyAnswered = isAnswered(answers[q.id]);
    const currentCount = sectionAnsweredCount(sectionQuestions);
    const nextWillBeAnswered = isAnswered(val);

    if (!currentlyAnswered && nextWillBeAnswered && currentCount >= requiredCount) {
      return;
    }
    if (!timerRunning && nextWillBeAnswered) {
      setTimerRunning(true);
    }
    setAnswers((prev) => {
      const copy = { ...prev };
      if (!nextWillBeAnswered) {
        delete copy[q.id];
      } else {
        copy[q.id] = val;
      }
      return copy;
    });
  };

  const handleSubmitExam = async () => {
    if (!paper) return;
    setSubmitting(true);
    setTimerRunning(false);
    try {
      const activeIds: string[] = [];
      for (const sec of paper.sections) {
        const answeredInSec = sec.questions.filter((q) => isAnswered(answers[q.id]));
        const chosen = answeredInSec.slice(0, sec.required_count);
        for (const q of chosen) activeIds.push(q.id);
      }
      if (activeIds.length === 0) {
        setError('请至少作答 1 道题后再交卷');
        setSubmitting(false);
        return;
      }
      setError(null);
      const res = await api.submitExam({ question_ids: activeIds, answers });
      setExamResults(res.results || []);
      try { localStorage.removeItem(draftKey(course, kind)); } catch {}
      setRestoredDraftInfo('');
      toast('交卷成功，客观题已自动批改！', 'ok');
      onRefresh();
    } catch (e: any) {
      setError(`${e.message || '交卷失败'}（你的作答草稿已安全保留，可直接点击「重试交卷」）`);
    } finally {
      setSubmitting(false);
    }
  };

  const handleSelfGradeSubmit = async (qid: string, userAnswer: string) => {
    const checked = selfChecks[qid] || [];
    try {
      const res = await api.selfGrade({
        question_id: qid,
        checked_indices: checked,
        mode: 'exam',
        user_answer: userAnswer,
      });
      setSelfGradedMap((prev) => ({
        ...prev,
        [qid]: { score: res.score, max_score: res.max_score, is_correct: res.is_correct },
      }));
      toast(`已保存主观题自评：${res.score} / ${res.max_score}`, 'ok');
      onRefresh();
    } catch (e: any) {
      setError(e.message || '主观题评分保存失败');
    }
  };

  const resultById = useMemo(() => {
    const m = new Map<string, any>();
    for (const r of examResults || []) m.set(r.question_id, r);
    return m;
  }, [examResults]);

  const summary = useMemo(() => {
    if (!paper || !examResults) return null;
    let earned = 0;
    let maxTotal = 0;
    const weakTopics = new Set<string>();
    const pendingSelf = new Set<string>();

    for (const sec of paper.sections) {
      maxTotal += sec.required_count * sec.points_each;
      for (const q of sec.questions) {
        const r = resultById.get(q.id);
        if (!r) continue;
        if (r.needs_self_grade) {
          const sg = selfGradedMap[q.id];
          if (sg) {
            earned += (sg.score / Math.max(1, sg.max_score)) * sec.points_each;
            if (!sg.is_correct) weakTopics.add(q.topic);
          } else {
            pendingSelf.add(q.id);
          }
        } else if (r.is_correct) {
          earned += sec.points_each;
        } else {
          weakTopics.add(q.topic);
        }
      }
    }
    return {
      earned: Math.round(earned * 10) / 10,
      maxTotal,
      weakTopics: Array.from(weakTopics),
      pendingSelfCount: pendingSelf.size,
    };
  }, [paper, examResults, resultById, selfGradedMap]);

  const curCourseMeta = courses.find((c) => c.name === course);
  const zc = `zone-${curCourseMeta?.accent || (course === '认知心理学' ? 'mint' : course === '发展心理学' ? 'coral' : 'sky')}`;

  return (
    <div className={`space-y-6 ${zc}`}>
      {/* Header & Controls */}
      <div className="rounded-[22px] border border-[var(--line)] bg-[var(--surface)] p-6 shadow-[var(--shadow-1)]">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h1 className="text-xl font-bold text-[var(--text)] flex items-center gap-2" style={{ fontFamily: 'var(--font-display)' }}>
              <FileCheck2 className="w-5 h-5" style={{ color: 'var(--zone-deep)' }} />
              全真闭卷仿真模考
            </h1>
            <p className="text-xs text-[var(--text-muted)] mt-1">
              严格隔离 15% 盲测题与历年真题还原卷；《认知心理学》大题强制执行选做防雷锁定。
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            {courseList.map((c) => (
              <button
                key={c}
                type="button"
                onClick={() => setCourse(c)}
                className="px-3.5 py-1.5 rounded-full text-xs font-semibold cursor-pointer border transition-all"
                style={
                  course === c
                    ? { background: 'var(--zone-deep)', borderColor: 'var(--zone-deep)', color: 'var(--dio-white)' }
                    : { background: 'var(--bg-soft)', borderColor: 'var(--line)', color: 'var(--text-secondary)' }
                }
              >
                {c}
              </button>
            ))}
          </div>
        </div>

        <div className="mt-4 pt-4 border-t border-[var(--line)] flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setKind('past')}
              className="px-3.5 py-1.5 rounded-full text-xs font-semibold border cursor-pointer transition-colors"
              style={
                kind === 'past'
                  ? { background: 'var(--zone-tint)', borderColor: 'var(--zone-deep)', color: 'var(--zone-deep)' }
                  : { background: 'var(--bg-soft)', borderColor: 'var(--line)', color: 'var(--text-secondary)' }
              }
            >
              历年真题还原卷
            </button>
            <button
              type="button"
              onClick={() => setKind('blind')}
              className="px-3.5 py-1.5 rounded-full text-xs font-semibold border cursor-pointer transition-colors"
              style={
                kind === 'blind'
                  ? { background: 'var(--dio-mint-tint)', borderColor: 'var(--dio-mint-deep)', color: 'var(--dio-mint-deep)' }
                  : { background: 'var(--bg-soft)', borderColor: 'var(--line)', color: 'var(--text-secondary)' }
              }
            >
              15% 盲测独立检验卷
            </button>
          </div>

          <div className="flex items-center gap-2">
            <div className="flex items-center gap-2 px-3.5 py-1.5 rounded-full bg-[var(--bg-alt)] border border-[var(--line)] font-mono tabular-nums text-sm font-semibold text-[var(--text)]">
              <Clock className="w-4 h-4" style={{ color: 'var(--zone-deep)' }} />
              {formatTimer(secondsLeft)}
            </div>
            <button
              type="button"
              onClick={() => setTimerRunning((r) => !r)}
              className="dh-btn dh-btn-secondary !min-h-[34px] !px-3.5 !text-xs"
            >
              <Play className="w-3.5 h-3.5" />
              {timerRunning ? '暂停计时' : Object.keys(answers).length > 0 ? '继续计时' : '开始计时'}
            </button>
            <button
              type="button"
              onClick={() => loadPaper(course, kind, true)}
              className="dh-btn dh-btn-secondary !min-h-[34px] !px-3.5 !text-xs"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              重新开考
            </button>
          </div>
        </div>
        {(restoredDraftInfo || draftSavedAt) && !examResults && (
          <div className="mt-3 pt-2.5 border-t border-[var(--divider)] flex flex-wrap items-center justify-between gap-2 text-xs">
            <span style={{ color: 'var(--success)' }}>
              {restoredDraftInfo || `作答草稿已自动保存到本机（${draftSavedAt}）`}
            </span>
            <span className="text-[var(--text-muted)] font-mono tabular-nums">
              已答 {Object.keys(answers).length} 题
            </span>
          </div>
        )}
      </div>

      {error && (
        <div
          className="p-4 rounded-[10px] border text-sm flex flex-wrap items-center justify-between gap-2"
          style={{ background: 'var(--error-bg)', borderColor: 'var(--error)', color: 'var(--error)' }}
        >
          <span className="inline-flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 shrink-0" />
            {error}
          </span>
          {Object.keys(answers).length > 0 && !examResults && (
            <button
              type="button"
              onClick={handleSubmitExam}
              disabled={submitting}
              className="dh-btn dh-btn-accent !min-h-[32px] !text-xs"
            >
              重试交卷
            </button>
          )}
        </div>
      )}

      {loading && <div className="p-12 text-center text-[var(--text-muted)]">正在组卷...</div>}

      {/* Post-Exam Score & Weak-Topic Checklist */}
      {summary && (
        <div className="rounded-[12px] border p-6 shadow-[var(--shadow-2)] space-y-4 animate-rise" style={{ background: 'var(--surface)', borderColor: 'var(--action)' }}>
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div>
              <span className="text-xs uppercase tracking-wider font-semibold" style={{ color: 'var(--zone-deep)' }}>
                模考成绩单
              </span>
              <h2 className="text-2xl font-bold text-[var(--text)] font-mono tabular-nums mt-1">
                {summary.earned} / {summary.maxTotal} 分
              </h2>
              {summary.pendingSelfCount > 0 && (
                <p className="text-xs mt-1" style={{ color: 'var(--dio-amber-deep)' }}>
                  还有 {summary.pendingSelfCount} 道主观题待逐条勾改采分点，勾改后总分实时更新。
                </p>
              )}
            </div>
            <button
              type="button"
              onClick={() => loadPaper(course, kind)}
              className="dh-btn dh-btn-accent"
            >
              再考一次
            </button>
          </div>

          <div className="pt-3 border-t border-[var(--line)]">
            <h3 className="text-sm font-semibold text-[var(--text)] flex items-center gap-1.5 mb-2">
              <Sparkles className="w-4 h-4" style={{ color: 'var(--dio-mint-deep)' }} />
              考前 2 小时精准补漏清单
            </h3>
            {summary.weakTopics.length === 0 ? (
              <p className="text-xs" style={{ color: 'var(--dio-mint-deep)' }}>
                本次已作答题目暂无薄弱主题，保持手感即可！
              </p>
            ) : (
              <div className="flex flex-wrap gap-2">
                {summary.weakTopics.map((t) => (
                  <button
                    key={t}
                    type="button"
                    onClick={() => onOpenLesson(course, t)}
                    className="px-3.5 py-1.5 rounded-full text-xs font-medium border cursor-pointer transition-transform hover:-translate-y-0.5"
                    style={{ background: 'var(--dio-amber-tint)', borderColor: 'var(--dio-amber-deep)', color: 'var(--dio-amber-deep)' }}
                  >
                    补漏：{t} → 打开 3 分钟微课
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Paper Sections */}
      {paper && !loading && (
        <div className="space-y-6">
          <div className="flex items-center justify-between px-1">
            <h2 className="text-lg font-bold text-[var(--text)]" style={{ fontFamily: 'var(--font-display)' }}>
              {paper.title}
            </h2>
            <span className="text-xs text-[var(--text-muted)] font-mono tabular-nums">
              共 {paper.sections.length} 个大题
            </span>
          </div>

          {paper.sections.map((sec, sIdx) => {
            const hasElectiveRule = sec.questions.length > sec.required_count;
            const answeredCount = sectionAnsweredCount(sec.questions);
            const limitReached = answeredCount >= sec.required_count;

            return (
              <div
                key={sec.name + sIdx}
                className="rounded-[22px] border border-[var(--line)] bg-[var(--surface)] p-6 shadow-[var(--shadow-1)] space-y-4"
              >
                <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-[var(--line)]">
                  <div>
                    <h3 className="font-bold text-[var(--text)]">{sec.name}</h3>
                    <p className="text-xs text-[var(--text-muted)] mt-0.5 font-mono tabular-nums">
                      每题 {sec.points_each} 分 · 需作答 {sec.required_count} / {sec.questions.length} 题
                    </p>
                  </div>
                  <span
                    className="px-3 py-1 rounded-full text-xs font-mono tabular-nums font-semibold"
                    style={
                      limitReached
                        ? { background: 'var(--dio-mint-tint)', color: 'var(--dio-mint-deep)' }
                        : { background: 'var(--bg-alt)', color: 'var(--text-secondary)' }
                    }
                  >
                    已选答 {answeredCount} / {sec.required_count}
                  </span>
                </div>

                {hasElectiveRule && (
                  <div
                    className="p-3.5 rounded-2xl border text-xs flex items-start gap-2"
                    style={{ background: 'var(--dio-amber-tint)', borderColor: 'var(--dio-amber-deep)', color: 'var(--dio-amber-deep)' }}
                  >
                    <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5" />
                    <div>
                      <strong>真题选做防雷拦截已开启：</strong>本大题共 {sec.questions.length} 题，考场规定仅需选做{' '}
                      <strong>{sec.required_count}</strong> 题（严禁全做，多做无效且可能只批前 {sec.required_count} 题）。选满{' '}
                      {sec.required_count} 题后其余题目将自动锁定；如需更换请先清空已选题目。
                    </div>
                  </div>
                )}

                <div className="space-y-4">
                  {sec.questions.map((q, qIdx) => {
                    const val = answers[q.id];
                    const answeredThis = isAnswered(val);
                    const locked = !examResults && hasElectiveRule && limitReached && !answeredThis;
                    const res = resultById.get(q.id);
                    const sg = selfGradedMap[q.id];

                    return (
                      <div
                        key={q.id}
                        className={`p-4 rounded-2xl border transition ${
                          locked
                            ? 'opacity-55 bg-[var(--bg-alt)] border-[var(--line)]'
                            : 'bg-[var(--bg-soft)] border-[var(--line)]'
                        }`}
                      >
                        <div className="flex items-start justify-between gap-2 mb-2">
                          <div className="flex items-center gap-2 text-xs text-[var(--text-muted)]">
                            <span className="font-mono font-bold" style={{ color: 'var(--zone-deep)' }}>
                              #{qIdx + 1}
                            </span>
                            <span className="px-2 py-0.5 rounded-full bg-[var(--surface)] border border-[var(--line)]">{q.topic}</span>
                            <span className="px-2 py-0.5 rounded-full bg-[var(--surface)] border border-[var(--line)]">{q.source.kind}</span>
                          </div>
                          {locked && (
                            <span className="inline-flex items-center gap-1 text-xs font-medium" style={{ color: 'var(--dio-amber-deep)' }}>
                              <Lock className="w-3.5 h-3.5" />
                              已达本大题选做上限
                            </span>
                          )}
                          {answeredThis && !examResults && hasElectiveRule && (
                            <button
                              type="button"
                              onClick={() => setQuestionAnswer(q, sec.questions, sec.required_count, '')}
                              className="text-xs text-[var(--text-muted)] hover:underline cursor-pointer"
                            >
                              清空改选他题
                            </button>
                          )}
                        </div>

                        <div className="text-sm text-[var(--text)] leading-relaxed mb-3">
                          <MathText text={q.prompt} glossary={glossary} />
                        </div>

                        {(q.type === 'choice' || q.type === 'judge') && q.options && (
                          <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
                            {q.options.map((opt, oIdx) => {
                              const selected = val === oIdx;
                              const isCorrectOpt = res && !res.needs_self_grade && res.answer_index === oIdx;
                              const isWrongSelected = res && !res.needs_self_grade && selected && !res.is_correct;
                              return (
                                <button
                                  key={oIdx}
                                  type="button"
                                  disabled={locked || !!examResults}
                                  onClick={() => setQuestionAnswer(q, sec.questions, sec.required_count, oIdx)}
                                  className="text-left px-3.5 py-2.5 rounded-xl border text-sm transition cursor-pointer"
                                  style={
                                    isCorrectOpt
                                      ? { borderColor: 'var(--dio-mint-deep)', background: 'var(--dio-mint-tint)', color: 'var(--dio-mint-deep)', fontWeight: 600 }
                                      : isWrongSelected
                                      ? { borderColor: 'var(--dio-coral-deep)', background: 'var(--dio-coral-tint)', color: 'var(--dio-coral-deep)' }
                                      : selected
                                      ? { borderColor: 'var(--zone-deep)', background: 'var(--zone-tint)', color: 'var(--zone-deep)', fontWeight: 600 }
                                      : { borderColor: 'var(--line-mid)', background: 'var(--surface)', color: 'var(--text)' }
                                  }
                                >
                                  <span className="font-mono mr-2">{String.fromCharCode(65 + oIdx)}.</span>
                                  <MathText text={opt} glossary={glossary} />
                                </button>
                              );
                            })}
                          </div>
                        )}

                        {q.type === 'fill' && (
                          <input
                            type="text"
                            disabled={locked || !!examResults}
                            value={typeof val === 'string' ? val : ''}
                            onChange={(e) => setQuestionAnswer(q, sec.questions, sec.required_count, e.target.value)}
                            placeholder={locked ? '已选满，清空其他题后可作答' : '输入填空答案...'}
                            className="w-full px-3.5 py-2.5 rounded-xl border border-[var(--line-mid)] bg-[var(--surface)] text-sm text-[var(--text)] focus:outline-none focus:border-[var(--zone-deep)]"
                          />
                        )}

                        {q.type === 'short' && (
                          <textarea
                            rows={3}
                            disabled={locked || !!examResults}
                            value={typeof val === 'string' ? val : ''}
                            onChange={(e) => setQuestionAnswer(q, sec.questions, sec.required_count, e.target.value)}
                            placeholder={locked ? '已选满，清空其他题后可作答' : '按采分点分条作答...'}
                            className="w-full px-3.5 py-2.5 rounded-xl border border-[var(--line-mid)] bg-[var(--surface)] text-sm text-[var(--text)] focus:outline-none focus:border-[var(--zone-deep)]"
                          />
                        )}

                        {res && (
                          <div className="mt-3 pt-3 border-t border-[var(--line)] space-y-2 text-xs">
                            {!res.needs_self_grade ? (
                              <div className="flex items-center gap-2 font-semibold">
                                {res.is_correct ? (
                                  <span className="flex items-center gap-1" style={{ color: 'var(--dio-mint-deep)' }}>
                                    <CheckCircle2 className="w-4 h-4" /> 回答正确
                                  </span>
                                ) : (
                                  <span className="flex items-center gap-1" style={{ color: 'var(--dio-coral-deep)' }}>
                                    <XCircle className="w-4 h-4" /> 回答错误（已自动加入错题队列）
                                  </span>
                                )}
                              </div>
                            ) : (
                              <div className="space-y-2 bg-[var(--surface)] p-3.5 rounded-xl border border-[var(--line)]">
                                <div className="font-semibold text-[var(--text)]">参考答案：</div>
                                <div className="text-[var(--text-secondary)] leading-relaxed">
                                  <MathText text={res.reference_answer || ''} glossary={glossary} />
                                </div>
                                {res.rubric && res.rubric.length > 0 && (
                                  <div className="space-y-1.5 pt-2">
                                    <div className="font-semibold" style={{ color: 'var(--zone-deep)' }}>
                                      请勾选你答对的采分点：
                                    </div>
                                    {res.rubric.map((pt: string, idx: number) => {
                                      const checked = (selfChecks[q.id] || []).includes(idx);
                                      return (
                                        <label key={idx} className="flex items-start gap-2 cursor-pointer">
                                          <input
                                            type="checkbox"
                                            disabled={!!sg}
                                            checked={checked}
                                            onChange={(e) => {
                                              const prev = selfChecks[q.id] || [];
                                              const next = e.target.checked
                                                ? [...prev, idx]
                                                : prev.filter((i) => i !== idx);
                                              setSelfChecks((m) => ({ ...m, [q.id]: next }));
                                            }}
                                            className="mt-0.5"
                                          />
                                          <span className="text-[var(--text-secondary)]">
                                            <MathText text={pt} glossary={glossary} />
                                          </span>
                                        </label>
                                      );
                                    })}
                                    {!sg ? (
                                      <button
                                        type="button"
                                        onClick={() => handleSelfGradeSubmit(q.id, String(val || ''))}
                                        className="dh-btn dh-btn-accent !min-h-[34px] !px-4 !text-xs mt-2"
                                      >
                                        确认自评计分
                                      </button>
                                    ) : (
                                      <div className="font-semibold" style={{ color: 'var(--dio-mint-deep)' }}>
                                        已保存自评：{sg.score} / {sg.max_score} 分
                                      </div>
                                    )}
                                  </div>
                                )}
                              </div>
                            )}
                            {res.explanation && (
                              <div className="text-[var(--text-secondary)] leading-relaxed">
                                <strong className="text-[var(--text)]">解析：</strong>
                                <MathText text={res.explanation} glossary={glossary} />
                              </div>
                            )}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            );
          })}

          {!examResults && (
            <div className="flex justify-end">
              <button
                type="button"
                onClick={handleSubmitExam}
                disabled={submitting}
                className="dh-btn dh-btn-accent !min-h-[48px] !px-8"
              >
                {submitting ? '正在批改...' : '交卷并自动评分'}
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
