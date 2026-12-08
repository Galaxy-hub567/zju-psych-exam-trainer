import React, { useEffect, useState } from 'react';
import {
  ArrowRight,
  Award,
  BookMarked,
  Brain,
  Calendar,
  Check,
  FileText,
  Film,
  Flame,
  FolderPlus,
  Pause,
  Play,
  RotateCcw,
  Sparkles,
  Timer,
  TrendingUp,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { api } from '../api';
import { useToast } from '../components/Toast';
import type { CourseItem, CourseName, MicroLesson, OverviewData, PastExamsPayload, SrsDueData } from '../types';
import { ambientAudio, type AmbientSoundKind } from '../utils/ambientAudio';

interface DashboardViewProps {
  courses: CourseItem[];
  overview: OverviewData | null;
  lessons: MicroLesson[];
  pastExams?: PastExamsPayload | null;
  srsDue?: SrsDueData | null;
  starsCount?: number;
  videosCount?: number;
  activeSemester?: string;
  onGoLearn: (course: string, topic: string) => void;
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
  if (day <= 7) return { day, phase: 'Phase 1 · 认知心理学 (期末权重 60%)', course: '认知心理学' as CourseName };
  if (day <= 13) return { day, phase: 'Phase 2 · 发展心理学 (期末权重 50%)', course: '发展心理学' as CourseName };
  if (day <= 17) return { day, phase: 'Phase 3 · 心理测量 (期末权重 30%)', course: '心理测量' as CourseName };
  return {
    day,
    phase: 'Phase 4 · 全真闭卷模考与盲测清零',
    course: (day === 18 ? '认知心理学' : day === 19 ? '发展心理学' : '心理测量') as CourseName,
  };
});

