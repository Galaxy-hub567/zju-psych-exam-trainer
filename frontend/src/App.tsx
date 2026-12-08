import React, { useCallback, useEffect, useState } from 'react';
import {
  Award,
  BookOpen,
  BookOpenCheck,
  Database,
  FileCheck2,
  GraduationCap,
  LayoutDashboard,
  RotateCcw,
  Search,
  Type,
  X,
} from 'lucide-react';
import { api } from './api';
import { CommandPalette } from './components/CommandPalette';
import { MathText } from './components/MathText';
import { useToast } from './components/Toast';
import type { CourseName, GlossaryTerm, MicroLesson, OverviewData, PastExamsPayload, SlideItem } from './types';
import { AdminView } from './views/AdminView';
import { DashboardView } from './views/DashboardView';
import { ExamView } from './views/ExamView';
import { GlossaryView } from './views/GlossaryView';
import { LearnView } from './views/LearnView';
import { PastExamsView } from './views/PastExamsView';
import { ReviewView } from './views/ReviewView';

type TabKey = 'dashboard' | 'past-exams' | 'learn' | 'review' | 'exam' | 'glossary' | 'admin';

const ZONE_CLASS: Record<CourseName, string> = {
  认知心理学: 'zone-cog',
  发展心理学: 'zone-dev',
  心理测量: 'zone-mea',
};

