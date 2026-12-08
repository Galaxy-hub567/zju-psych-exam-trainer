import React, { useEffect, useMemo, useState } from 'react';
import { BookOpenCheck, Check, Eye, EyeOff, Layers, RotateCw, Search, Sparkles } from 'lucide-react';
import { api } from '../api';
import { MathText } from '../components/MathText';
import { useToast } from '../components/Toast';
import type { CourseItem, CourseName, GlossaryTerm } from '../types';

interface GlossaryViewProps {
  courses?: CourseItem[];
  glossary: GlossaryTerm[];
  onRefresh: () => void;
}

const DEFAULT_COURSES: CourseName[] = ['认知心理学', '发展心理学', '心理测量'];

export const GlossaryView: React.FC<GlossaryViewProps> = ({ courses = [], glossary, onRefresh }) => {
  const toast = useToast();
  const courseList = useMemo<('全部' | CourseName)[]>(() => {
    const names = courses.length > 0 ? courses.map((c) => c.name) : [...DEFAULT_COURSES];
    for (const g of glossary) {
      if (g.course && !names.includes(g.course)) names.push(g.course);
    }
    return ['全部', ...names];
  }, [courses, glossary]);
  const [courseFilter, setCourseFilter] = useState<'全部' | CourseName>('全部');
  const [stateFilter, setStateFilter] = useState<'all' | 'unseen' | 'learning' | 'known'>('all');
  const [query, setQuery] = useState('');
  const [mode, setMode] = useState<'list' | 'flashcard'>('list');

  // Flashcard state
  const [direction, setDirection] = useState<'zh2en' | 'en2zh'>('zh2en');
  const [cardIdx, setCardIdx] = useState(0);
  const [flipped, setFlipped] = useState(false);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return glossary.filter((g) => {
      if (courseFilter !== '全部' && g.course !== courseFilter) return false;
      const st = g.mastery_state || 'unseen';
      if (stateFilter !== 'all' && st !== stateFilter) return false;
      if (!q) return true;
      return (
        g.zh.toLowerCase().includes(q) ||
        g.en.toLowerCase().includes(q) ||
        (g.abbr || '').toLowerCase().includes(q) ||
        g.plain_def.toLowerCase().includes(q) ||
        g.topic.toLowerCase().includes(q)
      );
    });
  }, [glossary, courseFilter, stateFilter, query]);

  const stats = useMemo(() => {
    let known = 0;
    let learning = 0;
    for (const g of glossary) {
      if (g.mastery_state === 'known') known++;
      else if (g.mastery_state === 'learning') learning++;
    }
    return { total: glossary.length, known, learning, unseen: glossary.length - known - learning };
  }, [glossary]);

  const currentCard = filtered.length > 0 ? filtered[cardIdx % filtered.length] : null;

  const handleMark = async (id: string, state: 'unseen' | 'learning' | 'known', advance = false) => {
    await api.markGlossary(id, state);
    toast(state === 'known' ? '已标记「秒认识」' : state === 'learning' ? '已加入「巩固中」' : '已重置为未学', 'ok');
    onRefresh();
    if (advance && filtered.length > 0) {
      setFlipped(false);
      setCardIdx((i) => (i + 1) % filtered.length);
    }
  };

  const handleSrsFlashcard = async (id: string, rating: 1 | 2 | 3 | 4, label: string) => {
    await api.reviewSrs('glossary', id, rating);
    toast(`SM-2 已排期：${label}`, 'ok');
    onRefresh();
    if (filtered.length > 0) {
      setFlipped(false);
      setCardIdx((i) => (i + 1) % filtered.length);
    }
  };

  useEffect(() => {
    if (mode !== 'flashcard' || !currentCard) return;
    const onKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA') return;
      if (e.code === 'Space') {
        e.preventDefault();
        setFlipped((f) => !f);
      } else if (e.key === '1') {
        handleSrsFlashcard(currentCard.id, 1, '重来 10m');
      } else if (e.key === '2') {
        handleSrsFlashcard(currentCard.id, 2, '模糊 1天');
      } else if (e.key === '3') {
        handleSrsFlashcard(currentCard.id, 3, '熟练 3天');
      } else if (e.key === '4') {
        handleSrsFlashcard(currentCard.id, 4, '秒杀 7天');
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [mode, currentCard]);

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="rounded-[22px] border border-[var(--line)] bg-[var(--surface)] p-6 shadow-[var(--shadow-1)] space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h1 className="text-xl font-bold text-[var(--text)] flex items-center gap-2" style={{ fontFamily: 'var(--font-display)' }}>
              <BookOpenCheck className="w-5 h-5" style={{ color: 'var(--dio-mint-deep)' }} />
              全站双语核心术语库与 5 分钟 3D 闪卡快刷
            </h1>
            <p className="text-xs text-[var(--text-muted)] mt-1">
              覆盖全部已建课程共 {glossary.length} 个高频英文词汇、缩写与防混辨析，专治闭卷考场英文术语卡壳。
            </p>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setMode('list')}
              className="dh-btn !min-h-[38px] !px-4 !text-xs"
              style={
                mode === 'list'
                  ? { background: 'var(--dio-mint-deep)', color: 'var(--dio-white)' }
                  : { background: 'var(--bg-soft)', borderColor: 'var(--line)', color: 'var(--text-secondary)' }
              }
            >
              <Layers className="w-3.5 h-3.5" /> 词表检索 ({filtered.length})
            </button>
            <button
              type="button"
              onClick={() => {
                setMode('flashcard');
                setCardIdx(0);
                setFlipped(false);
              }}
              className="dh-btn !min-h-[38px] !px-4 !text-xs"
              style={
                mode === 'flashcard'
                  ? { background: 'var(--dio-coral-deep)', color: 'var(--dio-white)' }
                  : { background: 'var(--bg-soft)', borderColor: 'var(--line)', color: 'var(--text-secondary)' }
              }
            >
              <Sparkles className="w-3.5 h-3.5" /> 双向遮罩 3D 闪卡
            </button>
          </div>
        </div>

        {/* Stats & Filters */}
        <div className="flex flex-wrap items-center justify-between gap-3 pt-3 border-t border-[var(--line)]">
          <div className="flex flex-wrap items-center gap-1.5">
            {courseList.map((c) => (
              <button
                key={c}
                type="button"
                onClick={() => {
                  setCourseFilter(c);
                  setCardIdx(0);
                }}
                className="px-3 py-1 rounded-full text-xs font-medium cursor-pointer border transition-colors"
                style={
                  courseFilter === c
                    ? { background: 'var(--zone-tint)', borderColor: 'var(--zone-deep)', color: 'var(--zone-deep)', fontWeight: 600 }
                    : { background: 'var(--bg-soft)', borderColor: 'var(--line)', color: 'var(--text-secondary)' }
                }
              >
                {c}
              </button>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-1.5 text-xs font-mono tabular-nums">
            <button
              type="button"
              onClick={() => setStateFilter('all')}
              className={`px-2.5 py-1 rounded-full cursor-pointer ${stateFilter === 'all' ? 'bg-[var(--bg-alt)] font-bold text-[var(--text)]' : 'text-[var(--text-muted)]'}`}
            >
              全部 {stats.total}
            </button>
            <button
              type="button"
              onClick={() => setStateFilter('known')}
              className="px-2.5 py-1 rounded-full cursor-pointer"
              style={{
                color: 'var(--dio-mint-deep)',
                background: stateFilter === 'known' ? 'var(--dio-mint-tint)' : 'transparent',
                fontWeight: stateFilter === 'known' ? 700 : 500,
              }}
            >
              已掌握 {stats.known}
            </button>
            <button
              type="button"
              onClick={() => setStateFilter('learning')}
              className="px-2.5 py-1 rounded-full cursor-pointer"
              style={{
                color: 'var(--dio-amber-deep)',
                background: stateFilter === 'learning' ? 'var(--dio-amber-tint)' : 'transparent',
                fontWeight: stateFilter === 'learning' ? 700 : 500,
              }}
            >
              巩固中 {stats.learning}
            </button>
            <button
              type="button"
              onClick={() => setStateFilter('unseen')}
              className={`px-2.5 py-1 rounded-full cursor-pointer ${stateFilter === 'unseen' ? 'bg-[var(--bg-alt)] font-bold text-[var(--text)]' : 'text-[var(--text-muted)]'}`}
            >
              未学 {stats.unseen}
            </button>
          </div>
        </div>

        <div className="relative">
          <Search className="w-4 h-4 text-[var(--text-muted)] absolute left-3.5 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setCardIdx(0);
            }}
            placeholder="搜索中文、英文原词、缩写 (如 IOR / IRT / ZPD) 或考点..."
            className="w-full pl-10 pr-4 py-2.5 rounded-full border border-[var(--line-mid)] bg-[var(--bg-soft)] text-sm text-[var(--text)] focus:outline-none focus:border-[var(--zone-deep)]"
          />
        </div>
      </div>

      {/* 3D Flashcard Mode */}
      {mode === 'flashcard' && (
        <div className="max-w-2xl mx-auto space-y-4 animate-rise">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  setDirection('zh2en');
                  setFlipped(false);
                }}
                className="px-3.5 py-1.5 rounded-full text-xs font-semibold border cursor-pointer"
                style={
                  direction === 'zh2en'
                    ? { background: 'var(--zone-tint)', borderColor: 'var(--zone-deep)', color: 'var(--zone-deep)' }
                    : { background: 'var(--surface)', borderColor: 'var(--line-mid)', color: 'var(--text-secondary)' }
                }
              >
                看中文想英文 (中 → 英)
              </button>
              <button
                type="button"
                onClick={() => {
                  setDirection('en2zh');
                  setFlipped(false);
                }}
                className="px-3.5 py-1.5 rounded-full text-xs font-semibold border cursor-pointer"
                style={
                  direction === 'en2zh'
                    ? { background: 'var(--zone-tint)', borderColor: 'var(--zone-deep)', color: 'var(--zone-deep)' }
                    : { background: 'var(--surface)', borderColor: 'var(--line-mid)', color: 'var(--text-secondary)' }
                }
              >
                看英文认中文 (英 → 中)
              </button>
            </div>
            <span className="text-xs font-mono tabular-nums text-[var(--text-muted)]">
              {filtered.length > 0 ? `${(cardIdx % filtered.length) + 1} / ${filtered.length} · Space 翻面 · 1/2 标记` : '0 / 0'}
            </span>
          </div>

          {currentCard ? (
            <div className="space-y-4">
              <div className="flip-scene">
                <div
                  onClick={() => setFlipped((f) => !f)}
                  className={`flip-card cursor-pointer select-none ${flipped ? 'is-flipped' : ''}`}
                >
                  {/* Front Face */}
                  <div className="flip-face border border-[var(--line)] bg-[var(--surface)] shadow-[var(--shadow-2)] p-7 flex flex-col justify-between">
                    <div className="flex items-center justify-between text-xs text-[var(--text-muted)]">
                      <span>
                        {currentCard.course} · {currentCard.topic}
                      </span>
                      <span className="px-2.5 py-0.5 rounded-full bg-[var(--bg-alt)] font-mono">
                        {currentCard.mastery_state || 'unseen'}
                      </span>
                    </div>

                    <div className="text-center my-auto py-4">
                      {direction === 'zh2en' ? (
                        <>
                          <div className="text-3xl font-bold text-[var(--text)]" style={{ fontFamily: 'var(--font-display)' }}>
                            {currentCard.zh}
                          </div>
                          <div className="mt-4 text-xs text-[var(--text-muted)] inline-flex items-center gap-1.5">
                            <Eye className="w-3.5 h-3.5" /> 点击卡片或按 Space 显示英文原词与大白话定义
                          </div>
                        </>
                      ) : (
                        <>
                          <div className="text-2xl font-bold" style={{ color: 'var(--zone-deep)' }}>
                            {currentCard.en} {currentCard.abbr ? `(${currentCard.abbr})` : ''}
                          </div>
                          <div className="mt-4 text-xs text-[var(--text-muted)] inline-flex items-center gap-1.5">
                            <EyeOff className="w-3.5 h-3.5" /> 点击卡片或按 Space 显示中文译名与考场辨析
                          </div>
                        </>
                      )}
                    </div>

                    <div className="text-[11px] text-center text-[var(--text-muted)]">正面 · 记忆提取</div>
                  </div>

                  {/* Back Face */}
                  <div
                    className="flip-face flip-face-back border border-[var(--zone-deep)] bg-[var(--surface)] shadow-[var(--shadow-3)] p-7 flex flex-col justify-between"
                  >
                    <div className="flex items-center justify-between text-xs text-[var(--text-muted)]">
                      <span>
                        {currentCard.course} · {currentCard.topic}
                      </span>
                      <span className="font-semibold" style={{ color: 'var(--zone-deep)' }}>
                        双语卡片背面
                      </span>
                    </div>

                    <div className="space-y-3 my-auto text-center">
                      <div className="text-xl font-bold text-[var(--text)]">{currentCard.zh}</div>
                      <div className="text-base font-semibold font-mono" style={{ color: 'var(--zone-deep)' }}>
                        {currentCard.en} {currentCard.abbr ? `(${currentCard.abbr})` : ''}
                      </div>
                      <div className="text-sm text-[var(--text-secondary)] leading-relaxed max-w-lg mx-auto">
                        <MathText text={currentCard.plain_def} />
                      </div>
                      {currentCard.exam_trap && (
                        <div
                          className="text-xs px-3.5 py-2 rounded-xl max-w-lg mx-auto"
                          style={{ background: 'var(--dio-amber-tint)', color: 'var(--dio-amber-deep)' }}
                        >
                          <strong>防混提示：</strong>
                          <MathText text={currentCard.exam_trap} />
                        </div>
                      )}
                    </div>

                    <div className="text-[11px] text-center text-[var(--text-muted)]">点击再次翻回</div>
                  </div>
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2">
                <button
                  type="button"
                  onClick={() => setFlipped((f) => !f)}
                  className="dh-btn dh-btn-secondary !min-h-[38px] !px-4 !text-xs"
                >
                  <RotateCw className="w-3.5 h-3.5" /> 翻面 (Space)
                </button>
                <div className="flex flex-wrap items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => handleSrsFlashcard(currentCard.id, 1, '重来 10m')}
                    className="dh-btn !min-h-[38px] !px-3.5 !text-xs"
                    style={{ background: 'var(--dio-coral-tint)', color: 'var(--dio-coral-deep)', borderColor: 'var(--dio-coral-deep)' }}
                  >
                    重来 10m (1)
                  </button>
                  <button
                    type="button"
                    onClick={() => handleSrsFlashcard(currentCard.id, 2, '模糊 1天')}
                    className="dh-btn !min-h-[38px] !px-3.5 !text-xs"
                    style={{ background: 'var(--dio-amber-tint)', color: 'var(--dio-amber-deep)', borderColor: 'var(--dio-amber-deep)' }}
                  >
                    模糊 1天 (2)
                  </button>
                  <button
                    type="button"
                    onClick={() => handleSrsFlashcard(currentCard.id, 3, '熟练 3天')}
                    className="dh-btn !min-h-[38px] !px-3.5 !text-xs"
                    style={{ background: 'var(--dio-sky-tint)', color: 'var(--dio-sky-deep)', borderColor: 'var(--dio-sky-deep)' }}
                  >
                    熟练 3天 (3)
                  </button>
                  <button
                    type="button"
                    onClick={() => handleSrsFlashcard(currentCard.id, 4, '秒杀 7天')}
                    className="dh-btn !min-h-[38px] !px-3.5 !text-xs"
                    style={{ background: 'var(--dio-mint-deep)', color: 'var(--dio-white)' }}
                  >
                    <Check className="w-3.5 h-3.5" /> 秒杀 7天 (4)
                  </button>
                </div>
              </div>
            </div>
          ) : (
            <div className="p-12 text-center text-[var(--text-muted)]">当前筛选条件下没有术语。</div>
          )}
        </div>
      )}

      {/* List Mode */}
      {mode === 'list' && (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
          {filtered.map((g) => (
            <div
              key={g.id}
              className="rounded-[18px] border border-[var(--line)] bg-[var(--surface)] p-4 shadow-[var(--shadow-1)] flex flex-col justify-between gap-3 hover:border-[var(--line-strong)] transition-colors"
            >
              <div>
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="font-bold text-[var(--text)] text-base">
                      {g.zh}
                      {g.abbr && (
                        <span
                          className="ml-2 px-2 py-0.5 rounded-full font-mono text-xs"
                          style={{ background: 'var(--zone-tint)', color: 'var(--zone-deep)' }}
                        >
                          {g.abbr}
                        </span>
                      )}
                    </div>
                    <div className="text-xs font-medium mt-0.5" style={{ color: 'var(--zone-deep)' }}>
                      {g.en}
                    </div>
                  </div>
                  <span className="text-[11px] px-2.5 py-0.5 rounded-full bg-[var(--bg-alt)] text-[var(--text-muted)] shrink-0">
                    {g.course}
                  </span>
                </div>

                <div className="text-xs text-[var(--text-secondary)] mt-2 leading-relaxed">
                  <MathText text={g.plain_def} />
                </div>
                {g.exam_trap && (
                  <div className="text-[11px] mt-2 px-2.5 py-1.5 rounded-lg" style={{ background: 'var(--dio-amber-tint)', color: 'var(--dio-amber-deep)' }}>
                    <strong>防混：</strong>
                    <MathText text={g.exam_trap} />
                  </div>
                )}
              </div>

              <div className="flex items-center justify-between pt-2.5 border-t border-[var(--line)] text-[11px]">
                <span className="text-[var(--text-muted)] truncate">{g.topic}</span>
                <div className="flex items-center gap-1 shrink-0">
                  {(['unseen', 'learning', 'known'] as const).map((st) => {
                    const active = (g.mastery_state || 'unseen') === st;
                    return (
                      <button
                        key={st}
                        type="button"
                        onClick={() => handleMark(g.id, st)}
                        className="px-2.5 py-0.5 rounded-full font-medium cursor-pointer transition-colors"
                        style={
                          active
                            ? st === 'known'
                              ? { background: 'var(--dio-mint-deep)', color: 'var(--dio-white)' }
                              : st === 'learning'
                              ? { background: 'var(--dio-amber-deep)', color: 'var(--dio-white)' }
                              : { background: 'var(--text-secondary)', color: 'var(--dio-white)' }
                            : { background: 'var(--bg-alt)', color: 'var(--text-muted)' }
                        }
                      >
                        {st === 'known' ? '已掌握' : st === 'learning' ? '巩固中' : '未学'}
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};
