import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Award,
  BookMarked,
  BookOpen,
  BookOpenCheck,
  Check,
  Cloud,
  Database,
  FileCheck2,
  FolderOpen,
  FolderPlus,
  Layers,
  LayoutDashboard,
  Maximize2,
  Mic,
  Minimize2,
  Monitor,
  Moon,
  PanelLeftClose,
  PanelLeftOpen,
  RotateCcw,
  Search,
  Sun,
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
  CourseItem,
  CourseName,
  CourseVideo,
  GeneratedVideoInfo,
  GlossaryTerm,
  LastStudyPosition,
  LectureTranscriptMeta,
  MicroLesson,
  OverviewData,
  PastExamsPayload,
  RuntimeInfo,
  SeniorVaultData,
  SlideItem,
  SrsDueData,
  StarredItem,
  ThemeMode,
} from './types';
import { AdminView } from './views/AdminView';
import { CheatSheetView } from './views/CheatSheetView';
import { CourseStudioView } from './views/CourseStudioView';
import { DashboardView } from './views/DashboardView';
import { ExamView } from './views/ExamView';
import { GlossaryView } from './views/GlossaryView';
import { LearnView } from './views/LearnView';
import { PastExamsView } from './views/PastExamsView';
import { ReviewView } from './views/ReviewView';
import { SeniorVaultView } from './views/SeniorVaultView';
import { TranscriptsView } from './views/TranscriptsView';

type TabKey =
  | 'dashboard'
  | 'learn'
  | 'transcripts'
  | 'senior-vault'
  | 'glossary'
  | 'cheatsheet'
  | 'review'
  | 'past-exams'
  | 'exam'
  | 'studio'
  | 'admin';

type PrimaryHub = 'today' | 'learn' | 'practice' | 'exam';

const BACKUP_KEY = 'psystudio.progress_backup';
const LAST_POS_KEY = 'psystudio.last_study_pos';
const THEME_KEY = 'psystudio.theme_mode';

function hubForTab(tab: TabKey): PrimaryHub | null {
  if (tab === 'dashboard') return 'today';
  if (tab === 'learn' || tab === 'transcripts' || tab === 'senior-vault' || tab === 'glossary' || tab === 'cheatsheet') return 'learn';
  if (tab === 'review') return 'practice';
  if (tab === 'past-exams' || tab === 'exam') return 'exam';
  return null;
}

function readInitialTheme(): ThemeMode {
  try {
    const saved = localStorage.getItem(THEME_KEY) as ThemeMode | null;
    if (saved === 'system' || saved === 'light' || saved === 'dark') return saved;
    if (localStorage.getItem('dio.dim') === '1') return 'dark';
  } catch {}
  return 'system';
}

function readLastPosition(): LastStudyPosition | null {
  try {
    const raw = localStorage.getItem(LAST_POS_KEY);
    if (!raw) return null;
    const obj = JSON.parse(raw);
    if (obj && obj.course) return obj as LastStudyPosition;
  } catch {}
  return null;
}

function accentColorVar(accent?: string): string {
  switch (accent) {
    case 'coral':
      return 'var(--dio-coral)';
    case 'sky':
      return 'var(--dio-sky)';
    case 'amber':
      return 'var(--dio-amber)';
    case 'rose':
      return 'var(--dio-rose)';
    default:
      return 'var(--dio-mint)';
  }
}

const StudioLogoMark: React.FC = () => (
  <svg viewBox="0 0 32 32" className="w-7 h-7 shrink-0" aria-hidden="true">
    <rect x="1.5" y="1.5" width="29" height="29" rx="7" fill="var(--action-subtle)" stroke="var(--action)" strokeWidth="1.5" />
    <path
      d="M10 10.5V18C10 21 12.5 23 16 23C19.5 23 22 21 22 18V10.5"
      fill="none"
      stroke="var(--action)"
      strokeWidth="2.4"
      strokeLinecap="round"
    />
    <circle cx="16" cy="11.5" r="2.2" fill="var(--zone)" />
  </svg>
);

