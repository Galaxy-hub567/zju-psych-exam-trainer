import React, { useEffect, useRef, useState } from 'react';
import { Download, Film, RefreshCw, Sparkles, Volume2 } from 'lucide-react';
import { api } from '../api';
import type { GeneratedVideoInfo, MicroLesson, SlideItem } from '../types';
import { useToast } from './Toast';

interface MotionExplainerPlayerProps {
  lesson: MicroLesson;
  slides: SlideItem[];
  generatedVideo?: GeneratedVideoInfo | null;
  canGenerateVideo?: boolean;
  onVideoGenerated?: () => void;
}

const SPEEDS = [1, 1.25, 1.5, 2] as const;

export const MotionExplainerPlayer: React.FC<MotionExplainerPlayerProps> = ({
  lesson,
  generatedVideo,
  canGenerateVideo = false,
  onVideoGenerated,
}) => {
  const toast = useToast();
  const videoRef = useRef<HTMLVideoElement>(null);
  const [speed, setSpeed] = useState<number>(1);
  const [rendering, setRendering] = useState(false);
  const [localVideo, setLocalVideo] = useState<GeneratedVideoInfo | null>(null);

  const activeVideo = localVideo && localVideo.id === lesson.id ? localVideo : generatedVideo || null;

  useEffect(() => {
    setSpeed(1);
    if (videoRef.current) {
      videoRef.current.playbackRate = 1;
    }
  }, [lesson.id, activeVideo?.url]);

  const applySpeed = (nextSpeed: number) => {
    setSpeed(nextSpeed);
    if (videoRef.current) {
      videoRef.current.playbackRate = nextSpeed;
    }
  };

  const handleGenerate = async () => {
    setRendering(true);
    try {
      const res = await api.generateLessonVideo({
        lesson_id: lesson.id,
        course: lesson.course,
        topic: lesson.topic,
      });
      const cacheBust = `?v=${Date.now()}`;
      setLocalVideo({
        id: res.id,
        url: `${res.url}${cacheBust}`,
        poster: res.poster ? `${res.poster}${cacheBust}` : '',
        duration_sec: res.duration_sec,
        size_kb: res.size_kb,
      });
      toast(`已生成 720p 真人级配音精讲短视频（${res.duration_sec}s · ${res.size_kb} KB）`, 'ok');
      onVideoGenerated?.();
    } catch (e: any) {
      toast(e.message || '视频渲染失败', 'warn');
    } finally {
      setRendering(false);
    }
  };

  return (
    <div className="rounded-[22px] border border-[var(--line)] bg-[var(--surface)] p-5 shadow-[var(--shadow-1)] space-y-3.5">
      {/* Studio Header Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <span
            className="w-8 h-8 rounded-full flex items-center justify-center shrink-0"
            style={{ background: 'var(--zone-tint)', color: 'var(--zone-deep)' }}
          >
            <Film className="w-4 h-4" />
          </span>
          <div>
            <div className="text-sm font-bold text-[var(--text)] flex flex-wrap items-center gap-1.5">
              <span>精讲短视频 · 720p HD 广播级神经配音</span>
              <span
                className="px-2 py-0.5 rounded-full text-[10px] font-semibold inline-flex items-center gap-1"
                style={{ background: 'var(--dio-mint-tint)', color: 'var(--dio-mint-deep)' }}
              >
                <Volume2 className="w-3 h-3" />
                22kHz 真人质感女声 · 同步字幕 · 5 幕动态图解
              </span>
            </div>
            <div className="text-[11px] text-[var(--text-muted)] mt-0.5">
              真正预渲染 H.264 MP4 精讲视频（内置柔和环境配乐、课件原图缩放、易混红蓝对撞与考场骨架），彻底告别机械朗读。
            </div>
          </div>
        </div>

        {/* Speed & Download Controls */}
        {activeVideo && (
          <div className="flex flex-wrap items-center gap-1.5 text-xs">
            <div className="inline-flex items-center rounded-full border border-[var(--line-mid)] bg-[var(--bg-soft)] p-0.5">
              {SPEEDS.map((s) => (
                <button
                  key={s}
                  type="button"
                  onClick={() => applySpeed(s)}
                  className="px-2 py-0.5 rounded-full font-mono text-[11px] cursor-pointer transition-colors"
                  style={
                    speed === s
                      ? { background: 'var(--zone-deep)', color: 'var(--dio-white)', fontWeight: 700 }
                      : { color: 'var(--text-muted)' }
                  }
                >
                  {s}x
                </button>
              ))}
            </div>
            <a
              href={activeVideo.url}
              download={`${lesson.course}-${lesson.topic}.mp4`}
              className="px-2.5 py-1 rounded-full border border-[var(--line-mid)] bg-[var(--bg-soft)] text-[11px] font-medium text-[var(--text-secondary)] hover:border-[var(--zone-deep)] inline-flex items-center gap-1"
              title="下载 MP4 到本地或手机离线刷"
            >
              <Download className="w-3 h-3" />
              保存 MP4
            </a>
            {canGenerateVideo && (
              <button
                type="button"
                disabled={rendering}
                onClick={handleGenerate}
                className="px-2.5 py-1 rounded-full border border-[var(--line-mid)] bg-[var(--bg-soft)] text-[11px] text-[var(--text-muted)] hover:text-[var(--text)] inline-flex items-center gap-1 cursor-pointer"
                title="修改微课内容后重新渲染最新 MP4"
              >
                <RefreshCw className={`w-3 h-3 ${rendering ? 'animate-spin' : ''}`} />
                {rendering ? '渲染中...' : '重绘'}
              </button>
            )}
          </div>
        )}
      </div>

      {/* 16:9 Native HTML5 MP4 Theater */}
      {activeVideo ? (
        <div className="space-y-2.5">
          <div className="video-stage">
            <video
              key={activeVideo.url}
              ref={videoRef}
              src={activeVideo.url}
              poster={activeVideo.poster || undefined}
              controls
              playsInline
              preload="metadata"
              onLoadedMetadata={() => {
                if (videoRef.current) videoRef.current.playbackRate = speed;
              }}
              className="w-full h-full object-contain bg-[#111312]"
            />
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-[var(--text-muted)] px-1">
            <div className="flex flex-wrap items-center gap-1.5">
              {['01 破题速览', '02 核心得分卡', '03 课件原图', '04 易混对撞', '05 考场骨架'].map((ch) => (
                <span
                  key={ch}
                  className="px-2 py-0.5 rounded-full bg-[var(--bg-soft)] border border-[var(--line)] text-[var(--text-secondary)]"
                >
                  {ch}
                </span>
              ))}
            </div>
            <span className="font-mono tabular-nums">
              {activeVideo.duration_sec ? `${Math.round(activeVideo.duration_sec)}s · ` : ''}
              {activeVideo.size_kb ? `${(activeVideo.size_kb / 1024).toFixed(1)} MB · ` : ''}
              720p H.264
            </span>
          </div>
        </div>
      ) : (
        /* Brand-new custom next-semester unit: on-demand studio MP4 render prompt */
        <div
          className="relative w-full aspect-video rounded-2xl border border-[var(--line-mid)] flex flex-col items-center justify-center text-center p-6 space-y-4"
          style={{
            background:
              'radial-gradient(65% 80% at 15% 10%, rgba(79,191,166,0.22), transparent 65%), radial-gradient(60% 70% at 88% 90%, rgba(240,139,126,0.18), transparent 65%), #151716',
            color: '#F6F1EC',
          }}
        >
          <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-white/10 text-xs font-mono text-[#63D9BC]">
            <Sparkles className="w-3.5 h-3.5" />
            自定义新课程单元 · 支持一键合成 720p 真人配音短视频
          </span>
          <div className="text-xl font-bold text-white" style={{ fontFamily: 'var(--font-display)' }}>
            《{lesson.topic}》精讲短视频尚未生成
          </div>
          <p className="text-xs text-white/75 max-w-md leading-relaxed">
            {canGenerateVideo
              ? '点击下方按钮，桌面端将调用本地 22kHz 神经网络女声与 FFmpeg 动效引擎，约 20 秒内为本单元生成带字幕、配乐和课件图的完整 720p MP4 视频。'
              : '请在 Windows 桌面版 UniSprint Studio 中点击生成本地 720p 真人配音 MP4 视频，或在下方直接观看/嵌入 B站高赞中文精讲短视频。'}
          </p>
          {canGenerateVideo && (
            <button
              type="button"
              disabled={rendering}
              onClick={handleGenerate}
              className="dh-btn !min-h-[42px] !px-6"
              style={{ background: '#63D9BC', color: '#111413' }}
            >
              <Sparkles className={`w-4 h-4 ${rendering ? 'animate-spin' : ''}`} />
              {rendering ? '正在合成 720p 真人配音 MP4（约 20 秒）...' : '一键生成本单元真人配音 MP4 短视频'}
            </button>
          )}
        </div>
      )}
    </div>
  );
};
