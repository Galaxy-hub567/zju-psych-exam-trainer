import React, { useMemo, useState } from 'react';
import { ExternalLink, Film, Play, Plus, Search, Trash2, Video, X } from 'lucide-react';
import { api } from '../api';
import type { CourseVideo, GeneratedVideoInfo, MicroLesson, SlideItem } from '../types';
import { MotionExplainerPlayer } from './MotionExplainerPlayer';
import { useToast } from './Toast';

interface VideoLibraryPanelProps {
  course: string;
  topic: string;
  videos: CourseVideo[];
  lesson?: MicroLesson | null;
  slides?: SlideItem[];
  generatedVideo?: GeneratedVideoInfo | null;
  canGenerateVideo?: boolean;
  onVideoGenerated?: () => void;
  onRefreshVideos: () => void;
}

const PROVIDER_BADGE: Record<string, { label: string; bg: string; fg: string }> = {
  bilibili: { label: 'B站中文精讲 · 免翻墙', bg: 'var(--dio-rose-tint)', fg: 'var(--dio-rose-deep)' },
  youtube: { label: 'YouTube 双语动画', bg: 'var(--dio-coral-tint)', fg: 'var(--dio-coral-deep)' },
  mp4: { label: '直链短视频', bg: 'var(--dio-mint-tint)', fg: 'var(--dio-mint-deep)' },
  link: { label: '全网精讲短视频', bg: 'var(--dio-amber-tint)', fg: 'var(--dio-amber-deep)' },
};