export default function App() {
  const toast = useToast();
  const [tab, setTab] = useState<TabKey>('dashboard');
  const [dim, setDim] = useState<boolean>(() => {
    try {
      return localStorage.getItem('dio.dim') === '1';
    } catch {
      return false;
    }
  });
  const [largeText, setLargeText] = useState<boolean>(() => {
    try {
      return localStorage.getItem('dio.text') === 'lg';
    } catch {
      return false;
    }
  });
  const [scrolled, setScrolled] = useState(false);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [activeTermModal, setActiveTermModal] = useState<GlossaryTerm | null>(null);

  const [overview, setOverview] = useState<OverviewData | null>(null);
  const [lessons, setLessons] = useState<MicroLesson[]>([]);
  const [glossary, setGlossary] = useState<GlossaryTerm[]>([]);
  const [slides, setSlides] = useState<SlideItem[]>([]);
  const [pastExams, setPastExams] = useState<PastExamsPayload | null>(null);
  const [pastArchiveId, setPastArchiveId] = useState<string>('');
  const [pastTab, setPastTab] = useState<'papers' | 'drill' | 'ranking'>('papers');
  const [loadError, setLoadError] = useState<string | null>(null);

  const [selectedCourse, setSelectedCourse] = useState<CourseName>('认知心理学');
  const [selectedTopic, setSelectedTopic] = useState<string>('');

  useEffect(() => {
    document.documentElement.classList.toggle('dim', dim);
    try {
      if (dim) localStorage.setItem('dio.dim', '1');
      else localStorage.removeItem('dio.dim');
    } catch {}
  }, [dim]);

  useEffect(() => {
    if (largeText) {
      document.documentElement.dataset.text = 'lg';
      try {
        localStorage.setItem('dio.text', 'lg');
      } catch {}
    } else {
      delete document.documentElement.dataset.text;
      try {
        localStorage.removeItem('dio.text');
      } catch {}
    }
  }, [largeText]);

  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 8);
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

  const loadAll = useCallback(async () => {
    try {
      const [ov, ls, gl, sl, pe] = await Promise.all([
        api.getOverview(),
        api.getMicroLessons(),
        api.getGlossary(),
        api.getSlides(),
        api.getPastExams(),
      ]);
      setOverview(ov);
      setLessons(ls);
      setGlossary(gl);
      setSlides(sl);
      setPastExams(pe);
      setLoadError(null);
      if (!selectedTopic && ls.length > 0) {
        const first = ls.find((l) => l.course === selectedCourse) || ls[0];
        if (first) {
          setSelectedCourse(first.course);
          setSelectedTopic(first.topic);
        }
      }
    } catch (e: any) {
      setLoadError(e.message || '无法连接服务');
    }
  }, [selectedCourse, selectedTopic]);

  const refreshOverviewAndGlossary = useCallback(async () => {
    try {
      const [ov, gl] = await Promise.all([api.getOverview(), api.getGlossary()]);
      setOverview(ov);
      setGlossary(gl);
    } catch {
      // ignore transient error
    }
  }, []);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setPaletteOpen((o) => !o);
      } else if (e.key === 'Escape') {
        setActiveTermModal(null);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  const openLesson = (course: string, topic: string) => {
    setSelectedCourse(course as CourseName);
    setSelectedTopic(topic);
    setTab('learn');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const openPastExams = (course: CourseName, archiveId = '', subTab: 'papers' | 'drill' | 'ranking' = 'papers') => {
    setSelectedCourse(course);
    setPastArchiveId(archiveId);
    setPastTab(subTab);
    setTab('past-exams');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const navItems: { key: TabKey; label: string; icon: React.ReactNode; badge?: number }[] = [
    { key: 'dashboard', label: '今日任务', icon: <LayoutDashboard className="w-4 h-4" /> },
    {
      key: 'past-exams',
      label: '历年真题',
      icon: <Award className="w-4 h-4" />,
      badge: pastExams?.stats.archive_count,
    },
    { key: 'learn', label: '微课闯关', icon: <BookOpen className="w-4 h-4" /> },
    {
      key: 'review',
      label: '错题回炉',
      icon: <RotateCcw className="w-4 h-4" />,
      badge: overview?.total_wrong_due || 0,
    },
    { key: 'exam', label: '仿真模考', icon: <FileCheck2 className="w-4 h-4" /> },
    { key: 'glossary', label: '双语术语', icon: <BookOpenCheck className="w-4 h-4" /> },
    { key: 'admin', label: '题库管理', icon: <Database className="w-4 h-4" /> },
  ];

  const zoneClass = ZONE_CLASS[selectedCourse] || 'zone-cog';

  return (
    <div className={`min-h-screen flex flex-col bg-[var(--bg)] text-[var(--text)] ${zoneClass}`}>
      {/* Frosted Sticky Header */}
      <header className="ds-head" data-state={scrolled ? 'scrolled' : 'top'}>
        <div className="max-w-[1160px] mx-auto px-5 sm:px-8 h-[72px] flex items-center justify-between gap-3">
          <button
            type="button"
            onClick={() => setTab('dashboard')}
            className="flex items-center gap-2.5 shrink-0 text-left cursor-pointer group"
          >
            <div
              className="w-9 h-9 rounded-full flex items-center justify-center transition-transform group-hover:scale-105"
              style={{ background: 'var(--zone-tint)', color: 'var(--zone-deep)', border: '1px solid var(--line)' }}
            >
              <GraduationCap className="w-5 h-5" />
            </div>
            <div>
              <div className="text-sm font-bold tracking-tight leading-none" style={{ fontFamily: 'var(--font-display)' }}>
                PsyStudio · 浙大心理学速通
              </div>
              <div className="text-[11px] text-[var(--text-muted)] mt-0.5 tabular-nums">
                20 天 × 1.5h · 闭卷冲刺 80–90 分
              </div>
            </div>
          </button>

          <nav className="hidden lg:flex items-center gap-1">
            {navItems.map((item) => {
              const active = tab === item.key;
              return (
                <button
                  key={item.key}
                  type="button"
                  onClick={() => {
                    setTab(item.key);
                    window.scrollTo({ top: 0, behavior: 'smooth' });
                  }}
                  className="min-h-[40px] px-3.5 rounded-full text-[13px] font-medium flex items-center gap-1.5 transition-all cursor-pointer"
                  style={
                    active
                      ? { background: 'var(--zone-tint)', color: 'var(--zone-deep)', fontWeight: 600 }
                      : { color: 'var(--text-secondary)' }
                  }
                >
                  {item.icon}
                  {item.label}
                  {item.badge !== undefined && item.badge > 0 && (
                    <span
                      className="ml-0.5 px-1.5 py-0.5 rounded-full text-[10px] font-mono tabular-nums"
                      style={{ background: 'var(--dio-coral-deep)', color: 'var(--dio-white)' }}
                    >
                      {item.badge}
                    </span>
                  )}
                </button>
              );
            })}
          </nav>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setPaletteOpen(true)}
              className="h-9 px-3 rounded-full border border-[var(--line-mid)] bg-[var(--surface)] text-xs text-[var(--text-secondary)] hover:border-[var(--line-strong)] flex items-center gap-1.5 cursor-pointer transition-colors"
              title="全局搜索 (Ctrl+K)"
            >
              <Search className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">全局搜索</span>
              <kbd className="hidden sm:inline px-1.5 py-0.5 text-[10px] rounded bg-[var(--bg-alt)] font-mono text-[var(--text-muted)]">
                Ctrl+K
              </kbd>
            </button>

            <button
              type="button"
              onClick={() => {
                setLargeText((v) => !v);
                toast(largeText ? '已恢复标准字号' : '已切换大字号阅读模式', 'info');
              }}
              aria-pressed={largeText}
              title="切换大字号"
              className="h-9 px-2.5 rounded-full border text-xs font-medium flex items-center gap-1 cursor-pointer transition-colors"
              style={
                largeText
                  ? { background: 'var(--zone-tint)', borderColor: 'var(--zone-deep)', color: 'var(--zone-deep)' }
                  : { background: 'var(--surface)', borderColor: 'var(--line-mid)', color: 'var(--text-secondary)' }
              }
            >
              <Type className="w-3.5 h-3.5" />
              <span className="hidden xl:inline">大字号</span>
            </button>

            <button
              type="button"
              onClick={() => setDim((d) => !d)}
              aria-pressed={dim}
              title={dim ? '恢复亮色纸面' : '调暗底色（护眼）'}
              className="h-9 px-3 rounded-full border border-[var(--line-mid)] bg-[var(--surface)] text-xs font-medium text-[var(--text-secondary)] hover:border-[var(--line-strong)] flex items-center gap-1.5 cursor-pointer transition-colors"
            >
              <span aria-hidden="true">{dim ? '☀' : '☽'}</span>
              <span className="hidden sm:inline">{dim ? '恢复亮色' : '调暗底色'}</span>
            </button>
          </div>
        </div>

        {/* Mobile Nav */}
        <div className="lg:hidden flex items-center gap-1.5 px-5 pb-2.5 overflow-x-auto">
          {navItems.map((item) => {
            const active = tab === item.key;
            return (
              <button
                key={item.key}
                type="button"
                onClick={() => setTab(item.key)}
                className="px-3 py-1.5 rounded-full text-xs font-medium flex items-center gap-1 shrink-0 cursor-pointer"
                style={
                  active
                    ? { background: 'var(--zone-tint)', color: 'var(--zone-deep)', fontWeight: 600 }
                    : { background: 'var(--bg-alt)', color: 'var(--text-secondary)' }
                }
              >
                {item.icon}
                {item.label}
              </button>
            );
          })}
        </div>
      </header>

      {/* Main Content */}
      <main className="flex-1 w-full max-w-[1160px] mx-auto px-5 sm:px-8 py-6 sm:py-8">
        {loadError && (
          <div
            className="mb-5 p-4 rounded-2xl border text-sm"
            style={{ background: 'var(--dio-coral-tint)', borderColor: 'var(--dio-coral-deep)', color: 'var(--dio-coral-deep)' }}
          >
            {loadError}
          </div>
        )}

        <div key={tab} className="animate-rise">
          {tab === 'dashboard' && overview && (
            <DashboardView
              overview={overview}
              lessons={lessons}
              pastExams={pastExams}
              onGoLearn={openLesson}
              onGoPastExams={openPastExams}
              onGoReview={() => setTab('review')}
              onGoExam={() => setTab('exam')}
              onGoGlossary={() => setTab('glossary')}
              onRefresh={refreshOverviewAndGlossary}
            />
          )}

          {tab === 'past-exams' && (
            <PastExamsView
              data={pastExams}
              glossary={glossary}
              initialCourse={selectedCourse}
              initialArchiveId={pastArchiveId}
              initialTab={pastTab}
              onGoExam={(c) => {
                setSelectedCourse(c);
                setTab('exam');
              }}
              onGoLearn={openLesson}
              onRefresh={refreshOverviewAndGlossary}
            />
          )}

          {tab === 'learn' && (
            <LearnView
              lessons={lessons}
              glossary={glossary}
              slides={slides}
              overview={overview}
              pastExams={pastExams}
              selectedCourse={selectedCourse}
              selectedTopic={selectedTopic}
              onSelect={(c, t) => {
                setSelectedCourse(c);
                setSelectedTopic(t);
              }}
              onGoPastExams={(c, t) => openPastExams(c, '', t || 'drill')}
              onRefresh={refreshOverviewAndGlossary}
            />
          )}

          {tab === 'review' && (
            <ReviewView glossary={glossary} onRefresh={refreshOverviewAndGlossary} onOpenLesson={openLesson} />
          )}

          {tab === 'exam' && (
            <ExamView glossary={glossary} onRefresh={refreshOverviewAndGlossary} onOpenLesson={openLesson} />
          )}

          {tab === 'glossary' && <GlossaryView glossary={glossary} onRefresh={refreshOverviewAndGlossary} />}

          {tab === 'admin' && <AdminView onRefresh={loadAll} />}
        </div>
      </main>

      {/* Warm Editorial Footer */}
      <footer className="border-t border-[var(--line)] bg-[var(--bg-soft)] py-5 mt-8">
        <div className="max-w-[1160px] mx-auto px-5 sm:px-8 flex flex-wrap items-center justify-between gap-3 text-xs text-[var(--text-muted)]">
          <div>
            PsyStudio · 浙大心理学三门课冲刺工作台（270 道审定真题变式 · 34 讲双语微课 · 232 条术语 · 136 张原图）
          </div>
          <div className="flex items-center gap-3">
            <span>快捷键：Ctrl+K 全局搜索 · 1–4 选答案 · Enter 提交</span>
          </div>
        </div>
      </footer>

      <CommandPalette
        open={paletteOpen}
        onClose={() => setPaletteOpen(false)}
        lessons={lessons}
        glossary={glossary}
        slides={slides}
        onSelectLesson={(c, t) => {
          openLesson(c, t);
          setPaletteOpen(false);
        }}
        onSelectTerm={(term) => {
          setPaletteOpen(false);
          setActiveTermModal(term);
        }}
      />

      {activeTermModal && (
        <div
          className="fixed inset-0 z-50 bg-black/35 backdrop-blur-[2px] flex items-center justify-center p-4"
          onClick={() => setActiveTermModal(null)}
        >
          <div
            className="max-w-md w-full bg-[var(--surface)] border border-[var(--line)] rounded-[22px] p-5 shadow-[var(--shadow-3)] space-y-3 animate-rise"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-2">
              <div>
                <div className="text-lg font-bold text-[var(--text)]">
                  {activeTermModal.zh}
                  {activeTermModal.abbr && (
                    <span
                      className="ml-2 px-2 py-0.5 rounded-full font-mono text-xs"
                      style={{ background: 'var(--zone-tint)', color: 'var(--zone-deep)' }}
                    >
                      {activeTermModal.abbr}
                    </span>
                  )}
                </div>
                <div className="text-xs font-medium mt-0.5" style={{ color: 'var(--zone-deep)' }}>
                  {activeTermModal.en}
                </div>
              </div>
              <button
                type="button"
                onClick={() => setActiveTermModal(null)}
                className="p-1.5 rounded-full hover:bg-[var(--bg-alt)] text-[var(--text-muted)] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="text-xs text-[var(--text-muted)]">
              {activeTermModal.course} · {activeTermModal.topic}
            </div>
            <div className="text-sm text-[var(--text-secondary)] leading-relaxed">
              <MathText text={activeTermModal.plain_def} />
            </div>
            {activeTermModal.exam_trap && (
              <div
                className="text-xs p-3 rounded-xl"
                style={{ background: 'var(--dio-amber-tint)', color: 'var(--dio-amber-deep)' }}
              >
                <strong>防混提示：</strong>
                <MathText text={activeTermModal.exam_trap} />
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
