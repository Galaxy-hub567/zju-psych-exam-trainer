import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowRight,
  BookOpen,
  Calendar,
  Check,
  ChevronDown,
  ChevronUp,
  Clock,
  FileCheck2,
  FolderPlus,
  Mic,
  Pause,
  Play,
  RotateCcw,
  Timer,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { api } from '../api';
import { useToast } from '../components/Toast';
import type {
  CourseItem,
  CourseName,
  LastStudyPosition,
  LectureTranscriptMeta,
  MicroLesson,
  OverviewData,
  PastExamsPayload,
  SrsDueData,
} from '../types';
import { ambientAudio, type AmbientSoundKind } from '../utils/ambientAudio';

interface DashboardViewProps {
  courses: CourseItem[];
  activeCourse: CourseName;
  overview: OverviewData | null;
  lessons: MicroLesson[];
  transcripts?: LectureTranscriptMeta[];
  pastExams?: PastExamsPayload | null;
  srsDue?: SrsDueData | null;
  starsCount?: number;
  videosCount?: number;
  lastPosition?: LastStudyPosition | null;
  activeSemester?: string;
  onSelectCourse?: (c: CourseName) => void;
  onResumeLast?: () => void;
  onGoLearn: (course: string, topic: string) => void;
  onGoTranscript?: (id: string) => void;
  onGoPastExams: (course: CourseName, archiveId?: string, subTab?: 'papers' | 'drill' | 'ranking') => void;
  onGoCheatSheet: () => void;
  onGoReview: () => void;
  onGoExam: (course: string, kind: 'past' | 'blind') => void;
  onGoGlossary: () => void;
  onGoStudio: () => void;
  onRefresh: () => void;
}

const DAY_PLAN = Array.from({ length: 20 }, (_, i) => {
  const day = i + 1;
  if (day <= 7) return { day, phase: 'Phase 1 · 认知心理学', course: '认知心理学' as CourseName };
  if (day <= 13) return { day, phase: 'Phase 2 · 发展心理学', course: '发展心理学' as CourseName };
  if (day <= 17) return { day, phase: 'Phase 3 · 心理测量', course: '心理测量' as CourseName };
  return {
    day,
    phase: 'Phase 4 · 仿真模考与盲测',
    course: (day === 18 ? '认知心理学' : day === 19 ? '发展心理学' : '心理测量') as CourseName,
  };
});

function accentDot(accent?: string): string {
  if (accent === 'coral') return 'var(--dio-coral)';
  if (accent === 'sky') return 'var(--dio-sky)';
  if (accent === 'amber') return 'var(--dio-amber)';
  if (accent === 'rose') return 'var(--dio-rose)';
  return 'var(--dio-mint)';
}