export const VideoLibraryPanel: React.FC<VideoLibraryPanelProps> = ({
  course,
  topic,
  videos,
  lesson,
  slides = [],
  generatedVideo,
  canGenerateVideo = false,
  onVideoGenerated,
  onRefreshVideos,
}) => {
  const toast = useToast();
  const [activeVideoId, setActiveVideoId] = useState<string | null>(null);
  const [showAdd, setShowAdd] = useState(false);
  const [title, setTitle] = useState('');
  const [url, setUrl] = useState('');
  const [duration, setDuration] = useState('');
  const [note, setNote] = useState('');
  const [saving, setSaving] = useState(false);

  const matchedVideos = useMemo(() => {
    const exact = videos.filter((v) => v.course === course && v.topic === topic);
    const list = exact.length > 0 ? exact : videos.filter((v) => v.course === course).slice(0, 4);
    // Prioritize domestic Bilibili Chinese videos first for smooth instant loading in China
    const rank = (p: string) => (p === 'bilibili' ? 0 : p === 'mp4' ? 1 : p === 'youtube' ? 2 : 3);
    return [...list].sort((a, b) => rank(a.provider) - rank(b.provider));
  }, [videos, course, topic]);

  const activeVideo = useMemo(
    () => matchedVideos.find((v) => v.id === activeVideoId) || null,
    [matchedVideos, activeVideoId]
  );

  const handleAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim() || !url.trim()) return;
    setSaving(true);
    try {
      const res = await api.createVideo({
        course,
        topic,
        title: title.trim(),
        url: url.trim(),
        duration: duration.trim(),
        note: note.trim(),
      });
      toast(`已嵌入短视频（识别为 ${res.provider}）`, 'ok');
      setTitle('');
      setUrl('');
      setDuration('');
      setNote('');
      setShowAdd(false);
      onRefreshVideos();
      if (res.embed_url) setActiveVideoId(res.id);
    } catch (err: any) {
      toast(err.message || '添加视频失败', 'warn');
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (id: string) => {
    await api.deleteVideo(id);
    if (activeVideoId === id) setActiveVideoId(null);
    toast('已移除视频', 'info');
    onRefreshVideos();
  };

  const searchBili = encodeURIComponent(`${course} ${topic} 速通 动画`);
  const searchYt = encodeURIComponent(`${topic} psychology animated short explained`);

  return (
    <div className="space-y-5">
      {/* 1. Real Pre-Rendered Neural-Voiced 720p HD Studio Explainer MP4 */}
      {lesson && (
        <MotionExplainerPlayer
          lesson={lesson}
          slides={slides}
          generatedVideo={generatedVideo}
          canGenerateVideo={canGenerateVideo}
          onVideoGenerated={onVideoGenerated}
        />
      )}

      {/* 2. Curated High-View Bilibili Chinese + YouTube Short Videos */}
      <div className="rounded-[22px] border border-[var(--line)] bg-[var(--surface)] p-6 shadow-[var(--shadow-1)] space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="text-sm font-bold text-[var(--text)] flex items-center gap-2">
              <Video className="w-4 h-4" style={{ color: 'var(--zone-deep)' }} />
              全网高赞中文短视频精讲（优先 B站免翻墙直连 · 全 34 讲覆盖）
            </h3>
            <p className="text-xs text-[var(--text-muted)] mt-0.5">
              已按考点精选 45 条 B站高赞心理学精讲短片 + 7 条双语科普动画，支持页内 16:9 直播或贴入任意新链接。
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <a
              href={`https://search.bilibili.com/all?keyword=${searchBili}`}
              target="_blank"
              rel="noreferrer"
              className="px-3 py-1.5 rounded-full text-xs font-medium border border-[var(--line-mid)] bg-[var(--bg-soft)] text-[var(--text-secondary)] hover:border-[var(--dio-rose-deep)] inline-flex items-center gap-1"
            >
              <Search className="w-3 h-3" style={{ color: 'var(--dio-rose-deep)' }} />
              B站搜短视频
            </a>
            <a
              href={`https://www.youtube.com/results?search_query=${searchYt}`}
              target="_blank"
              rel="noreferrer"
              className="px-3 py-1.5 rounded-full text-xs font-medium border border-[var(--line-mid)] bg-[var(--bg-soft)] text-[var(--text-secondary)] hover:border-[var(--dio-coral-deep)] inline-flex items-center gap-1"
            >
              <Search className="w-3 h-3" style={{ color: 'var(--dio-coral-deep)' }} />
              YouTube 搜动画
            </a>
            <button
              type="button"
              onClick={() => setShowAdd((s) => !s)}
              className="dh-btn dh-btn-accent !min-h-[34px] !px-3.5 !text-xs"
            >
              {showAdd ? <X className="w-3.5 h-3.5" /> : <Plus className="w-3.5 h-3.5" />}
              {showAdd ? '收起表单' : '贴入短视频链接'}
            </button>
          </div>
        </div>

        {/* Add Short Video Form */}
        {showAdd && (
          <form
            onSubmit={handleAdd}
            className="p-4 rounded-2xl border border-[var(--line-mid)] bg-[var(--bg-soft)] grid grid-cols-1 md:grid-cols-2 gap-3 text-xs animate-rise"
          >
            <input
              type="text"
              required
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="短视频标题（如：B站 3 分钟动画讲透工作记忆）"
              className="px-3.5 py-2 rounded-xl border border-[var(--line-mid)] bg-[var(--surface)] text-[var(--text)]"
            />
            <input
              type="url"
              required
              value={url}
              onChange={(e) => setUrl(e.target.value)}
              placeholder="粘贴 B站 BV 链接 / YouTube / MP4 直链 / 抖音或小红书链接"
              className="px-3.5 py-2 rounded-xl border border-[var(--line-mid)] bg-[var(--surface)] text-[var(--text)]"
            />
            <input
              type="text"
              value={duration}
              onChange={(e) => setDuration(e.target.value)}
              placeholder="时长标注（可选，如 05:20）"
              className="px-3.5 py-2 rounded-xl border border-[var(--line-mid)] bg-[var(--surface)] text-[var(--text)]"
            />
            <div className="flex gap-2">
              <input
                type="text"
                value={note}
                onChange={(e) => setNote(e.target.value)}
                placeholder="一句话推荐理由或核心时间点（可选）"
                className="flex-1 px-3.5 py-2 rounded-xl border border-[var(--line-mid)] bg-[var(--surface)] text-[var(--text)]"
              />
              <button type="submit" disabled={saving} className="dh-btn dh-btn-accent !min-h-[36px] !px-4 !text-xs shrink-0">
                {saving ? '保存中...' : '保存嵌入'}
              </button>
            </div>
          </form>
        )}

        {/* Embedded 16:9 Theater */}
        {activeVideo && activeVideo.embed_url && (
          <div className="space-y-2 animate-rise">
            <div className="flex items-center justify-between gap-2 text-xs">
              <span className="font-bold text-[var(--text)] flex items-center gap-1.5">
                <Film className="w-4 h-4" style={{ color: 'var(--zone-deep)' }} />
                正在播放：{activeVideo.title}
              </span>
              <div className="flex items-center gap-2">
                <a
                  href={activeVideo.url}
                  target="_blank"
                  rel="noreferrer"
                  className="text-[var(--zone-deep)] hover:underline inline-flex items-center gap-1"
                >
                  原站打开 <ExternalLink className="w-3 h-3" />
                </a>
                <button
                  type="button"
                  onClick={() => setActiveVideoId(null)}
                  className="px-2 py-0.5 rounded-full bg-[var(--bg-alt)] text-[var(--text-muted)] cursor-pointer"
                >
                  收起播放器
                </button>
              </div>
            </div>
            <div className="video-stage">
              {activeVideo.provider === 'mp4' ? (
                <video src={activeVideo.embed_url} controls playsInline className="w-full h-full object-contain" />
              ) : (
                <iframe
                  src={activeVideo.embed_url}
                  title={activeVideo.title}
                  className="w-full h-full border-0"
                  allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; fullscreen"
                  allowFullScreen
                />
              )}
            </div>
          </div>
        )}

        {/* Short Video Cards */}
        {matchedVideos.length === 0 ? (
          <div className="p-4 rounded-2xl border border-dashed border-[var(--line-mid)] bg-[var(--bg-soft)] text-xs text-[var(--text-muted)]">
            上方已为你自动生成本单元的 90 秒动态微课短视频；你也可以点右上角「B站搜短视频」或「贴入短视频链接」收藏全网优质短视频。
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {matchedVideos.map((v) => {
              const badge = PROVIDER_BADGE[v.provider] || PROVIDER_BADGE.link;
              const isPlaying = activeVideoId === v.id;
              return (
                <div
                  key={v.id}
                  className="p-4 rounded-2xl border transition-all flex flex-col justify-between gap-3"
                  style={
                    isPlaying
                      ? { background: 'var(--zone-tint)', borderColor: 'var(--zone-deep)' }
                      : { background: 'var(--bg-soft)', borderColor: 'var(--line)' }
                  }
                >
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between gap-2">
                      <span
                        className="px-2 py-0.5 rounded-full text-[10px] font-semibold"
                        style={{ background: badge.bg, color: badge.fg }}
                      >
                        {badge.label}
                      </span>
                      <div className="flex items-center gap-1.5 text-[11px] font-mono text-[var(--text-muted)]">
                        {v.duration && <span>{v.duration}</span>}
                        <button
                          type="button"
                          onClick={() => handleDelete(v.id)}
                          title="移除该视频"
                          className="p-1 rounded hover:bg-[var(--bg-alt)] text-[var(--text-muted)] hover:text-red-600 cursor-pointer"
                        >
                          <Trash2 className="w-3 h-3" />
                        </button>
                      </div>
                    </div>
                    <div className="text-xs font-bold text-[var(--text)] leading-snug">{v.title}</div>
                    {v.note && <div className="text-[11px] text-[var(--text-secondary)] leading-relaxed">{v.note}</div>}
                  </div>

                  <div className="flex items-center gap-2 pt-1">
                    {v.embed_url ? (
                      <button
                        type="button"
                        onClick={() => setActiveVideoId(isPlaying ? null : v.id)}
                        className="dh-btn dh-btn-accent !min-h-[32px] !px-3.5 !text-xs"
                      >
                        <Play className="w-3 h-3" />
                        {isPlaying ? '正在播放' : '页内直接播放'}
                      </button>
                    ) : null}
                    <a
                      href={v.url}
                      target="_blank"
                      rel="noreferrer"
                      className="dh-btn dh-btn-secondary !min-h-[32px] !px-3.5 !text-xs"
                    >
                      <ExternalLink className="w-3 h-3" />
                      原站观看
                    </a>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
};
