import React, { useMemo, useState } from 'react';
import {
  BookPlus,
  Download,
  FilePlus2,
  FileUp,
  FolderKanban,
  Layers,
  Plus,
  Sparkles,
  Trash2,
  Upload,
  Video,
} from 'lucide-react';
import { api } from '../api';
import { useToast } from '../components/Toast';
import { VideoLibraryPanel } from '../components/VideoLibraryPanel';
import type { AccentKind, CourseItem, CourseVideo, GeneratedVideoInfo, MicroLesson, RuntimeInfo, SlideItem } from '../types';

interface CourseStudioViewProps {
  courses: CourseItem[];
  lessons: MicroLesson[];
  slides?: SlideItem[];
  videos: CourseVideo[];
  generatedVideos?: Record<string, GeneratedVideoInfo>;
  runtime?: RuntimeInfo | null;
  onRefreshAll: () => void;
  onOpenCourse: (course: string, topic: string) => void;
}

function fileToBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const res = String(reader.result || '');
      const comma = res.indexOf(',');
      resolve(comma >= 0 ? res.slice(comma + 1) : res);
    };
    reader.onerror = () => reject(new Error('读取本地文件失败'));
    reader.readAsDataURL(file);
  });
}

const ACCENTS: { key: AccentKind; label: string; dot: string }[] = [
  { key: 'mint', label: '薄荷绿 Mint', dot: 'var(--dio-mint-deep)' },
  { key: 'coral', label: '珊瑚粉 Coral', dot: 'var(--dio-coral-deep)' },
  { key: 'sky', label: '天蓝 Sky', dot: 'var(--dio-sky-deep)' },
  { key: 'amber', label: '琥珀暖黄 Amber', dot: 'var(--dio-amber-deep)' },
  { key: 'rose', label: '玫红 Rose', dot: 'var(--dio-rose-deep)' },
];

