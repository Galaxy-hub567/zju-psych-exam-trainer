import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Award,
  BookMarked,
  BookOpen,
  BookOpenCheck,
  Cloud,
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
import { AiTutorDrawer } from './components/AiTutorDrawer';
import { CommandPalette } from './components/CommandPalette';
import { MathText } from './components/MathText';
import { SyncModal } from './components/SyncModal';
import { useToast } from './components/Toast';
import type {
  CheatSheetsData,
  CourseName,
  GlossaryTerm,
  MicroLesson,
  OverviewData,
  PastExamsPayload,
  SlideItem,
  SrsDueData,
  StarredItem,
} from './types';
import { AdminView } from './views/AdminView';
import { CheatSheetView } from './views/CheatSheetView';
import { DashboardView } from './views/DashboardView';
import { ExamView } from './views/ExamView';
import { GlossaryView } from './views/GlossaryView';
import { LearnView } from './views/LearnView';
import { PastExamsView } from './views/PastExamsView';
import { ReviewView } from './views/ReviewView';

type TabKey = 'dashboard' | 'past-exams' | 'learn' | 'review' | 'exam' | 'glossary' | 'cheatsheet' | 'admin';

const ZONE_CLASS: Record<CourseName, string> = {
  认知心理学: 'zone-cog',
  发展心理学: 'zone-dev',
  心理测量: 'zone-mea',
};