export const DashboardView: React.FC<DashboardViewProps> = ({
  courses,
  activeCourse,
  overview,
  lessons,
  transcripts = [],
  pastExams,
  srsDue,
  lastPosition,
  onSelectCourse,
  onResumeLast,
  onGoLearn,
  onGoTranscript,
  onGoPastExams,
  onGoCheatSheet,
  onGoReview,
  onGoExam,
  onGoGlossary,
  onGoStudio,
  onRefresh,
}) => {
  const toast = useToast();
  const [budgetMin, setBudgetMin] = useState<15 | 30 | 60>(30);
  const [showSprintPlan, setShowSprintPlan] = useState(false);
  const [selectedDay, setSelectedDay] = useState(1);

  // Quiet Focus Timer
  const [secondsLeft, setSecondsLeft] = useState(30 * 60);
  const [timerRunning, setTimerRunning] = useState(false);
  const [ambient, setAmbient] = useState<AmbientSoundKind>(() => ambientAudio.getCurrent());

  useEffect(() => {
    return () => {
      ambientAudio.stop();
    };
  }, []);

  useEffect(() => {
    if (!timerRunning) return;
    const t = window.setInterval(() => {
      setSecondsLeft((s) => {
        if (s <= 1) {
          setTimerRunning(false);
          toast('专注时段完成，建议合上答案做 1 轮主动回忆', 'ok');
          return 0;
        }
        return s - 1;
      });
    }, 1000);
    return () => window.clearInterval(t);
  }, [timerRunning, toast]);

  const switchAmbient = (kind: AmbientSoundKind) => {
    setAmbient(kind);
    ambientAudio.play(kind);
  };

  const courseLessons = useMemo(
    () => lessons.filter((l) => l.course === activeCourse),
    [lessons, activeCourse]
  );

  const courseHeatmap = useMemo(
    () => (overview?.topic_heatmap || []).filter((h) => h.course === activeCourse),
    [overview, activeCourse]
  );

  // Determine the single clearest "Next Step" recommendation
  const nextRecommendation = useMemo(() => {
    if (lastPosition && lastPosition.course === activeCourse) {
      const linkedTr = transcripts.find(
        (t) => t.id === lastPosition.transcriptId || (t.course === activeCourse && (t.topic === lastPosition.topic || t.topics.includes(lastPosition.topic)))
      );
      return {
        isResume: true,
        title: lastPosition.kind === 'transcript' && lastPosition.transcriptTitle
          ? `继续阅读：${lastPosition.transcriptTitle}`
          : `继续：${lastPosition.topic || courseLessons[0]?.topic || activeCourse}`,
        reason: lastPosition.sectionHeading
          ? `上次停留在「${lastPosition.sectionHeading}」`
          : `接续上次在《${lastPosition.course}》的学习进度`,
        estMin: Math.min(budgetMin, 12),
        topic: lastPosition.topic || courseLessons[0]?.topic || '',
        transcriptId: linkedTr?.id,
      };
    }

    const needsReview = courseHeatmap.find((h) => h.status === 'needs_review');
    if (needsReview) {
      const linkedTr = transcripts.find((t) => t.course === activeCourse && (t.topic === needsReview.topic || t.topics.includes(needsReview.topic)));
      return {
        isResume: false,
        title: `优先补弱：${needsReview.topic}`,
        reason: `存在 ${needsReview.wrong_due} 道待订正错题 · 建议先看机制与原话再做变式`,
        estMin: Math.min(budgetMin, 15),
        topic: needsReview.topic,
        transcriptId: linkedTr?.id,
      };
    }

    const firstUnseen = courseHeatmap.find((h) => h.status === 'unseen') || courseHeatmap[0];
    const topic = firstUnseen?.topic || courseLessons[0]?.topic || '';
    const linkedTr = transcripts.find((t) => t.course === activeCourse && (t.topic === topic || t.topics.includes(topic)));
    return {
      isResume: false,
      title: topic ? `开始推进：${topic}` : `进入《${activeCourse}》开始学习`,
      reason: firstUnseen ? `考纲优先级 ${firstUnseen.exam_priority || '核心'} · 尚未完成首轮掌握` : '从第一章核心机制与课堂原话起步',
      estMin: Math.min(budgetMin, 15),
      topic,
      transcriptId: linkedTr?.id,
    };
  }, [lastPosition, activeCourse, courseHeatmap, courseLessons, transcripts, budgetMin]);

  const activeStat = overview?.courses.find((c) => c.course === activeCourse);
  const wrongDue = overview?.total_wrong_due || 0;
  const cardDue = srsDue?.counts.glossary || 0;
  const totalDue = wrongDue + cardDue;

  // Dynamic Today Plan items adapted to selected time budget
  const todayTasks = useMemo(() => {
    const list: { id: string; title: string; meta: string; badge: string; run: () => void }[] = [];
    if (nextRecommendation.topic) {
      list.push({
        id: 't-lesson',
        title: `看懂机制并关答案回忆：${nextRecommendation.topic}`,
        meta: '3 分钟微课 + 易混对比 + 主动回忆自检',
        badge: '8 分钟',
        run: () => onGoLearn(activeCourse, nextRecommendation.topic),
      });
    }
    if (totalDue > 0) {
      list.push({
        id: 't-review',
        title: `清空到期复习队列（${totalDue} 项）`,
        meta: `${wrongDue} 道错题回炉 · ${cardDue} 张双语词卡`,
        badge: `${Math.min(10, Math.max(4, totalDue * 2))} 分钟`,
        run: onGoReview,
      });
    }
    if (budgetMin >= 30 && nextRecommendation.transcriptId && onGoTranscript) {
      list.push({
        id: 't-transcript',
        title: `对照课堂精校原文核实老师口风`,
        meta: '查本章节原声精校讲义 · 支持划线制卡与课件并列对照',
        badge: '10 分钟',
        run: () => onGoTranscript(nextRecommendation.transcriptId!),
      });
    }
    if (budgetMin >= 60) {
      list.push({
        id: 't-exam',
        title: `《${activeCourse}》历年原卷查证 / 定时模拟演练`,
        meta: `覆盖 ${pastExams?.stats.archive_count || 0} 份原卷档案与隔离盲测`,
        badge: '25 分钟',
        run: () => onGoExam(activeCourse, 'past'),
      });
    }
    return list;
  }, [nextRecommendation, totalDue, wrongDue, cardDue, budgetMin, activeCourse, onGoLearn, onGoReview, onGoTranscript, onGoExam, pastExams]);

  // 20-Day Sprint checklist state
  const planSet = useMemo(() => {
    const s = new Set<string>();
    for (const p of overview?.plan_progress || []) {
      if (p.done) s.add(`${p.day_num}-${p.slot_idx}`);
    }
    return s;
  }, [overview]);

  const curDayMeta = DAY_PLAN.find((d) => d.day === selectedDay) || DAY_PLAN[0];
  const dayLessons = lessons.filter((l) => l.day_assigned === selectedDay);

  const toggleSlot = async (day: number, slot: number) => {
    const cur = planSet.has(`${day}-${slot}`);
    try {
      await api.togglePlan(day, slot, !cur);
      onRefresh();
    } catch {}
  };

  const mm = String(Math.floor(secondsLeft / 60)).padStart(2, '0');
  const ss = String(secondsLeft % 60).padStart(2, '0');

  return (
    <div className="space-y-6">
      {/* Top 2-Column Action-First Workspace */}
      <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_310px] gap-5 items-start">
        {/* LEFT: Primary Single-Focus "Next Study Step" Card + Budgeted Schedule */}
        <div className="space-y-5">
          {/* Primary Focus Card (Single Dominant Action on Page) */}
          <section className="studio-panel p-6 space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[var(--text-muted)]">
              <div className="inline-flex items-center gap-2">
                <span className="w-2 h-2 rounded-full" style={{ background: 'var(--zone)' }} />
                <span className="font-semibold text-[var(--text-secondary)]">{activeCourse}</span>
                <span>·</span>
                <span>下一步最优先任务</span>
              </div>
              <span className="inline-flex items-center gap-1 font-mono tabular-nums">
                <Clock className="w-3.5 h-3.5" /> 约 {nextRecommendation.estMin} 分钟完成一轮
              </span>
            </div>

            <div className="space-y-1.5">
              <h1 className="text-[24px] sm:text-[26px] font-bold tracking-tight text-[var(--text)] leading-snug">
                {nextRecommendation.title}
              </h1>
              <p className="text-[13.5px] text-[var(--text-secondary)]">{nextRecommendation.reason}</p>
            </div>

            {/* 3-Step Micro Loop Indicator */}
            <div className="flex flex-wrap items-center gap-2 text-xs text-[var(--text-muted)]">
              <span className="px-2.5 py-1 rounded-[6px] bg-[var(--bg-soft)] border border-[var(--divider)]">
                1. 看懂机制与原话
              </span>
              <span>→</span>
              <span className="px-2.5 py-1 rounded-[6px] bg-[var(--bg-soft)] border border-[var(--divider)]">
                2. 关答案主动回忆
              </span>
              <span>→</span>
              <span className="px-2.5 py-1 rounded-[6px] bg-[var(--bg-soft)] border border-[var(--divider)]">
                3. 做 1 道变式验证
              </span>
            </div>

            <div className="flex flex-wrap items-center gap-2.5 pt-1">
              <button
                type="button"
                onClick={() => {
                  if (nextRecommendation.isResume && onResumeLast) onResumeLast();
                  else if (nextRecommendation.topic) onGoLearn(activeCourse, nextRecommendation.topic);
                }}
                className="dh-btn dh-btn-accent !min-h-[40px] !px-5"
              >
                <span>{nextRecommendation.isResume ? '继续上次' : '开始今天这一轮'}</span>
                <ArrowRight className="w-4 h-4" />
              </button>

              {nextRecommendation.transcriptId && onGoTranscript && (
                <button
                  type="button"
                  onClick={() => onGoTranscript(nextRecommendation.transcriptId!)}
                  className="dh-btn dh-btn-secondary !min-h-[40px]"
                >
                  <Mic className="w-4 h-4" />
                  <span>直接查老师原文</span>
                </button>
              )}

              <button
                type="button"
                onClick={() => onGoPastExams(activeCourse, '', 'papers')}
                className="dh-btn dh-btn-secondary !min-h-[40px]"
              >
                <FileCheck2 className="w-4 h-4" />
                <span>看历年原卷</span>
              </button>
            </div>
          </section>

          {/* Today's Budgeted Learning Queue */}
          <section className="studio-panel p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-[16px] font-bold text-[var(--text)]">今天的安排</h2>
                <p className="text-xs text-[var(--text-muted)] mt-0.5">
                  按你今天可用时间动态收敛任务，不堆满屏幕
                </p>
              </div>
              <div className="inline-flex rounded-[8px] border border-[var(--divider)] bg-[var(--bg-soft)] p-0.5 text-xs">
                {([15, 30, 60] as const).map((m) => (
                  <button
                    key={m}
                    type="button"
                    onClick={() => {
                      setBudgetMin(m);
                      setSecondsLeft(m * 60);
                      setTimerRunning(false);
                    }}
                    className="px-2.5 py-1 rounded-[6px] font-medium cursor-pointer tabular-nums"
                    style={
                      budgetMin === m
                        ? { background: 'var(--action)', color: 'var(--on-action)' }
                        : { color: 'var(--text-secondary)' }
                    }
                  >
                    {m} 分钟
                  </button>
                ))}
              </div>
            </div>

            <div className="divide-y divide-[var(--divider)] border border-[var(--divider)] rounded-[8px] overflow-hidden">
              {todayTasks.map((t) => (
                <button
                  key={t.id}
                  type="button"
                  onClick={t.run}
                  className="w-full text-left px-4 py-3 bg-[var(--surface)] hover:bg-[var(--bg-soft)] flex items-center justify-between gap-3 cursor-pointer transition-colors"
                >
                  <div className="min-w-0">
                    <div className="text-[13.5px] font-semibold text-[var(--text)] truncate">{t.title}</div>
                    <div className="text-xs text-[var(--text-muted)] truncate mt-0.5">{t.meta}</div>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <span className="text-[11px] font-mono tabular-nums text-[var(--text-muted)]">{t.badge}</span>
                    <ArrowRight className="w-3.5 h-3.5 text-[var(--text-muted)]" />
                  </div>
                </button>
              ))}
            </div>
          </section>

          {/* All Courses Compact Matrix */}
          <section className="studio-panel p-5 space-y-3.5">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-[16px] font-bold text-[var(--text)]">我的专业课工作空间</h2>
              <button
                type="button"
                onClick={onGoStudio}
                className="text-xs font-semibold inline-flex items-center gap-1 cursor-pointer"
                style={{ color: 'var(--action)' }}
              >
                <FolderPlus className="w-3.5 h-3.5" /> 导入新课程
              </button>
            </div>

            <div className="divide-y divide-[var(--divider)] border border-[var(--divider)] rounded-[8px] overflow-hidden">
              {courses.map((c) => {
                const st = overview?.courses.find((x) => x.course === c.name);
                const trCnt = transcripts.filter((t) => t.course === c.name).length;
                const isCurrent = c.name === activeCourse;
                const mastered = st?.mastered_topics || 0;
                const totalT = st?.total_topics || c.lesson_count || 1;
                const pct = Math.round((mastered / Math.max(1, totalT)) * 100);
                return (
                  <div
                    key={c.id}
                    className="px-4 py-3.5 flex flex-wrap items-center justify-between gap-3 bg-[var(--surface)]"
                    style={isCurrent ? { background: 'var(--bg-soft)' } : undefined}
                  >
                    <div className="min-w-0 flex-1 space-y-1">
                      <div className="flex items-center gap-2">
                        <span className="w-2 h-2 rounded-full shrink-0" style={{ background: accentDot(c.accent) }} />
                        <button
                          type="button"
                          onClick={() => onSelectCourse?.(c.name)}
                          className="text-[14px] font-bold text-[var(--text)] hover:underline cursor-pointer truncate"
                        >
                          {c.name}
                        </button>
                        <span className="text-[11px] text-[var(--text-muted)]">{c.semester}</span>
                      </div>
                      <div className="flex flex-wrap items-center gap-3 text-[11.5px] text-[var(--text-muted)] tabular-nums">
                        <span>章节掌握 {mastered}/{totalT} ({pct}%)</span>
                        <span>·</span>
                        <span>{c.lesson_count} 讲微课</span>
                        <span>·</span>
                        <span>{trCnt} 讲原文</span>
                        {st && st.wrong_due > 0 && (
                          <span style={{ color: 'var(--attention)' }} className="font-semibold">
                            · {st.wrong_due} 题待订正
                          </span>
                        )}
                      </div>
                    </div>

                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => onGoLearn(c.name, c.first_topic || '')}
                        className="px-2.5 py-1.5 rounded-[8px] border border-[var(--line-mid)] bg-[var(--surface)] text-xs font-medium text-[var(--text)] hover:border-[var(--control-border)] cursor-pointer inline-flex items-center gap-1"
                      >
                        <BookOpen className="w-3.5 h-3.5" /> 学习
                      </button>
                      <button
                        type="button"
                        onClick={() => onGoExam(c.name, 'past')}
                        className="px-2.5 py-1.5 rounded-[8px] border border-[var(--divider)] bg-[var(--surface)] text-xs font-medium text-[var(--text-secondary)] hover:border-[var(--control-border)] cursor-pointer"
                      >
                        模考
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </section>
        </div>

        {/* RIGHT SIDEBAR: Due Review + Honest Practice Performance + Quiet Focus Timer */}
        <aside className="space-y-4">
          {/* Due Review Panel */}
          <section className="studio-panel p-4 space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="text-[14px] font-bold text-[var(--text)] flex items-center gap-1.5">
                <RotateCcw className="w-4 h-4 text-[var(--text-muted)]" />
                到期复习
              </h2>
              <span
                className="px-2 py-0.5 rounded-[6px] text-xs font-mono font-semibold tabular-nums"
                style={
                  totalDue > 0
                    ? { background: 'var(--attention-bg)', color: 'var(--attention)' }
                    : { background: 'var(--success-bg)', color: 'var(--success)' }
                }
              >
                {totalDue > 0 ? `${totalDue} 项到期` : '已清空'}
              </span>
            </div>

            <div className="grid grid-cols-2 gap-2 text-xs tabular-nums">
              <div className="p-2.5 rounded-[8px] bg-[var(--bg-soft)] border border-[var(--divider)]">
                <div className="text-[var(--text-muted)]">待订正错题</div>
                <div className="text-lg font-bold text-[var(--text)] mt-0.5">{wrongDue}</div>
              </div>
              <div className="p-2.5 rounded-[8px] bg-[var(--bg-soft)] border border-[var(--divider)]">
                <div className="text-[var(--text-muted)]">到期词/摘录卡</div>
                <div className="text-lg font-bold text-[var(--text)] mt-0.5">{cardDue}</div>
              </div>
            </div>

            <div className="flex gap-2">
              <button
                type="button"
                onClick={onGoReview}
                className="flex-1 dh-btn dh-btn-secondary !min-h-[34px] !text-xs"
              >
                {totalDue > 0 ? '立即复习' : '查看错题与词卡'}
              </button>
              <button
                type="button"
                onClick={onGoGlossary}
                className="px-3 rounded-[8px] border border-[var(--divider)] bg-[var(--surface)] text-xs text-[var(--text-secondary)] hover:border-[var(--control-border)] cursor-pointer"
              >
                术语
              </button>
            </div>
          </section>

          {/* Honest Evidence-Based Practice Performance (Replaces speculative score predictor) */}
          <section className="studio-panel p-4 space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="text-[14px] font-bold text-[var(--text)]">本次练习表现</h2>
              <span className="text-[11px] text-[var(--text-muted)]">{activeCourse}</span>
            </div>

            {activeStat ? (
              <div className="space-y-2.5 text-xs tabular-nums">
                <div className="flex items-center justify-between py-1 border-b border-[var(--divider)]">
                  <span className="text-[var(--text-muted)]">常规题池覆盖</span>
                  <span className="font-semibold text-[var(--text)]">
                    {activeStat.practiced_questions} / {activeStat.total_questions} 题
                  </span>
                </div>
                <div className="flex items-center justify-between py-1 border-b border-[var(--divider)]">
                  <span className="text-[var(--text-muted)]">首次无提示正确率</span>
                  <span className="font-semibold text-[var(--text)]">
                    {activeStat.first_total >= 5
                      ? `${Math.round(activeStat.first_accuracy * 100)}%（n=${activeStat.first_total}）`
                      : `样本不足（已答 ${activeStat.first_total} 题）`}
                  </span>
                </div>
                <div className="flex items-center justify-between py-1 border-b border-[var(--divider)]">
                  <span className="text-[var(--text-muted)]">复测正确率</span>
                  <span className="font-semibold text-[var(--text)]">
                    {activeStat.retest_total > 0
                      ? `${Math.round(activeStat.retest_accuracy * 100)}%（n=${activeStat.retest_total}）`
                      : '暂无复测记录'}
                  </span>
                </div>
                <div className="flex items-center justify-between py-1">
                  <span className="text-[var(--text-muted)]">独立盲测隔离池</span>
                  <span className="font-mono text-[var(--text-secondary)]">{activeStat.blind_questions} 题未曝光</span>
                </div>
              </div>
            ) : (
              <div className="text-xs text-[var(--text-muted)]">开始作答后自动统计真实覆盖与首次正确率</div>
            )}

            <button
              type="button"
              onClick={onGoCheatSheet}
              className="w-full dh-btn dh-btn-secondary !min-h-[34px] !text-xs"
            >
              打开考前 A4 速查小抄
            </button>
          </section>

          {/* Compact Quiet Focus Timer */}
          <section className="studio-panel p-4 space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="text-[13.5px] font-bold text-[var(--text)] flex items-center gap-1.5">
                <Timer className="w-4 h-4 text-[var(--text-muted)]" />
                专注计时
              </h2>
              <span className="font-mono text-lg font-bold tabular-nums text-[var(--text)]">
                {mm}:{ss}
              </span>
            </div>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => setTimerRunning((r) => !r)}
                className="flex-1 dh-btn dh-btn-secondary !min-h-[32px] !text-xs"
              >
                {timerRunning ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
                <span>{timerRunning ? '暂停' : '开始计时'}</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setTimerRunning(false);
                  setSecondsLeft(budgetMin * 60);
                }}
                aria-label="重置计时"
                className="h-8 px-2.5 rounded-[8px] border border-[var(--divider)] bg-[var(--surface)] text-xs text-[var(--text-muted)] hover:text-[var(--text)] cursor-pointer"
              >
                重置
              </button>
              <button
                type="button"
                onClick={() => switchAmbient(ambient === 'off' ? 'rain' : ambient === 'rain' ? 'brown' : 'off')}
                title="专注环境音（雨声 / 棕噪音 / 关）"
                className="h-8 px-2.5 rounded-[8px] border border-[var(--divider)] bg-[var(--surface)] text-xs text-[var(--text-secondary)] cursor-pointer inline-flex items-center gap-1"
              >
                {ambient === 'off' ? <VolumeX className="w-3.5 h-3.5" /> : <Volume2 className="w-3.5 h-3.5" />}
                <span>{ambient === 'off' ? '静音' : ambient === 'rain' ? '雨声' : '棕噪'}</span>
              </button>
            </div>
          </section>
        </aside>
      </div>

      {/* Collapsible Built-In 20-Day Sprint Template (Preserved without cluttering first screen) */}
      <section className="studio-panel overflow-hidden">
        <button
          type="button"
          onClick={() => setShowSprintPlan((s) => !s)}
          className="w-full px-5 py-3.5 flex items-center justify-between text-left hover:bg-[var(--bg-soft)] cursor-pointer"
        >
          <div className="flex items-center gap-2 text-[13.5px] font-semibold text-[var(--text)]">
            <Calendar className="w-4 h-4 text-[var(--text-muted)]" />
            <span>内置 20 天三门课冲刺排程模板（D1–D20）</span>
            <span className="text-xs font-normal text-[var(--text-muted)]">
              已完成 {planSet.size} 个打卡块
            </span>
          </div>
          {showSprintPlan ? <ChevronUp className="w-4 h-4 text-[var(--text-muted)]" /> : <ChevronDown className="w-4 h-4 text-[var(--text-muted)]" />}
        </button>

        {showSprintPlan && (
          <div className="px-5 pb-5 pt-2 border-t border-[var(--divider)] space-y-4">
            <div className="flex flex-wrap gap-1.5">
              {DAY_PLAN.map((d) => {
                const doneCnt = [0, 1, 2].filter((s) => planSet.has(`${d.day}-${s}`)).length;
                const active = selectedDay === d.day;
                return (
                  <button
                    key={d.day}
                    type="button"
                    onClick={() => setSelectedDay(d.day)}
                    className="w-11 h-9 rounded-[8px] border text-xs font-mono font-semibold tabular-nums cursor-pointer flex flex-col items-center justify-center"
                    style={
                      active
                        ? { background: 'var(--action)', borderColor: 'var(--action)', color: 'var(--on-action)' }
                        : doneCnt === 3
                        ? { background: 'var(--success-bg)', borderColor: 'var(--success)', color: 'var(--success)' }
                        : { background: 'var(--surface)', borderColor: 'var(--divider)', color: 'var(--text-secondary)' }
                    }
                  >
                    <span>D{d.day}</span>
                  </button>
                );
              })}
            </div>

            <div className="p-4 rounded-[8px] bg-[var(--bg-soft)] border border-[var(--divider)] space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                <span className="font-bold text-[var(--text)]">
                  Day {curDayMeta.day} · {curDayMeta.phase}
                </span>
                <div className="flex flex-wrap gap-1.5">
                  {dayLessons.map((dl) => (
                    <button
                      key={dl.id}
                      type="button"
                      onClick={() => onGoLearn(dl.course, dl.topic)}
                      className="source-chip"
                    >
                      打开微课：{dl.topic} →
                    </button>
                  ))}
                </div>
              </div>
              <div className="grid grid-cols-1 md:grid-cols-3 gap-2">
                {[
                  { idx: 0, label: '时段 A（30m）· 看懂微课与老师原文' },
                  { idx: 1, label: '时段 B（30m）· 关答案回忆与变式刷题' },
                  { idx: 2, label: '时段 C（30m）· 错题清零与术语闪卡' },
                ].map((sl) => {
                  const checked = planSet.has(`${selectedDay}-${sl.idx}`);
                  return (
                    <button
                      key={sl.idx}
                      type="button"
                      onClick={() => toggleSlot(selectedDay, sl.idx)}
                      className="p-3 rounded-[8px] border text-left text-xs flex items-center gap-2 cursor-pointer"
                      style={
                        checked
                          ? { background: 'var(--success-bg)', borderColor: 'var(--success)', color: 'var(--success)' }
                          : { background: 'var(--surface)', borderColor: 'var(--divider)', color: 'var(--text-secondary)' }
                      }
                    >
                      <span
                        className="w-4 h-4 rounded-[4px] border flex items-center justify-center shrink-0"
                        style={
                          checked
                            ? { background: 'var(--success)', borderColor: 'var(--success)', color: '#fff' }
                            : { borderColor: 'var(--control-border)' }
                        }
                      >
                        {checked && <Check className="w-3 h-3" />}
                      </span>
                      <span className="font-medium">{sl.label}</span>
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
        )}
      </section>
    </div>
  );
};
