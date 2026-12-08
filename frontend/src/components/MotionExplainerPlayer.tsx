import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  Film,
  Pause,
  Play,
  RotateCcw,
  Sparkles,
  Volume2,
  VolumeX,
} from 'lucide-react';
import type { MicroLesson, SlideItem } from '../types';
import { MathText } from './MathText';

interface MotionExplainerPlayerProps {
  lesson: MicroLesson;
  slides: SlideItem[];
}

interface SceneSpec {
  id: string;
  tag: string;
  title: string;
  durationSec: number;
  narration: string;
  kind: 'intro' | 'points' | 'slide' | 'trap' | 'template';
}

function stripMarkdownForSpeech(s: string): string {
  return (s || '')
    .replace(/\$\$[^$]+\$\$/g, '核心公式')
    .replace(/\$[^$]+\$/g, '')
    .replace(/\*\*/g, '')
    .replace(/[`#]/g, '')
    .trim();
}

export const MotionExplainerPlayer: React.FC<MotionExplainerPlayerProps> = ({ lesson, slides }) => {
  const [sceneIdx, setSceneIdx] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [voiceOn, setVoiceOn] = useState(true);
  const [speed, setSpeed] = useState<1 | 1.25 | 1.5>(1.25);
  const [elapsedInScene, setElapsedInScene] = useState(0);
  const timerRef = useRef<number | null>(null);

  const scenes = useMemo<SceneSpec[]>(() => {
    const out: SceneSpec[] = [
      {
        id: 'intro',
        tag: `SCENE 01 · ${lesson.course}`,
        title: `90秒搞懂：${lesson.topic}`,
        durationSec: 12,
        narration: `欢迎来到 ${lesson.course} 极速微视频，本节讲 ${lesson.topic}。核心一句话：${stripMarkdownForSpeech(lesson.plain_summary)}`,
        kind: 'intro',
      },
      {
        id: 'points',
        tag: 'SCENE 02 · 双语得分关键词',
        title: '考场必抓核心得分点',
        durationSec: 15,
        narration: `记住以下核心得分关键词：${lesson.bilingual_key_points
          .slice(0, 3)
          .map(stripMarkdownForSpeech)
          .join('。其次，')}`,
        kind: 'points',
      },
    ];
    if (slides.length > 0) {
      out.push({
        id: 'slide',
        tag: 'SCENE 03 · 实验原图视觉锚点',
        title: slides[0].caption || '核心实验与图示拆解',
        durationSec: 12,
        narration: `来看本讲核心图示：${slides[0].caption}。${(slides[0].ocr_snippet || '').slice(0, 80)}`,
        kind: 'slide',
      });
    }
    if (lesson.confusable_pairs.length > 0) {
      const cp = lesson.confusable_pairs[0];
      out.push({
        id: 'trap',
        tag: 'SCENE 04 · 考场防丢分红蓝对撞',
        title: `${cp.a} vs ${cp.b}`,
        durationSec: 12,
        narration: `最容易考混的一对概念是 ${stripMarkdownForSpeech(cp.a)} 和 ${stripMarkdownForSpeech(cp.b)}。区分秘诀：${stripMarkdownForSpeech(cp.diff)}`,
        kind: 'trap',
      });
    }
    out.push({
      id: 'template',
      tag: 'SCENE 05 · 考场万能满分骨架',
      title: '闭卷直接默写这套模板',
      durationSec: 13,
      narration: `最后记住考场万能答题骨架：${stripMarkdownForSpeech(lesson.exam_template)}。看完直接去刷两道变式题巩固吧！`,
      kind: 'template',
    });
    return out;
  }, [lesson, slides]);

  const stopSpeech = () => {
    try {
      if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
        window.speechSynthesis.cancel();
      }
    } catch {}
  };

  const speakScene = (scene: SceneSpec, rate: number) => {
    stopSpeech();
    if (!voiceOn || typeof window === 'undefined' || !('speechSynthesis' in window)) return;
    try {
      const utter = new SpeechSynthesisUtterance(scene.narration);
      utter.lang = 'zh-CN';
      utter.rate = rate;
      window.speechSynthesis.speak(utter);
    } catch {}
  };

  // Reset when lesson changes
  useEffect(() => {
    setPlaying(false);
    setSceneIdx(0);
    setElapsedInScene(0);
    stopSpeech();
    return () => stopSpeech();
  }, [lesson.id]);

  // Speak when playing & scene changes
  useEffect(() => {
    if (!playing) {
      stopSpeech();
      return;
    }
    const cur = scenes[sceneIdx];
    if (cur) speakScene(cur, speed);
    return () => stopSpeech();
  }, [playing, sceneIdx, voiceOn, speed]);

  // Progress ticker
  useEffect(() => {
    if (!playing) {
      if (timerRef.current) window.clearInterval(timerRef.current);
      return;
    }
    const cur = scenes[sceneIdx];
    const target = (cur?.durationSec || 12) / speed;
    timerRef.current = window.setInterval(() => {
      setElapsedInScene((prev) => {
        if (prev + 0.1 >= target) {
          if (sceneIdx < scenes.length - 1) {
            setSceneIdx((i) => i + 1);
            return 0;
          } else {
            setPlaying(false);
            return target;
          }
        }
        return prev + 0.1;
      });
    }, 100);
    return () => {
      if (timerRef.current) window.clearInterval(timerRef.current);
    };
  }, [playing, sceneIdx, speed, scenes]);

  const cur = scenes[sceneIdx] || scenes[0];
  const sceneTarget = (cur?.durationSec || 12) / speed;
  const scenePct = Math.min(100, Math.round((elapsedInScene / Math.max(0.1, sceneTarget)) * 100));

  return (
    <div className="rounded-[22px] border border-[var(--line)] bg-[var(--surface)] p-5 shadow-[var(--shadow-1)] space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <span
            className="w-7 h-7 rounded-full flex items-center justify-center"
            style={{ background: 'var(--zone-tint)', color: 'var(--zone-deep)' }}
          >
            <Film className="w-4 h-4" />
          </span>
          <div>
            <div className="text-sm font-bold text-[var(--text)] flex items-center gap-1.5">
              <span>AI 自动生成 · 90 秒动态微课短视频</span>
              <span
                className="px-2 py-0.5 rounded-full text-[10px] font-semibold"
                style={{ background: 'var(--dio-mint-tint)', color: 'var(--dio-mint-deep)' }}
              >
                全单元通用 · 支持语音讲解
              </span>
            </div>
            <div className="text-[11px] text-[var(--text-muted)]">
              免流量瞬时播放：自动将本讲机制、双语词、高清课件图与考场骨架编排为 5 幕动态短视频
            </div>
          </div>
        </div>

        <div className="flex items-center gap-1.5 text-xs">
          <button
            type="button"
            onClick={() => setVoiceOn((v) => !v)}
            className="px-2.5 py-1 rounded-full border border-[var(--line-mid)] bg-[var(--bg-soft)] text-[var(--text-secondary)] cursor-pointer inline-flex items-center gap-1"
            title="开关中文语音旁白"
          >
            {voiceOn ? <Volume2 className="w-3.5 h-3.5" style={{ color: 'var(--dio-mint-deep)' }} /> : <VolumeX className="w-3.5 h-3.5" />}
            {voiceOn ? '旁白开' : '静音'}
          </button>
          <button
            type="button"
            onClick={() => setSpeed((s) => (s === 1 ? 1.25 : s === 1.25 ? 1.5 : 1))}
            className="px-2.5 py-1 rounded-full border border-[var(--line-mid)] bg-[var(--bg-soft)] font-mono text-[11px] text-[var(--text-secondary)] cursor-pointer"
          >
            {speed}x
          </button>
        </div>
      </div>

      {/* 16:9 Motion Stage */}
      <div
        className="relative w-full aspect-video rounded-2xl overflow-hidden border border-[var(--line-mid)] shadow-[var(--shadow-2)] flex flex-col justify-between p-5 sm:p-8 select-none"
        style={{
          background:
            'radial-gradient(65% 80% at 15% 10%, rgba(79,191,166,0.22), transparent 65%), radial-gradient(60% 70% at 88% 90%, rgba(240,139,126,0.22), transparent 65%), #181615',
          color: '#F6F1EC',
        }}
      >
        {/* Top Story Progress Bars */}
        <div className="flex items-center gap-1.5 z-10">
          {scenes.map((sc, i) => (
            <button
              key={sc.id}
              type="button"
              onClick={() => {
                setSceneIdx(i);
                setElapsedInScene(0);
              }}
              className="flex-1 h-1.5 rounded-full bg-white/20 overflow-hidden cursor-pointer"
              title={sc.title}
            >
              <div
                className="h-full rounded-full transition-all duration-100"
                style={{
                  width: i < sceneIdx ? '100%' : i === sceneIdx ? `${scenePct}%` : '0%',
                  background: '#63D9BC',
                }}
              />
            </button>
          ))}
        </div>

        {/* Center Choreographed Motion Content */}
        <div key={`${lesson.id}-${cur.id}`} className="my-auto py-3 z-10 animate-rise space-y-3 overflow-y-auto max-h-[74%]">
          <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-white/10 text-[11px] font-mono tracking-wider text-[#88D0EE]">
            <Sparkles className="w-3 h-3 text-[#F7D25E]" />
            {cur.tag}
          </div>

          <h4 className="text-xl sm:text-2xl font-bold leading-snug text-white" style={{ fontFamily: 'var(--font-display)' }}>
            {cur.title}
          </h4>

          {cur.kind === 'intro' && (
            <div className="text-sm sm:text-base text-[#E6DDD5] leading-relaxed max-w-2xl">
              <MathText text={lesson.plain_summary} />
            </div>
          )}

          {cur.kind === 'points' && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-xs sm:text-sm">
              {lesson.bilingual_key_points.slice(0, 4).map((pt, idx) => (
                <div
                  key={idx}
                  className="p-3 rounded-xl bg-white/8 border border-white/12 text-[#EFE8E1] leading-relaxed"
                >
                  <span className="font-mono text-[#63D9BC] font-bold mr-1.5">0{idx + 1}</span>
                  <MathText text={pt} />
                </div>
              ))}
            </div>
          )}

          {cur.kind === 'slide' && slides[0] && (
            <div className="flex flex-col sm:flex-row items-center gap-4">
              <div className="w-full sm:w-3/5 rounded-xl overflow-hidden border border-white/15 bg-black">
                <img
                  src={slides[0].url}
                  alt={slides[0].caption}
                  className="w-full max-h-48 object-contain transition-transform duration-[8000ms] ease-out"
                  style={{ transform: playing ? 'scale(1.07)' : 'scale(1)' }}
                />
              </div>
              <div className="w-full sm:w-2/5 text-xs text-[#DDD3CA] leading-relaxed">
                {slides[0].ocr_snippet || slides[0].caption}
              </div>
            </div>
          )}

          {cur.kind === 'trap' && lesson.confusable_pairs[0] && (
            <div className="p-4 rounded-2xl bg-[#331F1B]/90 border border-[#FFA494]/40 space-y-2 text-xs sm:text-sm">
              <div className="font-bold text-[#FFA494]">
                <MathText text={lesson.confusable_pairs[0].a} /> <span className="mx-2 text-white/60">VS</span>{' '}
                <MathText text={lesson.confusable_pairs[0].b} />
              </div>
              <div className="text-[#F4EFEA] leading-relaxed">
                <MathText text={lesson.confusable_pairs[0].diff} />
              </div>
            </div>
          )}

          {cur.kind === 'template' && (
            <div className="p-4 rounded-2xl bg-[#16302A]/90 border border-[#63D9BC]/40 text-sm text-[#EAF6EF] leading-relaxed">
              <MathText text={lesson.exam_template} />
            </div>
          )}
        </div>

        {/* Bottom Cinema Controls */}
        <div className="flex items-center justify-between gap-3 pt-2 border-t border-white/10 z-10 text-xs">
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => {
                if (!playing && sceneIdx === scenes.length - 1 && elapsedInScene >= sceneTarget - 0.2) {
                  setSceneIdx(0);
                  setElapsedInScene(0);
                }
                setPlaying((p) => !p);
              }}
              className="px-4 py-1.5 rounded-full font-semibold inline-flex items-center gap-1.5 cursor-pointer transition hover:brightness-110"
              style={{ background: '#63D9BC', color: '#141210' }}
            >
              {playing ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
              {playing ? '暂停播放' : '播放动画短视频'}
            </button>
            <button
              type="button"
              onClick={() => {
                setSceneIdx(0);
                setElapsedInScene(0);
                setPlaying(true);
              }}
              className="p-1.5 rounded-full bg-white/10 hover:bg-white/20 text-white cursor-pointer"
              title="重头播放"
            >
              <RotateCcw className="w-3.5 h-3.5" />
            </button>
          </div>

          <div className="flex items-center gap-1.5 font-mono text-[11px] text-white/75">
            <button
              type="button"
              onClick={() => {
                setSceneIdx((i) => Math.max(0, i - 1));
                setElapsedInScene(0);
              }}
              className="p-1 rounded-full bg-white/10 hover:bg-white/20 cursor-pointer"
            >
              <ChevronLeft className="w-3.5 h-3.5" />
            </button>
            <span>
              {sceneIdx + 1} / {scenes.length}
            </span>
            <button
              type="button"
              onClick={() => {
                setSceneIdx((i) => Math.min(scenes.length - 1, i + 1));
                setElapsedInScene(0);
              }}
              className="p-1 rounded-full bg-white/10 hover:bg-white/20 cursor-pointer"
            >
              <ChevronRight className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
