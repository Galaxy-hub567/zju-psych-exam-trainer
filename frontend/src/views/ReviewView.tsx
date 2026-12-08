import React, { useEffect, useState } from 'react';
import { RotateCw } from 'lucide-react';
import { api } from '../api';
import { QuestionRunner } from '../components/QuestionRunner';
import type { CourseItem, GlossaryTerm, Question } from '../types';

interface ReviewViewProps {
  courses?: CourseItem[];
  glossary: GlossaryTerm[];
  onRefresh: () => void;
  onOpenLesson: (course: string, topic: string) => void;
}

export const ReviewView: React.FC<ReviewViewProps> = ({ courses = [], glossary, onRefresh, onOpenLesson }) => {
  const courseList = ['全部', ...(courses.length > 0 ? courses.map((c) => c.name) : ['认知心理学', '发展心理学', '心理测量'])];
  const [courseFilter, setCourseFilter] = useState<string>('全部');
  const [queue, setQueue] = useState<{ question_id: string; course: string; topic: string; wrong_count: number; question: Question }[]>([]);
  const [curQuestion, setCurQuestion] = useState<Question | null>(null);

  const loadQueueAndNext = async (course = courseFilter) => {
    const [qRes, nRes] = await Promise.all([
      api.getWrongQueue(),
      api.getNextQuestion({ course, mode: 'review' }),
    ]);
    setQueue(qRes.items);
    setCurQuestion(nRes.question);
  };

  useEffect(() => {
    loadQueueAndNext();
  }, [courseFilter]);

  return (
    <div className="space-y-6">
      <div className="rounded-[22px] border border-[var(--line)] bg-[var(--surface)] p-6 shadow-[var(--shadow-1)] flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-bold text-[var(--text)] flex items-center gap-2" style={{ fontFamily: 'var(--font-display)' }}>
            <RotateCw className="w-5 h-5" style={{ color: 'var(--dio-coral-deep)' }} />
            错题回炉与同主题变式巩固
          </h1>
          <p className="text-xs text-[var(--text-muted)] mt-1">
            答错或主观题漏踩分点自动入队；重做答对即移出待复习并保留历史，随后可一键抽同主题变式题验证。
          </p>
        </div>
        <div className="flex flex-wrap gap-1.5 text-xs">
          {courseList.map((c) => (
            <button
              key={c}
              type="button"
              onClick={() => setCourseFilter(c)}
              className="px-3.5 py-1.5 rounded-full border cursor-pointer font-medium transition-all"
              style={
                courseFilter === c
                  ? { background: 'var(--dio-coral-deep)', borderColor: 'var(--dio-coral-deep)', color: 'var(--dio-white)' }
                  : { background: 'var(--bg-soft)', borderColor: 'var(--line)', color: 'var(--text-secondary)' }
              }
            >
              {c}
            </button>
          ))}
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        <div className="lg:col-span-4 rounded-[22px] border border-[var(--line)] bg-[var(--surface)] p-4 space-y-2.5 max-h-[70vh] overflow-y-auto shadow-[var(--shadow-1)]">
          <div className="text-xs font-bold text-[var(--text-muted)] px-1">待复习队列 ({queue.length})</div>
          {queue.length === 0 ? (
            <div
              className="p-4 text-xs text-center rounded-2xl border"
              style={{ background: 'var(--dio-mint-tint)', borderColor: 'var(--dio-mint-deep)', color: 'var(--dio-mint-deep)' }}
            >
              太棒了！当前错题队列已清空，可前往「仿真模考」或「微课闯关」继续推进。
            </div>
          ) : (
            queue.map((item) => {
              const active = curQuestion?.id === item.question_id;
              return (
                <button
                  key={item.question_id}
                  type="button"
                  onClick={() => setCurQuestion(item.question)}
                  className="w-full text-left p-3 rounded-2xl border text-xs cursor-pointer transition-all"
                  style={
                    active
                      ? { background: 'var(--dio-coral-tint)', borderColor: 'var(--dio-coral-deep)' }
                      : { background: 'var(--bg-soft)', borderColor: 'var(--line)' }
                  }
                >
                  <div className="flex justify-between text-[11px] text-[var(--text-muted)]">
                    <span>
                      {item.course} · {item.topic}
                    </span>
                    <span className="font-bold" style={{ color: 'var(--dio-coral-deep)' }}>
                      错 {item.wrong_count} 次
                    </span>
                  </div>
                  <div className="mt-1.5 line-clamp-2 font-medium text-[var(--text)]">{item.question.prompt}</div>
                </button>
              );
            })
          )}
        </div>

        <div className="lg:col-span-8">
          <QuestionRunner
            question={curQuestion}
            glossary={glossary}
            mode="review"
            onCompleted={() => {
              onRefresh();
              loadQueueAndNext();
            }}
            onNext={() => loadQueueAndNext()}
            onSwitchQuestion={(q) => setCurQuestion(q)}
            onOpenLesson={onOpenLesson}
          />
        </div>
      </div>
    </div>
  );
};