export default function App() {
  const toast = useToast();
  const [tab, setTab] = useState<TabKey>('dashboard');
  const [themeMode, setThemeMode] = useState<ThemeMode>(readInitialTheme);
  const [largeText, setLargeText] = useState<boolean>(() => {
    try {
      return localStorage.getItem('dio.text') === 'lg';
    } catch {
      return false;
    }
  });
  const [railCollapsed, setRailCollapsed] = useState(false);
  const [focusMode, setFocusMode] = useState(false);
  const [scrolled, setScrolled] = useState(false);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [syncOpen, setSyncOpen] = useState(false);
  const [activeTermModal, setActiveTermModal] = useState<GlossaryTerm | null>(null);
  const [initialLoading, setInitialLoading] = useState(true);

  const [courses, setCourses] = useState<CourseItem[]>([]);
  const [videos, setVideos] = useState<CourseVideo[]>([]);
  const [transcripts, setTranscripts] = useState<LectureTranscriptMeta[]>([]);
  const [activeTranscriptTarget, setActiveTranscriptTarget] = useState<{
    id: string;
    sectionId?: string;
    highlight?: string;
    nonce: number;
  }>({ id: '', nonce: 0 });
  const [externalAiAsk, setExternalAiAsk] = useState<{
    id: number;
    prompt: string;
    displayLabel: string;
    extraContext?: string;
    preferWide?: boolean;
  } | null>(null);
  const [generatedVideos, setGeneratedVideos] = useState<Record<string, GeneratedVideoInfo>>({});
  const [runtime, setRuntime] = useState<RuntimeInfo | null>(null);
  const [selectedSemester, setSelectedSemester] = useState<string>('全部学期');

  const [overview, setOverview] = useState<OverviewData | null>(null);
  const [lessons, setLessons] = useState<MicroLesson[]>([]);
  const [glossary, setGlossary] = useState<GlossaryTerm[]>([]);
  const [slides, setSlides] = useState<SlideItem[]>([]);
  const [pastExams, setPastExams] = useState<PastExamsPayload | null>(null);
  const [cheatsheets, setCheatsheets] = useState<CheatSheetsData | null>(null);
  const [seniorVault, setSeniorVault] = useState<SeniorVaultData | null>(null);
  const [srsDue, setSrsDue] = useState<SrsDueData | null>(null);
  const [stars, setStars] = useState<StarredItem[]>([]);

  const [pastArchiveId, setPastArchiveId] = useState<string>('');
  const [pastTab, setPastTab] = useState<'papers' | 'drill' | 'ranking'>('papers');
  const [loadError, setLoadError] = useState<string | null>(null);
  const [lastPosition, setLastPosition] = useState<LastStudyPosition | null>(readLastPosition);

  const [selectedCourse, setSelectedCourse] = useState<CourseName>(() => readLastPosition()?.course || '认知心理学');
  const [selectedTopic, setSelectedTopic] = useState<string>(() => readLastPosition()?.topic || '');
  const autoRestoredRef = useRef(false);

  // 3-Way Theme Mode: system / light / dark
  useEffect(() => {
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    const apply = () => {
      const dark = themeMode === 'dark' || (themeMode === 'system' && mq.matches);
      document.documentElement.classList.toggle('dim', dark);
      try {
        localStorage.setItem(THEME_KEY, themeMode);
        if (dark) localStorage.setItem('dio.dim', '1');
        else localStorage.removeItem('dio.dim');
      } catch {}
    };
    apply();
    mq.addEventListener?.('change', apply);
    return () => mq.removeEventListener?.('change', apply);
  }, [themeMode]);

  useEffect(() => {
    if (largeText) {
      document.documentElement.setAttribute('data-text', 'lg');
      try { localStorage.setItem('dio.text', 'lg'); } catch {}
    } else {
      document.documentElement.removeAttribute('data-text');
      try { localStorage.removeItem('dio.text'); } catch {}
    }
  }, [largeText]);

  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 6);
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

  // Hash Route Sync (supports Browser Back/Forward + Restart Recovery)
  useEffect(() => {
    const applyHash = () => {
      const raw = window.location.hash.replace(/^#\/?/, '');
      if (!raw) return;
      const parts = raw.split('/').map((p) => {
        try { return decodeURIComponent(p); } catch { return p; }
      });
      const head = parts[0];
      const validTabs: TabKey[] = ['dashboard', 'learn', 'transcripts', 'senior-vault', 'glossary', 'cheatsheet', 'review', 'past-exams', 'exam', 'studio', 'admin'];
      if (head === 'today') {
        setTab('dashboard');
      } else if (head === 'practice') {
        setTab('review');
      } else if (validTabs.includes(head as TabKey)) {
        setTab(head as TabKey);
        if (parts[1]) setSelectedCourse(parts[1]);
        if (head === 'learn' && parts[2]) setSelectedTopic(parts[2]);
        if (head === 'transcripts' && parts[2]) {
          setActiveTranscriptTarget({ id: parts[2], nonce: Date.now() });
        }
      }
    };
    applyHash();
    window.addEventListener('hashchange', applyHash);
    return () => window.removeEventListener('hashchange', applyHash);
  }, []);

  useEffect(() => {
    const nextHash =
      tab === 'dashboard'
        ? '#/today'
        : tab === 'learn' && selectedTopic
        ? `#/learn/${encodeURIComponent(selectedCourse)}/${encodeURIComponent(selectedTopic)}`
        : tab === 'transcripts' && activeTranscriptTarget.id
        ? `#/transcripts/${encodeURIComponent(selectedCourse)}/${encodeURIComponent(activeTranscriptTarget.id)}`
        : `#/${tab}/${encodeURIComponent(selectedCourse)}`;
    if (window.location.hash !== nextHash) {
      window.history.replaceState(null, '', nextHash);
    }
  }, [tab, selectedCourse, selectedTopic, activeTranscriptTarget.id]);

  const recordStudyPosition = useCallback((pos: Omit<LastStudyPosition, 'updatedAt'>) => {
    const full: LastStudyPosition = { ...pos, updatedAt: new Date().toISOString() };
    setLastPosition(full);
    try {
      localStorage.setItem(LAST_POS_KEY, JSON.stringify(full));
    } catch {}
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
      // Resilient parallel loading: secondary endpoints degrade gracefully without blocking Today/Learn
      const [ov, ls, cr] = await Promise.all([
        api.getOverview(),
        api.getMicroLessons(),
        api.getCourses(),
      ]);
      const [gl, sl, pe, cs, sv, srs, st, vd, rt, gv, tr] = await Promise.all([
        api.getGlossary().catch(() => [] as GlossaryTerm[]),
        api.getSlides().catch(() => [] as SlideItem[]),
        api.getPastExams().catch(() => null),
        api.getCheatsheets().catch(() => null),
        api.getSeniorVault().catch(() => null),
        api.getSrsDue().catch(() => null),
        api.getStars().catch(() => [] as StarredItem[]),
        api.getVideos().catch(() => [] as CourseVideo[]),
        api.getRuntime().catch(() => null),
        api.getGeneratedVideos().catch(() => ({})),
        api.getTranscripts().catch(() => [] as LectureTranscriptMeta[]),
      ]);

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
                setGlossary(gl2);
                setSrsDue(srs2);
                setStars(st2);
                setLessons(ls);
                setSlides(sl);
                setPastExams(pe);
                setCheatsheets(cs);
                setSeniorVault(sv);
                setCourses(cr);
                setVideos(vd);
                setGeneratedVideos(gv);
                setTranscripts(tr);
                setRuntime(rt);
                setLoadError(null);
                setInitialLoading(false);
                toast('已从本机备份恢复你的学习进度', 'info');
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
      setSeniorVault(sv);
      setSrsDue(srs);
      setStars(st);
      setCourses(cr);
      setVideos(vd);
      setTranscripts(tr);
      setGeneratedVideos(gv);
      setRuntime(rt);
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
      setLoadError(e.message || '无法连接服务，请稍候重试');
      setInitialLoading(false);
    }
  }, [selectedCourse, selectedTopic, toast]);

  const refreshDynamicState = useCallback(async () => {
    try {
      const [ov, gl, srs, st, cr, vd, ls, pe, sl, gv, tr] = await Promise.all([
        api.getOverview(),
        api.getGlossary(),
        api.getSrsDue(),
        api.getStars(),
        api.getCourses(),
        api.getVideos(),
        api.getMicroLessons(),
        api.getPastExams(),
        api.getSlides(),
        api.getGeneratedVideos().catch(() => ({})),
        api.getTranscripts().catch(() => []),
      ]);
      setOverview(ov);
      setGlossary(gl);
      setSrsDue(srs);
      setStars(st);
      setCourses(cr);
      setVideos(vd);
      setTranscripts(tr);
      setLessons(ls);
      setPastExams(pe);
      setSlides(sl);
      setGeneratedVideos(gv);
      mirrorProgressToLocal();
    } catch {}
  }, [mirrorProgressToLocal]);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  // Unified Global Keyboard Dispatcher
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setPaletteOpen((o) => !o);
      } else if (e.key === 'Escape') {
        if (activeTermModal) setActiveTermModal(null);
        else if (focusMode) setFocusMode(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [activeTermModal, focusMode]);

  const semesters = useMemo(() => {
    const s = Array.from(new Set(courses.map((c) => c.semester).filter(Boolean)));
    return ['全部学期', ...s];
  }, [courses]);

  const visibleCourses = useMemo(() => {
    if (selectedSemester === '全部学期') return courses;
    const filtered = courses.filter((c) => c.semester === selectedSemester);
    return filtered.length > 0 ? filtered : courses;
  }, [courses, selectedSemester]);

  const openLesson = useCallback(
    (course: string, topic: string) => {
      setSelectedCourse(course as CourseName);
      setSelectedTopic(topic);
      setTab('learn');
      recordStudyPosition({ course, topic, kind: 'lesson' });
      window.scrollTo({ top: 0 });
    },
    [recordStudyPosition]
  );

  const openTranscript = useCallback(
    (opts: { id: string; course?: string; sectionId?: string; highlight?: string }) => {
      const meta = transcripts.find((t) => t.id === opts.id);
      const targetCourse = opts.course || meta?.course || selectedCourse;
      setSelectedCourse(targetCourse);
      if (meta?.topic) setSelectedTopic(meta.topic);
      setActiveTranscriptTarget({
        id: opts.id,
        sectionId: opts.sectionId,
        highlight: opts.highlight,
        nonce: Date.now(),
      });
      setTab('transcripts');
      recordStudyPosition({
        course: targetCourse,
        topic: meta?.topic || selectedTopic,
        kind: 'transcript',
        transcriptId: opts.id,
        transcriptTitle: meta?.title,
        sectionId: opts.sectionId,
      });
      window.scrollTo({ top: 0 });
    },
    [transcripts, selectedCourse, selectedTopic, recordStudyPosition]
  );

  const openPastExams = useCallback((course?: CourseName, archiveId?: string, subTab: 'papers' | 'drill' | 'ranking' = 'papers') => {
    if (course) setSelectedCourse(course);
    if (archiveId) setPastArchiveId(archiveId);
    setPastTab(subTab);
    setTab('past-exams');
    window.scrollTo({ top: 0 });
  }, []);

  const resumeLastStudy = useCallback(() => {
    if (!lastPosition) {
      const first = lessons.find((l) => l.course === selectedCourse) || lessons[0];
      if (first) openLesson(first.course, first.topic);
      else setTab('learn');
      return;
    }
    if (lastPosition.kind === 'transcript' && lastPosition.transcriptId) {
      openTranscript({
        id: lastPosition.transcriptId,
        course: lastPosition.course,
        sectionId: lastPosition.sectionId,
      });
    } else if (lastPosition.kind === 'practice') {
      setSelectedCourse(lastPosition.course);
      setTab('review');
    } else if (lastPosition.kind === 'exam') {
      setSelectedCourse(lastPosition.course);
      setTab('exam');
    } else {
      openLesson(lastPosition.course, lastPosition.topic || selectedTopic);
    }
  }, [lastPosition, lessons, selectedCourse, selectedTopic, openLesson, openTranscript]);

  const currentLessonObj = useMemo(
    () => lessons.find((l) => l.course === selectedCourse && l.topic === selectedTopic) || null,
    [lessons, selectedCourse, selectedTopic]
  );

  const aiPageContext = useMemo(() => {
    const parts: string[] = [`当前学习页面：${tab}`, `当前科目：${selectedCourse}`];
    const courseLessons = lessons.filter((l) => l.course === selectedCourse);
    if (courseLessons.length > 0) {
      parts.push(`本课程全章节目录：${courseLessons.map((l, i) => `${i + 1}.${l.topic}`).join(' / ')}`);
    }
    if (selectedTopic) parts.push(`当前聚焦章节：${selectedTopic}`);

    const targetLesson = currentLessonObj || courseLessons[0] || null;
    if (targetLesson) {
      parts.push(`【微课核心机制】${targetLesson.plain_summary}`);
      if (targetLesson.bilingual_key_points?.length) {
        parts.push(`【本章双语得分要点】\n- ${targetLesson.bilingual_key_points.join('\n- ')}`);
      }
      if (targetLesson.confusable_pairs?.length) {
        parts.push(
          `【本章高频易混对】\n${targetLesson.confusable_pairs
            .map((p) => `- ${p.a} vs ${p.b}：${p.diff}`)
            .join('\n')}`
        );
      }
      if (targetLesson.exam_template) {
        parts.push(`【考场万能答题骨架】${targetLesson.exam_template}`);
      }
      if (targetLesson.worked_example?.prompt) {
        parts.push(
          `【代表例题与采分点】题干：${targetLesson.worked_example.prompt} | 采分点：${(targetLesson.worked_example.rubric || []).join('；')}`
        );
      }
    }

    const topicName = targetLesson?.topic || selectedTopic;
    const topicTerms = glossary
      .filter((g) => g.course === selectedCourse && (!topicName || g.topic === topicName))
      .slice(0, 14);
    if (topicTerms.length > 0) {
      parts.push(
        `【本章核心双语术语表】\n${topicTerms
          .map((g) => `- ${g.zh} (${g.en}${g.abbr ? `, ${g.abbr}` : ''})：${g.plain_def}${g.exam_trap ? ` [易错坑：${g.exam_trap}]` : ''}`)
          .join('\n')}`
      );
    }

    const topicSlides = slides
      .filter((s) => s.course === selectedCourse && (!topicName || s.topic === topicName))
      .slice(0, 6);
    if (topicSlides.length > 0) {
      parts.push(
        `【本校课件关键页摘录】\n${topicSlides
          .map((s) => `- ${s.caption}${s.ocr_snippet ? `：${s.ocr_snippet.slice(0, 90)}` : ''}`)
          .join('\n')}`
      );
    }

    const topicPastQs = (pastExams?.questions || [])
      .filter((q) => q.course === selectedCourse && (!topicName || q.topic === topicName))
      .slice(0, 4);
    if (topicPastQs.length > 0) {
      parts.push(
        `【本章本校历年真题样本】\n${topicPastQs
          .map((q) => `- [${q.source?.kind || q.type}] ${q.prompt.slice(0, 110)}`)
          .join('\n')}`
      );
    }

    return parts.join('\n\n').slice(0, 3800);
  }, [tab, selectedCourse, selectedTopic, currentLessonObj, lessons, glossary, slides, pastExams]);

  const activeCourseObj = courses.find((c) => c.name === selectedCourse);
  const zoneClass = `zone-${activeCourseObj?.accent || (selectedCourse === '认知心理学' ? 'mint' : selectedCourse === '发展心理学' ? 'coral' : 'sky')}`;
  const activeHub = hubForTab(tab);

  const dueCount = (overview?.total_wrong_due || 0) + (srsDue?.counts.glossary || 0);

  const primaryNav: { hub: PrimaryHub; label: string; icon: React.ReactNode; badge?: number; targetTab: TabKey }[] = [
    { hub: 'today', label: '今天', icon: <LayoutDashboard className="w-[17px] h-[17px]" />, targetTab: 'dashboard' },
    { hub: 'learn', label: '学习', icon: <BookOpen className="w-[17px] h-[17px]" />, targetTab: 'learn' },
    {
      hub: 'practice',
      label: '练习',
      icon: <RotateCcw className="w-[17px] h-[17px]" />,
      badge: dueCount > 0 ? dueCount : undefined,
      targetTab: 'review',
    },
    { hub: 'exam', label: '考试', icon: <FileCheck2 className="w-[17px] h-[17px]" />, targetTab: 'past-exams' },
  ];

  const learnSubTabs: { key: TabKey; label: string; icon: React.ReactNode }[] = [
    { key: 'learn', label: '微课与视频', icon: <BookOpen className="w-3.5 h-3.5" /> },
    { key: 'transcripts', label: '精校讲义', icon: <Mic className="w-3.5 h-3.5" /> },
    { key: 'senior-vault', label: '学长宝典', icon: <Layers className="w-3.5 h-3.5" /> },
    { key: 'glossary', label: '双语术语', icon: <BookOpenCheck className="w-3.5 h-3.5" /> },
    { key: 'cheatsheet', label: '考前小抄', icon: <BookMarked className="w-3.5 h-3.5" /> },
  ];

  const examSubTabs: { key: TabKey; label: string; icon: React.ReactNode }[] = [
    { key: 'past-exams', label: '原卷档案', icon: <Award className="w-3.5 h-3.5" /> },
    { key: 'exam', label: '模拟 / 盲测', icon: <FileCheck2 className="w-3.5 h-3.5" /> },
  ];

  const handleCourseChange = (nextCourse: CourseName) => {
    setSelectedCourse(nextCourse);
    const first = lessons.find((l) => l.course === nextCourse);
    if (first) setSelectedTopic(first.topic);
    else setSelectedTopic('');
  };

  const containerMaxClass =
    tab === 'transcripts' || tab === 'senior-vault' || tab === 'learn' || tab === 'exam' || tab === 'past-exams'
      ? 'max-w-[1360px]'
      : 'max-w-[1160px]';

  const cycleTheme = () => {
    setThemeMode((m) => (m === 'system' ? 'light' : m === 'light' ? 'dark' : 'system'));
  };

  return (
    <div className={`min-h-screen flex flex-col lg:flex-row bg-[var(--canvas)] text-[var(--text)] ${zoneClass}`}>
      {/* ==================== Left Editorial Course Rail (224px / 56px Collapsed) ==================== */}
      {!focusMode && (
        <aside
          className={`hidden lg:flex lg:flex-col shrink-0 h-screen sticky top-0 studio-rail justify-between print:hidden transition-[width] duration-150 ${
            railCollapsed ? 'w-[58px] p-2' : 'w-[224px] p-3'
          }`}
        >
          <div className="space-y-4 overflow-y-auto">
            {/* Brand + Collapse */}
            <div className={`flex items-center ${railCollapsed ? 'justify-center' : 'justify-between px-1.5'} pt-0.5`}>
              <button
                type="button"
                onClick={() => setTab('dashboard')}
                className="flex items-center gap-2 text-left cursor-pointer min-w-0"
                title="UniSprint Studio"
              >
                <StudioLogoMark />
                {!railCollapsed && (
                  <div className="min-w-0">
                    <div className="text-[14px] font-bold tracking-tight text-[var(--text)] truncate">
                      UniSprint Studio
                    </div>
                    <div className="text-[11px] text-[var(--text-muted)] truncate">
                      专业课速通工作台
                    </div>
                  </div>
                )}
              </button>
              {!railCollapsed && (
                <button
                  type="button"
                  onClick={() => setRailCollapsed(true)}
                  aria-label="收起侧栏"
                  title="收起导航栏"
                  className="p-1.5 rounded-[6px] text-[var(--text-muted)] hover:bg-[var(--bg-alt)] hover:text-[var(--text)] cursor-pointer"
                >
                  <PanelLeftClose className="w-4 h-4" />
                </button>
              )}
            </div>

            {/* Course & Semester Switcher (Top of Rail) */}
            {!railCollapsed ? (
              <div className="space-y-1.5 px-0.5">
                {semesters.length > 2 && (
                  <select
                    aria-label="选择学期"
                    value={selectedSemester}
                    onChange={(e) => setSelectedSemester(e.target.value)}
                    className="w-full px-2.5 py-1 rounded-[6px] border border-[var(--divider)] bg-[var(--surface)] text-[11.5px] text-[var(--text-muted)] cursor-pointer"
                  >
                    {semesters.map((s) => (
                      <option key={s} value={s}>
                        {s}
                      </option>
                    ))}
                  </select>
                )}
                <div className="relative">
                  <span
                    className="w-2 h-2 rounded-full absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none"
                    style={{ background: accentColorVar(activeCourseObj?.accent) }}
                  />
                  <select
                    aria-label="切换当前课程"
                    value={selectedCourse}
                    onChange={(e) => handleCourseChange(e.target.value)}
                    className="w-full pl-6 pr-2.5 py-2 rounded-[8px] border border-[var(--line-mid)] bg-[var(--surface)] text-[13px] font-semibold text-[var(--text)] cursor-pointer"
                  >
                    {visibleCourses.map((c) => (
                      <option key={c.id} value={c.name}>
                        {c.name}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
            ) : (
              <div className="flex justify-center">
                <button
                  type="button"
                  onClick={() => setRailCollapsed(false)}
                  aria-label="展开侧栏"
                  title={`展开侧栏（当前：${selectedCourse}）`}
                  className="p-2 rounded-[8px] border border-[var(--divider)] bg-[var(--surface)] text-[var(--text-secondary)] hover:border-[var(--control-border)] cursor-pointer"
                >
                  <PanelLeftOpen className="w-4 h-4" />
                </button>
              </div>
            )}

            {/* 4 Primary Fixed Navigation Hubs */}
            <nav aria-label="主导航" className="space-y-1">
              {primaryNav.map((item) => {
                const active = activeHub === item.hub;
                return (
                  <button
                    key={item.hub}
                    type="button"
                    onClick={() => setTab(item.targetTab)}
                    title={item.label}
                    className={`relative w-full h-10 rounded-[8px] text-[13.5px] font-medium flex items-center cursor-pointer transition-colors ${
                      railCollapsed ? 'justify-center px-0' : 'justify-between px-3'
                    }`}
                    style={
                      active
                        ? { background: 'var(--action-subtle)', color: 'var(--action)', fontWeight: 600 }
                        : { color: 'var(--text-secondary)' }
                    }
                  >
                    {active && !railCollapsed && (
                      <span
                        className="absolute left-0 top-2 bottom-2 w-[3px] rounded-r-full"
                        style={{ background: 'var(--action)' }}
                      />
                    )}
                    <span className="flex items-center gap-2.5 min-w-0">
                      {item.icon}
                      {!railCollapsed && <span className="truncate">{item.label}</span>}
                    </span>
                    {!railCollapsed && item.badge !== undefined && (
                      <span
                        className="px-1.5 py-0.5 rounded-[6px] text-[11px] font-mono font-semibold tabular-nums"
                        style={{ background: 'var(--attention-bg)', color: 'var(--attention)' }}
                      >
                        {item.badge}
                      </span>
                    )}
                  </button>
                );
              })}
            </nav>

            {/* Secondary Course Management Utilities */}
            <div className="pt-3 border-t border-[var(--divider)] space-y-1">
              <button
                type="button"
                onClick={() => setTab('studio')}
                title="导入新课程 / 课程工坊"
                className={`w-full h-9 rounded-[8px] text-[12.5px] font-medium flex items-center gap-2.5 cursor-pointer transition-colors ${
                  railCollapsed ? 'justify-center px-0' : 'px-3'
                }`}
                style={
                  tab === 'studio'
                    ? { background: 'var(--action-subtle)', color: 'var(--action)', fontWeight: 600 }
                    : { color: 'var(--text-muted)' }
                }
              >
                <FolderPlus className="w-4 h-4 shrink-0" />
                {!railCollapsed && <span className="truncate">导入新课程</span>}
              </button>
              <button
                type="button"
                onClick={() => setTab('admin')}
                title="内容与题库管理"
                className={`w-full h-9 rounded-[8px] text-[12.5px] font-medium flex items-center gap-2.5 cursor-pointer transition-colors ${
                  railCollapsed ? 'justify-center px-0' : 'px-3'
                }`}
                style={
                  tab === 'admin'
                    ? { background: 'var(--action-subtle)', color: 'var(--action)', fontWeight: 600 }
                    : { color: 'var(--text-muted)' }
                }
              >
                <Database className="w-4 h-4 shrink-0" />
                {!railCollapsed && <span className="truncate">内容与题库</span>}
              </button>
            </div>
          </div>

          {/* Rail Bottom Status & Preferences */}
          <div className="pt-3 border-t border-[var(--divider)] space-y-2">
            {!railCollapsed && (
              <div className="px-2 py-1.5 rounded-[8px] bg-[var(--surface)] border border-[var(--divider)] flex items-center justify-between text-[11px] text-[var(--text-muted)]">
                <span className="inline-flex items-center gap-1.5 truncate">
                  <Check className="w-3.5 h-3.5 shrink-0" style={{ color: 'var(--success)' }} />
                  <span className="truncate">{runtime?.is_desktop ? '已保存到此设备' : '云端自动保存'}</span>
                </span>
                {runtime?.is_desktop && (
                  <button
                    type="button"
                    onClick={() =>
                      api.openDesktopDataDir().catch((e: any) => toast(e.message || '打开失败', 'warn'))
                    }
                    title="打开本地数据目录"
                    className="p-1 rounded hover:bg-[var(--bg-alt)] text-[var(--text-secondary)] cursor-pointer"
                  >
                    <FolderOpen className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
            )}

            <div className={`flex items-center ${railCollapsed ? 'flex-col gap-1.5' : 'justify-between gap-1'}`}>
              <button
                type="button"
                onClick={cycleTheme}
                className="flex-1 h-8 px-2 rounded-[8px] border border-[var(--divider)] bg-[var(--surface)] text-[11.5px] text-[var(--text-secondary)] hover:border-[var(--control-border)] inline-flex items-center justify-center gap-1.5 cursor-pointer"
                title="切换主题：跟随系统 / 亮色 / 暗色"
              >
                {themeMode === 'dark' ? (
                  <Moon className="w-3.5 h-3.5" />
                ) : themeMode === 'light' ? (
                  <Sun className="w-3.5 h-3.5" />
                ) : (
                  <Monitor className="w-3.5 h-3.5" />
                )}
                {!railCollapsed && <span>{themeMode === 'system' ? '跟随系统' : themeMode === 'dark' ? '暗色' : '亮色'}</span>}
              </button>
              <button
                type="button"
                onClick={() => setLargeText((v) => !v)}
                className="h-8 px-2.5 rounded-[8px] border border-[var(--divider)] bg-[var(--surface)] text-[11.5px] text-[var(--text-secondary)] hover:border-[var(--control-border)] inline-flex items-center justify-center gap-1 cursor-pointer"
                title="切换大字号模式"
                style={largeText ? { borderColor: 'var(--action)', color: 'var(--action)' } : undefined}
              >
                <Type className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        </aside>
      )}

      {/* ==================== Right Workspace Shell ==================== */}
      <div className="flex-1 min-w-0 flex flex-col min-h-screen pb-16 lg:pb-0">
        {/* Clean 56px Workspace Header */}
        <header
          className="ds-head h-14 px-4 sm:px-6 flex items-center justify-between gap-3 print:hidden"
          data-state={scrolled ? 'scrolled' : 'top'}
        >
          <div className="flex items-center gap-2.5 min-w-0">
            {/* Mobile Brand + Course Switcher */}
            <div className="flex lg:hidden items-center gap-2">
              <StudioLogoMark />
              <select
                aria-label="切换课程"
                value={selectedCourse}
                onChange={(e) => handleCourseChange(e.target.value)}
                className="px-2 py-1 rounded-[8px] border border-[var(--line-mid)] bg-[var(--surface)] text-xs font-semibold text-[var(--text)]"
              >
                {visibleCourses.map((c) => (
                  <option key={c.id} value={c.name}>
                    {c.name}
                  </option>
                ))}
              </select>
            </div>

            {/* Desktop Sub-Navigation for Unified Hubs (`学习` & `考试`) */}
            <div className="hidden lg:flex items-center gap-2 min-w-0">
              <span
                className="w-2 h-2 rounded-full shrink-0"
                style={{ background: accentColorVar(activeCourseObj?.accent) }}
              />
              <span className="text-[13px] font-semibold text-[var(--text)] truncate">{selectedCourse}</span>

              {activeHub === 'learn' && (
                <>
                  <span className="text-[var(--divider)]">/</span>
                  <div className="flex items-center gap-1" role="tablist" aria-label="学习子视图">
                    {learnSubTabs.map((st) => {
                      const active = tab === st.key;
                      return (
                        <button
                          key={st.key}
                          type="button"
                          role="tab"
                          aria-selected={active}
                          onClick={() => setTab(st.key)}
                          className="px-2.5 py-1.5 rounded-[8px] text-[12.5px] font-medium inline-flex items-center gap-1.5 cursor-pointer transition-colors"
                          style={
                            active
                              ? { background: 'var(--action-subtle)', color: 'var(--action)', fontWeight: 600 }
                              : { color: 'var(--text-secondary)' }
                          }
                        >
                          {st.icon}
                          <span>{st.label}</span>
                        </button>
                      );
                    })}
                  </div>
                </>
              )}

              {activeHub === 'exam' && (
                <>
                  <span className="text-[var(--divider)]">/</span>
                  <div className="flex items-center gap-1" role="tablist" aria-label="考试子视图">
                    {examSubTabs.map((st) => {
                      const active = tab === st.key;
                      return (
                        <button
                          key={st.key}
                          type="button"
                          role="tab"
                          aria-selected={active}
                          onClick={() => setTab(st.key)}
                          className="px-2.5 py-1.5 rounded-[8px] text-[12.5px] font-medium inline-flex items-center gap-1.5 cursor-pointer transition-colors"
                          style={
                            active
                              ? { background: 'var(--action-subtle)', color: 'var(--action)', fontWeight: 600 }
                              : { color: 'var(--text-secondary)' }
                          }
                        >
                          {st.icon}
                          <span>{st.label}</span>
                        </button>
                      );
                    })}
                  </div>
                </>
              )}
            </div>
          </div>

          {/* Right Utility Actions */}
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setPaletteOpen(true)}
              className="h-8 px-3 rounded-[8px] border border-[var(--line-mid)] bg-[var(--surface)] text-xs text-[var(--text-secondary)] hover:border-[var(--control-border)] inline-flex items-center gap-2 cursor-pointer"
              title="全局搜索章节、54 讲原话、术语与课件 (Ctrl+K)"
            >
              <Search className="w-3.5 h-3.5 text-[var(--text-muted)]" />
              <span className="hidden sm:inline">搜索讲义、术语、章节</span>
              <kbd className="hidden md:inline px-1.5 py-0.5 rounded bg-[var(--bg-soft)] border border-[var(--divider)] font-mono text-[10px]">
                Ctrl+K
              </kbd>
            </button>

            <button
              type="button"
              onClick={() => setFocusMode((f) => !f)}
              className="hidden lg:inline-flex h-8 px-2.5 rounded-[8px] border border-[var(--divider)] bg-[var(--surface)] text-xs text-[var(--text-secondary)] hover:border-[var(--control-border)] items-center gap-1.5 cursor-pointer"
              title="专注模式：隐藏导航栏，保留阅读与计时位置 (Esc 退出)"
              style={focusMode ? { borderColor: 'var(--action)', color: 'var(--action)', background: 'var(--action-subtle)' } : undefined}
            >
              {focusMode ? <Minimize2 className="w-3.5 h-3.5" /> : <Maximize2 className="w-3.5 h-3.5" />}
              <span>{focusMode ? '退出专注' : '专注'}</span>
            </button>

            <button
              type="button"
              onClick={() => setSyncOpen(true)}
              className="h-8 px-2.5 rounded-[8px] border border-[var(--divider)] bg-[var(--surface)] text-xs text-[var(--text-secondary)] hover:border-[var(--control-border)] inline-flex items-center gap-1.5 cursor-pointer"
              title="跨设备 6 位同步码与备份"
            >
              <Cloud className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">同步</span>
            </button>
          </div>
        </header>

        {/* Mobile Sub-tabs Strip for Learn / Exam */}
        {(activeHub === 'learn' || activeHub === 'exam') && (
          <div className="flex lg:hidden items-center gap-1.5 px-4 py-2 border-b border-[var(--divider)] bg-[var(--surface)] overflow-x-auto print:hidden">
            {(activeHub === 'learn' ? learnSubTabs : examSubTabs).map((st) => {
              const active = tab === st.key;
              return (
                <button
                  key={st.key}
                  type="button"
                  onClick={() => setTab(st.key)}
                  className="px-3 py-1 rounded-[8px] text-xs font-medium inline-flex items-center gap-1 shrink-0 cursor-pointer"
                  style={
                    active
                      ? { background: 'var(--action-subtle)', color: 'var(--action)', fontWeight: 600 }
                      : { color: 'var(--text-secondary)' }
                  }
                >
                  {st.icon}
                  <span>{st.label}</span>
                </button>
              );
            })}
          </div>
        )}

        {/* Main Workspace Canvas */}
        <main className={`flex-1 w-full ${containerMaxClass} mx-auto px-4 sm:px-7 py-5`}>
          {initialLoading && (
            <div className="space-y-4">
              <div className="h-36 rounded-[10px] bg-[var(--bg-alt)] animate-pulse" />
              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                <div className="h-36 rounded-[10px] bg-[var(--bg-alt)] animate-pulse" />
                <div className="h-36 rounded-[10px] bg-[var(--bg-alt)] animate-pulse" />
                <div className="h-36 rounded-[10px] bg-[var(--bg-alt)] animate-pulse" />
              </div>
            </div>
          )}

          {loadError && (
            <div
              className="mb-4 p-3.5 rounded-[10px] border text-sm flex items-center justify-between gap-3"
              style={{ background: 'var(--error-bg)', borderColor: 'var(--error)', color: 'var(--error)' }}
            >
              <span>{loadError}</span>
              <button
                type="button"
                onClick={() => loadAll()}
                className="px-3 py-1.5 rounded-[8px] bg-[var(--surface)] border border-[var(--divider)] text-xs font-semibold text-[var(--text)] cursor-pointer"
              >
                重试连接
              </button>
            </div>
          )}

          {!initialLoading && (
            <div key={tab} className="animate-rise">
              {tab === 'dashboard' && overview && (
                <DashboardView
                  courses={visibleCourses}
                  activeCourse={selectedCourse}
                  overview={overview}
                  lessons={lessons}
                  transcripts={transcripts}
                  pastExams={pastExams}
                  srsDue={srsDue}
                  starsCount={stars.length}
                  videosCount={videos.length}
                  lastPosition={lastPosition}
                  activeSemester={selectedSemester}
                  onSelectCourse={handleCourseChange}
                  onResumeLast={resumeLastStudy}
                  onGoLearn={openLesson}
                  onGoTranscript={(tid) => openTranscript({ id: tid })}
                  onGoPastExams={openPastExams}
                  onGoCheatSheet={() => setTab('cheatsheet')}
                  onGoReview={() => setTab('review')}
                  onGoExam={(c) => {
                    setSelectedCourse(c);
                    setTab('exam');
                  }}
                  onGoGlossary={() => setTab('glossary')}
                  onGoStudio={() => setTab('studio')}
                  onRefresh={refreshDynamicState}
                />
              )}

              {tab === 'past-exams' && (
                <PastExamsView
                  courses={visibleCourses}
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
                  courses={visibleCourses}
                  lessons={lessons}
                  glossary={glossary}
                  slides={slides}
                  videos={videos}
                  transcripts={transcripts}
                  generatedVideos={generatedVideos}
                  canGenerateVideo={Boolean(runtime?.capabilities?.video_gen)}
                  overview={overview}
                  pastExams={pastExams}
                  selectedCourse={selectedCourse}
                  selectedTopic={selectedTopic}
                  onSelect={(c, t) => {
                    setSelectedCourse(c);
                    setSelectedTopic(t);
                    recordStudyPosition({ course: c, topic: t, kind: 'lesson' });
                  }}
                  onGoPastExams={(c, t) => openPastExams(c, '', t || 'drill')}
                  onOpenTranscript={(tid) => openTranscript({ id: tid })}
                  onRefresh={refreshDynamicState}
                />
              )}

              {tab === 'transcripts' && (
                <TranscriptsView
                  courses={visibleCourses}
                  transcripts={transcripts}
                  slides={slides}
                  glossary={glossary}
                  initialCourse={selectedCourse}
                  initialTarget={activeTranscriptTarget}
                  onOpenLesson={openLesson}
                  onPositionChange={(pos) => recordStudyPosition(pos)}
                  onAskGpt={(payload) => setExternalAiAsk({ id: Date.now(), ...payload })}
                  onRefresh={refreshDynamicState}
                />
              )}

              {tab === 'senior-vault' && (
                <SeniorVaultView
                  data={seniorVault}
                  initialCourse={selectedCourse}
                  glossary={glossary}
                  onCourseChange={(c) => handleCourseChange(c)}
                  onAskGpt={(payload) => setExternalAiAsk({ id: Date.now(), ...payload })}
                  onRefresh={refreshDynamicState}
                />
              )}

              {tab === 'review' && (
                <ReviewView
                  courses={visibleCourses}
                  glossary={glossary}
                  onRefresh={refreshDynamicState}
                  onOpenLesson={openLesson}
                />
              )}

              {tab === 'exam' && (
                <ExamView
                  courses={visibleCourses}
                  initialCourse={selectedCourse}
                  glossary={glossary}
                  onRefresh={refreshDynamicState}
                  onOpenLesson={openLesson}
                />
              )}

              {tab === 'glossary' && (
                <GlossaryView courses={visibleCourses} glossary={glossary} onRefresh={refreshDynamicState} />
              )}

              {tab === 'cheatsheet' && (
                <CheatSheetView
                  courses={visibleCourses}
                  data={cheatsheets}
                  stars={stars}
                  glossary={glossary}
                  onRefreshStars={refreshDynamicState}
                />
              )}

              {tab === 'studio' && (
                <CourseStudioView
                  courses={courses}
                  lessons={lessons}
                  slides={slides}
                  videos={videos}
                  generatedVideos={generatedVideos}
                  runtime={runtime}
                  onRefreshAll={refreshDynamicState}
                  onOpenCourse={openLesson}
                />
              )}

              {tab === 'admin' && <AdminView onRefresh={loadAll} />}
            </div>
          )}
        </main>
      </div>

      {/* Mobile Bottom 4-Hub Navigation Bar (< 1024px) */}
      {!focusMode && (
        <nav
          aria-label="底部导航"
          className="lg:hidden fixed bottom-0 inset-x-0 z-40 h-14 bg-[var(--surface)] border-t border-[var(--divider)] grid grid-cols-4 print:hidden"
        >
          {primaryNav.map((item) => {
            const active = activeHub === item.hub;
            return (
              <button
                key={item.hub}
                type="button"
                onClick={() => setTab(item.targetTab)}
                className="flex flex-col items-center justify-center gap-0.5 text-[11px] font-medium cursor-pointer relative"
                style={{ color: active ? 'var(--action)' : 'var(--text-muted)' }}
              >
                {item.icon}
                <span>{item.label}</span>
                {item.badge !== undefined && (
                  <span
                    className="absolute top-1.5 right-5 px-1 rounded text-[9.5px] font-mono font-bold"
                    style={{ background: 'var(--attention-bg)', color: 'var(--attention)' }}
                  >
                    {item.badge}
                  </span>
                )}
              </button>
            );
          })}
        </nav>
      )}

      {/* Global Search Command Palette (Ctrl+K) */}
      <CommandPalette
        open={paletteOpen}
        onClose={() => setPaletteOpen(false)}
        activeCourse={selectedCourse}
        lastPosition={lastPosition}
        lessons={lessons}
        glossary={glossary}
        slides={slides}
        onSelectLesson={(c, t) => openLesson(c, t)}
        onSelectTerm={(term) => setActiveTermModal(term)}
        onSelectTranscriptHit={(hit) => openTranscript(hit)}
        onResumeLast={resumeLastStudy}
      />

      <SyncModal open={syncOpen} onClose={() => setSyncOpen(false)} onSynced={refreshDynamicState} />

      <AiTutorDrawer
        course={selectedCourse}
        topic={selectedTopic}
        pageContext={aiPageContext}
        glossary={glossary}
        externalAsk={externalAiAsk}
        onBankUpdated={loadAll}
      />

      {/* Bilingual Term Quick Modal */}
      {activeTermModal && (
        <div
          className="fixed inset-0 z-50 bg-black/40 flex items-center justify-center p-4"
          onClick={() => setActiveTermModal(null)}
          role="dialog"
          aria-modal="true"
        >
          <div
            className="max-w-md w-full bg-[var(--elevated)] border border-[var(--divider)] rounded-[12px] p-5 shadow-[var(--shadow-3)] space-y-3"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-2">
              <div>
                <div className="text-base font-bold text-[var(--text)]">
                  {activeTermModal.zh}
                  {activeTermModal.abbr && (
                    <span className="ml-2 px-1.5 py-0.5 rounded-[6px] font-mono text-xs bg-[var(--action-subtle)] text-[var(--action)]">
                      {activeTermModal.abbr}
                    </span>
                  )}
                </div>
                <div className="text-xs font-medium mt-0.5 text-[var(--text-muted)]">
                  {activeTermModal.en}
                </div>
              </div>
              <button
                type="button"
                onClick={() => setActiveTermModal(null)}
                aria-label="关闭术语卡"
                className="p-1.5 rounded-[6px] hover:bg-[var(--bg-alt)] text-[var(--text-muted)] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="text-sm text-[var(--text-secondary)] leading-relaxed">
              <MathText text={activeTermModal.plain_def} />
            </div>
            {activeTermModal.exam_trap && (
              <div
                className="p-3 rounded-[8px] text-xs leading-relaxed"
                style={{ background: 'var(--attention-bg)', color: 'var(--attention)' }}
              >
                <strong>考场防坑：</strong>
                <MathText text={activeTermModal.exam_trap} />
              </div>
            )}
            <div className="pt-2 border-t border-[var(--divider)] flex items-center justify-between gap-2">
              <button
                type="button"
                onClick={async () => {
                  await api.reviewSrs('glossary', activeTermModal.id, 1).catch(() => {});
                  toast('已加入今日待复习队列', 'ok');
                  refreshDynamicState();
                }}
                className="px-2.5 py-1.5 rounded-[8px] border border-[var(--line-mid)] bg-[var(--surface)] text-xs font-medium text-[var(--text)] hover:border-[var(--control-border)] cursor-pointer"
              >
                设为待复习
              </button>
              <button
                type="button"
                onClick={() => {
                  const t = activeTermModal;
                  setActiveTermModal(null);
                  openLesson(t.course, t.topic);
                }}
                className="px-3 py-1.5 rounded-[8px] text-xs font-semibold cursor-pointer"
                style={{ background: 'var(--action)', color: 'var(--on-action)' }}
              >
                前往所属章节 →
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
