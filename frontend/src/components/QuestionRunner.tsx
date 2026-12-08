import React, { useEffect, useState } from 'react';
import { Bot, CheckCircle2, XCircle, Sparkles, ArrowRight, RefreshCw, BookOpen } from 'lucide-react';
import type { AiGradeResult, GlossaryTerm, MicroLesson, Question, SubmitResult } from '../types';
import { api } from '../api';
import { MathText } from './MathText';
import { useToast } from './Toast';

interface QuestionRunnerProps {
  question: Question | null;
  glossary: GlossaryTerm[];
  mode: 'learn' | 'practice' | 'review' | 'blind';
  onCompleted?: () => void;
  onNext?: () => void;
  onSwitchQuestion?: (q: Question) => void;
  onOpenLesson?: (course: string, topic: string) => void;
}

const TYPE_LABEL: Record<string, string> = {
  choice: '单选题',
  judge: '判断题',
  fill: '填空题',
  short: '简答 / 计算 / 论述',
};

export const QuestionRunner: React.FC<QuestionRunnerProps> = ({
  question,
  glossary,
  mode,
  onCompleted,
  onNext,
  onSwitchQuestion,
  onOpenLesson,
}) => {
  const toast = useToast();
  const [selectedIdx, setSelectedIdx] = useState<number | null>(null);
  const [textAns, setTextAns] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [aiGrading, setAiGrading] = useState(false);
  const [aiGrade, setAiGrade] = useState<AiGradeResult | null>(null);
  const [srsSaved, setSrsSaved] = useState<string>('');
  const [result, setResult] = useState<SubmitResult | null>(null);
  const [checkedRubric, setCheckedRubric] = useState<number[]>([]);
  const [selfGraded, setSelfGraded] = useState<{ score: number; max_score: number; is_correct: boolean; micro_lesson?: MicroLesson | null; mastery_status: string } | null>(null);
  const [variantMsg, setVariantMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => {
    setSelectedIdx(null);
    setTextAns('');
    setResult(null);
    setCheckedRubric([]);
    setSelfGraded(null);
    setVariantMsg(null);
    setErr(null);
    setAiGrade(null);
    setSrsSaved('');
  }, [question?.id]);

  const handleAiGrade = async () => {
    if (!question || !textAns.trim()) {
      toast('请先在作答框输入你的回答，再让 Gemini 批改', 'warn');
      return;
    }
    setAiGrading(true);
    try {
      const res = await api.aiGrade({ question_id: question.id, user_answer: textAns });
      setAiGrade(res);
      if (res.matched_indices.length > 0) {
        setCheckedRubric(res.matched_indices);
      }
      toast(`Gemini 批改完成：预估命中 ${res.score}/${res.max_score} 条采分点`, 'ok');
    } catch (e: any) {
      toast(e.message || 'AI 批改失败，请先在右下角 Gemini 助教设置中填 API Key', 'warn');
    } finally {
      setAiGrading(false);
    }
  };

  const handleSrsRate = async (rating: 1 | 2 | 3 | 4, label: string) => {
    if (!question) return;
    try {
      await api.reviewSrs('question', question.id, rating);
      setSrsSaved(label);
      toast(`已加入遗忘曲线：${label}`, 'ok');
    } catch {}
  };

  const handleSubmit = async () => {
    if (!question || submitting || result) return;
    const ans = question.type === 'choice' || question.type === 'judge' ? selectedIdx : textAns.trim();
    if (ans === null || ans === '') {
      setErr(question.type === 'short' ? '请先写下你的作答要点（哪怕只写关键词）再对答案' : '请先作答再提交');
      return;
    }
    setErr(null);
    setSubmitting(true);
    try {
      const res = await api.submitAnswer({ question_id: question.id, answer: ans, mode });
      setResult(res);
      if (!res.needs_self_grade && onCompleted) {
        onCompleted();
      }
    } catch (e: any) {
      setErr(e?.message || '提交失败');
    } finally {
      setSubmitting(false);
    }
  };

  const handleSelfGrade = async () => {
    if (!question || !result || selfGraded) return;
    setSubmitting(true);
    try {
      const sg = await api.selfGrade({
        question_id: question.id,
        checked_indices: checkedRubric,
        mode,
        user_answer: textAns,
      });
      setSelfGraded(sg);
      if (onCompleted) onCompleted();
    } catch (e: any) {
      setErr(e?.message || '自评保存失败');
    } finally {
      setSubmitting(false);
    }
  };

  const handleVariant = async () => {
    if (!question || !onSwitchQuestion) return;
    try {
      const res = await api.getVariant(question.course, question.topic, question.id);
      if (res.question) {
        onSwitchQuestion(res.question);
      } else {
        setVariantMsg('该主题暂无其他未做变式题，可点击“下一题”继续。');
      }
    } catch (e: any) {
      setErr(e?.message || '抽取变式题失败');
    }
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA') {
        if (e.key === 'Enter' && tag === 'INPUT' && !result) {
          e.preventDefault();
          handleSubmit();
        }
        return;
      }
      if (!question) return;
      if (!result && (question.type === 'choice' || question.type === 'judge') && question.options) {
        const idx = ['1', '2', '3', '4'].indexOf(e.key);
        if (idx >= 0 && idx < question.options.length) {
          setSelectedIdx(idx);
        }
      }
      if (e.key === 'Enter' && !result) {
        e.preventDefault();
        handleSubmit();
      } else if ((e.key === 'n' || e.key === 'N') && (result && (!result.needs_self_grade || selfGraded)) && onNext) {
        e.preventDefault();
        onNext();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  if (!question) {
    return (
      <div className="rounded-xl border border-[var(--border-soft)] bg-[var(--bg-card)] p-8 text-center text-sm text-[var(--text-muted)]">
        当前范围暂无待练题目，请切换科目、主题或进入“题库管理”导入新题。
      </div>
    );
  }

  const remedialLesson = result?.micro_lesson || selfGraded?.micro_lesson;
  const finished = Boolean(result && (!result.needs_self_grade || selfGraded));

  return (
    <div className="rounded-xl border border-[var(--border-soft)] bg-[var(--bg-card)] p-5 shadow-sm space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="px-2 py-0.5 rounded font-semibold bg-[var(--accent-blue-soft)] text-[var(--accent-blue)]">
            {question.course}
          </span>
          <span className="px-2 py-0.5 rounded bg-[var(--bg-subtle)] text-[var(--text-ink)] font-medium">
            {question.topic}
          </span>
          <span className="px-2 py-0.5 rounded border border-[var(--border-soft)] text-[var(--text-muted)]">
            {TYPE_LABEL[question.type] || question.type}
          </span>
          {question.blind_test && (
            <span className="px-2 py-0.5 rounded bg-[var(--accent-amber-soft)] text-[var(--accent-amber)] font-semibold">
              15% 盲测独立题
            </span>
          )}
        </div>
        <div className="text-[var(--text-muted)] font-mono">
          {question.id} · {question.source.kind}
        </div>
      </div>

      <div className="text-[15px] leading-relaxed font-medium text-[var(--text-ink)]">
        <MathText text={question.prompt} glossary={glossary} />
      </div>

      {(question.type === 'choice' || question.type === 'judge') && question.options && (
        <div className="space-y-2">
          {question.options.map((opt, idx) => {
            const isSel = selectedIdx === idx;
            const isCorrectOpt = result && result.answer_index === idx;
            const isWrongSel = result && isSel && result.answer_index !== idx;
            let cls = 'border-[var(--border-soft)] bg-[var(--bg-paper)] hover:border-[var(--accent-blue)]';
            if (isCorrectOpt) cls = 'border-[var(--accent-emerald)] bg-[var(--accent-emerald-soft)] text-[var(--accent-emerald)] font-semibold';
            else if (isWrongSel) cls = 'border-[var(--accent-terra)] bg-[var(--accent-terra-soft)] text-[var(--accent-terra)]';
            else if (isSel) cls = 'border-[var(--accent-blue)] bg-[var(--accent-blue-soft)] text-[var(--accent-blue)] font-medium';

            return (
              <button
                key={idx}
                type="button"
                disabled={Boolean(result)}
                onClick={() => setSelectedIdx(idx)}
                className={`w-full text-left px-3.5 py-2.5 rounded-lg border text-sm flex items-start gap-2.5 transition-colors cursor-pointer disabled:cursor-default ${cls}`}
              >
                <span className="font-mono text-xs px-1.5 py-0.5 rounded border border-current/25 shrink-0 mt-0.5">
                  {String.fromCharCode(65 + idx)}
                </span>
                <span className="flex-1"><MathText text={opt} glossary={glossary} /></span>
              </button>
            );
          })}
        </div>
      )}

      {question.type === 'fill' && (
        <input
          type="text"
          disabled={Boolean(result)}
          value={textAns}
          onChange={(e) => setTextAns(e.target.value)}
          placeholder="输入填空答案（支持同义词，按 Enter 提交）"
          className="w-full px-3.5 py-2.5 rounded-lg border border-[var(--border-soft)] bg-[var(--bg-paper)] text-sm focus:outline-none focus:border-[var(--accent-blue)]"
        />
      )}

      {question.type === 'short' && (
        <textarea
          rows={4}
          disabled={Boolean(result)}
          value={textAns}
          onChange={(e) => setTextAns(e.target.value)}
          placeholder="先写下你的核心作答骨架或计算步骤，提交后对照逐条评分点自评..."
          className="w-full px-3.5 py-2.5 rounded-lg border border-[var(--border-soft)] bg-[var(--bg-paper)] text-sm focus:outline-none focus:border-[var(--accent-blue)]"
        />
      )}

      {err && <div className="text-xs text-[var(--accent-terra)]">{err}</div>}

      {!result && (
        <div className="flex items-center justify-between pt-1">
          <span className="text-xs text-[var(--text-muted)]">快捷键：1-4 选答案 · Enter 提交</span>
          <button
            type="button"
            disabled={submitting}
            onClick={handleSubmit}
            className="px-4 py-2 rounded-lg bg-[var(--accent-blue)] text-white text-sm font-medium hover:opacity-90 cursor-pointer disabled:opacity-50"
          >
            {submitting ? '提交中...' : '提交作答'}
          </button>
        </div>
      )}

      {result && (
        <div className="space-y-3 pt-2 border-t border-[var(--border-soft)]">
          {!result.needs_self_grade && (
            <div className={`p-3 rounded-lg flex items-center justify-between gap-2 text-sm font-semibold ${result.is_correct ? 'bg-[var(--accent-emerald-soft)] text-[var(--accent-emerald)]' : 'bg-[var(--accent-terra-soft)] text-[var(--accent-terra)]'}`}>
              <span className="flex items-center gap-2">
                {result.is_correct ? <CheckCircle2 className="w-4 h-4" /> : <XCircle className="w-4 h-4" />}
                {result.is_correct ? '回答正确！' : `回答有误${result.reference_answer ? `（参考答案：${result.reference_answer}）` : ''}`}
              </span>
              {result.mastery_status && (
                <span className="text-xs font-normal px-2 py-0.5 rounded bg-white/50 dark:bg-black/20">
                  考点状态：{result.mastery_status === 'mastered' ? '暂时掌握' : result.mastery_status === 'practicing' ? '待隔天复测' : '需补漏'}
                </span>
              )}
            </div>
          )}

          {result.needs_self_grade && (
            <div className="rounded-lg border border-[var(--border-soft)] bg-[var(--bg-paper)] p-4 space-y-3">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold px-2 py-0.5 rounded bg-[var(--accent-blue-soft)] text-[var(--accent-blue)]">
                  主观题逐条自评（每踩中 1 条计 1 分）
                </span>
                {selfGraded && (
                  <span className={`text-xs font-bold tabular-nums ${selfGraded.is_correct ? 'text-[var(--accent-emerald)]' : 'text-[var(--accent-terra)]'}`}>
                    自评得分：{selfGraded.score} / {selfGraded.max_score} {selfGraded.is_correct ? '（全点命中）' : '（已入错题回炉）'}
                  </span>
                )}
              </div>

              <div className="text-sm">
                <div className="font-semibold text-xs text-[var(--text-muted)] mb-1">标准参考答案：</div>
                <div className="p-2.5 rounded bg-[var(--bg-card)] border border-[var(--border-soft)]">
                  <MathText text={result.reference_answer || ''} glossary={glossary} />
                </div>
              </div>

              {result.calc_steps && result.calc_steps.length > 0 && (
                <div className="text-xs space-y-1 bg-[var(--bg-card)] p-2.5 rounded border border-[var(--border-soft)]">
                  <div className="font-semibold text-[var(--text-muted)]">计算推导步骤：</div>
                  {result.calc_steps.map((st, i) => (
                    <div key={i} className="tabular-nums"><MathText text={`${i + 1}. ${st}`} glossary={glossary} /></div>
                  ))}
                </div>
              )}

              {result.rubric && result.rubric.length > 0 && (
                <div className="space-y-1.5">
                  <div className="text-xs font-semibold text-[var(--text-muted)]">请勾选你实际答到的采分点：</div>
                  {result.rubric.map((pt, i) => {
                    const checked = checkedRubric.includes(i);
                    return (
                      <label key={i} className={`flex items-start gap-2 p-2 rounded border text-xs cursor-pointer ${checked ? 'border-[var(--accent-emerald)] bg-[var(--accent-emerald-soft)]' : 'border-[var(--border-soft)] bg-[var(--bg-card)]'}`}>
                        <input
                          type="checkbox"
                          disabled={Boolean(selfGraded)}
                          checked={checked}
                          onChange={() =>
                            setCheckedRubric((prev) => (prev.includes(i) ? prev.filter((x) => x !== i) : [...prev, i]))
                          }
                          className="mt-0.5 accent-[var(--accent-emerald)]"
                        />
                        <span><MathText text={pt} glossary={glossary} /></span>
                      </label>
                    );
                  })}
                </div>
              )}

              {result.accepted_synonyms && result.accepted_synonyms.length > 0 && (
                <div className="text-xs text-[var(--text-muted)]">
                  <strong>可接受同义表述：</strong>{result.accepted_synonyms.join('；')}
                </div>
              )}

              {!selfGraded && (
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    disabled={submitting}
                    onClick={handleSelfGrade}
                    className="px-4 py-2 rounded-full bg-[var(--accent-emerald)] text-white text-xs font-semibold hover:opacity-90 cursor-pointer"
                  >
                    确认自评并记录进度
                  </button>
                  <button
                    type="button"
                    disabled={aiGrading}
                    onClick={handleAiGrade}
                    className="px-4 py-2 rounded-full border text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
                    style={{ background: 'var(--dio-mint-tint)', borderColor: 'var(--dio-mint-deep)', color: 'var(--dio-mint-deep)' }}
                  >
                    <Bot className="w-3.5 h-3.5" />
                    {aiGrading ? 'Gemini 批改中...' : '✨ 让 Gemini 按采分点批改'}
                  </button>
                </div>
              )}

              {aiGrade && (
                <div className="p-3 rounded-xl border text-xs space-y-1.5 animate-rise" style={{ background: 'var(--dio-mint-tint)', borderColor: 'var(--dio-mint-deep)' }}>
                  <div className="font-bold" style={{ color: 'var(--dio-mint-deep)' }}>
                    Gemini 智能批改（预估 {aiGrade.score} / {aiGrade.max_score} · 已自动勾选命中项）
                  </div>
                  <div className="text-[var(--text)]">{aiGrade.feedback}</div>
                  {aiGrade.missing_keywords.length > 0 && (
                    <div style={{ color: 'var(--dio-coral-deep)' }}>
                      <strong>漏掉的关键词：</strong>{aiGrade.missing_keywords.join('、')}
                    </div>
                  )}
                  {aiGrade.upgrade_sentence && (
                    <div className="text-[var(--text-secondary)]">
                      <strong>满分补句建议：</strong>{aiGrade.upgrade_sentence}
                    </div>
                  )}
                </div>
              )}
            </div>
          )}

          <div className="p-3 rounded-lg bg-[var(--bg-paper)] border border-[var(--border-soft)] text-xs space-y-2">
            <div><strong>解析：</strong><MathText text={result.explanation} glossary={glossary} /></div>
            <div className="text-[var(--text-muted)]"><strong>出处：</strong>{result.source.kind} · {result.source.reference}</div>
            <div className="pt-2 border-t border-[var(--border-soft)] flex flex-wrap items-center justify-between gap-2">
              <span className="text-[11px] text-[var(--text-muted)]">
                SM-2 遗忘曲线记忆调度：{srsSaved ? `已标记「${srsSaved}」` : '按掌握手感排期复查'}
              </span>
              <div className="flex flex-wrap gap-1">
                {([
                  [1, '重来 10m'],
                  [2, '模糊 1天'],
                  [3, '熟练 3天'],
                  [4, '秒杀 7天'],
                ] as const).map(([r, lbl]) => (
                  <button
                    key={r}
                    type="button"
                    onClick={() => handleSrsRate(r, lbl)}
                    className="px-2.5 py-0.5 rounded-full text-[11px] border border-[var(--line-mid)] bg-[var(--surface)] hover:border-[var(--zone-deep)] cursor-pointer"
                  >
                    {lbl}
                  </button>
                ))}
              </div>
            </div>
          </div>

          {remedialLesson && (
            <div className="p-3.5 rounded-lg border border-[var(--accent-amber)] bg-[var(--accent-amber-soft)]/50 text-xs space-y-2">
              <div className="flex items-center justify-between">
                <span className="font-bold text-[var(--accent-amber)] flex items-center gap-1.5">
                  <Sparkles className="w-4 h-4" /> 微课精准补漏：{remedialLesson.topic}
                </span>
                {onOpenLesson && (
                  <button
                    type="button"
                    onClick={() => onOpenLesson(remedialLesson.course, remedialLesson.topic)}
                    className="inline-flex items-center gap-1 text-[var(--accent-blue)] hover:underline cursor-pointer"
                  >
                    <BookOpen className="w-3.5 h-3.5" /> 打开完整微课卡
                  </button>
                )}
              </div>
              <div>{remedialLesson.plain_summary}</div>
              <div className="text-[var(--text-muted)]"><strong>万能骨架：</strong>{remedialLesson.exam_template}</div>
            </div>
          )}

          {variantMsg && <div className="text-xs text-[var(--text-muted)]">{variantMsg}</div>}

          {finished && (
            <div className="flex flex-wrap items-center justify-end gap-2 pt-1">
              {onSwitchQuestion && !question.blind_test && (
                <button
                  type="button"
                  onClick={handleVariant}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[var(--border-soft)] bg-[var(--bg-paper)] hover:border-[var(--accent-blue)] text-xs font-medium cursor-pointer"
                >
                  <RefreshCw className="w-3.5 h-3.5" /> 换同主题变式题验证
                </button>
              )}
              {onNext && (
                <button
                  type="button"
                  onClick={onNext}
                  className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded-lg bg-[var(--accent-blue)] text-white text-xs font-medium hover:opacity-90 cursor-pointer"
                >
                  下一题 (N) <ArrowRight className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
};