export const DashboardView: React.FC<DashboardViewProps> = ({
  courses,
  overview,
  lessons,
  pastExams,
  srsDue,
  starsCount = 0,
  videosCount = 0,
  activeSemester = '全部学期',
  onGoLearn,
  onGoPastExams,
  onGoCheatSheet,
  onGoReview,
  onGoExam,
  onGoGlossary,
  onGoStudio,
  onRefresh,
}) => {
  const toast = useToast();
  const [selectedDay, setSelectedDay] = useState(1);
  const [presetSeconds, setPresetSeconds] = useState(30 * 60);
  const [secondsLeft, setSecondsLeft] = useState(30 * 60);
  const [timerRunning, setTimerRunning] = useState(false);
  const [ambient, setAmbient] = useState<AmbientSoundKind>(() => ambientAudio.getCurrent());

  useEffect(() => {
    return () => {
      ambientAudio.stop();
    };
  }, []);

  const switchAmbient = (kind: AmbientSoundKind) => {
    setAmbient(kind);
    ambientAudio.play(kind);
    if (kind !== 'off') {
      const label = kind === 'rain' ? '轻柔雨声' : kind === 'brown' ? '深度棕噪音' : '白噪音';
      toast(`已开启专注环境音：${label}`, 'info');
    }
  };

  useEffect(() => {
    if (!timerRunning) return;
    const t = window.setInterval(() => {
      setSecondsLeft((s) => {
        if (s <= 1) {
          setTimerRunning(false);
          toast('专注微块计时完成，休息 2 分钟继续下一块！', 'ok');
          return 0;
        }
        return s - 1;
      });
    }, 1000);
    return () => window.clearInterval(t);
  }, [timerRunning, toast]);

  const mm = String(Math.floor(secondsLeft / 60)).padStart(2, '0');
  const ss = String(secondsLeft % 60).padStart(2, '0');
  const timerPct = presetSeconds > 0 ? Math.max(0, Math.min(1, secondsLeft / presetSeconds)) : 0;
  const ringR = 38;
  const ringC = 2 * Math.PI * ringR;

  const dayMeta = DAY_PLAN[selectedDay - 1];
  const dayLessons = lessons.filter((l) => l.day_assigned === selectedDay);

  const isSlotDone = (slotIdx: number) =>
    Boolean(overview?.plan_progress.find((p) => p.day_num === selectedDay && p.slot_idx === slotIdx && p.done));

  const toggleSlot = async (slotIdx: number) => {
    const nextDone = !isSlotDone(slotIdx);
    await api.togglePlan(selectedDay, slotIdx, nextDone);
    toast(nextDone ? `Day ${selectedDay} 微块 #${slotIdx + 1} 已打卡` : `已取消 Day ${selectedDay} 微块 #${slotIdx + 1}`, 'ok');
    onRefresh();
  };

  const slots =
    selectedDay <= 17
      ? [
          {
            title: '微块 1（30 min）：极速双语微课 + 90s 短视频 + 交互图解',
            desc: dayLessons.length
              ? `今日主攻：${dayLessons.map((d) => d.topic).join('、')}`
              : `进入《${dayMeta.course}》精简 3 分钟微课卡`,
            actionLabel: '打开今日微课',
            onAction: () =>
              onGoLearn(dayLessons[0]?.course || dayMeta.course, dayLessons[0]?.topic || ''),
          },
          {
            title: '微块 2（30 min）：单元变式闯关（单选/填空/骨架自评）',
            desc: '只刷非盲测训练题，每道错题自动弹对应微课卡补漏',
            actionLabel: '开始刷变式题',
            onAction: () =>
              onGoLearn(dayLessons[0]?.course || dayMeta.course, dayLessons[0]?.topic || ''),
          },
          {
            title: '微块 3（30 min）：错题回炉 + 5 分钟双语术语快刷',
            desc: `当前待清错题 ${overview?.total_wrong_due ?? 0} 道 · 隔天新题复测通过即标为已掌握`,
            actionLabel: overview?.total_wrong_due ? '清空错题队列' : '快刷双语术语',
            onAction: () => (overview?.total_wrong_due ? onGoReview() : onGoGlossary()),
          },
        ]
      : [
          {
            title: '微块 1（45 min）：历年真题结构仿真模考',
            desc:
              selectedDay === 18
                ? '《认知》严格执行 6选5 / 4选3 / 4选3 防雷不超选'
                : `《${dayMeta.course}》闭卷限时模考`,
            actionLabel: '开始历年卷模考',
            onAction: () => onGoExam(dayMeta.course, 'past'),
          },
          {
            title: '微块 2（30 min）：15% 盲测独立卷真实估分',
            desc: '平时刷题从未曝光的新题集合，检验真实闭卷得分水平',
            actionLabel: '挑战盲测卷',
            onAction: () => onGoExam(dayMeta.course, 'blind'),
          },
          {
            title: '微块 3（15 min）：考前 2 小时补漏清单与错题清零',
            desc: `集中清空剩余 ${overview?.total_wrong_due ?? 0} 道错题并过一遍易混英文词`,
            actionLabel: '去错题回炉',
            onAction: onGoReview,
          },
        ];

  const activeCourseNames = new Set(courses.map((c) => c.name));
  const filteredHeatmap = (overview?.topic_heatmap || []).filter((t) =>
    activeCourseNames.size === 0 ? true : activeCourseNames.has(t.course)
  );
  const totalTopics = filteredHeatmap.length || lessons.length || 34;
  const masteredTopics = filteredHeatmap.filter((t) => t.status === 'mastered').length;
  const totalQuestions =
    overview?.courses
      .filter((c) => activeCourseNames.size === 0 || activeCourseNames.has(c.course))
      .reduce((acc, c) => acc + c.total_questions, 0) || 270;

  const isDefaultPsychThree =
    courses.length === 3 &&
    courses.some((c) => c.name === '认知心理学') &&
    courses.some((c) => c.name === '发展心理学') &&
    courses.some((c) => c.name === '心理测量');

  return (
    <div className="space-y-8">
      {/* ==================== Commercial Ambient Studio Hero ==================== */}
      <section className="studio-hero-wash px-5 sm:px-8 pt-7 pb-8 text-center flex flex-col items-center">
        <div className="inline-flex flex-wrap items-center justify-center gap-2 px-3.5 py-1.5 rounded-full border border-[var(--line)] bg-[var(--surface)] text-xs text-[var(--text-secondary)] shadow-[var(--shadow-1)] mb-4">
          <span className="w-2 h-2 rounded-full dot-breathe" style={{ background: 'var(--dio-mint-deep)' }} />
          <span className="font-semibold text-[var(--text)]">UniSprint Studio</span>
          <span className="text-[var(--text-muted)]">·</span>
          <span>{activeSemester === '全部学期' ? `共 ${courses.length} 门专业课在线` : `${activeSemester} · ${courses.length} 门专业课`}</span>
        </div>

        <h1
          className="text-2xl sm:text-[38px] font-bold tracking-tight leading-[1.18] text-[var(--text)] max-w-2xl"
          style={{ fontFamily: 'var(--font-display)' }}
        >
          {isDefaultPsychThree
            ? '三门心理学，找到最省力的拿分入口'
            : `${courses.length} 门专业课，找到最省力的拿分入口`}
        </h1>

        <p className="mt-3 text-sm sm:text-[15px] text-[var(--text-secondary)] max-w-[42em] leading-relaxed">
          每门课自动配备{' '}
          <strong className="text-[var(--text)] font-semibold">{lessons.length} 讲 3 分钟双语微课</strong>、
          <strong className="text-[var(--text)] font-semibold">90 秒自动配音动画短视频 + {videosCount} 个全网精选短视频</strong>、
          <strong className="text-[var(--text)] font-semibold">11 个交互实验模拟器</strong> 与{' '}
          <strong className="text-[var(--text)] font-semibold">历年图文原卷遮罩背题</strong>——下学期任意新专业课一键复刻。
        </p>

        {/* Quick Telemetry Facts + New Course CTA */}
        <div className="mt-5 flex flex-wrap items-center justify-center gap-2 text-xs tabular-nums">
          <span className="px-3 py-1.5 rounded-full bg-[var(--surface)] border border-[var(--line)] text-[var(--text-secondary)] shadow-[var(--shadow-1)]">
            已练独立题 <strong className="text-[var(--text)]">{overview?.total_practiced_unique ?? 0}</strong> / {totalQuestions}
          </span>
          <span className="px-3 py-1.5 rounded-full bg-[var(--surface)] border border-[var(--line)] text-[var(--text-secondary)] shadow-[var(--shadow-1)]">
            已掌握考点 <strong className="text-[var(--text)]">{masteredTopics}</strong> / {totalTopics}
          </span>
          <button
            type="button"
            onClick={onGoReview}
            className="px-3 py-1.5 rounded-full border text-xs font-medium cursor-pointer transition hover:opacity-85 shadow-[var(--shadow-1)]"
            style={
              (overview?.total_wrong_due ?? 0) > 0
                ? {
                    background: 'var(--dio-coral-tint)',
                    borderColor: 'var(--dio-coral-deep)',
                    color: 'var(--dio-coral-deep)',
                  }
                : {
                    background: 'var(--dio-mint-tint)',
                    borderColor: 'var(--dio-mint-deep)',
                    color: 'var(--dio-mint-deep)',
                  }
            }
          >
            待清错题 <strong>{overview?.total_wrong_due ?? 0}</strong> 道
          </button>
          <button
            type="button"
            onClick={onGoStudio}
            className="px-3.5 py-1.5 rounded-full border text-xs font-semibold cursor-pointer inline-flex items-center gap-1.5 transition hover:brightness-105 shadow-[var(--shadow-1)]"
            style={{
              background: 'var(--dio-mint-deep)',
              borderColor: 'var(--dio-mint-deep)',
              color: 'var(--dio-white)',
            }}
          >
            <FolderPlus className="w-3.5 h-3.5" />
            新建下学期专业课
          </button>
        </div>

        {/* Architectural Branching Lines (when 3 courses) + Dynamic Course Cards */}
        <div className={courses.length === 3 ? 'dh-arch mt-3 w-full' : 'mt-7 w-full'}>
          {courses.length === 3 && (
            <div className="dh-arch-lines" aria-hidden="true">
              <i className="stem" />
              <i className="node" />
              <i className="trunk" />
              <i className="drop d1" />
              <i className="drop d2" />
              <i className="drop d3" />
            </div>
          )}

          <div
            className={`grid grid-cols-1 ${
              courses.length === 1 ? 'md:grid-cols-1 max-w-xl mx-auto' : courses.length === 2 ? 'md:grid-cols-2' : 'md:grid-cols-3'
            } gap-4 text-left relative z-10`}
          >
            {courses.map((c, idx) => {
              const stat = overview?.courses.find((x) => x.course === c.name);
              const pct = stat ? Math.round((stat.practiced_questions / Math.max(1, stat.total_questions)) * 100) : 0;
              const miniR = 17;
              const miniC = 2 * Math.PI * miniR;
              return (
                <button
                  key={c.id}
                  type="button"
                  onClick={() => onGoLearn(c.name, c.first_topic || '')}
                  className={`dh-kcard zone-${c.accent} text-left cursor-pointer`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="space-y-1 min-w-0">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="font-mono text-[10px] font-bold tracking-wider" style={{ color: 'var(--zone-deep)' }}>
                          {String(idx + 1).padStart(2, '0')} · {c.semester}
                        </span>
                      </div>
                      <span
                        className="inline-block text-[10px] font-medium px-2 py-0.5 rounded-full"
                        style={{ background: 'var(--zone-tint)', color: 'var(--zone-deep)' }}
                      >
                        {c.weight_label}
                      </span>
                    </div>

                    {/* Animated Radial Mastery Ring */}
                    <div className="relative w-11 h-11 shrink-0 flex items-center justify-center" title={`已覆盖 ${pct}% 题库`}>
                      <svg viewBox="0 0 42 42" className="w-full h-full -rotate-90">
                        <circle cx="21" cy="21" r={miniR} fill="none" stroke="var(--line)" strokeWidth="3.5" />
                        <circle
                          cx="21"
                          cy="21"
                          r={miniR}
                          fill="none"
                          stroke="var(--zone-deep)"
                          strokeWidth="3.5"
                          strokeLinecap="round"
                          strokeDasharray={miniC}
                          strokeDashoffset={miniC * (1 - pct / 100)}
                          style={{ transition: 'stroke-dashoffset 600ms var(--ease)' }}
                        />
                      </svg>
                      <span className="absolute text-[10px] font-mono font-bold tabular-nums text-[var(--text)]">
                        {pct}%
                      </span>
                    </div>
                  </div>

                  <div className="text-[21px] font-bold mt-2 leading-tight text-[var(--text)]" style={{ fontFamily: 'var(--font-display)' }}>
                    {c.name}
                  </div>
                  <div className="text-xs font-semibold mt-0.5" style={{ color: 'var(--zone-deep)' }}>
                    {c.subtitle}
                  </div>
                  <p className="text-xs text-[var(--text-muted)] mt-2 leading-relaxed flex-1">
                    {c.benefit}
                  </p>

                  {/* Micro-stats row */}
                  <div className="mt-3 flex flex-wrap items-center gap-2 text-[11px] text-[var(--text-muted)] font-mono tabular-nums">
                    <span>{c.lesson_count} 讲微课</span>
                    <span>·</span>
                    <span className="inline-flex items-center gap-0.5">
                      <Film className="w-3 h-3" style={{ color: 'var(--zone-deep)' }} />
                      {c.lesson_count + c.video_count} 短视频
                    </span>
                    <span>·</span>
                    <span>{c.question_count} 题</span>
                  </div>

                  {/* Progress & Arrow Pill */}
                  <div className="mt-3 pt-3 border-t border-[var(--line)] flex items-end justify-between gap-3">
                    <div className="flex-1">
                      <div className="flex justify-between text-[11px] tabular-nums text-[var(--text-muted)] mb-1.5">
                        <span>
                          掌握 {stat?.mastered_topics ?? 0}/{stat?.total_topics ?? c.lesson_count} 单元
                        </span>
                        <span>首做 {stat?.first_accuracy ?? 0}%</span>
                      </div>
                      <div className="h-1.5 rounded-full bg-[var(--bg-alt)] overflow-hidden">
                        <div
                          className="h-full rounded-full transition-all duration-300"
                          style={{ width: `${pct}%`, background: 'var(--zone-deep)' }}
                        />
                      </div>
                    </div>
                    <span className="dh-kgo shrink-0" aria-hidden="true">
                      <ArrowRight className="w-4 h-4" />
                    </span>
                  </div>
                </button>
              );
            })}
          </div>
        </div>
      </section>

      {/* ==================== Past Exams Showcase Strip ==================== */}
      {pastExams && pastExams.archives.length > 0 && (
        <section
          className="rounded-[22px] border p-5 sm:p-6 shadow-[var(--shadow-1)] space-y-4"
          style={{ background: 'var(--dio-amber-tint)', borderColor: 'var(--line-mid)' }}
        >
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <div className="inline-flex items-center gap-1.5 text-xs font-bold" style={{ color: 'var(--dio-amber-deep)' }}>
                <Award className="w-4 h-4" />
                <span>应试核心 · 历年真题原卷直通车</span>
              </div>
              <h2 className="text-lg font-bold text-[var(--text)] mt-0.5" style={{ fontFamily: 'var(--font-display)' }}>
                {pastExams.stats.archive_count} 套历年原卷（含 {pastExams.stats.total_images ?? 29} 张原卷插图）+ {pastExams.stats.real_question_count} 道真题直刷
              </h2>
            </div>
            <button
              type="button"
              onClick={() => onGoPastExams(courses[0]?.name || '认知心理学', '', 'papers')}
              className="dh-btn !min-h-[38px] !px-4 !text-xs"
              style={{ background: 'var(--dio-amber-deep)', color: 'var(--dio-white)' }}
            >
              打开历年真题馆
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            {courses.map((courseObj) => {
              const c = courseObj.name;
              const arcs = pastExams.archives.filter((a) => a.course === c);
              const qCount = pastExams.questions.filter((q) => q.course === c).length;
              return (
                <div
                  key={courseObj.id}
                  className="rounded-2xl bg-[var(--surface)] border border-[var(--line)] p-4 flex flex-col justify-between gap-3"
                >
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-bold text-[var(--text)]">{c}</span>
                    <span className="font-mono text-[11px] text-[var(--text-muted)]">{qCount} 道真题</span>
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {arcs.length > 0 ? (
                      arcs.map((a) => (
                        <button
                          key={a.id}
                          type="button"
                          onClick={() => onGoPastExams(c, a.id, 'papers')}
                          className="px-2.5 py-1 rounded-full text-[11px] font-medium border border-[var(--line-mid)] bg-[var(--bg-soft)] hover:border-[var(--dio-amber-deep)] text-[var(--text-secondary)] cursor-pointer flex items-center gap-1 transition-colors"
                        >
                          <FileText className="w-3 h-3" style={{ color: 'var(--dio-amber-deep)' }} />
                          {a.year_label}
                          {(a.image_count || 0) > 0 && (
                            <span
                              className="ml-0.5 px-1.5 py-0.2 rounded-full text-[10px] font-mono"
                              style={{ background: 'var(--dio-amber-tint)', color: 'var(--dio-amber-deep)' }}
                            >
                              {a.image_count}图
                            </span>
                          )}
                        </button>
                      ))
                    ) : (
                      <button
                        type="button"
                        onClick={onGoStudio}
                        className="px-2.5 py-1 rounded-full text-[11px] font-medium border border-dashed border-[var(--line-mid)] text-[var(--text-muted)] hover:border-[var(--dio-amber-deep)] cursor-pointer"
                      >
                        + 去课程工坊录入原卷
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      )}

      <div className="dio-divider" aria-hidden="true" />

      {/* ==================== Today's 90-Minute Mission Studio ==================== */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <div className="lg:col-span-8 rounded-[22px] border border-[var(--line)] bg-[var(--surface)] p-6 shadow-[var(--shadow-1)]">
          <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
            <div>
              <div className="inline-flex items-center gap-1.5 text-xs font-semibold" style={{ color: 'var(--dio-mint-deep)' }}>
                <Calendar className="w-4 h-4" />
                <span>
                  Day {selectedDay} / 20 · {dayMeta.phase}
                </span>
              </div>
              <h2 className="text-xl font-bold text-[var(--text)] mt-1" style={{ fontFamily: 'var(--font-display)' }}>
                今日 90 分钟通关任务单
              </h2>
            </div>
            <div className="text-xs text-[var(--text-muted)] tabular-nums">
              完成 {slots.filter((_, i) => isSlotDone(i)).length} / {slots.length} 微块
            </div>
          </div>

          {/* 20-Day Pill Selector */}
          <div className="flex flex-wrap gap-1.5 mb-5">
            {DAY_PLAN.map((d) => {
              const active = d.day === selectedDay;
              const allDone = [0, 1, 2].every((idx) =>
                Boolean(overview?.plan_progress.find((p) => p.day_num === d.day && p.slot_idx === idx && p.done))
              );
              return (
                <button
                  key={d.day}
                  type="button"
                  onClick={() => setSelectedDay(d.day)}
                  className="px-2.5 py-1 rounded-full text-xs font-mono tabular-nums transition-all cursor-pointer border"
                  style={
                    active
                      ? { background: 'var(--dio-mint-deep)', borderColor: 'var(--dio-mint-deep)', color: 'var(--dio-white)', fontWeight: 700 }
                      : allDone
                      ? { background: 'var(--dio-mint-tint)', borderColor: 'var(--dio-mint-deep)', color: 'var(--dio-mint-deep)' }
                      : { background: 'var(--bg-soft)', borderColor: 'var(--line)', color: 'var(--text-muted)' }
                  }
                >
                  D{d.day}
                </button>
              );
            })}
          </div>

          {/* 3 Mission Slots */}
          <div className="space-y-3">
            {slots.map((slot, idx) => {
              const done = isSlotDone(idx);
              return (
                <div
                  key={idx}
                  className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-4 rounded-2xl border transition-all"
                  style={
                    done
                      ? { background: 'var(--dio-mint-tint)', borderColor: 'var(--dio-mint-deep)' }
                      : { background: 'var(--bg-soft)', borderColor: 'var(--line)' }
                  }
                >
                  <button
                    type="button"
                    onClick={() => toggleSlot(idx)}
                    className="flex items-start gap-3 text-left flex-1 cursor-pointer"
                  >
                    <span
                      className="mt-0.5 w-5 h-5 rounded-md border flex items-center justify-center shrink-0 transition-colors"
                      style={
                        done
                          ? { background: 'var(--dio-mint-deep)', borderColor: 'var(--dio-mint-deep)', color: 'var(--dio-white)' }
                          : { background: 'var(--surface)', borderColor: 'var(--line-strong)' }
                      }
                    >
                      {done && <Check className="w-3.5 h-3.5" strokeWidth={3} />}
                    </span>
                    <div>
                      <div className={`text-sm font-semibold ${done ? 'line-through opacity-75' : 'text-[var(--text)]'}`}>
                        {slot.title}
                      </div>
                      <div className="text-xs text-[var(--text-muted)] mt-0.5">{slot.desc}</div>
                    </div>
                  </button>

                  <button
                    type="button"
                    onClick={slot.onAction}
                    className="dh-btn dh-btn-accent shrink-0 !min-h-[36px] !px-4 !text-xs"
                  >
                    {slot.actionLabel}
                    <ArrowRight className="w-3.5 h-3.5" />
                  </button>
                </div>
              );
            })}
          </div>
        </div>

        {/* Circular Focus Timer & Ambient Audio */}
        <div className="lg:col-span-4 rounded-[22px] border border-[var(--line)] bg-[var(--surface)] p-6 shadow-[var(--shadow-1)] flex flex-col items-center text-center">
          <div className="w-full flex items-center justify-between text-xs font-semibold text-[var(--text-secondary)] mb-4">
            <span className="inline-flex items-center gap-1.5">
              <Timer className="w-4 h-4" style={{ color: 'var(--dio-coral-deep)' }} />
              专注微块计时器
            </span>
            <span className="text-[var(--text-muted)]">{timerRunning ? '专注中…' : '待启动'}</span>
          </div>

          <div className="relative w-36 h-36 flex items-center justify-center my-1">
            <svg viewBox="0 0 96 96" className="w-full h-full -rotate-90">
              <circle cx="48" cy="48" r={ringR} fill="none" stroke="var(--line)" strokeWidth="6" />
              <circle
                cx="48"
                cy="48"
                r={ringR}
                fill="none"
                stroke="var(--dio-coral-deep)"
                strokeWidth="6"
                strokeLinecap="round"
                strokeDasharray={ringC}
                strokeDashoffset={ringC * (1 - timerPct)}
                style={{ transition: 'stroke-dashoffset 400ms linear' }}
              />
            </svg>
            <div className="absolute inset-0 flex flex-col items-center justify-center">
              <div className="text-3xl font-mono font-bold tabular-nums tracking-tight text-[var(--text)]">
                {mm}:{ss}
              </div>
              <div className="text-[11px] text-[var(--text-muted)]">剩余时间</div>
            </div>
          </div>

          <div className="flex items-center gap-2 mt-4">
            <button
              type="button"
              onClick={() => setTimerRunning((r) => !r)}
              className="dh-btn !min-h-[38px] !px-5 !text-xs"
              style={{ background: 'var(--dio-coral-deep)', color: 'var(--dio-white)' }}
            >
              {timerRunning ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
              {timerRunning ? '暂停' : '开始专注'}
            </button>
            <button
              type="button"
              onClick={() => {
                setTimerRunning(false);
                setSecondsLeft(presetSeconds);
              }}
              className="dh-btn dh-btn-secondary !min-h-[38px] !px-3.5 !text-xs"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              重置
            </button>
          </div>

          <div className="flex items-center gap-1.5 mt-3">
            {[25, 30, 90].map((m) => (
              <button
                key={m}
                type="button"
                onClick={() => {
                  setTimerRunning(false);
                  setPresetSeconds(m * 60);
                  setSecondsLeft(m * 60);
                }}
                className="px-2.5 py-1 rounded-full text-[11px] font-mono border cursor-pointer transition-colors"
                style={
                  presetSeconds === m * 60
                    ? { background: 'var(--dio-coral-tint)', borderColor: 'var(--dio-coral-deep)', color: 'var(--dio-coral-deep)', fontWeight: 600 }
                    : { background: 'var(--bg-soft)', borderColor: 'var(--line)', color: 'var(--text-muted)' }
                }
              >
                {m}m
              </button>
            ))}
          </div>

          <div className="w-full mt-4 pt-4 border-t border-[var(--line)] space-y-2">
            <div className="flex items-center justify-between text-[11px] text-[var(--text-muted)]">
              <span className="inline-flex items-center gap-1 font-medium">
                {ambient === 'off' ? <VolumeX className="w-3.5 h-3.5" /> : <Volume2 className="w-3.5 h-3.5" style={{ color: 'var(--dio-mint-deep)' }} />}
                专注环境白噪音（本地合成）
              </span>
            </div>
            <div className="grid grid-cols-4 gap-1">
              {([
                ['off', '静音'],
                ['rain', '雨声'],
                ['brown', '棕噪'],
                ['white', '白噪'],
              ] as const).map(([k, lbl]) => (
                <button
                  key={k}
                  type="button"
                  onClick={() => switchAmbient(k)}
                  className="py-1 rounded-full text-[11px] border cursor-pointer transition-colors"
                  style={
                    ambient === k
                      ? { background: 'var(--dio-mint-tint)', borderColor: 'var(--dio-mint-deep)', color: 'var(--dio-mint-deep)', fontWeight: 600 }
                      : { background: 'var(--bg-soft)', borderColor: 'var(--line)', color: 'var(--text-muted)' }
                  }
                >
                  {lbl}
                </button>
              ))}
            </div>
          </div>

          <div className="w-full mt-4 pt-4 border-t border-[var(--line)] grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={onGoGlossary}
              className="px-3 py-2 rounded-xl bg-[var(--bg-soft)] hover:bg-[var(--bg-alt)] border border-[var(--line)] text-xs font-medium text-[var(--text-secondary)] cursor-pointer transition-colors"
            >
              5min 术语闪卡
            </button>
            <button
              type="button"
              onClick={onGoCheatSheet}
              className="px-3 py-2 rounded-xl bg-[var(--bg-soft)] hover:bg-[var(--bg-alt)] border border-[var(--line)] text-xs font-medium text-[var(--text-secondary)] cursor-pointer transition-colors inline-flex items-center justify-center gap-1"
            >
              <BookMarked className="w-3.5 h-3.5" style={{ color: 'var(--dio-coral-deep)' }} />
              考前小抄 {starsCount > 0 ? `(${starsCount})` : ''}
            </button>
          </div>
        </div>
      </section>

      {/* ==================== SM-2 Forgetting Curve Alert + Exam Score Estimator ==================== */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <div className="lg:col-span-6 rounded-[22px] border border-[var(--line)] bg-[var(--surface)] p-5 shadow-[var(--shadow-1)] flex flex-col justify-between gap-4">
          <div>
            <div className="inline-flex items-center gap-1.5 text-xs font-semibold" style={{ color: 'var(--dio-coral-deep)' }}>
              <Brain className="w-4 h-4" />
              <span>SM-2 遗忘曲线 · 今日濒临遗忘预警</span>
            </div>
            <h2 className="text-base font-bold text-[var(--text)] mt-1" style={{ fontFamily: 'var(--font-display)' }}>
              今日待巩固：{srsDue?.counts.questions ?? 0} 道高危题 · {srsDue?.counts.glossary ?? 0} 个双语词
            </h2>
            <p className="text-xs text-[var(--text-muted)] mt-1 leading-relaxed">
              系统根据你在错题与 3D 闪卡中点击的「重来 / 模糊 / 熟练 / 秒杀」自动计算复习间隔，优先抢救最容易忘的考点。
            </p>
          </div>

          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={onGoReview}
              className="dh-btn !min-h-[36px] !px-4 !text-xs"
              style={{ background: 'var(--dio-coral-deep)', color: 'var(--dio-white)' }}
            >
              抢救待复习题 ({srsDue?.counts.questions ?? 0})
            </button>
            <button
              type="button"
              onClick={onGoGlossary}
              className="dh-btn dh-btn-secondary !min-h-[36px] !px-4 !text-xs"
            >
              速刷易忘双语词 ({srsDue?.counts.glossary ?? 0})
            </button>
            <button
              type="button"
              onClick={onGoCheatSheet}
              className="dh-btn dh-btn-secondary !min-h-[36px] !px-4 !text-xs"
            >
              打开考前小抄 / 打印 A4
            </button>
          </div>
        </div>

        <div className="lg:col-span-6 rounded-[22px] border border-[var(--line)] bg-[var(--surface)] p-5 shadow-[var(--shadow-1)] space-y-3">
          <div className="flex items-center justify-between">
            <div className="inline-flex items-center gap-1.5 text-xs font-semibold" style={{ color: 'var(--dio-mint-deep)' }}>
              <TrendingUp className="w-4 h-4" />
              <span>全科闭卷实时估分仪 & 20 天冲刺打卡格</span>
            </div>
            <span className="text-[11px] text-[var(--text-muted)] font-mono">目标 80–90 分</span>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
            {courses.map((courseObj) => {
              const c = courseObj.name;
              const st = overview?.courses.find((x) => x.course === c);
              const cov = st ? st.practiced_questions / Math.max(1, st.total_questions) : 0;
              const acc = st ? st.first_accuracy / 100 : 0;
              const est = Math.min(96, Math.round(52 + cov * 26 + acc * 16));
              return (
                <div
                  key={courseObj.id}
                  className={`zone-${courseObj.accent} p-3 rounded-2xl bg-[var(--bg-soft)] border border-[var(--line)] text-center`}
                >
                  <div className="text-[11px] text-[var(--text-muted)] truncate">{c.replace('心理学', '')}</div>
                  <div className="text-xl font-mono font-bold tabular-nums mt-0.5" style={{ color: 'var(--zone-deep)' }}>
                    {est}
                    <span className="text-[11px] font-normal text-[var(--text-muted)] ml-0.5">分</span>
                  </div>
                </div>
              );
            })}
          </div>

          <div className="pt-1">
            <div className="grid grid-cols-10 sm:grid-cols-20 gap-1" title="20 天打卡热力格（深绿=3微块全完）">
              {DAY_PLAN.map((d) => {
                const cnt = [0, 1, 2].filter((idx) =>
                  Boolean(overview?.plan_progress.find((p) => p.day_num === d.day && p.slot_idx === idx && p.done))
                ).length;
                const bg =
                  cnt === 3
                    ? 'var(--dio-mint-deep)'
                    : cnt === 2
                    ? 'var(--dio-mint)'
                    : cnt === 1
                    ? 'var(--dio-mint-tint)'
                    : 'var(--bg-alt)';
                return (
                  <button
                    key={d.day}
                    type="button"
                    onClick={() => setSelectedDay(d.day)}
                    title={`Day ${d.day}：已完成 ${cnt}/3 微块`}
                    className="h-5 rounded-md border border-[var(--line)] cursor-pointer transition-transform hover:scale-110"
                    style={{ background: bg }}
                  />
                );
              })}
            </div>
          </div>
        </div>
      </section>

      {/* ==================== Dynamic Topic Mastery Heatmap ==================== */}
      <section className="rounded-[22px] border border-[var(--line)] bg-[var(--surface)] p-6 shadow-[var(--shadow-1)]">
        <div className="flex flex-wrap items-center justify-between gap-3 mb-5">
          <div>
            <div className="inline-flex items-center gap-1.5 text-xs font-semibold" style={{ color: 'var(--dio-sky-deep)' }}>
              <Flame className="w-4 h-4" />
              <span>{totalTopics} 个一级考点单元覆盖与隔天复测热力图</span>
            </div>
            <h2 className="text-lg font-bold text-[var(--text)] mt-0.5" style={{ fontFamily: 'var(--font-display)' }}>
              点击任意考点胶囊，直达 3 分钟双语微课与 90s 动画短视频
            </h2>
          </div>

          <div className="flex flex-wrap items-center gap-3 text-xs text-[var(--text-muted)]">
            <span className="inline-flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-full bg-[var(--line-mid)]" /> 未开始
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-full" style={{ background: 'var(--dio-sky-deep)' }} /> 练习中
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-full" style={{ background: 'var(--dio-coral-deep)' }} /> 需回炉
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-full" style={{ background: 'var(--dio-mint-deep)' }} /> 隔天已掌握
            </span>
          </div>
        </div>

        <div className="space-y-5">
          {courses.map((courseObj) => {
            const course = courseObj.name;
            const items = overview?.topic_heatmap.filter((t) => t.course === course) || [];
            return (
              <div key={courseObj.id} className={`zone-${courseObj.accent}`}>
                <div className="flex items-center gap-2 mb-2.5">
                  <span className="w-2 h-2 rounded-full" style={{ background: 'var(--zone-deep)' }} />
                  <span className="text-xs font-bold text-[var(--text)]">{course}</span>
                  <span className="text-[11px] text-[var(--text-muted)] tabular-nums">({items.length} 单元)</span>
                </div>
                <div className="flex flex-wrap gap-2">
                  {items.map((item) => {
                    const styleMap: Record<string, React.CSSProperties> = {
                      mastered: {
                        background: 'var(--dio-mint-tint)',
                        borderColor: 'var(--dio-mint-deep)',
                        color: 'var(--dio-mint-deep)',
                      },
                      needs_review: {
                        background: 'var(--dio-coral-tint)',
                        borderColor: 'var(--dio-coral-deep)',
                        color: 'var(--dio-coral-deep)',
                      },
                      practicing: {
                        background: 'var(--dio-sky-tint)',
                        borderColor: 'var(--dio-sky-deep)',
                        color: 'var(--dio-sky-deep)',
                      },
                      unseen: {
                        background: 'var(--bg-soft)',
                        borderColor: 'var(--line)',
                        color: 'var(--text-secondary)',
                      },
                    };
                    return (
                      <button
                        key={item.topic}
                        type="button"
                        onClick={() => onGoLearn(item.course, item.topic)}
                        style={styleMap[item.status] || styleMap.unseen}
                        className="px-3 py-1.5 rounded-full border text-xs font-medium cursor-pointer transition-transform hover:-translate-y-0.5 flex items-center gap-1.5"
                      >
                        <Sparkles className="w-3 h-3 opacity-70" />
                        <span>{item.topic}</span>
                        {item.wrong_due > 0 && (
                          <span className="font-mono text-[10px] font-bold">({item.wrong_due})</span>
                        )}
                      </button>
                    );
                  })}
                </div>
              </div>
            );
          })}
        </div>
      </section>
    </div>
  );
};