export const CourseStudioView: React.FC<CourseStudioViewProps> = ({
  courses,
  lessons,
  slides = [],
  videos,
  generatedVideos = {},
  runtime,
  onRefreshAll,
  onOpenCourse,
}) => {
  const toast = useToast();
  const [tab, setTab] = useState<'courses' | 'lessons' | 'videos' | 'past'>('courses');

  // New Course Form
  const [newName, setNewName] = useState('');
  const [newSem, setNewSem] = useState('2026–2027 秋冬');
  const [newWeight, setNewWeight] = useState('期末占比 60%');
  const [newAccent, setNewAccent] = useState<AccentKind>('amber');
  const [newSub, setNewSub] = useState('');
  const [newBenefit, setNewBenefit] = useState('');
  const [newStarterTopic, setNewStarterTopic] = useState('导论与核心考纲');
  const [busy, setBusy] = useState(false);

  // New Lesson / AI Bootstrap Form
  const [targetCourse, setTargetCourse] = useState<string>(courses[0]?.name || '认知心理学');
  const [lessonTopic, setLessonTopic] = useState('');
  const [lessonMode, setLessonMode] = useState<'ai' | 'manual'>('ai');
  const [rawNotes, setRawNotes] = useState('');
  const [plainSummary, setPlainSummary] = useState('');
  const [keyPoints, setKeyPoints] = useState('');
  const [examTemplate, setExamTemplate] = useState('');
  const [uploadedSlideIds, setUploadedSlideIds] = useState<string[]>([]);
  const [ingesting, setIngesting] = useState(false);
  const [batchQueue, setBatchQueue] = useState<
    { id: string; file: File; kind: '课件' | '讲义转录'; status: 'pending' | 'running' | 'done' | 'error'; detail: string }[]
  >([]);

  // Video filter
  const [videoCourse, setVideoCourse] = useState<string>(courses[0]?.name || '认知心理学');
  const videoTopics = useMemo(
    () => Array.from(new Set(lessons.filter((l) => l.course === videoCourse).map((l) => l.topic))),
    [lessons, videoCourse]
  );
  const [videoTopic, setVideoTopic] = useState<string>('');
  const effectiveVideoTopic = videoTopic || videoTopics[0] || '';
  const selectedVideoLesson = useMemo(
    () => lessons.find((l) => l.course === videoCourse && l.topic === effectiveVideoTopic) || null,
    [lessons, videoCourse, effectiveVideoTopic]
  );
  const selectedVideoSlides = useMemo(
    () =>
      selectedVideoLesson
        ? slides.filter(
            (s) =>
              selectedVideoLesson.slide_ids.includes(s.id) ||
              (s.course === selectedVideoLesson.course && s.topic === selectedVideoLesson.topic)
          )
        : [],
    [slides, selectedVideoLesson]
  );

  // New Past Exam Form
  const [peCourse, setPeCourse] = useState<string>(courses[0]?.name || '认知心理学');
  const [peYear, setPeYear] = useState('2025–2026 秋冬');
  const [peTitle, setPeTitle] = useState('');
  const [peStruct, setPeStruct] = useState('选择 + 名解 + 简答 + 论述');
  const [peContent, setPeContent] = useState('');

  const handleCreateCourse = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newName.trim()) return;
    setBusy(true);
    try {
      await api.createCourse({
        name: newName.trim(),
        semester: newSem.trim() || '2026–2027 秋冬',
        weight_label: newWeight.trim() || '期末占比 50%',
        accent: newAccent,
        subtitle: newSub.trim() || '核心机制 / 真题高频',
        benefit: newBenefit.trim() || '双语微课 + 视频课堂 + 历年卷遮罩背题一站式速通。',
        starter_topic: newStarterTopic.trim() || '导论与核心考纲',
      });
      toast(`已创建新课程《${newName.trim()}》，随时可录入微课、视频与历年卷！`, 'ok');
      setTargetCourse(newName.trim());
      setVideoCourse(newName.trim());
      setPeCourse(newName.trim());
      setNewName('');
      setNewSub('');
      setNewBenefit('');
      onRefreshAll();
    } catch (err: any) {
      toast(err.message || '创建失败', 'warn');
    } finally {
      setBusy(false);
    }
  };

  const handleDeleteCourse = async (name: string) => {
    setBusy(true);
    try {
      await api.deleteCourse(name);
      toast(`已移除课程《${name}》`, 'info');
      onRefreshAll();
    } catch (err: any) {
      toast(err.message || '删除失败', 'warn');
    } finally {
      setBusy(false);
    }
  };

  const handleExportPack = async (name: string) => {
    try {
      const pack = await api.exportCoursePack(name);
      const blob = new Blob([JSON.stringify(pack, null, 2)], { type: 'application/json;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `course_pack_${name}.json`;
      a.click();
      URL.revokeObjectURL(url);
      toast(`已导出《${name}》完整便携课程包 (.json)`, 'ok');
    } catch (err: any) {
      toast(err.message || '导出失败', 'warn');
    }
  };

  const handleImportPack = (e: React.ChangeEvent<HTMLInputElement>) => {
    const f = e.target.files?.[0];
    if (!f) return;
    const reader = new FileReader();
    reader.onload = async () => {
      try {
        const parsed = JSON.parse(String(reader.result || '{}'));
        const res = await api.importCoursePack(parsed);
        toast(`已导入课程包《${res.course}》（${res.micro_lessons} 微课 / ${res.questions} 题 / ${res.videos} 视频）`, 'ok');
        onRefreshAll();
      } catch (err: any) {
        toast(err.message || '课程包 JSON 格式无效', 'warn');
      }
    };
    reader.readAsText(f, 'utf-8');
  };

  const handleAiBootstrap = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!targetCourse || !lessonTopic.trim() || !rawNotes.trim()) return;
    setBusy(true);
    try {
      const res = await api.aiBootstrapUnit({
        course: targetCourse,
        topic: lessonTopic.trim(),
        raw_notes: rawNotes.trim(),
        slide_ids: uploadedSlideIds,
      });
      toast(`✨ AI 一键建课成功！生成 1 讲微课 + ${res.glossary_added} 双语术语 + ${res.questions_added} 道真题`, 'ok');
      setLessonTopic('');
      setRawNotes('');
      setUploadedSlideIds([]);
      onRefreshAll();
    } catch (err: any) {
      toast(err.message || 'AI 一键建课失败（请在右下角助教设置检查 ChatGPT 订阅或 API 配置）', 'warn');
    } finally {
      setBusy(false);
    }
  };

  const runBatchItem = async (item: { id: string; file: File; kind: '课件' | '讲义转录' }) => {
    setBatchQueue((q) => q.map((x) => (x.id === item.id ? { ...x, status: 'running', detail: '解析写入中…' } : x)));
    try {
      const f = item.file;
      const cleanName = f.name.replace(/\.(pdf|pptx|docx|md|markdown|txt|srt|vtt)$/i, '');
      if (item.kind === '讲义转录') {
        const txt = await f.text();
        const res = await api.createTranscript({
          course: targetCourse,
          title: cleanName,
          topic: lessonTopic.trim() || cleanName,
          content_md: txt,
          source_file: f.name,
        });
        setBatchQueue((q) =>
          q.map((x) => (x.id === item.id ? { ...x, status: 'done', detail: `已入库精校讲义（${res.headings_count} 小节）` } : x))
        );
      } else {
        const b64 = await fileToBase64(f);
        const res = await api.ingestStudioFile({
          mode: 'lecture',
          course: targetCourse,
          topic: cleanName,
          filename: f.name,
          content_b64: b64,
          auto_create_lesson: true,
        });
        setBatchQueue((q) =>
          q.map((x) =>
            x.id === item.id
              ? { ...x, status: 'done', detail: `已生成微课 + ${res.image_count || 0} 页课件图` }
              : x
          )
        );
      }
      return true;
    } catch (err: any) {
      setBatchQueue((q) =>
        q.map((x) => (x.id === item.id ? { ...x, status: 'error', detail: err.message || '解析失败' } : x))
      );
      return false;
    }
  };

  const handleBatchCourseImport = async (files: FileList | null) => {
    if (!files || files.length === 0 || !targetCourse) return;
    const items = Array.from(files).map((file, idx) => {
      const low = file.name.toLowerCase();
      const kind: '课件' | '讲义转录' =
        low.endsWith('.md') || low.endsWith('.markdown') || low.endsWith('.txt') || low.endsWith('.srt') || low.endsWith('.vtt')
          ? '讲义转录'
          : '课件';
      return { id: `b-${Date.now()}-${idx}`, file, kind, status: 'pending' as const, detail: '排队等待解析' };
    });
    setBatchQueue(items);
    setIngesting(true);
    let okCount = 0;
    for (const it of items) {
      if (await runBatchItem(it)) okCount++;
    }
    setIngesting(false);
    toast(`批量导入完成：${okCount} / ${items.length} 份资料已可读（单文件失败不影响其余文件）`, okCount === items.length ? 'ok' : 'warn');
    if (okCount > 0) onRefreshAll();
  };

  const handleIngestLectureFile = async (file: File, autoCreateLesson: boolean) => {
    if (!targetCourse) return;
    setIngesting(true);
    try {
      const b64 = await fileToBase64(file);
      const inferredTopic = lessonTopic.trim() || file.name.replace(/\.(pdf|pptx|docx|txt|md)$/i, '');
      const res = await api.ingestStudioFile({
        mode: 'lecture',
        course: targetCourse,
        topic: inferredTopic,
        filename: file.name,
        content_b64: b64,
        auto_create_lesson: autoCreateLesson,
      });
      if (!lessonTopic.trim() && res.topic) setLessonTopic(res.topic);
      if (res.text) setRawNotes(res.text);
      if (res.slide_ids && res.slide_ids.length > 0) setUploadedSlideIds(res.slide_ids);
      if (autoCreateLesson) {
        toast(
          `✅ 已从 ${file.name} 自动解析 ${res.page_count || 1} 页与 ${res.image_count || 0} 张高清图，直接生成微课与 90s 动画短视频！`,
          'ok'
        );
        onRefreshAll();
      } else {
        toast(
          `已提取 ${file.name}（${res.page_count || 1} 页 / ${res.image_count || 0} 张高清课件图），点击下方按钮即可由 Gemini 提炼微课与题库！`,
          'ok'
        );
      }
    } catch (err: any) {
      toast(err.message || '文件解析失败', 'warn');
    } finally {
      setIngesting(false);
    }
  };

  const handleManualLesson = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!targetCourse || !lessonTopic.trim()) return;
    setBusy(true);
    try {
      await api.createLesson({
        course: targetCourse,
        topic: lessonTopic.trim(),
        plain_summary: plainSummary.trim(),
        bilingual_key_points: keyPoints,
        exam_template: examTemplate.trim(),
      });
      toast(`已添加微课单元「${lessonTopic.trim()}」`, 'ok');
      setLessonTopic('');
      setPlainSummary('');
      setKeyPoints('');
      setExamTemplate('');
      onRefreshAll();
    } catch (err: any) {
      toast(err.message || '保存微课失败', 'warn');
    } finally {
      setBusy(false);
    }
  };

  const handleCreatePastExam = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!peCourse || !peTitle.trim() || !peContent.trim()) return;
    setBusy(true);
    try {
      await api.createPastExam({
        course: peCourse,
        year_label: peYear.trim() || '自定义历年卷',
        title: peTitle.trim(),
        structure_summary: peStruct.trim(),
        content: peContent.trim(),
      });
      toast(`已录入《${peCourse}》历年卷，立即支持「遮罩背题模式」！`, 'ok');
      setPeTitle('');
      setPeContent('');
      onRefreshAll();
    } catch (err: any) {
      toast(err.message || '录入失败', 'warn');
    } finally {
      setBusy(false);
    }
  };

  const handlePastFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const f = e.target.files?.[0];
    if (!f) return;
    const ext = f.name.toLowerCase();
    if (ext.endsWith('.docx') || ext.endsWith('.pdf')) {
      setIngesting(true);
      try {
        const b64 = await fileToBase64(f);
        const res = await api.ingestStudioFile({
          mode: 'past_exam',
          course: peCourse,
          year_label: peYear.trim() || '自定义历年卷',
          title: peTitle.trim() || f.name.replace(/\.(docx|pdf)$/i, ''),
          structure_summary: peStruct.trim(),
          filename: f.name,
          content_b64: b64,
        });
        toast(
          `✅ 已直接解析原卷《${res.title}》（${res.char_count || 0} 字 · 自动提取 ${res.image_count || 0} 张原卷插图），立即进入「历年真题」查看！`,
          'ok'
        );
        setPeTitle('');
        setPeContent('');
        onRefreshAll();
      } catch (err: any) {
        toast(err.message || '原卷解析失败', 'warn');
      } finally {
        setIngesting(false);
        e.target.value = '';
      }
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      setPeContent(String(reader.result || ''));
      if (!peTitle) setPeTitle(f.name.replace(/\.(txt|md)$/i, ''));
    };
    reader.readAsText(f, 'utf-8');
  };

  return (
    <div className="space-y-6">
      {/* Studio Header */}
      <div className="studio-hero-wash p-6 sm:p-7 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <div className="inline-flex items-center gap-1.5 text-xs font-bold" style={{ color: 'var(--dio-mint-deep)' }}>
              <FolderKanban className="w-4 h-4" />
              <span>UniSprint Studio · 跨学期通用专业课复刻中心</span>
            </div>
            <h1 className="text-2xl font-bold text-[var(--text)] mt-1" style={{ fontFamily: 'var(--font-display)' }}>
              课程工坊：下学期任意专业课一键套用同款速通体系
            </h1>
            <p className="text-xs text-[var(--text-secondary)] mt-1 max-w-2xl leading-relaxed">
              无需改一行代码——新建课程、贴入讲义由 AI（支持 ChatGPT 订阅直连 / Gemini）一键提炼微课+双语词+变式题、每单元自动生成 90 秒配音动态短视频并支持内嵌 B站/YouTube 短视频，或一键导入导出便携课程包。
            </p>
          </div>

          <label className="dh-btn dh-btn-secondary !min-h-[40px] cursor-pointer">
            <Upload className="w-4 h-4" /> 导入便携课程包 (.json)
            <input type="file" accept=".json,application/json" onChange={handleImportPack} className="hidden" />
          </label>
        </div>

        <div className="pt-3 border-t border-[var(--line)] flex flex-wrap gap-2">
          {[
            { key: 'courses' as const, label: `① 课程与学期管理 (${courses.length})`, icon: <Layers className="w-3.5 h-3.5" /> },
            { key: 'lessons' as const, label: '② AI 讲义一键建课 / 手动建微课', icon: <BookPlus className="w-3.5 h-3.5" /> },
            { key: 'videos' as const, label: `③ 短视频课堂库 (${videos.length})`, icon: <Video className="w-3.5 h-3.5" /> },
            { key: 'past' as const, label: '④ 录入新课程历年卷', icon: <FilePlus2 className="w-3.5 h-3.5" /> },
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
                    ? { background: 'var(--dio-mint-deep)', borderColor: 'var(--dio-mint-deep)', color: 'var(--dio-white)' }
                    : { background: 'var(--surface)', borderColor: 'var(--line)', color: 'var(--text-secondary)' }
                }
              >
                {t.icon}
                {t.label}
              </button>
            );
          })}
        </div>
      </div>

      {/* Tab 1: Courses & Semesters */}
      {tab === 'courses' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start animate-rise">
          <div className="lg:col-span-7 space-y-3">
            {courses.map((c) => {
              const builtin = ['认知心理学', '发展心理学', '心理测量'].includes(c.name);
              return (
                <div
                  key={c.id}
                  className={`zone-${c.accent} rounded-[20px] border border-[var(--line)] bg-[var(--surface)] p-5 shadow-[var(--shadow-1)] flex flex-col sm:flex-row sm:items-center justify-between gap-4`}
                >
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2 text-[11px]">
                      <span
                        className="px-2.5 py-0.5 rounded-full font-semibold"
                        style={{ background: 'var(--zone-tint)', color: 'var(--zone-deep)' }}
                      >
                        {c.semester}
                      </span>
                      <span className="text-[var(--text-muted)]">{c.weight_label}</span>
                    </div>
                    <div className="text-lg font-bold text-[var(--text)]" style={{ fontFamily: 'var(--font-display)' }}>
                      {c.name}
                    </div>
                    <div className="text-xs text-[var(--text-muted)] font-mono tabular-nums">
                      {c.lesson_count} 微课 · {c.question_count} 题 · {c.glossary_count} 双语词 · {c.video_count} 视频
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => onOpenCourse(c.name, c.first_topic)}
                      className="dh-btn dh-btn-accent !min-h-[34px] !px-3.5 !text-xs"
                    >
                      进入学习
                    </button>
                    <button
                      type="button"
                      onClick={() => handleExportPack(c.name)}
                      className="dh-btn dh-btn-secondary !min-h-[34px] !px-3 !text-xs"
                      title="导出完整 JSON 课程包"
                    >
                      <Download className="w-3.5 h-3.5" /> 课程包
                    </button>
                    {!builtin && (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => handleDeleteCourse(c.name)}
                        className="p-2 rounded-full border border-[var(--line-mid)] text-[var(--text-muted)] hover:text-red-600 cursor-pointer"
                        title="删除此自定义课程"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>

          <form
            onSubmit={handleCreateCourse}
            className="lg:col-span-5 rounded-[22px] border border-[var(--line)] bg-[var(--surface)] p-6 shadow-[var(--shadow-1)] space-y-4 text-xs"
          >
            <div className="font-bold text-base text-[var(--text)] flex items-center gap-2" style={{ fontFamily: 'var(--font-display)' }}>
              <Plus className="w-4 h-4" style={{ color: 'var(--dio-mint-deep)' }} />
              新建下学期专业课
            </div>

            <label className="block space-y-1">
              <span className="text-[var(--text-muted)]">课程名称 *</span>
              <input
                type="text"
                required
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
                placeholder="例如：神经科学基础 / 概率论与数理统计 / 实验心理学"
                className="w-full px-3.5 py-2.5 rounded-xl border border-[var(--line-mid)] bg-[var(--bg-soft)] text-[var(--text)]"
              />
            </label>

            <div className="grid grid-cols-2 gap-3">
              <label className="block space-y-1">
                <span className="text-[var(--text-muted)]">所属学期</span>
                <input
                  type="text"
                  value={newSem}
                  onChange={(e) => setNewSem(e.target.value)}
                  placeholder="2026–2027 春夏"
                  className="w-full px-3 py-2 rounded-xl border border-[var(--line-mid)] bg-[var(--bg-soft)] text-[var(--text)]"
                />
              </label>
              <label className="block space-y-1">
                <span className="text-[var(--text-muted)]">期末占比 / 排期</span>
                <input
                  type="text"
                  value={newWeight}
                  onChange={(e) => setNewWeight(e.target.value)}
                  placeholder="期末占比 60%"
                  className="w-full px-3 py-2 rounded-xl border border-[var(--line-mid)] bg-[var(--bg-soft)] text-[var(--text)]"
                />
              </label>
            </div>

            <div className="space-y-1.5">
              <span className="text-[var(--text-muted)]">课程主题色（自动染色微课与首页卡片）</span>
              <div className="flex flex-wrap gap-1.5">
                {ACCENTS.map((a) => (
                  <button
                    key={a.key}
                    type="button"
                    onClick={() => setNewAccent(a.key)}
                    className="px-2.5 py-1 rounded-full border text-[11px] flex items-center gap-1.5 cursor-pointer"
                    style={
                      newAccent === a.key
                        ? { borderColor: a.dot, background: 'var(--bg-alt)', fontWeight: 700 }
                        : { borderColor: 'var(--line)', background: 'var(--bg-soft)' }
                    }
                  >
                    <span className="w-2.5 h-2.5 rounded-full" style={{ background: a.dot }} />
                    {a.label}
                  </button>
                ))}
              </div>
            </div>

            <label className="block space-y-1">
              <span className="text-[var(--text-muted)]">核心关键词副标题</span>
              <input
                type="text"
                value={newSub}
                onChange={(e) => setNewSub(e.target.value)}
                placeholder="例如：动作电位 / 突触可塑性 / 感觉运动环路"
                className="w-full px-3 py-2 rounded-xl border border-[var(--line-mid)] bg-[var(--bg-soft)] text-[var(--text)]"
              />
            </label>

            <label className="block space-y-1">
              <span className="text-[var(--text-muted)]">起始微课单元标题</span>
              <input
                type="text"
                value={newStarterTopic}
                onChange={(e) => setNewStarterTopic(e.target.value)}
                className="w-full px-3 py-2 rounded-xl border border-[var(--line-mid)] bg-[var(--bg-soft)] text-[var(--text)]"
              />
            </label>

            <label className="block space-y-1">
              <span className="text-[var(--text-muted)]">冲刺定位一句话</span>
              <textarea
                rows={2}
                value={newBenefit}
                onChange={(e) => setNewBenefit(e.target.value)}
                placeholder="例如：吃透历年大题与核心英文专业词，稳冲 85+。"
                className="w-full px-3 py-2 rounded-xl border border-[var(--line-mid)] bg-[var(--bg-soft)] text-[var(--text)]"
              />
            </label>

            <button
              type="submit"
              disabled={busy || !newName.trim()}
              className="dh-btn w-full"
              style={{ background: 'var(--dio-mint-deep)', color: 'var(--dio-white)' }}
            >
              {busy ? '创建中...' : '创建新课程并加入首页'}
            </button>
          </form>
        </div>
      )}

      {/* Tab 2: AI Bootstrap & Manual Lesson */}
      {tab === 'lessons' && (
        <div className="rounded-[22px] border border-[var(--line)] bg-[var(--surface)] p-6 shadow-[var(--shadow-1)] space-y-5 animate-rise text-xs">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setLessonMode('ai')}
                className="px-3.5 py-1.5 rounded-full font-semibold border cursor-pointer inline-flex items-center gap-1"
                style={
                  lessonMode === 'ai'
                    ? { background: 'var(--dio-amber-tint)', borderColor: 'var(--dio-amber-deep)', color: 'var(--dio-amber-deep)' }
                    : { background: 'var(--bg-soft)', borderColor: 'var(--line)', color: 'var(--text-secondary)' }
                }
              >
                <Sparkles className="w-3.5 h-3.5" /> AI 讲义一键建课（支持 ChatGPT 订阅 · 推荐）
              </button>
              <button
                type="button"
                onClick={() => setLessonMode('manual')}
                className="px-3.5 py-1.5 rounded-full font-semibold border cursor-pointer"
                style={
                  lessonMode === 'manual'
                    ? { background: 'var(--dio-mint-tint)', borderColor: 'var(--dio-mint-deep)', color: 'var(--dio-mint-deep)' }
                    : { background: 'var(--bg-soft)', borderColor: 'var(--line)', color: 'var(--text-secondary)' }
                }
              >
                纯离线手动建微课
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            <label className="block space-y-1">
              <span className="text-[var(--text-muted)]">目标课程</span>
              <select
                value={targetCourse}
                onChange={(e) => setTargetCourse(e.target.value)}
                className="w-full px-3.5 py-2.5 rounded-xl border border-[var(--line-mid)] bg-[var(--bg-soft)] text-[var(--text)]"
              >
                {courses.map((c) => (
                  <option key={c.id} value={c.name}>
                    {c.name} ({c.semester})
                  </option>
                ))}
              </select>
            </label>
            <label className="block space-y-1">
              <span className="text-[var(--text-muted)]">考点单元名称 *</span>
              <input
                type="text"
                value={lessonTopic}
                onChange={(e) => setLessonTopic(e.target.value)}
                placeholder="例如：第 3 章 动作电位与突触传递"
                className="w-full px-3.5 py-2.5 rounded-xl border border-[var(--line-mid)] bg-[var(--bg-soft)] text-[var(--text)]"
              />
            </label>
          </div>

          {/* Batch Multi-File Course Dropzone (PPTX / PDF / DOCX / MD / TXT / SRT / VTT) */}
          <div
            className="p-4 rounded-[10px] border border-dashed space-y-3"
            style={{ background: 'var(--bg-soft)', borderColor: 'var(--control-border)' }}
          >
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="space-y-0.5">
                <div className="font-bold text-xs flex items-center gap-1.5 text-[var(--text)]">
                  <FileUp className="w-4 h-4" style={{ color: 'var(--action)' }} />
                  <span>
                    一键批量导入整门课资料（{runtime?.capabilities?.pdf ? 'PDF / PPTX / DOCX / MD / TXT / SRT / VTT 全支持' : 'MD / TXT / SRT / VTT，桌面版全格式支持'}）
                  </span>
                </div>
                <div className="text-[11.5px] text-[var(--text-secondary)]">
                  可一次多选几十个文件：自动区分「课件 PPT/PDF（建微课+课件图）」与「课堂讲义/转录（入库精校原文）」，单文件失败支持单行重试。
                  {uploadedSlideIds.length > 0 && (
                    <strong className="ml-1.5" style={{ color: 'var(--action)' }}>
                      （已绑定 {uploadedSlideIds.length} 张高清课件图）
                    </strong>
                  )}
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <label className="dh-btn dh-btn-accent !min-h-[34px] !px-3.5 !text-xs cursor-pointer">
                  {ingesting ? '批量解析中...' : '多选整门课文件 → 一键建课'}
                  <input
                    type="file"
                    multiple
                    disabled={ingesting}
                    accept=".pdf,.pptx,.docx,.txt,.md,.markdown,.srt,.vtt"
                    onChange={(e) => {
                      handleBatchCourseImport(e.target.files);
                      e.target.value = '';
                    }}
                    className="hidden"
                  />
                </label>
                <label className="dh-btn dh-btn-secondary !min-h-[34px] !px-3.5 !text-xs cursor-pointer">
                  提取单文件文字给 AI 提炼
                  <input
                    type="file"
                    disabled={ingesting}
                    accept=".pdf,.pptx,.docx,.txt,.md"
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      if (f) handleIngestLectureFile(f, false);
                      e.target.value = '';
                    }}
                    className="hidden"
                  />
                </label>
              </div>
            </div>

            {batchQueue.length > 0 && (
              <div className="rounded-[8px] border border-[var(--divider)] bg-[var(--surface)] divide-y divide-[var(--divider)] text-xs max-h-56 overflow-y-auto">
                {batchQueue.map((item) => (
                  <div key={item.id} className="px-3 py-2 flex items-center justify-between gap-2">
                    <div className="min-w-0 flex items-center gap-2">
                      <span className="px-1.5 py-0.5 rounded bg-[var(--bg-soft)] border border-[var(--divider)] text-[10.5px] shrink-0">
                        {item.kind}
                      </span>
                      <span className="font-medium text-[var(--text)] truncate">{item.file.name}</span>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <span
                        className="text-[11px]"
                        style={{
                          color:
                            item.status === 'done'
                              ? 'var(--success)'
                              : item.status === 'error'
                              ? 'var(--error)'
                              : 'var(--text-muted)',
                        }}
                      >
                        {item.detail}
                      </span>
                      {item.status === 'error' && (
                        <button
                          type="button"
                          onClick={() => runBatchItem(item)}
                          className="px-2 py-0.5 rounded border border-[var(--divider)] text-[11px] font-semibold cursor-pointer"
                          style={{ color: 'var(--action)' }}
                        >
                          重试
                        </button>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          {lessonMode === 'ai' ? (
            <form onSubmit={handleAiBootstrap} className="space-y-3">
              <label className="block space-y-1">
                <span className="text-[var(--text-muted)]">
                  粘贴该章的 PPT 文字 / 语音转录 / 教材提纲（AI 将自动生成 3 分钟双语微课 + 高频术语 + 练习题直接入库）
                </span>
                <textarea
                  rows={8}
                  required
                  value={rawNotes}
                  onChange={(e) => setRawNotes(e.target.value)}
                  placeholder="粘贴本章讲义或大纲文本..."
                  className="w-full p-3.5 rounded-2xl border border-[var(--line-mid)] bg-[var(--bg-soft)] text-[var(--text)] leading-relaxed"
                />
              </label>
              <button
                type="submit"
                disabled={busy || !lessonTopic.trim() || !rawNotes.trim()}
                className="dh-btn"
                style={{ background: 'var(--dio-amber-deep)', color: 'var(--dio-white)' }}
              >
                <Sparkles className="w-4 h-4" />
                {busy ? 'AI 正在提炼微课、双语词与真题...' : '一键提炼并写入正式课程库'}
              </button>
            </form>
          ) : (
            <form onSubmit={handleManualLesson} className="space-y-3">
              <textarea
                rows={3}
                value={plainSummary}
                onChange={(e) => setPlainSummary(e.target.value)}
                placeholder="3 句大白话核心机制..."
                className="w-full p-3 rounded-xl border border-[var(--line-mid)] bg-[var(--bg-soft)] text-[var(--text)]"
              />
              <textarea
                rows={4}
                value={keyPoints}
                onChange={(e) => setKeyPoints(e.target.value)}
                placeholder="双语核心得分点（每行一条，支持 **加粗** 与 $LaTeX$）..."
                className="w-full p-3 rounded-xl border border-[var(--line-mid)] bg-[var(--bg-soft)] text-[var(--text)]"
              />
              <textarea
                rows={3}
                value={examTemplate}
                onChange={(e) => setExamTemplate(e.target.value)}
                placeholder="考场万能答题骨架（关键词用 **加粗** 即可自动支持挖空默写）..."
                className="w-full p-3 rounded-xl border border-[var(--line-mid)] bg-[var(--bg-soft)] text-[var(--text)]"
              />
              <button
                type="submit"
                disabled={busy || !lessonTopic.trim()}
                className="dh-btn"
                style={{ background: 'var(--dio-mint-deep)', color: 'var(--dio-white)' }}
              >
                保存微课单元
              </button>
            </form>
          )}
        </div>
      )}

      {/* Tab 3: Video Classroom Manager */}
      {tab === 'videos' && (
        <div className="space-y-4 animate-rise">
          <div className="rounded-[20px] border border-[var(--line)] bg-[var(--surface)] p-4 flex flex-wrap items-center gap-3 text-xs">
            <span className="font-semibold text-[var(--text)]">按课程与考点管理视频：</span>
            <select
              value={videoCourse}
              onChange={(e) => {
                setVideoCourse(e.target.value);
                setVideoTopic('');
              }}
              className="px-3 py-1.5 rounded-full border border-[var(--line-mid)] bg-[var(--bg-soft)] text-[var(--text)]"
            >
              {courses.map((c) => (
                <option key={c.id} value={c.name}>
                  {c.name}
                </option>
              ))}
            </select>
            <select
              value={videoTopic || videoTopics[0] || ''}
              onChange={(e) => setVideoTopic(e.target.value)}
              className="px-3 py-1.5 rounded-full border border-[var(--line-mid)] bg-[var(--bg-soft)] text-[var(--text)]"
            >
              {videoTopics.map((t) => (
                <option key={t} value={t}>
                  {t}
                </option>
              ))}
            </select>
          </div>
          <VideoLibraryPanel
            course={videoCourse}
            topic={effectiveVideoTopic}
            videos={videos}
            lesson={selectedVideoLesson}
            slides={selectedVideoSlides}
            generatedVideo={selectedVideoLesson ? generatedVideos[selectedVideoLesson.id] || null : null}
            canGenerateVideo={Boolean(runtime?.capabilities?.video_gen)}
            onVideoGenerated={onRefreshAll}
            onRefreshVideos={onRefreshAll}
          />
        </div>
      )}

      {/* Tab 4: Upload Custom Past Exam Paper */}
      {tab === 'past' && (
        <form
          onSubmit={handleCreatePastExam}
          className="rounded-[22px] border border-[var(--line)] bg-[var(--surface)] p-6 shadow-[var(--shadow-1)] space-y-4 text-xs animate-rise"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-base font-bold text-[var(--text)]">录入新课程历年卷 / 回忆卷</h2>
              <p className="text-[var(--text-muted)] mt-0.5">录入后立即出现在「历年真题」中，自动支持卷内搜索与「遮罩背题模式」。</p>
            </div>
            <label className="dh-btn !min-h-[36px] !px-4 !text-xs cursor-pointer" style={{ background: 'var(--dio-coral-deep)', color: 'var(--dio-white)' }}>
              <FileUp className="w-3.5 h-3.5" />
              {ingesting ? '正在解析图文原卷...' : '一键导入 DOCX / PDF 原卷（自动抽图）'}
              <input type="file" disabled={ingesting} accept=".docx,.pdf,.txt,.md" onChange={handlePastFile} className="hidden" />
            </label>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            <select
              value={peCourse}
              onChange={(e) => setPeCourse(e.target.value)}
              className="px-3 py-2 rounded-xl border border-[var(--line-mid)] bg-[var(--bg-soft)] text-[var(--text)]"
            >
              {courses.map((c) => (
                <option key={c.id} value={c.name}>
                  {c.name}
                </option>
              ))}
            </select>
            <input
              type="text"
              value={peYear}
              onChange={(e) => setPeYear(e.target.value)}
              placeholder="学期标签（如 2025–2026 秋冬）"
              className="px-3 py-2 rounded-xl border border-[var(--line-mid)] bg-[var(--bg-soft)] text-[var(--text)]"
            />
            <input
              type="text"
              required
              value={peTitle}
              onChange={(e) => setPeTitle(e.target.value)}
              placeholder="试卷完整标题 *"
              className="px-3 py-2 rounded-xl border border-[var(--line-mid)] bg-[var(--bg-soft)] text-[var(--text)]"
            />
          </div>

          <input
            type="text"
            value={peStruct}
            onChange={(e) => setPeStruct(e.target.value)}
            placeholder="题型结构说明（如：选择 20×2 + 简答 4选3 + 论述 2选1）"
            className="w-full px-3 py-2 rounded-xl border border-[var(--line-mid)] bg-[var(--bg-soft)] text-[var(--text)]"
          />

          <textarea
            rows={9}
            required
            value={peContent}
            onChange={(e) => setPeContent(e.target.value)}
            placeholder="粘贴历年卷题目与参考答案全文..."
            className="w-full p-3.5 rounded-2xl border border-[var(--line-mid)] bg-[var(--bg-soft)] text-[var(--text)] leading-relaxed"
          />

          <button
            type="submit"
            disabled={busy || !peTitle.trim() || !peContent.trim()}
            className="dh-btn"
            style={{ background: 'var(--dio-coral-deep)', color: 'var(--dio-white)' }}
          >
            保存至「历年真题」档案馆
          </button>
        </form>
      )}
    </div>
  );
};
