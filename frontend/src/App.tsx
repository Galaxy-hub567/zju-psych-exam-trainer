import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Award,
  BookMarked,
  BookOpen,
  BookOpenCheck,
  Cloud,
  Database,
  FileCheck2,
  FolderKanban,
  FolderOpen,
  LayoutDashboard,
  Mic,
  MonitorDown,
  RotateCcw,
  Search,
  Sparkles,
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
  LectureTranscriptMeta,
  MicroLesson,
  OverviewData,
  PastExamsPayload,
  RuntimeInfo,
  SlideItem,
  SrsDueData,
  StarredItem,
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
import { TranscriptsView } from './views/TranscriptsView';

type TabKey =
  | 'dashboard'
  | 'past-exams'
  | 'learn'
  | 'transcripts'
  | 'review'
  | 'exam'
  | 'glossary'
  | 'cheatsheet'
  | 'studio'
  | 'admin';

const BACKUP_KEY = 'psystudio.progress_backup';

const StudioLogoMark: React.FC = () => (
  <svg viewBox="0 0 36 36" className="w-8 h-8 shrink-0" aria-hidden="true">
    <rect x="2" y="2" width="32" height="32" rx="10" fill="var(--zone-tint)" stroke="var(--zone-deep)" strokeWidth="1.6" />
    <path
      d="M11 12.5V20.5C11 23.8 13.8 26 18 26C22.2 26 25 23.8 25 20.5V12.5"
      fill="none"
      stroke="var(--zone-deep)"
      strokeWidth="2.6"
      strokeLinecap="round"
    />
    <circle cx="18" cy="13" r="2.6" fill="var(--dio-coral)" />
  </svg>
);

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

  const [courses, setCourses] = useState<CourseItem[]>([]);
  const [videos, setVideos] = useState<CourseVideo[]>([]);
  const [transcripts, setTranscripts] = useState<LectureTranscriptMeta[]>([]);
  const [activeTranscriptId, setActiveTranscriptId] = useState<string>('');
  const [externalAiAsk, setExternalAiAsk] = useState<{
    id: number;
    prompt: string;
    displayLabel: string;
    extraContext?: string;
    preferWide?: boolean;
  } | null>(null);
  const [generatedVideos, setGeneratedVideos] = useState<Record<string, GeneratedVideoInfo>>({});
  const [runtime, setRuntime] = useState<RuntimeInfo | null>(null);
  const [installPromptEvent, setInstallPromptEvent] = useState<any>(null);
  const [selectedSemester, setSelectedSemester] = useState<string>('全部学期');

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

  useEffect(() => {
    const onBeforeInstall = (e: Event) => {
      e.preventDefault();
      setInstallPromptEvent(e);
    };
    window.addEventListener('beforeinstallprompt', onBeforeInstall);
    return () => window.removeEventListener('beforeinstallprompt', onBeforeInstall);
  }, []);

  const handleInstallDesktopApp = async () => {
    if (installPromptEvent) {
      installPromptEvent.prompt();
      try {
        await installPromptEvent.userChoice;
      } catch {}
      setInstallPromptEvent(null);
      return;
    }
    toast('本地独立软件位于 D:\\AntigravityProjects\\zju-psych-exam-trainer\\release\\UniSprintStudio\\UniSprintStudio.exe；也可在浏览器地址栏右侧点击「安装应用」生成桌面图标', 'info');
  };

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
      const [ov, ls, gl, sl, pe, cs, srs, st, cr, vd, rt, gv, tr] = await Promise.all([
        api.getOverview(),
        api.getMicroLessons(),
        api.getGlossary(),
        api.getSlides(),
        api.getPastExams(),
        api.getCheatsheets(),
        api.getSrsDue(),
        api.getStars(),
        api.getCourses(),
        api.getVideos(),
        api.getRuntime().catch(() => null),
        api.getGeneratedVideos().catch(() => ({})),
        api.getTranscripts().catch(() => []),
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
                setCourses(cr);
                setVideos(vd);
                setGeneratedVideos(gv);
                setTranscripts(tr);
                setRuntime(rt);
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
      setLoadError(e.message || '无法连接服务（若云端正在唤醒，请稍候几秒刷新）');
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

  const semesters = useMemo(() => {
    const s = Array.from(new Set(courses.map((c) => c.semester).filter(Boolean)));
    return ['全部学期', ...s];
  }, [courses]);

  const visibleCourses = useMemo(() => {
    if (selectedSemester === '全部学期') return courses;
    const filtered = courses.filter((c) => c.semester === selectedSemester);
    return filtered.length > 0 ? filtered : courses;
  }, [courses, selectedSemester]);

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

  const navGroups: {
    label: string;
    items: { key: TabKey; label: string; icon: React.ReactNode; badge?: number | string; alert?: boolean }[];
  }[] = [
    {
      label: '冲刺主线',
      items: [
        { key: 'dashboard', label: '今日任务', icon: <LayoutDashboard className="w-4 h-4" /> },
        {
          key: 'past-exams',
          label: '历年真题',
          icon: <Award className="w-4 h-4" />,
          badge: pastExams?.stats.archive_count,
        },
        {
          key: 'learn',
          label: '微课与短视频',
          icon: <BookOpen className="w-4 h-4" />,
          badge: lessons.length || undefined,
        },
        {
          key: 'transcripts',
          label: '精校讲义',
          icon: <Mic className="w-4 h-4" />,
          badge: transcripts.length || undefined,
        },
        {
          key: 'review',
          label: '错题回炉',
          icon: <RotateCcw className="w-4 h-4" />,
          badge: overview?.total_wrong_due || 0,
          alert: Boolean(overview?.total_wrong_due),
        },
        { key: 'exam', label: '仿真模考', icon: <FileCheck2 className="w-4 h-4" /> },
      ],
    },
    {
      label: '考前速查',
      items: [
        { key: 'glossary', label: '双语术语', icon: <BookOpenCheck className="w-4 h-4" /> },
        { key: 'cheatsheet', label: '考前小抄', icon: <BookMarked className="w-4 h-4" /> },
      ],
    },
    {
      label: '跨学期复刻',
      items: [
        {
          key: 'studio',
          label: '课程工坊',
          icon: <FolderKanban className="w-4 h-4" />,
          badge: 'NEW',
        },
        { key: 'admin', label: '题库管理', icon: <Database className="w-4 h-4" /> },
      ],
    },
  ];

  const flatNavItems = navGroups.flatMap((g) => g.items);

  const currentLessonObj = useMemo(
    () => lessons.find((l) => l.course === selectedCourse && l.topic === selectedTopic) || null,
    [lessons, selectedCourse, selectedTopic]
  );

  const aiPageContext = useMemo(() => {
    const parts: string[] = [
      `当前学习页面：${tab}`,
      `当前科目：${selectedCourse}`,
    ];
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
          .map((q) => `- [${q.type}] ${q.prompt.slice(0, 110)}`)
          .join('\n')}`
      );
    }

    return parts.join('\n\n').slice(0, 3800);
  }, [tab, selectedCourse, selectedTopic, currentLessonObj, lessons, glossary, slides, pastExams]);

  const activeCourseObj = courses.find((c) => c.name === selectedCourse);
  const zoneClass = `zone-${activeCourseObj?.accent || (selectedCourse === '认知心理学' ? 'mint' : selectedCourse === '发展心理学' ? 'coral' : 'sky')}`;

  return (
    <div className={`min-h-screen flex flex-col lg:flex-row bg-[var(--bg)] text-[var(--text)] ${zoneClass}`}>
      {/* ==================== Commercial Desktop Left Studio Rail ==================== */}
      <aside className="hidden lg:flex lg:flex-col lg:w-[244px] xl:w-[256px] shrink-0 h-screen sticky top-0 studio-rail p-4 justify-between print:hidden">
        <div className="space-y-4 overflow-y-auto pr-0.5">
          {/* Brand Header */}
          <button
            type="button"
            onClick={() => setTab('dashboard')}
            className="w-full flex items-center gap-2.5 text-left px-2 py-1.5 rounded-2xl hover:bg-[var(--bg-alt)] transition-colors cursor-pointer group"
          >
            <StudioLogoMark />
            <div className="min-w-0">
              <div className="text-[15px] font-bold tracking-tight leading-tight flex items-center gap-1.5" style={{ fontFamily: 'var(--font-display)' }}>
                <span>UniSprint</span>
                <span
                  className="text-[9px] px-1.5 py-0.5 rounded-full font-mono font-bold uppercase tracking-wider"
                  style={{ background: 'var(--zone-tint)', color: 'var(--zone-deep)' }}
                >
                  Studio
                </span>
              </div>
              <div className="text-[11px] text-[var(--text-muted)] truncate mt-0.5">
                大学专业课全能速通台
              </div>
            </div>
          </button>

          {/* Semester Filter Pill */}
          <div className="px-1">
            <label className="block text-[10px] font-semibold uppercase tracking-wider text-[var(--text-muted)] mb-1 px-1">
              学期空间
            </label>
            <select
              aria-label="切换学期空间"
              value={selectedSemester}
              onChange={(e) => {
                setSelectedSemester(e.target.value);
                const nextList =
                  e.target.value === '全部学期' ? courses : courses.filter((c) => c.semester === e.target.value);
                if (nextList.length > 0 && !nextList.some((c) => c.name === selectedCourse)) {
                  setSelectedCourse(nextList[0].name);
                  setSelectedTopic(nextList[0].first_topic || '');
                }
              }}
              className="w-full px-3 py-2 rounded-xl border border-[var(--line-mid)] bg-[var(--surface)] text-xs font-medium text-[var(--text)] shadow-[var(--shadow-1)] focus:outline-none focus:border-[var(--zone-deep)] cursor-pointer"
            >
              {semesters.map((sem) => (
                <option key={sem} value={sem}>
                  {sem === '全部学期' ? `全部学期（${courses.length} 课）` : sem}
                </option>
              ))}
            </select>
          </div>

          {/* Grouped Navigation */}
          <nav className="space-y-4">
            {navGroups.map((group) => (
              <div key={group.label} className="space-y-1">
                <div className="px-2.5 text-[10px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                  {group.label}
                </div>
                {group.items.map((item) => {
                  const active = tab === item.key;
                  return (
                    <button
                      key={item.key}
                      type="button"
                      onClick={() => {
                        setTab(item.key);
                        window.scrollTo({ top: 0, behavior: 'smooth' });
                      }}
                      className="w-full min-h-[38px] px-3 rounded-xl text-[13px] font-medium flex items-center justify-between gap-2 transition-all cursor-pointer"
                      style={
                        active
                          ? {
                              background: 'var(--zone-tint)',
                              color: 'var(--zone-deep)',
                              fontWeight: 700,
                              boxShadow: 'inset 0 0 0 1px color-mix(in srgb, var(--zone-deep) 24%, transparent)',
                            }
                          : { color: 'var(--text-secondary)' }
                      }
                    >
                      <span className="flex items-center gap-2.5 truncate">
                        {item.icon}
                        <span className="truncate">{item.label}</span>
                      </span>
                      {item.badge !== undefined && item.badge !== 0 && (
                        <span
                          className="px-1.5 py-0.5 rounded-full text-[10px] font-mono tabular-nums font-bold shrink-0"
                          style={
                            item.alert
                              ? { background: 'var(--dio-coral-deep)', color: 'var(--dio-white)' }
                              : item.badge === 'NEW'
                              ? { background: 'var(--dio-amber-tint)', color: 'var(--dio-amber-deep)' }
                              : { background: 'var(--surface)', color: 'var(--text-muted)', border: '1px solid var(--line)' }
                          }
                        >
                          {item.badge}
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
            ))}
          </nav>
        </div>

        {/* Bottom Studio Utility Dock */}
        <div className="pt-3 border-t border-[var(--line)] space-y-2">
          {runtime?.is_desktop ? (
            <button
              type="button"
              onClick={async () => {
                try {
                  const res = await api.openDesktopDataDir();
                  toast(`已打开本地数据目录：${res.path}`, 'ok');
                } catch (e: any) {
                  toast(e.message || '打开目录失败', 'warn');
                }
              }}
              className="w-full px-3 py-2 rounded-xl border text-[11px] font-semibold flex items-center justify-between cursor-pointer transition-colors"
              style={{ background: 'var(--dio-mint-tint)', borderColor: 'var(--dio-mint-deep)', color: 'var(--dio-mint-deep)' }}
              title="打开本地 SQLite 与 PDF/Word 解析存储目录"
            >
              <span className="flex items-center gap-1.5 truncate">
                <FolderOpen className="w-3.5 h-3.5 shrink-0" />
                <span className="truncate">桌面独立版 v{runtime.app_version}</span>
              </span>
              <span className="text-[10px] opacity-80 shrink-0">数据目录</span>
            </button>
          ) : (
            <button
              type="button"
              onClick={handleInstallDesktopApp}
              className="w-full px-3 py-2 rounded-xl border text-[11px] font-semibold flex items-center justify-between cursor-pointer transition-colors hover:brightness-98"
              style={{ background: 'var(--dio-amber-tint)', borderColor: 'var(--dio-amber-deep)', color: 'var(--dio-amber-deep)' }}
              title="安装桌面客户端应用"
            >
              <span className="flex items-center gap-1.5 truncate">
                <MonitorDown className="w-3.5 h-3.5 shrink-0" />
                <span className="truncate">{installPromptEvent ? '一键安装桌面软件' : 'Windows 桌面版可用'}</span>
              </span>
              <span className="text-[10px] opacity-85 shrink-0">EXE</span>
            </button>
          )}

          <button
            type="button"
            onClick={() => setPaletteOpen(true)}
            className="w-full h-9 px-3 rounded-xl border border-[var(--line-mid)] bg-[var(--surface)] text-xs text-[var(--text-secondary)] hover:border-[var(--line-strong)] flex items-center justify-between cursor-pointer transition-colors"
            title="全局搜索 (Ctrl+K)"
          >
            <span className="flex items-center gap-1.5">
              <Search className="w-3.5 h-3.5" />
              <span>搜索考点 / 术语</span>
            </span>
            <kbd className="px-1.5 py-0.5 text-[10px] rounded bg-[var(--bg-alt)] font-mono text-[var(--text-muted)]">
              Ctrl+K
            </kbd>
          </button>

          <div className="grid grid-cols-3 gap-1.5">
            <button
              type="button"
              onClick={() => setSyncOpen(true)}
              className="h-8 rounded-xl border border-[var(--line-mid)] bg-[var(--surface)] text-[11px] font-medium text-[var(--text-secondary)] hover:border-[var(--line-strong)] flex items-center justify-center gap-1 cursor-pointer"
              title="跨设备同步码与进度防丢备份"
            >
              <Cloud className="w-3.5 h-3.5" style={{ color: 'var(--dio-mint-deep)' }} />
              <span>同步</span>
            </button>

            <button
              type="button"
              onClick={() => {
                setLargeText((v) => !v);
                toast(largeText ? '已恢复标准字号' : '已切换大字号阅读模式', 'info');
              }}
              aria-pressed={largeText}
              title="切换大字号"
              className="h-8 rounded-xl border text-[11px] font-medium flex items-center justify-center gap-1 cursor-pointer"
              style={
                largeText
                  ? { background: 'var(--zone-tint)', borderColor: 'var(--zone-deep)', color: 'var(--zone-deep)' }
                  : { background: 'var(--surface)', borderColor: 'var(--line-mid)', color: 'var(--text-secondary)' }
              }
            >
              <Type className="w-3.5 h-3.5" />
              <span>字号</span>
            </button>

            <button
              type="button"
              onClick={() => setDim((d) => !d)}
              aria-pressed={dim}
              title={dim ? '恢复亮色纸面' : '调暗底色（护眼）'}
              className="h-8 rounded-xl border border-[var(--line-mid)] bg-[var(--surface)] text-[11px] font-medium text-[var(--text-secondary)] hover:border-[var(--line-strong)] flex items-center justify-center gap-1 cursor-pointer"
            >
              <span aria-hidden="true">{dim ? '☀' : '☽'}</span>
              <span>{dim ? '亮色' : '护眼'}</span>
            </button>
          </div>
        </div>
      </aside>

      {/* ==================== Mobile / Tablet Sticky Header ==================== */}
      <header className="lg:hidden ds-head print:hidden" data-state={scrolled ? 'scrolled' : 'top'}>
        <div className="px-4 h-[60px] flex items-center justify-between gap-2">
          <button
            type="button"
            onClick={() => setTab('dashboard')}
            className="flex items-center gap-2 shrink-0 text-left cursor-pointer"
          >
            <StudioLogoMark />
            <div>
              <div className="text-sm font-bold leading-none" style={{ fontFamily: 'var(--font-display)' }}>
                UniSprint Studio
              </div>
              <div className="text-[10px] text-[var(--text-muted)] mt-0.5">专业课速通工作台</div>
            </div>
          </button>

          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => setPaletteOpen(true)}
              className="h-8 px-2.5 rounded-full border border-[var(--line-mid)] bg-[var(--surface)] text-xs text-[var(--text-secondary)] flex items-center gap-1 cursor-pointer"
              title="全局搜索"
            >
              <Search className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() => setSyncOpen(true)}
              className="h-8 px-2.5 rounded-full border border-[var(--line-mid)] bg-[var(--surface)] text-xs text-[var(--text-secondary)] flex items-center gap-1 cursor-pointer"
              title="云同步"
            >
              <Cloud className="w-3.5 h-3.5" style={{ color: 'var(--dio-mint-deep)' }} />
            </button>
            <button
              type="button"
              onClick={() => setDim((d) => !d)}
              className="h-8 px-2.5 rounded-full border border-[var(--line-mid)] bg-[var(--surface)] text-xs text-[var(--text-secondary)] cursor-pointer"
              title="切换护眼模式"
            >
              {dim ? '☀' : '☽'}
            </button>
          </div>
        </div>

        <div className="flex items-center gap-1.5 px-4 pb-2.5 overflow-x-auto">
          {flatNavItems.map((item) => {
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

      {/* ==================== Right Workspace Column ==================== */}
      <div className="flex-1 min-w-0 flex flex-col">
        <main className="flex-1 w-full max-w-[1160px] mx-auto px-4 sm:px-7 py-6 sm:py-8">
          {initialLoading && !overview && (
            <div className="rounded-[22px] border border-[var(--line)] bg-[var(--surface)] p-10 text-center space-y-3 animate-pulse">
              <div
                className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-[var(--dio-mint-tint)] text-xs font-semibold"
                style={{ color: 'var(--dio-mint-deep)' }}
              >
                <span className="w-2 h-2 rounded-full dot-breathe" style={{ background: 'var(--dio-mint-deep)' }} />
                云端题库与课程工作台加载中（Render 休眠首次唤醒约需 15 秒）...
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
                courses={visibleCourses}
                overview={overview}
                lessons={lessons}
                pastExams={pastExams}
                srsDue={srsDue}
                starsCount={stars.length}
                videosCount={videos.length}
                activeSemester={selectedSemester}
                onGoLearn={openLesson}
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
                }}
                onGoPastExams={(c, t) => openPastExams(c, '', t || 'drill')}
                onOpenTranscript={(tid) => {
                  setActiveTranscriptId(tid);
                  setTab('transcripts');
                  window.scrollTo({ top: 0, behavior: 'smooth' });
                }}
                onRefresh={refreshDynamicState}
              />
            )}

            {tab === 'transcripts' && (
              <TranscriptsView
                courses={visibleCourses}
                transcripts={transcripts}
                glossary={glossary}
                initialCourse={selectedCourse}
                initialTranscriptId={activeTranscriptId}
                onOpenLesson={openLesson}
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
        </main>

        {/* Warm Editorial Footer */}
        <footer className="border-t border-[var(--line)] bg-[var(--bg-soft)] py-4 mt-8 print:hidden">
          <div className="max-w-[1160px] mx-auto px-4 sm:px-7 flex flex-wrap items-center justify-between gap-3 text-xs text-[var(--text-muted)]">
            <div className="inline-flex items-center gap-1.5">
              <Sparkles className="w-3.5 h-3.5" style={{ color: 'var(--zone-deep)' }} />
              <span>
                UniSprint Studio · {courses.length} 门专业课 · {lessons.length} 讲微课 · {transcripts.length} 讲精校原文 · {videos.length} 精选短视频 · {glossary.length} 术语 · GPT-5 学习画布
              </span>
            </div>
            <div>快捷键：Ctrl+K 搜索 · Alt+A 问助教 · Space 翻闪卡</div>
          </div>
        </footer>
      </div>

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
        externalAsk={externalAiAsk}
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
