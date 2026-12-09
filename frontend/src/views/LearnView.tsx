import React, { useEffect, useState } from 'react';
import {
  ArrowUpRight,
  Award,
  BookOpen,
  ChevronLeft,
  ChevronRight,
  Image as ImageIcon,
  Mic,
  PlayCircle,
  Sparkles,
  Target,
  X,
} from 'lucide-react';
import { api } from '../api';
import { MathText } from '../components/MathText';
import { QuestionRunner } from '../components/QuestionRunner';
import { VideoLibraryPanel } from '../components/VideoLibraryPanel';
import { VisualizerHost } from '../components/visualizers/VisualizerHost';
import type {
  CourseItem,
  CourseName,
  CourseVideo,
  GeneratedVideoInfo,
  GlossaryTerm,
  LectureTranscriptMeta,
  MicroLesson,
  OverviewData,
  PastExamsPayload,
  Question,
  SlideItem,
} from '../types';

interface LearnViewProps {
  courses: CourseItem[];
  lessons: MicroLesson[];
  glossary: GlossaryTerm[];
  slides: SlideItem[];
  videos: CourseVideo[];
  transcripts?: LectureTranscriptMeta[];
  generatedVideos?: Record<string, GeneratedVideoInfo>;
  canGenerateVideo?: boolean;
  overview: OverviewData | null;
  pastExams?: PastExamsPayload | null;
  selectedCourse: CourseName;
  selectedTopic: string;
  onSelect: (course: CourseName, topic: string) => void;
  onGoPastExams?: (course: CourseName, tab?: 'papers' | 'drill' | 'ranking') => void;
  onOpenTranscript?: (id: string) => void;
  onRefresh: () => void;
}

type LessonSection = 'core' | 'visuals' | 'template' | 'practice';

