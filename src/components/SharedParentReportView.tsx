import React, { useEffect, useState } from 'react';
import { Flame, Trophy, Users, ClipboardCheck, Loader2, ArrowLeft, AlertCircle, Printer, MessageSquareQuote, FileDown } from 'lucide-react';
import { fetchSharedParentReport, type ParentProgressReport } from '../lib/engagementClient';
import { exportParentReportPdf } from '../lib/pdfReportExporter';

interface SharedParentReportViewProps {
  token: string;
  onExit: () => void;
}

export const SharedParentReportView: React.FC<SharedParentReportViewProps> = ({ token, onExit }) => {
  const [report, setReport] = useState<ParentProgressReport | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError(null);
    fetchSharedParentReport(token)
      .then((data) => {
        if (!active) return;
        if (!data) {
          setError('This progress report link is invalid or has expired.');
        } else {
          setReport(data);
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [token]);

  return (
    <div className="min-h-screen edunova-canvas p-4 sm:p-8 flex flex-col items-center">
      <div className="w-full max-w-3xl space-y-5">
        <div className="print:hidden flex items-center justify-between gap-3">
          <button
            type="button"
            onClick={onExit}
            className="h-9 px-3.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-xs font-bold text-slate-700 dark:text-slate-200 inline-flex items-center gap-1.5 cursor-pointer"
          >
            <ArrowLeft className="w-4 h-4" />
            <span>Open App</span>
          </button>
          <div className="flex items-center gap-2">
            {report && (
              <>
                <button
                  type="button"
                  onClick={() => exportParentReportPdf(report)}
                  className="h-9 px-3.5 rounded-xl bg-violet-600 hover:bg-violet-700 text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <FileDown className="w-3.5 h-3.5" />
                  <span>Export PDF Report</span>
                </button>
                <button
                  type="button"
                  onClick={() => window.print()}
                  className="h-9 px-3 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-xs font-bold text-slate-700 dark:text-slate-200 inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <Printer className="w-3.5 h-3.5" />
                  <span>Print</span>
                </button>
              </>
            )}
            <span className="hidden sm:inline text-xs font-extrabold uppercase tracking-wider text-violet-600 dark:text-violet-400">
              EduNova Parent Report
            </span>
          </div>
        </div>

        {loading ? (
          <div className="bg-white dark:bg-slate-900 rounded-3xl p-12 text-center border border-slate-200 dark:border-slate-800">
            <Loader2 className="w-7 h-7 animate-spin text-violet-600 mx-auto mb-2" />
            <p className="text-xs font-semibold text-slate-500">Loading student progress report...</p>
          </div>
        ) : error || !report ? (
          <div className="bg-white dark:bg-slate-900 rounded-3xl p-10 text-center border border-slate-200 dark:border-slate-800 space-y-2">
            <AlertCircle className="w-8 h-8 text-rose-500 mx-auto" />
            <p className="text-sm font-bold text-slate-900 dark:text-white">{error || 'Report unavailable'}</p>
          </div>
        ) : (
          <div className="bg-white dark:bg-slate-900 rounded-3xl border border-slate-200 dark:border-slate-800 shadow-lg overflow-hidden">
            <div className="bg-gradient-to-r from-[#3a1fd6] to-[#6d1cf5] px-6 py-6 text-white">
              <p className="text-[11px] font-bold uppercase tracking-wider text-violet-100">
                Student Performance Summary
              </p>
              <h1 className="text-2xl font-black mt-1">
                {report.studentName}
                {report.classLevel ? ` · ${report.classLevel}` : ''}
              </h1>
              <p className="text-xs text-violet-100 mt-1">
                Updated {new Date(report.generatedAt).toLocaleString('en-IN')}
                {report.sharedBy
                  ? ` · Shared by ${report.sharedBy.name} (${report.sharedBy.role === 'admin' ? 'Admin' : 'Teacher'})`
                  : ''}
              </p>
            </div>

            <div className="p-6 space-y-6">
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <div className="p-3.5 rounded-2xl bg-amber-50 dark:bg-amber-950/30 border border-amber-200/60 dark:border-amber-800/40">
                  <Flame className="w-4 h-4 text-amber-500 mb-1" />
                  <p className="text-lg font-black text-slate-900 dark:text-white tabular-nums">
                    {report.engagement.streakDays} days
                  </p>
                  <p className="text-[11px] text-slate-500">Study Streak</p>
                </div>
                <div className="p-3.5 rounded-2xl bg-violet-50 dark:bg-violet-950/30 border border-violet-200/60 dark:border-violet-800/40">
                  <Trophy className="w-4 h-4 text-violet-500 mb-1" />
                  <p className="text-lg font-black text-slate-900 dark:text-white tabular-nums">
                    {report.engagement.xp} XP
                  </p>
                  <p className="text-[11px] text-slate-500">Level {report.engagement.level}</p>
                </div>
                <div className="p-3.5 rounded-2xl bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200/60 dark:border-emerald-800/40">
                  <Users className="w-4 h-4 text-emerald-500 mb-1" />
                  <p className="text-lg font-black text-slate-900 dark:text-white tabular-nums">
                    {report.attendance.attendancePct}%
                  </p>
                  <p className="text-[11px] text-slate-500">{report.attendance.classesJoined} classes</p>
                </div>
                <div className="p-3.5 rounded-2xl bg-sky-50 dark:bg-sky-950/30 border border-sky-200/60 dark:border-sky-800/40">
                  <ClipboardCheck className="w-4 h-4 text-sky-500 mb-1" />
                  <p className="text-lg font-black text-slate-900 dark:text-white tabular-nums">
                    {report.tests.avgPercentage}%
                  </p>
                  <p className="text-[11px] text-slate-500">
                    {report.tests.testsTaken} tests avg
                    {typeof report.tests.overallClassAvgPercentage === 'number' && report.tests.testsTaken > 0
                      ? ` (Class ${report.tests.overallClassAvgPercentage}%)`
                      : ''}
                  </p>
                </div>
              </div>

              {report.teacherRemark && (
                <div className="p-4 rounded-2xl bg-violet-50/80 dark:bg-violet-950/30 border border-violet-200/80 dark:border-violet-800/50 space-y-1.5">
                  <p className="text-[11px] font-extrabold uppercase tracking-wider text-violet-700 dark:text-violet-300 inline-flex items-center gap-1.5">
                    <MessageSquareQuote className="w-3.5 h-3.5" />
                    Faculty Remark
                  </p>
                  <p className="text-xs sm:text-sm text-slate-800 dark:text-slate-100 leading-relaxed">
                    {report.teacherRemark.remark}
                  </p>
                  <p className="text-[10px] text-slate-500">
                    — {report.teacherRemark.authorName} ({report.teacherRemark.authorRole === 'admin' ? 'Admin' : 'Teacher'})
                  </p>
                </div>
              )}

              {report.tests.recentScores.length > 0 && (
                <div className="space-y-2">
                  <h2 className="text-xs font-extrabold uppercase tracking-wider text-slate-500">
                    Test Scores, Class Avg &amp; Rank
                  </h2>
                  <div className="divide-y divide-slate-100 dark:divide-slate-800 rounded-2xl border border-slate-200 dark:border-slate-800 overflow-hidden">
                    {report.tests.recentScores.map((s) => (
                      <div key={s.quizId} className="px-4 py-3 flex items-center justify-between gap-2 text-xs">
                        <div className="min-w-0">
                          <span className="font-bold text-slate-800 dark:text-slate-100 truncate block">{s.quizTitle}</span>
                          {typeof s.classAvgPercentage === 'number' && s.totalParticipants > 0 && (() => {
                            const diff = Math.round(s.percentage - s.classAvgPercentage);
                            return (
                              <span className="text-[10px] text-slate-500 tabular-nums inline-flex items-center gap-1.5">
                                <span>Class avg: {s.classAvgPercentage}%</span>
                                <span
                                  className={`font-bold ${
                                    diff >= 0
                                      ? 'text-emerald-600 dark:text-emerald-400'
                                      : 'text-rose-600 dark:text-rose-400'
                                  }`}
                                >
                                  ({diff >= 0 ? `+${diff}%` : `${diff}%`})
                                </span>
                              </span>
                            );
                          })()}
                        </div>
                        <div className="flex items-center gap-2 shrink-0 tabular-nums">
                          {s.rank && (
                            <span className="px-2 py-0.5 rounded-md bg-violet-100 dark:bg-violet-950/60 text-violet-700 dark:text-violet-300 text-[10px] font-bold">
                              Rank #{s.rank}/{s.totalParticipants}
                            </span>
                          )}
                          <span className="font-black text-slate-900 dark:text-white">
                            {s.score}/{s.total} ({s.percentage}%)
                          </span>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {report.attendance.recentClasses.length > 0 && (
                <div className="space-y-2">
                  <h2 className="text-xs font-extrabold uppercase tracking-wider text-slate-500">
                    Recent Live Class Attendance
                  </h2>
                  <div className="divide-y divide-slate-100 dark:divide-slate-800 rounded-2xl border border-slate-200 dark:border-slate-800 overflow-hidden">
                    {report.attendance.recentClasses.map((c) => (
                      <div key={c.classId} className="px-4 py-3 flex items-center justify-between gap-2 text-xs">
                        <div className="min-w-0">
                          <p className="font-bold text-slate-800 dark:text-slate-100 truncate">{c.classTitle}</p>
                          <p className="text-[11px] text-slate-500 truncate">{c.subjectName} · {c.teacherName}</p>
                        </div>
                        <span className="font-bold text-slate-700 dark:text-slate-300 shrink-0 tabular-nums">
                          {Math.max(1, Math.round((c.durationSeconds || 0) / 60))} min
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
