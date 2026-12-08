import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowRight,
  Award,
  BookOpen,
  ChevronLeft,
  ChevronRight,
  Eye,
  EyeOff,
  FileText,
  Flame,
  Image as ImageIcon,
  ListChecks,
  Search,
  Sparkles,
  Star,
  X,
  ZoomIn,
} from 'lucide-react';
import { api } from '../api';
import { QuestionRunner } from '../components/QuestionRunner';
import { useToast } from '../components/Toast';
import type { CourseItem, CourseName, GlossaryTerm, PastExamBlock, PastExamsPayload, Question, StarredItem } from '../types';

interface PastExamsViewProps {
  courses?: CourseItem[];
  data: PastExamsPayload | null;
  glossary: GlossaryTerm[];
  stars?: StarredItem[];
  initialCourse?: CourseName;
  initialArchiveId?: string;
  initialTab?: 'papers' | 'drill' | 'ranking';
  onGoExam: (course: CourseName, kind: 'past' | 'blind') => void;
  onGoLearn: (course: CourseName, topic: string) => void;
  onRefresh: () => void;
}

const DEFAULT_COURSES: CourseName[] = ['认知心理学', '发展心理学', '心理测量'];

export const PastExamsView: React.FC<PastExamsViewProps> = ({
  courses = [],
  data,
  glossary,
  stars = [],
  initialCourse = '认知心理学',
  initialArchiveId,
  initialTab = 'papers',
  onGoExam,
  onGoLearn,
  onRefresh,
}) => {
  const toast = useToast();
  const courseList = useMemo<CourseName[]>(() => {
    const names = courses.length > 0 ? courses.map((c) => c.name) : [...DEFAULT_COURSES];
    for (const a of data?.archives || []) {
      if (a.course && !names.includes(a.course)) names.push(a.course);
    }
    return names;
  }, [courses, data]);
  const [course, setCourse] = useState<CourseName>(initialCourse);
  const [tab, setTab] = useState<'papers' | 'drill' | 'ranking'>(initialTab);
  const [selectedArchiveId, setSelectedArchiveId] = useState<string>(initialArchiveId || '');
  const [paperSearch, setPaperSearch] = useState('');
  const [paperViewMode, setPaperViewMode] = useState<'full' | 'images'>('full');
  const [maskAnswers, setMaskAnswers] = useState(false);
  const [revealedBlocks, setRevealedBlocks] = useState<Record<number, boolean>>({});
  const [lightboxIdx, setLightboxIdx] = useState<number | null>(null);

  const [kindFilter, setKindFilter] = useState<'all' | '历史题面' | '回忆题整理' | '根据旧题改编'>('all');
  const [topicFilter, setTopicFilter] = useState<string>('全部');
  const [activeQ, setActiveQ] = useState<Question | null>(null);

  useEffect(() => {
    if (initialCourse) setCourse(initialCourse);
  }, [initialCourse]);

  useEffect(() => {
    if (initialArchiveId) setSelectedArchiveId(initialArchiveId);
  }, [initialArchiveId]);

  useEffect(() => {
    if (initialTab) setTab(initialTab);
  }, [initialTab]);

  useEffect(() => {
    setPaperViewMode('full');
    setLightboxIdx(null);
    setRevealedBlocks({});
  }, [selectedArchiveId, course]);

  const isStarred = (itemType: string, itemId: string) =>
    stars.some((s) => s.item_type === itemType && s.item_id === itemId);

  const handleStarQuestion = async (q: Question) => {
    const res = await api.toggleStar({
      item_type: 'past_q',
      item_id: q.id,
      course: q.course,
      title: `${q.topic}（${q.source.reference}）`,
      snippet: q.prompt,
    });
    toast(res.starred ? '已加入「考前 2 小时星标急救清单」' : '已取消星标', 'ok');
    onRefresh();
  };

  const courseArchives = useMemo(
    () => (data?.archives || []).filter((a) => a.course === course),
    [data, course]
  );

  const activeArchive = useMemo(
    () => courseArchives.find((a) => a.id === selectedArchiveId) || courseArchives[0] || null,
    [courseArchives, selectedArchiveId]
  );

  const archiveImages = activeArchive?.images || [];

  useEffect(() => {
    if (lightboxIdx === null) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setLightboxIdx(null);
      else if (e.key === 'ArrowLeft' && archiveImages.length > 1) {
        setLightboxIdx((i) => (i === null ? null : (i - 1 + archiveImages.length) % archiveImages.length));
      } else if (e.key === 'ArrowRight' && archiveImages.length > 1) {
        setLightboxIdx((i) => (i === null ? null : (i + 1) % archiveImages.length));
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [lightboxIdx, archiveImages.length]);

  const openLightboxByUrl = (url: string) => {
    const idx = archiveImages.findIndex((im) => im.url === url);
    setLightboxIdx(idx >= 0 ? idx : 0);
  };

  const courseQuestions = useMemo(() => {
    const qs = (data?.questions || []).filter((q) => q.course === course);
    return qs.filter((q) => {
      if (kindFilter !== 'all' && q.source.kind !== kindFilter) return false;
      if (topicFilter !== '全部' && q.topic !== topicFilter) return false;
      return true;
    });
  }, [data, course, kindFilter, topicFilter]);

  const courseTopics = useMemo(() => {
    const set = new Set<string>();
    for (const q of data?.questions || []) {
      if (q.course === course) set.add(q.topic);
    }
    return ['全部', ...Array.from(set)];
  }, [data, course]);

  useEffect(() => {
    if (courseQuestions.length > 0 && (!activeQ || !courseQuestions.some((q) => q.id === activeQ.id))) {
      setActiveQ(courseQuestions[0]);
    }
  }, [courseQuestions, activeQ]);

  const rankedTopics = useMemo(() => {
    const entries = Object.entries(data?.topic_hits || {})
      .filter(([key]) => key.startsWith(`${course}::`))
      .map(([key, count]) => ({ topic: key.split('::')[1] || key, count }))
      .sort((a, b) => b.count - a.count);
    return entries;
  }, [data, course]);

  const maxRankCount = Math.max(1, rankedTopics[0]?.count || 1);

  const displayBlocks = useMemo<PastExamBlock[]>(() => {
    if (!activeArchive) return [];
    const baseBlocks: PastExamBlock[] =
      activeArchive.blocks && activeArchive.blocks.length > 0
        ? activeArchive.blocks
        : activeArchive.content.split('\n').map((ln) => ({
            type: ln.trim() === '---' ? 'divider' : 'text',
            text: ln,
          }));
    const q = paperSearch.trim().toLowerCase();
    if (!q) return baseBlocks;
    return baseBlocks.filter((b) => {
      if (b.type === 'image') return (b.caption || '').toLowerCase().includes(q);
      if (b.type === 'divider') return false;
      return (b.text || '').toLowerCase().includes(q);
    });
  }, [activeArchive, paperSearch]);

  const curCourseMeta = courses.find((c) => c.name === course);
  const zc = `zone-${curCourseMeta?.accent || (course === '认知心理学' ? 'mint' : course === '发展心理学' ? 'coral' : 'sky')}`;

  return (
    <div className={`space-y-6 ${zc}`}>
      {/* Header */}
      <div className="rounded-[22px] border border-[var(--line)] bg-[var(--surface)] p-6 shadow-[var(--shadow-1)] space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <div className="inline-flex items-center gap-1.5 text-xs font-semibold" style={{ color: 'var(--dio-amber-deep)' }}>
              <Award className="w-4 h-4" />
              <span>
                历年真题核心档案馆 · {data?.stats.archive_count ?? 7} 套原卷（含 {data?.stats.total_images ?? 29} 张原卷插图）·{' '}
                {data?.stats.real_question_count ?? 0} 道真题直刷
              </span>
            </div>
            <h1 className="text-xl font-bold text-[var(--text)] mt-1" style={{ fontFamily: 'var(--font-display)' }}>
              历年真题图文原卷精读与高频复考直刷
            </h1>
            <p className="text-xs text-[var(--text-muted)] mt-1">
              完整内嵌 2021–2026 各学期原卷文本与全部 29 张原始实验图 / 对比表 / 数据图，点击插图可全屏放大。
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            {courseList.map((c) => (
              <button
                key={c}
                type="button"
                onClick={() => {
                  setCourse(c);
                  setTopicFilter('全部');
                  setSelectedArchiveId('');
                }}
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

        {/* 3 Segmented Tabs */}
        <div className="pt-3 border-t border-[var(--line)] flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap gap-2">
            {[
              { key: 'papers' as const, label: `① 历年图文原卷 (${courseArchives.length} 套)`, icon: <FileText className="w-3.5 h-3.5" /> },
              { key: 'drill' as const, label: `② 历年真题逐题直刷 (${courseQuestions.length} 题)`, icon: <ListChecks className="w-3.5 h-3.5" /> },
              { key: 'ranking' as const, label: `③ 高频复考考点榜`, icon: <Flame className="w-3.5 h-3.5" /> },
            ].map((t) => {
              const active = tab === t.key;
              return (
                <button
                  key={t.key}
                  type="button"
                  onClick={() => setTab(t.key)}
                  className="px-3.5 py-2 rounded-full text-xs font-semibold flex items-center gap-1.5 cursor-pointer border transition-all"
                  style={
                    active
                      ? { background: 'var(--zone-deep)', borderColor: 'var(--zone-deep)', color: 'var(--dio-white)' }
                      : { background: 'var(--bg-soft)', borderColor: 'var(--line)', color: 'var(--text-secondary)' }
                  }
                >
                  {t.icon}
                  {t.label}
                </button>
              );
            })}
          </div>

          <button
            type="button"
            onClick={() => onGoExam(course, 'past')}
            className="dh-btn dh-btn-secondary !min-h-[36px] !px-4 !text-xs"
          >
            进入《{course}》仿真模考
            <ArrowRight className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* Tab 1: Verbatim Past Exam Papers with Inline Figures */}
      {tab === 'papers' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start animate-rise">
          <div className="lg:col-span-4 space-y-3">
            {courseArchives.map((arc) => {
              const active = activeArchive?.id === arc.id;
              return (
                <button
                  key={arc.id}
                  type="button"
                  onClick={() => setSelectedArchiveId(arc.id)}
                  className="w-full text-left p-4 rounded-[20px] border transition-all cursor-pointer space-y-2"
                  style={
                    active
                      ? { background: 'var(--zone-tint)', borderColor: 'var(--zone-deep)', boxShadow: 'var(--shadow-2)' }
                      : { background: 'var(--surface)', borderColor: 'var(--line)', boxShadow: 'var(--shadow-1)' }
                  }
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span
                      className="px-2.5 py-0.5 rounded-full text-[11px] font-mono font-semibold"
                      style={{ background: 'var(--dio-amber-tint)', color: 'var(--dio-amber-deep)' }}
                    >
                      {arc.year_label}
                    </span>
                    <div className="flex items-center gap-1.5 text-[11px] font-mono tabular-nums">
                      {(arc.image_count || 0) > 0 && (
                        <span
                          className="px-2 py-0.5 rounded-full font-semibold inline-flex items-center gap-1"
                          style={{ background: 'var(--zone-deep)', color: 'var(--dio-white)' }}
                        >
                          <ImageIcon className="w-3 h-3" />
                          含 {arc.image_count} 图
                        </span>
                      )}
                      <span className="text-[var(--text-muted)]">{arc.char_count} 字</span>
                    </div>
                  </div>
                  <div className="text-sm font-bold text-[var(--text)] leading-snug">{arc.title}</div>
                  <div className="text-xs text-[var(--text-secondary)]">{arc.structure_summary}</div>
                  <div className="flex flex-wrap gap-1 pt-1">
                    {arc.highlights.map((h) => (
                      <span
                        key={h}
                        className="px-2 py-0.5 rounded-md text-[10px] bg-[var(--surface)] border border-[var(--line)] text-[var(--text-muted)]"
                      >
                        {h}
                      </span>
                    ))}
                  </div>
                </button>
              );
            })}
          </div>

          <div className="lg:col-span-8 rounded-[22px] border border-[var(--line)] bg-[var(--surface)] p-6 shadow-[var(--shadow-1)] space-y-4">
            {activeArchive ? (
              <>
                <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-[var(--line)]">
                  <div>
                    <h2 className="text-base font-bold text-[var(--text)]">{activeArchive.title}</h2>
                    <div className="text-xs text-[var(--text-muted)] mt-0.5">{activeArchive.structure_summary}</div>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        setMaskAnswers((m) => !m);
                        setRevealedBlocks({});
                      }}
                      className="px-3 py-1.5 rounded-full text-xs font-semibold border cursor-pointer inline-flex items-center gap-1 transition-colors"
                      style={
                        maskAnswers
                          ? { background: 'var(--dio-amber-tint)', borderColor: 'var(--dio-amber-deep)', color: 'var(--dio-amber-deep)' }
                          : { background: 'var(--bg-soft)', borderColor: 'var(--line-mid)', color: 'var(--text-secondary)' }
                      }
                    >
                      {maskAnswers ? <Eye className="w-3.5 h-3.5" /> : <EyeOff className="w-3.5 h-3.5" />}
                      {maskAnswers ? '退出遮罩背题' : '遮罩背题模式'}
                    </button>
                    {archiveImages.length > 0 && (
                      <div className="inline-flex rounded-full border border-[var(--line-mid)] bg-[var(--bg-soft)] p-0.5 text-xs">
                        <button
                          type="button"
                          onClick={() => setPaperViewMode('full')}
                          className="px-3 py-1 rounded-full font-medium cursor-pointer transition-colors"
                          style={
                            paperViewMode === 'full'
                              ? { background: 'var(--zone-deep)', color: 'var(--dio-white)' }
                              : { color: 'var(--text-secondary)' }
                          }
                        >
                          图文原貌
                        </button>
                        <button
                          type="button"
                          onClick={() => setPaperViewMode('images')}
                          className="px-3 py-1 rounded-full font-medium cursor-pointer transition-colors inline-flex items-center gap-1"
                          style={
                            paperViewMode === 'images'
                              ? { background: 'var(--zone-deep)', color: 'var(--dio-white)' }
                              : { color: 'var(--text-secondary)' }
                          }
                        >
                          <ImageIcon className="w-3 h-3" />
                          仅看原卷插图 ({archiveImages.length})
                        </button>
                      </div>
                    )}
                    <div className="relative w-48">
                      <Search className="w-3.5 h-3.5 text-[var(--text-muted)] absolute left-3 top-1/2 -translate-y-1/2" />
                      <input
                        type="text"
                        value={paperSearch}
                        onChange={(e) => setPaperSearch(e.target.value)}
                        placeholder="卷内关键词检索..."
                        className="w-full pl-8 pr-3 py-1.5 rounded-full border border-[var(--line-mid)] bg-[var(--bg-soft)] text-xs text-[var(--text)] focus:outline-none focus:border-[var(--zone-deep)]"
                      />
                    </div>
                  </div>
                </div>

                {paperViewMode === 'images' && archiveImages.length > 0 ? (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 max-h-[68vh] overflow-y-auto pr-1">
                    {archiveImages.map((im, idx) => (
                      <button
                        key={im.url}
                        type="button"
                        onClick={() => setLightboxIdx(idx)}
                        className="group text-left rounded-2xl border border-[var(--line)] bg-[var(--bg-soft)] overflow-hidden hover:border-[var(--zone-deep)] transition-all cursor-pointer shadow-[var(--shadow-1)]"
                      >
                        <div className="bg-white p-2 flex items-center justify-center min-h-[140px]">
                          <img
                            src={im.url}
                            alt={im.caption}
                            loading="lazy"
                            className="max-h-52 w-auto object-contain group-hover:scale-[1.02] transition-transform"
                          />
                        </div>
                        <div className="p-3 flex items-center justify-between gap-2 text-xs text-[var(--text-secondary)]">
                          <span className="line-clamp-2">{im.caption}</span>
                          <ZoomIn className="w-4 h-4 shrink-0 text-[var(--text-muted)] group-hover:text-[var(--zone-deep)]" />
                        </div>
                      </button>
                    ))}
                  </div>
                ) : (
                  <div className="max-h-[68vh] overflow-y-auto pr-2 space-y-2 text-[13.5px] leading-relaxed text-[var(--text-secondary)] font-sans">
                    {displayBlocks.length === 0 ? (
                      <div className="py-8 text-center text-xs text-[var(--text-muted)]">
                        未匹配到包含 "{paperSearch}" 的内容
                      </div>
                    ) : (
                      displayBlocks.map((b, idx) => {
                        if (b.type === 'divider') {
                          return (
                            <div key={idx} className="flex items-center gap-3 py-2">
                              <div className="flex-1 h-px bg-[var(--line)]" />
                              {b.text && <span className="text-[11px] font-mono text-[var(--text-muted)]">{b.text}</span>}
                              <div className="flex-1 h-px bg-[var(--line)]" />
                            </div>
                          );
                        }
                        if (b.type === 'image' && b.url) {
                          return (
                            <figure
                              key={idx}
                              className="my-3 rounded-2xl border border-[var(--line-mid)] bg-[var(--bg-soft)] overflow-hidden shadow-[var(--shadow-1)]"
                            >
                              <button
                                type="button"
                                onClick={() => openLightboxByUrl(b.url!)}
                                className="w-full bg-white p-3 flex items-center justify-center cursor-zoom-in group"
                              >
                                <img
                                  src={b.url}
                                  alt={b.caption || '历年原卷插图'}
                                  loading="lazy"
                                  className="max-h-[340px] w-auto object-contain transition-transform group-hover:scale-[1.01]"
                                />
                              </button>
                              <figcaption className="px-3.5 py-2 border-t border-[var(--line)] flex items-center justify-between gap-2 text-[11px] text-[var(--text-muted)]">
                                <span>{b.caption}</span>
                                <span className="inline-flex items-center gap-1 shrink-0" style={{ color: 'var(--zone-deep)' }}>
                                  <ZoomIn className="w-3.5 h-3.5" /> 点击放大
                                </span>
                              </figcaption>
                            </figure>
                          );
                        }
                        if (b.type === 'heading') {
                          return (
                            <div key={idx} className="font-semibold text-[var(--text)] pt-2">
                              {b.text}
                            </div>
                          );
                        }
                        const shouldMask = maskAnswers && !revealedBlocks[idx] && (b.text || '').length >= 10;
                        if (shouldMask) {
                          return (
                            <button
                              key={idx}
                              type="button"
                              onClick={() => setRevealedBlocks((r) => ({ ...r, [idx]: true }))}
                              className="w-full text-left px-3 py-1.5 rounded-lg border border-dashed border-[var(--line-mid)] bg-[var(--bg-soft)] text-[var(--text-secondary)] cursor-pointer hover:border-[var(--dio-amber-deep)] transition"
                              title="点击揭晓本条解析/内容"
                            >
                              <span className="blur-[4px] select-none">{b.text}</span>
                              <span className="ml-2 text-[10px] font-semibold not-italic" style={{ color: 'var(--dio-amber-deep)' }}>
                                [点击揭晓]
                              </span>
                            </button>
                          );
                        }
                        return <div key={idx}>{b.text}</div>;
                      })
                    )}
                  </div>
                )}
              </>
            ) : (
              <div className="py-12 text-center text-sm text-[var(--text-muted)]">
                《{course}》暂未录入历年原卷，可前往左侧「课程工坊 → ④ 录入新课程历年卷」上传或粘贴原卷全文，立即支持遮罩背题。
              </div>
            )}
          </div>
        </div>
      )}

      {/* Tab 2: Direct Past-Exam Question Drill */}
      {tab === 'drill' && (
        <div className="space-y-4 animate-rise">
          <div className="rounded-[18px] border border-[var(--line)] bg-[var(--surface)] p-4 flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-1.5 text-xs">
              {(['all', '历史题面', '回忆题整理', '根据旧题改编'] as const).map((k) => (
                <button
                  key={k}
                  type="button"
                  onClick={() => setKindFilter(k)}
                  className="px-3 py-1 rounded-full border cursor-pointer font-medium"
                  style={
                    kindFilter === k
                      ? { background: 'var(--dio-amber-tint)', borderColor: 'var(--dio-amber-deep)', color: 'var(--dio-amber-deep)', fontWeight: 600 }
                      : { background: 'var(--bg-soft)', borderColor: 'var(--line)', color: 'var(--text-secondary)' }
                  }
                >
                  {k === 'all' ? '全部真题来源' : k}
                </button>
              ))}
            </div>

            <select
              value={topicFilter}
              onChange={(e) => setTopicFilter(e.target.value)}
              className="px-3 py-1.5 rounded-full border border-[var(--line-mid)] bg-[var(--bg-soft)] text-xs text-[var(--text)]"
            >
              {courseTopics.map((t) => (
                <option key={t} value={t}>
                  考点：{t}
                </option>
              ))}
            </select>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
            <div className="lg:col-span-4 rounded-[22px] border border-[var(--line)] bg-[var(--surface)] p-3.5 space-y-2 max-h-[68vh] overflow-y-auto shadow-[var(--shadow-1)]">
              <div className="text-xs font-bold text-[var(--text-muted)] px-1">
                真题清单（{courseQuestions.length} 题）
              </div>
              {courseQuestions.map((q) => {
                const active = activeQ?.id === q.id;
                return (
                  <button
                    key={q.id}
                    type="button"
                    onClick={() => setActiveQ(q)}
                    className="w-full text-left p-3 rounded-2xl border text-xs cursor-pointer transition-all"
                    style={
                      active
                        ? { background: 'var(--zone-tint)', borderColor: 'var(--zone-deep)' }
                        : { background: 'var(--bg-soft)', borderColor: 'var(--line)' }
                    }
                  >
                    <div className="flex items-center justify-between gap-2 text-[10px]">
                      <span
                        className="px-2 py-0.5 rounded-full font-semibold"
                        style={{ background: 'var(--dio-amber-tint)', color: 'var(--dio-amber-deep)' }}
                      >
                        {q.source.kind}
                      </span>
                      <span className="text-[var(--text-muted)] font-mono">{q.id}</span>
                    </div>
                    <div className="mt-1.5 font-medium text-[var(--text)] line-clamp-2">{q.prompt}</div>
                    <div className="mt-1 text-[10px] text-[var(--text-muted)] line-clamp-1">{q.source.reference}</div>
                  </button>
                );
              })}
            </div>

            <div className="lg:col-span-8 space-y-3">
              {activeQ ? (
                <>
                  <div
                    className="px-4 py-2.5 rounded-2xl border text-xs flex flex-wrap items-center justify-between gap-2"
                    style={{ background: 'var(--dio-amber-tint)', borderColor: 'var(--dio-amber-deep)', color: 'var(--dio-amber-deep)' }}
                  >
                    <span>
                      <strong>真题溯源：</strong>[{activeQ.source.kind}] {activeQ.source.reference}
                    </span>
                    <div className="flex items-center gap-2.5">
                      <button
                        type="button"
                        onClick={() => handleStarQuestion(activeQ)}
                        className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-[var(--surface)] border border-[var(--dio-amber-deep)] font-semibold cursor-pointer"
                      >
                        <Star className={`w-3 h-3 ${isStarred('past_q', activeQ.id) ? 'fill-current' : ''}`} />
                        {isStarred('past_q', activeQ.id) ? '已加急救清单' : '加入考前急救'}
                      </button>
                      <button
                        type="button"
                        onClick={() => onGoLearn(activeQ.course, activeQ.topic)}
                        className="underline font-semibold cursor-pointer"
                      >
                        查看「{activeQ.topic}」微课 →
                      </button>
                    </div>
                  </div>
                  <QuestionRunner
                    question={activeQ}
                    glossary={glossary}
                    mode="practice"
                    onCompleted={onRefresh}
                    onNext={() => {
                      const idx = courseQuestions.findIndex((x) => x.id === activeQ.id);
                      if (idx >= 0 && courseQuestions.length > 1) {
                        setActiveQ(courseQuestions[(idx + 1) % courseQuestions.length]);
                      }
                    }}
                    onSwitchQuestion={(q) => setActiveQ(q)}
                    onOpenLesson={(c, t) => onGoLearn(c as CourseName, t)}
                  />
                </>
              ) : (
                <div className="rounded-[22px] border border-[var(--line)] bg-[var(--surface)] p-12 text-center text-sm text-[var(--text-muted)]">
                  当前筛选条件下暂无历年真题。
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Tab 3: High-Frequency Past-Exam Topic Ranking */}
      {tab === 'ranking' && (
        <div className="rounded-[22px] border border-[var(--line)] bg-[var(--surface)] p-6 shadow-[var(--shadow-1)] space-y-4 animate-rise">
          <div>
            <h2 className="text-base font-bold text-[var(--text)] flex items-center gap-2">
              <Sparkles className="w-4 h-4" style={{ color: 'var(--dio-amber-deep)' }} />
              《{course}》历年真题复考频次排行榜
            </h2>
            <p className="text-xs text-[var(--text-muted)] mt-0.5">
              按「历史题面 / 回忆题 / 旧题改编」命中的真题数排序，点击任意考点直达微课冲刺。
            </p>
          </div>

          <div className="space-y-2.5">
            {rankedTopics.map((item, idx) => (
              <button
                key={item.topic}
                type="button"
                onClick={() => onGoLearn(course, item.topic)}
                className="w-full text-left p-3.5 rounded-2xl border border-[var(--line)] bg-[var(--bg-soft)] hover:border-[var(--zone-deep)] transition-all cursor-pointer flex items-center gap-4"
              >
                <span
                  className="w-7 h-7 rounded-full flex items-center justify-center font-mono text-xs font-bold shrink-0"
                  style={
                    idx < 3
                      ? { background: 'var(--dio-amber-tint)', color: 'var(--dio-amber-deep)' }
                      : { background: 'var(--bg-alt)', color: 'var(--text-muted)' }
                  }
                >
                  {idx + 1}
                </span>
                <div className="flex-1 min-w-0">
                  <div className="flex items-center justify-between gap-2 text-sm font-semibold text-[var(--text)]">
                    <span className="truncate">{item.topic}</span>
                    <span className="font-mono text-xs shrink-0" style={{ color: 'var(--zone-deep)' }}>
                      命中 {item.count} 道真题
                    </span>
                  </div>
                  <div className="mt-2 h-2 rounded-full bg-[var(--bg-alt)] overflow-hidden">
                    <div
                      className="h-full rounded-full transition-all"
                      style={{
                        width: `${Math.round((item.count / maxRankCount) * 100)}%`,
                        background: 'var(--zone-deep)',
                      }}
                    />
                  </div>
                </div>
                <BookOpen className="w-4 h-4 text-[var(--text-muted)] shrink-0" />
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Past-Exam Figure Lightbox */}
      {lightboxIdx !== null && archiveImages[lightboxIdx] && (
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
                {archiveImages[lightboxIdx].caption} ({lightboxIdx + 1}/{archiveImages.length})
              </div>
              <button
                type="button"
                onClick={() => setLightboxIdx(null)}
                className="p-1.5 rounded-full hover:bg-[var(--bg-alt)] text-[var(--text-muted)] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="relative bg-white flex items-center justify-center p-4 max-h-[76vh]">
              <img
                src={archiveImages[lightboxIdx].url}
                alt={archiveImages[lightboxIdx].caption}
                className="max-h-[70vh] w-auto object-contain"
              />
              {archiveImages.length > 1 && (
                <>
                  <button
                    type="button"
                    onClick={() => setLightboxIdx((lightboxIdx - 1 + archiveImages.length) % archiveImages.length)}
                    className="absolute left-3 p-2.5 rounded-full bg-black/60 text-white hover:bg-black/80 cursor-pointer"
                  >
                    <ChevronLeft className="w-5 h-5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => setLightboxIdx((lightboxIdx + 1) % archiveImages.length)}
                    className="absolute right-3 p-2.5 rounded-full bg-black/60 text-white hover:bg-black/80 cursor-pointer"
                  >
                    <ChevronRight className="w-5 h-5" />
                  </button>
                </>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