export const LearnView: React.FC<LearnViewProps> = ({
  courses,
  lessons,
  glossary,
  slides,
  videos,
  transcripts = [],
  generatedVideos = {},
  canGenerateVideo = false,
  overview,
  pastExams,
  selectedCourse,
  selectedTopic,
  onSelect,
  onGoPastExams,
  onOpenTranscript,
  onRefresh,
}) => {
  const [section, setSection] = useState<LessonSection>('core');
  const [curQuestion, setCurQuestion] = useState<Question | null>(null);
  const [lightboxIdx, setLightboxIdx] = useState<number | null>(null);
  const [showWorkedAns, setShowWorkedAns] = useState(false);
  const [clozeMode, setClozeMode] = useState(false);
  const [revealedCloze, setRevealedCloze] = useState<Record<number, boolean>>({});
  const [recallMode, setRecallMode] = useState(false);
  const [recallDraft, setRecallDraft] = useState('');
  const [recallRevealed, setRecallRevealed] = useState(false);

  const courseLessons = lessons.filter((l) => l.course === selectedCourse);
  const curLesson = courseLessons.find((l) => l.topic === selectedTopic) || courseLessons[0];
  const topicSlides = curLesson
    ? slides.filter((s) => curLesson.slide_ids.includes(s.id) || (s.course === curLesson.course && s.topic === curLesson.topic))
    : [];
  const topicPastQuestions = curLesson && pastExams
    ? pastExams.questions.filter((q) => q.course === curLesson.course && q.topic === curLesson.topic)
    : [];
  const topicTranscripts = curLesson
    ? transcripts.filter(
        (t) =>
          t.course === curLesson.course &&
          (t.topic === curLesson.topic || (t.topics || []).includes(curLesson.topic))
      )
    : [];

  useEffect(() => {
    setShowWorkedAns(false);
    setLightboxIdx(null);
    setClozeMode(false);
    setRevealedCloze({});
    setRecallDraft('');
    setRecallRevealed(false);
    if (section === 'practice' && curLesson) {
      loadNext();
    }
  }, [curLesson?.id, section]);

  useEffect(() => {
    if (lightboxIdx === null) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setLightboxIdx(null);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [lightboxIdx]);

  const loadNext = async () => {
    if (!curLesson) return;
    const res = await api.getNextQuestion({ course: curLesson.course, topic: curLesson.topic, mode: 'learn' });
    setCurQuestion(res.question);
  };

  const curCourseMeta = courses.find((c) => c.name === selectedCourse);
  const zoneClass = `zone-${curCourseMeta?.accent || (selectedCourse === '认知心理学' ? 'mint' : selectedCourse === '发展心理学' ? 'coral' : 'sky')}`;
  const topicVideosCount = curLesson
    ? videos.filter((v) => v.course === curLesson.course && v.topic === curLesson.topic).length
    : 0;

  return (
    <div className={`grid grid-cols-1 lg:grid-cols-12 gap-6 items-start ${zoneClass}`}>
      {/* Left Chapter Rail */}
      <aside className="lg:col-span-4 xl:col-span-3 space-y-3 lg:sticky lg:top-[28px]">
        <div className="rounded-2xl border border-[var(--line)] bg-[var(--surface)] p-1.5 flex flex-wrap gap-1 shadow-[var(--shadow-1)]">
          {courses.map((c) => {
            const active = selectedCourse === c.name;
            return (
              <button
                key={c.id}
                type="button"
                onClick={() => {
                  const first = lessons.find((l) => l.course === c.name);
                  onSelect(c.name, first?.topic || '');
                }}
                className="flex-1 min-w-[74px] py-1.5 px-2 rounded-xl text-xs font-semibold cursor-pointer transition-all truncate"
                style={
                  active
                    ? { background: 'var(--zone-deep)', color: 'var(--dio-white)' }
                    : { color: 'var(--text-secondary)' }
                }
              >
                {c.name.replace('心理学', '')}
              </button>
            );
          })}
        </div>

        <div className="rounded-[22px] border border-[var(--line)] bg-[var(--surface)] p-2.5 space-y-1 max-h-[68vh] overflow-y-auto shadow-[var(--shadow-1)]">
          {courseLessons.map((ml, idx) => {
            const hm = overview?.topic_heatmap.find((h) => h.course === ml.course && h.topic === ml.topic);
            const active = curLesson?.id === ml.id;
            const dotColor =
              hm?.status === 'mastered'
                ? 'var(--dio-mint-deep)'
                : hm?.status === 'needs_review'
                ? 'var(--dio-coral-deep)'
                : hm?.status === 'practicing'
                ? 'var(--dio-sky-deep)'
                : 'var(--line-mid)';

            return (
              <button
                key={ml.id}
                type="button"
                onClick={() => onSelect(ml.course, ml.topic)}
                className="w-full text-left px-3 py-2.5 rounded-xl text-xs transition-all cursor-pointer flex items-center justify-between gap-2"
                style={
                  active
                    ? { background: 'var(--zone-tint)', color: 'var(--zone-deep)', fontWeight: 600 }
                    : { color: 'var(--text-secondary)' }
                }
              >
                <span className="truncate">
                  <span className="font-mono opacity-60 mr-1.5">{String(idx + 1).padStart(2, '0')}</span>
                  {ml.topic}
                </span>
                <span className="w-2.5 h-2.5 rounded-full shrink-0" style={{ background: dotColor }} title={hm?.status || 'unseen'} />
              </button>
            );
          })}
        </div>
      </aside>

      {/* Main Editorial Reading Canvas */}
      <div className="lg:col-span-8 xl:col-span-9 space-y-5">
        {curLesson ? (
          <>
            {/* Topic Header & Segmented Sub-tabs */}
            <div className="rounded-[22px] border border-[var(--line)] bg-[var(--surface)] p-6 shadow-[var(--shadow-1)]">
              <div className="flex flex-wrap items-start justify-between gap-4">
                <div>
                  <div className="flex flex-wrap items-center gap-2 text-xs">
                    <span
                      className="px-2.5 py-0.5 rounded-full font-semibold"
                      style={{ background: 'var(--zone-tint)', color: 'var(--zone-deep)' }}
                    >
                      {curLesson.course}
                    </span>
                    <span className="px-2.5 py-0.5 rounded-full bg-[var(--bg-alt)] text-[var(--text-muted)] font-mono tabular-nums">
                      Day {curLesson.day_assigned} · {curLesson.exam_priority} · {curLesson.est_minutes} min
                    </span>
                    {topicPastQuestions.length > 0 && (
                      <button
                        type="button"
                        onClick={() => onGoPastExams?.(curLesson.course, 'drill')}
                        className="px-2.5 py-0.5 rounded-full font-semibold flex items-center gap-1 cursor-pointer"
                        style={{ background: 'var(--dio-amber-tint)', color: 'var(--dio-amber-deep)' }}
                      >
                        <Award className="w-3 h-3" />
                        历年真题考过 {topicPastQuestions.length} 题
                      </button>
                    )}
                  </div>
                  <h1 className="text-2xl font-bold text-[var(--text)] mt-2.5" style={{ fontFamily: 'var(--font-display)' }}>
                    {curLesson.topic}
                  </h1>
                </div>
              </div>

              {/* 4 Clean Segmented Sub-tabs */}
              <div className="mt-5 pt-4 border-t border-[var(--line)] flex flex-wrap gap-2">
                {[
                  { key: 'core' as const, label: '① 核心机制与防混', icon: <BookOpen className="w-3.5 h-3.5" /> },
                  {
                    key: 'visuals' as const,
                    label: `② 精讲MP4 · B站短视频 · 课件 (${(curLesson && generatedVideos[curLesson.id] ? '1精讲+' : '')}${topicVideosCount}B站 / ${topicSlides.length}图)`,
                    icon: <ImageIcon className="w-3.5 h-3.5" />,
                  },
                  { key: 'template' as const, label: '③ 考场骨架与例题', icon: <Target className="w-3.5 h-3.5" /> },
                  { key: 'practice' as const, label: '④ 单元变式闯关', icon: <PlayCircle className="w-3.5 h-3.5" /> },
                ].map((t) => {
                  const active = section === t.key;
                  return (
                    <button
                      key={t.key}
                      type="button"
                      onClick={() => setSection(t.key)}
                      className="px-3.5 py-2 rounded-[8px] text-xs font-semibold flex items-center gap-1.5 cursor-pointer transition-colors border"
                      style={
                        active
                          ? { background: 'var(--action)', borderColor: 'var(--action)', color: 'var(--on-action)' }
                          : { background: 'var(--bg-soft)', borderColor: 'var(--divider)', color: 'var(--text-secondary)' }
                      }
                    >
                      {t.icon}
                      {t.label}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Section 1: Core Mechanism & Confusable Pairs */}
            {section === 'core' && (
              <div className="space-y-5 animate-rise">
                <div className="rounded-[22px] border border-[var(--line)] bg-[var(--surface)] p-6 shadow-[var(--shadow-1)] space-y-5">
                  <div
                    className="p-4 rounded-2xl border-l-4 text-[15px] leading-relaxed text-[var(--text)]"
                    style={{ background: 'var(--bg-soft)', borderLeftColor: 'var(--zone-deep)' }}
                  >
                    <MathText text={curLesson.plain_summary} glossary={glossary} />
                  </div>

                  <div>
                    <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
                      <h3 className="text-sm font-bold text-[var(--text)] flex items-center gap-2">
                        <Sparkles className="w-4 h-4" style={{ color: 'var(--action)' }} />
                        双语核心得分点（点击彩色术语胶囊可查英汉释义）
                      </h3>
                      <button
                        type="button"
                        onClick={() => {
                          setRecallMode((v) => !v);
                          setRecallRevealed(false);
                        }}
                        className="source-chip"
                        style={
                          recallMode
                            ? { background: 'var(--action-subtle)', borderColor: 'var(--action)', color: 'var(--action)' }
                            : undefined
                        }
                      >
                        {recallMode ? '退出关答案回忆' : '关答案主动回忆'}
                      </button>
                    </div>

                    {recallMode && !recallRevealed ? (
                      <div className="p-4 rounded-[10px] border border-[var(--divider)] bg-[var(--bg-soft)] space-y-3">
                        <div className="text-xs font-semibold text-[var(--text)]">
                          先不看要点，试着用你自己的 1–2 句话复述「{curLesson.topic}」的核心机制与关键实验：
                        </div>
                        <textarea
                          rows={3}
                          value={recallDraft}
                          onChange={(e) => setRecallDraft(e.target.value)}
                          placeholder="先主动回忆写下关键词或结论，再对照标准得分点..."
                          className="w-full p-3 rounded-[8px] border border-[var(--line-mid)] bg-[var(--surface)] text-sm text-[var(--text)]"
                        />
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-xs text-[var(--text-muted)]">主动检索后再对照要点，长期记忆保留更稳</span>
                          <button
                            type="button"
                            onClick={() => setRecallRevealed(true)}
                            className="dh-btn dh-btn-accent !min-h-[34px] !text-xs"
                          >
                            展开要点对照自评
                          </button>
                        </div>
                      </div>
                    ) : (
                      <>
                        {recallMode && recallDraft.trim() && (
                          <div className="mb-3 p-3 rounded-[8px] border border-[var(--divider)] bg-[var(--action-subtle)]/50 text-xs text-[var(--text-secondary)]">
                            <strong style={{ color: 'var(--action)' }}>你刚才的无提示回忆：</strong>
                            {recallDraft}
                          </div>
                        )}
                        <ul className="space-y-2 text-sm text-[var(--text-secondary)]">
                          {curLesson.bilingual_key_points.map((pt, i) => (
                            <li
                              key={i}
                              className="flex items-start gap-2.5 p-3 rounded-[8px] bg-[var(--bg-soft)] border border-[var(--divider)]"
                            >
                              <span
                                className="w-5 h-5 rounded-[6px] text-[11px] font-mono font-bold flex items-center justify-center shrink-0 mt-0.5 tabular-nums"
                                style={{ background: 'var(--zone-tint)', color: 'var(--zone-deep)' }}
                              >
                                {i + 1}
                              </span>
                              <div className="leading-relaxed">
                                <MathText text={pt} glossary={glossary} />
                              </div>
                            </li>
                          ))}
                        </ul>
                      </>
                    )}
                  </div>

                  {curLesson.confusable_pairs.length > 0 && (
                    <div>
                      <h3 className="text-sm font-bold text-[var(--text)] mb-3">易混概念对比（防丢分）</h3>
                      <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                        {curLesson.confusable_pairs.map((cp, i) => (
                          <div
                            key={i}
                            className="p-4 rounded-2xl border"
                            style={{ background: 'var(--dio-amber-tint)', borderColor: 'var(--line)' }}
                          >
                            <div className="text-xs font-bold mb-1.5" style={{ color: 'var(--dio-amber-deep)' }}>
                              <MathText text={cp.a} glossary={glossary} /> <span className="mx-1">vs</span>{' '}
                              <MathText text={cp.b} glossary={glossary} />
                            </div>
                            <div className="text-xs text-[var(--text-secondary)] leading-relaxed">
                              <MathText text={cp.diff} glossary={glossary} />
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

                  {curLesson.source_refs.length > 0 && (
                    <div className="pt-3 border-t border-[var(--line)] text-xs text-[var(--text-muted)]">
                      <strong className="text-[var(--text-secondary)]">当期讲义溯源：</strong>
                      {curLesson.source_refs.join(' · ')}
                    </div>
                  )}

                  {topicTranscripts.length > 0 && onOpenTranscript && (
                    <div
                      className="p-4 rounded-2xl border space-y-2.5"
                      style={{ background: 'var(--zone-tint)', borderColor: 'var(--line-mid)' }}
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="text-xs font-bold flex items-center gap-1.5" style={{ color: 'var(--zone-deep)' }}>
                          <Mic className="w-4 h-4" />
                          本章课堂原声精校讲义（关联 {topicTranscripts.length} 讲 · 直读老师原话）
                        </span>
                        <span className="text-[11px] text-[var(--text-muted)]">
                          支持时间戳切换、全文检索与 GPT-5 单节精讲
                        </span>
                      </div>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                        {topicTranscripts.map((tr) => (
                          <button
                            key={tr.id}
                            type="button"
                            onClick={() => onOpenTranscript(tr.id)}
                            className="text-left p-3 rounded-xl bg-[var(--surface)] border border-[var(--line)] hover:border-[var(--zone-deep)] transition-all cursor-pointer flex items-start justify-between gap-2 group"
                          >
                            <div className="min-w-0 space-y-1">
                              <div className="text-xs font-bold text-[var(--text)] line-clamp-1 group-hover:text-[var(--zone-deep)]">
                                {tr.title}
                              </div>
                              <div className="text-[11px] text-[var(--text-muted)] flex flex-wrap items-center gap-2">
                                {tr.teacher && <span>{tr.teacher}</span>}
                                {tr.date_label && <span className="font-mono">{tr.date_label}</span>}
                                <span className="font-mono">{(tr.char_count / 1000).toFixed(1)}k字</span>
                              </div>
                            </div>
                            <ArrowUpRight className="w-4 h-4 shrink-0 text-[var(--text-muted)] group-hover:text-[var(--zone-deep)] mt-0.5" />
                          </button>
                        ))}
                      </div>
                    </div>
                  )}

                  {topicPastQuestions.length > 0 && (
                    <div
                      className="p-4 rounded-2xl border space-y-2.5"
                      style={{ background: 'var(--dio-amber-tint)', borderColor: 'var(--line-mid)' }}
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="text-xs font-bold flex items-center gap-1.5" style={{ color: 'var(--dio-amber-deep)' }}>
                          <Award className="w-4 h-4" />
                          本考点历年真题原题直览（{topicPastQuestions.length} 题）
                        </span>
                        <button
                          type="button"
                          onClick={() => onGoPastExams?.(curLesson.course, 'drill')}
                          className="text-xs font-semibold underline cursor-pointer"
                          style={{ color: 'var(--dio-amber-deep)' }}
                        >
                          去「历年真题」直刷本考点真题 →
                        </button>
                      </div>
                      <div className="space-y-1.5">
                        {topicPastQuestions.slice(0, 4).map((pq) => (
                          <div
                            key={pq.id}
                            className="p-2.5 rounded-xl bg-[var(--surface)] border border-[var(--line)] text-xs text-[var(--text-secondary)]"
                          >
                            <span className="font-mono font-semibold mr-1.5" style={{ color: 'var(--dio-amber-deep)' }}>
                              [{pq.source.reference}]
                            </span>
                            <span className="text-[var(--text)]">{pq.prompt}</span>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              </div>
            )}

            {/* Section 2: Interactive Visualizers + Video Classroom + HD Slide Deck */}
            {section === 'visuals' && (
              <div className="space-y-5 animate-rise">
                <VideoLibraryPanel
                  course={curLesson.course}
                  topic={curLesson.topic}
                  videos={videos}
                  lesson={curLesson}
                  slides={topicSlides}
                  generatedVideo={generatedVideos[curLesson.id] || null}
                  canGenerateVideo={canGenerateVideo}
                  onVideoGenerated={onRefresh}
                  onRefreshVideos={onRefresh}
                />

                {curLesson.interactive_widget_id && (
                  <div className="rounded-[22px] border border-[var(--line)] bg-[var(--surface)] p-5 shadow-[var(--shadow-1)]">
                    <VisualizerHost widgetId={curLesson.interactive_widget_id} />
                  </div>
                )}

                <div className="rounded-[22px] border border-[var(--line)] bg-[var(--surface)] p-6 shadow-[var(--shadow-1)]">
                  <div className="flex items-center justify-between mb-4">
                    <h3 className="text-sm font-bold text-[var(--text)] flex items-center gap-2">
                      <ImageIcon className="w-4 h-4" style={{ color: 'var(--zone-deep)' }} />
                      当期高清课件核心图解（{topicSlides.length} 张 · 点击全屏放大）
                    </h3>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    {topicSlides.map((sl, idx) => (
                      <button
                        key={sl.id}
                        type="button"
                        onClick={() => setLightboxIdx(idx)}
                        className="group text-left rounded-2xl border border-[var(--line)] bg-[var(--bg-soft)] overflow-hidden hover:border-[var(--zone-deep)] transition-all cursor-pointer shadow-[var(--shadow-1)] hover:shadow-[var(--shadow-2)]"
                      >
                        <div className="aspect-video bg-[var(--bg-alt)] overflow-hidden">
                          <img
                            src={sl.url}
                            alt={sl.caption}
                            className="w-full h-full object-cover group-hover:scale-[1.03] transition-transform duration-300"
                            loading="lazy"
                          />
                        </div>
                        <div className="p-3">
                          <div className="text-xs font-semibold text-[var(--text)] line-clamp-1">{sl.caption}</div>
                          <div className="text-[11px] text-[var(--text-muted)] line-clamp-2 mt-1">
                            {sl.ocr_snippet || `${sl.source_lecture} · P${sl.source_page}`}
                          </div>
                        </div>
                      </button>
                    ))}
                  </div>
                </div>
              </div>
            )}

            {/* Section 3: Exam Template & Worked Example */}
            {section === 'template' && (
              <div className="space-y-5 animate-rise">
                <div className="rounded-[22px] border border-[var(--line)] bg-[var(--surface)] p-6 shadow-[var(--shadow-1)] space-y-5">
                  <div
                    className="p-4 rounded-2xl border space-y-2.5"
                    style={{ background: 'var(--dio-mint-tint)', borderColor: 'var(--dio-mint-deep)' }}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="text-xs font-bold" style={{ color: 'var(--dio-mint-deep)' }}>
                        考场万能答题骨架
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          setClozeMode((c) => !c);
                          setRevealedCloze({});
                        }}
                        className="px-3 py-1 rounded-full text-[11px] font-semibold cursor-pointer border"
                        style={
                          clozeMode
                            ? { background: 'var(--dio-mint-deep)', borderColor: 'var(--dio-mint-deep)', color: 'var(--dio-white)' }
                            : { background: 'var(--surface)', borderColor: 'var(--dio-mint-deep)', color: 'var(--dio-mint-deep)' }
                        }
                      >
                        {clozeMode ? '还原完整骨架' : '✍ 关键词挖空默写训练'}
                      </button>
                    </div>

                    {!clozeMode ? (
                      <div className="text-sm text-[var(--text)] leading-relaxed">
                        <MathText text={curLesson.exam_template} glossary={glossary} />
                      </div>
                    ) : (
                      <div className="text-sm text-[var(--text)] leading-loose">
                        {curLesson.exam_template
                          .split(/(\*\*[^*]+\*\*|[（(][A-Za-z][^）)]{1,28}[）)]|「[^」]{2,16}」)/g)
                          .map((seg, idx) => {
                            const isKey =
                              (seg.startsWith('**') && seg.endsWith('**')) ||
                              ((seg.startsWith('(') || seg.startsWith('（')) && seg.length > 3) ||
                              (seg.startsWith('「') && seg.endsWith('」'));
                            if (!isKey) return <React.Fragment key={idx}>{seg}</React.Fragment>;
                            const clean = seg.replace(/^\*\*|\*\*$/g, '');
                            const shown = Boolean(revealedCloze[idx]);
                            return (
                              <button
                                key={idx}
                                type="button"
                                onClick={() => setRevealedCloze((r) => ({ ...r, [idx]: !r[idx] }))}
                                className="inline-flex items-center mx-1 px-2.5 py-0.5 rounded-lg border text-xs font-semibold cursor-pointer transition"
                                style={
                                  shown
                                    ? { background: 'var(--surface)', borderColor: 'var(--dio-mint-deep)', color: 'var(--dio-mint-deep)' }
                                    : { background: 'var(--dio-amber-tint)', borderColor: 'var(--dio-amber-deep)', color: 'var(--dio-amber-deep)' }
                                }
                              >
                                {shown ? clean : '［ 点击默写核对 ］'}
                              </button>
                            );
                          })}
                      </div>
                    )}
                  </div>

                  <div className="p-5 rounded-2xl border border-[var(--line)] bg-[var(--bg-soft)] space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-xs font-bold text-[var(--text)]">经典母题拆解</span>
                      <span className="text-xs text-[var(--text-muted)]">{curLesson.worked_example.source}</span>
                    </div>
                    <div className="text-sm font-medium text-[var(--text)] leading-relaxed">
                      <MathText text={curLesson.worked_example.prompt} glossary={glossary} />
                    </div>
                    <button
                      type="button"
                      onClick={() => setShowWorkedAns((v) => !v)}
                      className="dh-btn dh-btn-secondary !min-h-[34px] !px-4 !text-xs"
                    >
                      {showWorkedAns ? '收起采分点解析' : '展开逐条采分点与标准答案'}
                    </button>

                    {showWorkedAns && (
                      <div className="pt-3 border-t border-[var(--line)] space-y-2.5 text-xs animate-rise">
                        <div className="text-[var(--text-secondary)] space-y-1.5">
                          <strong className="text-[var(--text)]">拆解步骤：</strong>
                          {curLesson.worked_example.analysis_steps.map((st, idx) => (
                            <div key={idx} className="leading-relaxed">
                              <MathText text={st} glossary={glossary} />
                            </div>
                          ))}
                        </div>
                        <div className="p-3 rounded-xl bg-[var(--surface)] border border-[var(--line)] text-[var(--text)] leading-relaxed">
                          <strong>参考答案：</strong>
                          <MathText text={curLesson.worked_example.reference_answer} glossary={glossary} />
                        </div>
                      </div>
                    )}
                  </div>
                </div>
              </div>
            )}

            {/* Section 4: Unit Variant Practice */}
            {section === 'practice' && (
              <div className="space-y-4 animate-rise">
                {curQuestion ? (
                  <QuestionRunner
                    question={curQuestion}
                    glossary={glossary}
                    mode="learn"
                    onCompleted={onRefresh}
                    onNext={loadNext}
                    onSwitchQuestion={(q) => setCurQuestion(q)}
                    onOpenLesson={(c, t) => {
                      onSelect(c as CourseName, t);
                      setSection('core');
                    }}
                  />
                ) : (
                  <div className="rounded-[22px] border border-[var(--line)] bg-[var(--surface)] p-10 text-center text-sm text-[var(--text-muted)]">
                    当前单元暂无非盲测训练题，或已全部完成！可前往「仿真模考」检验盲测卷。
                  </div>
                )}
              </div>
            )}
          </>
        ) : (
          <div className="rounded-[22px] border border-[var(--line)] bg-[var(--surface)] p-10 text-center text-sm text-[var(--text-muted)]">
            加载微课中...
          </div>
        )}
      </div>

      {/* HD Slide Lightbox */}
      {lightboxIdx !== null && topicSlides[lightboxIdx] && (
        <div
          className="fixed inset-0 z-50 bg-black/80 backdrop-blur-xs flex items-center justify-center p-4"
          onClick={() => setLightboxIdx(null)}
        >
          <div
            className="max-w-5xl w-full rounded-[22px] bg-[var(--surface)] border border-[var(--line)] overflow-hidden shadow-[var(--shadow-3)] animate-rise"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between px-5 py-3 border-b border-[var(--line)]">
              <div className="text-xs font-semibold text-[var(--text)]">
                {topicSlides[lightboxIdx].caption} ({lightboxIdx + 1}/{topicSlides.length})
              </div>
              <button
                type="button"
                onClick={() => setLightboxIdx(null)}
                className="p-1.5 rounded-full hover:bg-[var(--bg-alt)] text-[var(--text-muted)] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="relative bg-black flex items-center justify-center max-h-[72vh]">
              <img
                src={topicSlides[lightboxIdx].url}
                alt={topicSlides[lightboxIdx].caption}
                className="max-h-[72vh] w-auto object-contain"
              />
              {topicSlides.length > 1 && (
                <>
                  <button
                    type="button"
                    onClick={() => setLightboxIdx((lightboxIdx - 1 + topicSlides.length) % topicSlides.length)}
                    className="absolute left-3 p-2.5 rounded-full bg-black/60 text-white hover:bg-black/80 cursor-pointer"
                  >
                    <ChevronLeft className="w-5 h-5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => setLightboxIdx((lightboxIdx + 1) % topicSlides.length)}
                    className="absolute right-3 p-2.5 rounded-full bg-black/60 text-white hover:bg-black/80 cursor-pointer"
                  >
                    <ChevronRight className="w-5 h-5" />
                  </button>
                </>
              )}
            </div>
            <div className="p-4 text-xs text-[var(--text-secondary)]">
              <strong>讲义定位：</strong>
              {topicSlides[lightboxIdx].source_lecture} P{topicSlides[lightboxIdx].source_page} ·{' '}
              {topicSlides[lightboxIdx].ocr_snippet}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