const BACKUP_KEY = 'psystudio.progress_backup';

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
  const [syncOpen, setSyncOpen] = useState(false);
  const [activeTermModal, setActiveTermModal] = useState<GlossaryTerm | null>(null);
  const [initialLoading, setInitialLoading] = useState(true);

  const [overview, setOverview] = useState<OverviewData | null>(null);
  const [lessons, setLessons] = useState<MicroLesson[]>([]);
  const [glossary, setGlossary] = useState<GlossaryTerm[]>([]);
  const [slides, setSlides] = useState<SlideItem[]>([]);
  const [pastExams, setPastExams] = useState<PastExamsPayload | null>(null);
  const [cheatsheets, setCheatsheets] = useState<CheatSheetsData | null>(null);
  const [srsDue, setSrsDue] = useState<SrsDueData | null>(null);
  const [stars, setStars] = useState<StarredItem[]>([]);

  const [pastArchiveId, setPastArchiveId] = useState<string>('');
  const [pastTab, setPastTab] = useState<'papers' | 'drill' | 'ranking'>('papers');
  const [loadError, setLoadError] = useState<string | null>(null);

  const [selectedCourse, setSelectedCourse] = useState<CourseName>('认知心理学');
  const [selectedTopic, setSelectedTopic] = useState<string>('');
  const autoRestoredRef = useRef(false);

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

  const mirrorProgressToLocal = useCallback(async () => {
    try {
      const bundle = await api.exportProgress();
      const hasData =
        ((bundle.plan_progress as any[])?.length || 0) > 0 ||
        ((bundle.glossary_mastery as any[])?.length || 0) > 0 ||
        ((bundle.starred_items as any[])?.length || 0) > 0 ||
        ((bundle.srs_cards as any[])?.length || 0) > 0;
      if (hasData) {
        localStorage.setItem(BACKUP_KEY, JSON.stringify(bundle));
      }
    } catch {}
  }, []);

  const loadAll = useCallback(async () => {
    try {
      const [ov, ls, gl, sl, pe, cs, srs, st] = await Promise.all([
        api.getOverview(),
        api.getMicroLessons(),
        api.getGlossary(),
        api.getSlides(),
        api.getPastExams(),
        api.getCheatsheets(),
        api.getSrsDue(),
        api.getStars(),
      ]);

      // Cold-start auto-recovery if Render ephemeral DB was reset while browser still holds backup
      if (!autoRestoredRef.current) {
        autoRestoredRef.current = true;
        const serverEmpty =
          ov.plan_progress.length === 0 &&
          gl.every((g) => (g.mastery_state || 'unseen') === 'unseen') &&
          st.length === 0;
        if (serverEmpty) {
          try {
            const savedRaw = localStorage.getItem(BACKUP_KEY);
            if (savedRaw) {
              const saved = JSON.parse(savedRaw);
              const savedHasData =
                (saved.plan_progress?.length || 0) > 0 ||
                (saved.glossary_mastery?.length || 0) > 0 ||
                (saved.starred_items?.length || 0) > 0;
              if (savedHasData) {
                await api.restoreProgress(saved);
                const [ov2, gl2, srs2, st2] = await Promise.all([
                  api.getOverview(),
                  api.getGlossary(),
                  api.getSrsDue(),
                  api.getStars(),
                ]);
                setOverview(ov2);
                setLessons(ls);
                setGlossary(gl2);
                setSlides(sl);
                setPastExams(pe);
                setCheatsheets(cs);
                setSrsDue(srs2);
                setStars(st2);
                setLoadError(null);
                setInitialLoading(false);
                toast('检测到云端冷启动，已自动从本机备份恢复你的学习进度', 'info');
                return;
              }
            }
          } catch {}
        }
      }

      setOverview(ov);
      setLessons(ls);
      setGlossary(gl);
      setSlides(sl);
      setPastExams(pe);
      setCheatsheets(cs);
      setSrsDue(srs);
      setStars(st);
      setLoadError(null);
      setInitialLoading(false);
      if (!selectedTopic && ls.length > 0) {
        const first = ls.find((l) => l.course === selectedCourse) || ls[0];
        if (first) {
          setSelectedCourse(first.course);
          setSelectedTopic(first.topic);
        }
      }
    } catch (e: any) {
      setLoadError(e.message || '无法连接服务（若云端正在唤醒，请稍候几秒刷新）');
      setInitialLoading(false);
    }
  }, [selectedCourse, selectedTopic, toast]);

  const refreshDynamicState = useCallback(async () => {
    try {
      const [ov, gl, srs, st] = await Promise.all([
        api.getOverview(),
        api.getGlossary(),
        api.getSrsDue(),
        api.getStars(),
      ]);
      setOverview(ov);
      setGlossary(gl);
      setSrsDue(srs);
      setStars(st);
      mirrorProgressToLocal();
    } catch {
      // ignore transient error
    }
  }, [mirrorProgressToLocal]);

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
    { key: 'cheatsheet', label: '考前小抄', icon: <BookMarked className="w-4 h-4" /> },
    { key: 'admin', label: '题库', icon: <Database className="w-4 h-4" /> },
  ];

  const currentLessonObj = useMemo(
    () => lessons.find((l) => l.course === selectedCourse && l.topic === selectedTopic) || null,
    [lessons, selectedCourse, selectedTopic]
  );

  const aiPageContext = useMemo(() => {
    const parts = [`当前页面：${tab}`, `当前科目：${selectedCourse}`];
    if (selectedTopic) parts.push(`当前考点：${selectedTopic}`);
    if (currentLessonObj) {
      parts.push(`微课摘要：${currentLessonObj.plain_summary}`);
      parts.push(`考场骨架：${currentLessonObj.exam_template}`);
    }
    return parts.join('\n');
  }, [tab, selectedCourse, selectedTopic, currentLessonObj]);

  const zoneClass = ZONE_CLASS[selectedCourse] || 'zone-cog';

  return (
    <div className={`min-h-screen flex flex-col bg-[var(--bg)] text-[var(--text)] ${zoneClass}`}>
      {/* Frosted Sticky Header */}
      <header className="ds-head print:hidden" data-state={scrolled ? 'scrolled' : 'top'}>
        <div className="max-w-[1200px] mx-auto px-4 sm:px-6 h-[72px] flex items-center justify-between gap-2">
          <button
            type="button"
            onClick={() => setTab('dashboard')}
            className="flex items-center gap-2 shrink-0 text-left cursor-pointer group"
          >
            <div
              className="w-9 h-9 rounded-full flex items-center justify-center transition-transform group-hover:scale-105"
              style={{ background: 'var(--zone-tint)', color: 'var(--zone-deep)', border: '1px solid var(--line)' }}
            >
              <GraduationCap className="w-5 h-5" />
            </div>
            <div className="hidden sm:block">
              <div className="text-sm font-bold tracking-tight leading-none" style={{ fontFamily: 'var(--font-display)' }}>
                PsyStudio
              </div>
              <div className="text-[10px] text-[var(--text-muted)] mt-0.5 tabular-nums">
                浙大心理学 20 天冲刺
              </div>
            </div>
          </button>

          <nav className="hidden xl:flex items-center gap-0.5">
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
                  className="min-h-[38px] px-3 rounded-full text-[13px] font-medium flex items-center gap-1.5 transition-all cursor-pointer"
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
                      className="ml-0.5 px-1.5 py-0.2 rounded-full text-[10px] font-mono tabular-nums"
                      style={{ background: 'var(--dio-coral-deep)', color: 'var(--dio-white)' }}
                    >
                      {item.badge}
                    </span>
                  )}
                </button>
              );
            })}
          </nav>

          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => setPaletteOpen(true)}
              className="h-9 px-2.5 rounded-full border border-[var(--line-mid)] bg-[var(--surface)] text-xs text-[var(--text-secondary)] hover:border-[var(--line-strong)] flex items-center gap-1.5 cursor-pointer transition-colors"
              title="全局搜索 (Ctrl+K)"
            >
              <Search className="w-3.5 h-3.5" />
              <kbd className="hidden md:inline px-1.5 py-0.5 text-[10px] rounded bg-[var(--bg-alt)] font-mono text-[var(--text-muted)]">
                Ctrl+K
              </kbd>
            </button>

            <button
              type="button"
              onClick={() => setSyncOpen(true)}
              className="h-9 px-2.5 rounded-full border border-[var(--line-mid)] bg-[var(--surface)] text-xs font-medium text-[var(--text-secondary)] hover:border-[var(--line-strong)] flex items-center gap-1 cursor-pointer transition-colors"
              title="学习进度防丢保护与跨设备同步码"
            >
              <Cloud className="w-3.5 h-3.5" style={{ color: 'var(--dio-mint-deep)' }} />
              <span className="hidden md:inline">同步</span>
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
            </button>

            <button
              type="button"
              onClick={() => setDim((d) => !d)}
              aria-pressed={dim}
              title={dim ? '恢复亮色纸面' : '调暗底色（护眼）'}
              className="h-9 px-2.5 rounded-full border border-[var(--line-mid)] bg-[var(--surface)] text-xs font-medium text-[var(--text-secondary)] hover:border-[var(--line-strong)] flex items-center gap-1 cursor-pointer transition-colors"
            >
              <span aria-hidden="true">{dim ? '☀' : '☽'}</span>
              <span className="hidden sm:inline">{dim ? '亮色' : '护眼'}</span>
            </button>
          </div>
        </div>

        {/* Mobile / Tablet Nav */}
        <div className="xl:hidden flex items-center gap-1.5 px-4 pb-2.5 overflow-x-auto">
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
        {initialLoading && !overview && (
          <div className="rounded-[22px] border border-[var(--line)] bg-[var(--surface)] p-10 text-center space-y-3 animate-pulse">
            <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-[var(--dio-mint-tint)] text-xs font-semibold" style={{ color: 'var(--dio-mint-deep)' }}>
              <span className="w-2 h-2 rounded-full dot-breathe" style={{ background: 'var(--dio-mint-deep)' }} />
              云端题库与进度加载中（Render 休眠首次唤醒约需 15 秒）...
            </div>
            <div className="h-6 max-w-md mx-auto rounded-full bg-[var(--bg-alt)]" />
            <div className="h-4 max-w-lg mx-auto rounded-full bg-[var(--bg-alt)]" />
          </div>
        )}

        {loadError && (
          <div
            className="mb-5 p-4 rounded-2xl border text-sm flex items-center justify-between gap-3"
            style={{ background: 'var(--dio-coral-tint)', borderColor: 'var(--dio-coral-deep)', color: 'var(--dio-coral-deep)' }}
          >
            <span>{loadError}</span>
            <button
              type="button"
              onClick={() => loadAll()}
              className="px-3 py-1 rounded-full bg-[var(--surface)] text-xs font-semibold cursor-pointer"
            >
              重试连接
            </button>
          </div>
        )}

        <div key={tab} className="animate-rise">
          {tab === 'dashboard' && overview && (
            <DashboardView
              overview={overview}
              lessons={lessons}
              pastExams={pastExams}
              srsDue={srsDue}
              starsCount={stars.length}
              onGoLearn={openLesson}
              onGoPastExams={openPastExams}
              onGoCheatSheet={() => setTab('cheatsheet')}
              onGoReview={() => setTab('review')}
              onGoExam={() => setTab('exam')}
              onGoGlossary={() => setTab('glossary')}
              onRefresh={refreshDynamicState}
            />
          )}

          {tab === 'past-exams' && (
            <PastExamsView
              data={pastExams}
              glossary={glossary}
              stars={stars}
              initialCourse={selectedCourse}
              initialArchiveId={pastArchiveId}
              initialTab={pastTab}
              onGoExam={(c) => {
                setSelectedCourse(c);
                setTab('exam');
              }}
              onGoLearn={openLesson}
              onRefresh={refreshDynamicState}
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
              onRefresh={refreshDynamicState}
            />
          )}

          {tab === 'review' && (
            <ReviewView glossary={glossary} onRefresh={refreshDynamicState} onOpenLesson={openLesson} />
          )}

          {tab === 'exam' && (
            <ExamView glossary={glossary} onRefresh={refreshDynamicState} onOpenLesson={openLesson} />
          )}

          {tab === 'glossary' && <GlossaryView glossary={glossary} onRefresh={refreshDynamicState} />}

          {tab === 'cheatsheet' && (
            <CheatSheetView data={cheatsheets} stars={stars} glossary={glossary} onRefreshStars={refreshDynamicState} />
          )}

          {tab === 'admin' && <AdminView onRefresh={loadAll} />}
        </div>
      </main>

      {/* Warm Editorial Footer */}
      <footer className="border-t border-[var(--line)] bg-[var(--bg-soft)] py-5 mt-8 print:hidden">
        <div className="max-w-[1160px] mx-auto px-5 sm:px-8 flex flex-wrap items-center justify-between gap-3 text-xs text-[var(--text-muted)]">
          <div>
            PsyStudio · 浙大心理学冲刺工作台（7 套历年图文原卷 · 270 审定题 · 34 讲微课 · 232 术语 · Gemini 助教）
          </div>
          <div className="flex items-center gap-3">
            <span>快捷键：Ctrl+K 全局搜索 · Alt+A 问 Gemini 助教 · Space 翻闪卡</span>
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

      <SyncModal open={syncOpen} onClose={() => setSyncOpen(false)} onSynced={refreshDynamicState} />

      <AiTutorDrawer
        course={selectedCourse}
        topic={selectedTopic}
        pageContext={aiPageContext}
        glossary={glossary}
        onBankUpdated={loadAll}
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
