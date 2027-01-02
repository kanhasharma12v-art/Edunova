import { jsPDF } from 'jspdf';
import type { Quiz } from '../types';
import type { ParentProgressReport } from './engagementClient';

export interface ExportTestAnswerKeyParams {
  quiz: Quiz;
  userName?: string;
  score: number;
  total: number;
  earnedMarks?: number;
  maxMarks?: number;
  weightedPct?: number;
  passThresholdPct?: number;
  positiveMarks?: number;
  negativeMarks?: number;
  correctCount?: number;
  wrongCount?: number;
  skippedCount?: number;
  timeTakenSeconds: number;
  tabSwitches?: number;
  answers: number[];
  timePerQuestionSec?: number[];
  classAvgPct?: number | null;
  myRank?: number | null;
  totalParticipants?: number | null;
  percentile?: number | null;
  leaderboardEntries?: Array<{
    rank: number;
    userName: string;
    score: number;
    total: number;
    percentage: number;
    timeTakenSeconds: number;
  }>;
}

function safeFileName(raw: string): string {
  return (raw || 'report')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60) || 'report';
}

function cleanPdfText(raw?: string | null): string {
  if (!raw) return '';
  return String(raw)
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201C\u201D]/g, '"')
    .replace(/[\u2013\u2014]/g, '-')
    .replace(/\u2022|\u00B7/g, '|')
    .replace(/\u2212/g, '-')
    .replace(/\u2192/g, '->')
    .replace(/\u00D7/g, 'x')
    .replace(/\u20B9/g, 'Rs.')
    .replace(/\s+/g, ' ')
    .replace(/[^\x20-\x7E]/g, '')
    .trim();
}

function formatClock(sec: number): string {
  const s = Math.max(0, Math.floor(sec || 0));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const rem = s % 60;
  if (h > 0) return `${h}h ${String(m).padStart(2, '0')}m ${String(rem).padStart(2, '0')}s`;
  return `${String(m).padStart(2, '0')}:${String(rem).padStart(2, '0')}`;
}

function addFooters(doc: jsPDF, label: string): void {
  const pageCount = doc.getNumberOfPages();
  const pageW = doc.internal.pageSize.getWidth();
  const pageH = doc.internal.pageSize.getHeight();
  for (let i = 1; i <= pageCount; i++) {
    doc.setPage(i);
    doc.setDrawColor(226, 232, 240);
    doc.setLineWidth(0.3);
    doc.line(14, pageH - 13, pageW - 14, pageH - 13);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8);
    doc.setTextColor(100, 116, 139);
    doc.text(cleanPdfText(label), 14, pageH - 8);
    doc.text(`Page ${i} of ${pageCount}`, pageW - 14, pageH - 8, { align: 'right' });
  }
}

function formatDelta(studentPct: number, classAvgPct?: number | null): string {
  if (typeof classAvgPct !== 'number' || Number.isNaN(classAvgPct)) return '-';
  const diff = Math.round(studentPct - classAvgPct);
  if (diff > 0) return `+${diff}% vs avg`;
  if (diff < 0) return `${diff}% vs avg`;
  return 'At class avg';
}

export function exportParentReportPdf(report: ParentProgressReport): void {
  const doc = new jsPDF({ unit: 'mm', format: 'a4' });
  const pageW = doc.internal.pageSize.getWidth();
  const pageH = doc.internal.pageSize.getHeight();
  const margin = 14;
  const contentW = pageW - margin * 2;
  let y = 0;

  const ensureSpace = (needed: number) => {
    if (y + needed > pageH - 18) {
      doc.addPage();
      y = 18;
    }
  };

  // Header band
  doc.setFillColor(67, 56, 202);
  doc.rect(0, 0, pageW, 38, 'F');
  doc.setFillColor(109, 28, 245);
  doc.rect(0, 34, pageW, 4, 'F');

  doc.setTextColor(224, 231, 255);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.5);
  doc.text('EDUNOVA | PRINTABLE STUDENT PROGRESS REPORT CARD', margin, 12);

  doc.setTextColor(255, 255, 255);
  doc.setFontSize(18);
  const titleName = cleanPdfText(
    `${report.studentName}${report.classLevel ? ` | ${report.classLevel}` : ''}`
  );
  doc.text(titleName || 'Student Report Card', margin, 22);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.setTextColor(224, 231, 255);
  const metaParts = [`Generated: ${new Date(report.generatedAt).toLocaleString('en-IN')}`];
  if (report.sharedBy) {
    metaParts.push(
      `Issued by: ${cleanPdfText(report.sharedBy.name)} (${report.sharedBy.role === 'admin' ? 'Admin' : 'Teacher'})`
    );
  }
  doc.text(metaParts.join('  |  '), margin, 29.5);

  y = 47;

  // KPI strip (4 cards)
  const overallClassAvg =
    typeof report.tests.overallClassAvgPercentage === 'number' && report.tests.testsTaken > 0
      ? report.tests.overallClassAvgPercentage
      : null;
  const kpis = [
    {
      label: 'STUDY STREAK',
      value: `${report.engagement.streakDays} Days`,
      sub: `Daily Goal: ${report.engagement.dailyGoalMinutes} min`,
      bg: [255, 251, 235] as const,
      border: [253, 230, 138] as const,
      accent: [180, 83, 9] as const,
    },
    {
      label: 'XP & LEVEL',
      value: `${report.engagement.xp} XP`,
      sub: `Level ${report.engagement.level}`,
      bg: [245, 243, 255] as const,
      border: [221, 214, 254] as const,
      accent: [109, 40, 217] as const,
    },
    {
      label: 'LIVE ATTENDANCE',
      value: `${report.attendance.attendancePct}%`,
      sub: `${report.attendance.classesJoined} classes joined`,
      bg: [236, 253, 245] as const,
      border: [167, 243, 208] as const,
      accent: [4, 120, 87] as const,
    },
    {
      label: 'TEST AVERAGE',
      value: `${report.tests.avgPercentage}%`,
      sub:
        overallClassAvg !== null
          ? `Class Avg: ${overallClassAvg}% (${formatDelta(report.tests.avgPercentage, overallClassAvg)})`
          : `${report.tests.testsTaken} tests taken`,
      bg: [240, 249, 255] as const,
      border: [186, 230, 253] as const,
      accent: [3, 105, 161] as const,
    },
  ];

  const cardGap = 3.5;
  const cardW = (contentW - cardGap * 3) / 4;
  kpis.forEach((k, idx) => {
    const cx = margin + idx * (cardW + cardGap);
    doc.setFillColor(k.bg[0], k.bg[1], k.bg[2]);
    doc.setDrawColor(k.border[0], k.border[1], k.border[2]);
    doc.setLineWidth(0.35);
    doc.roundedRect(cx, y, cardW, 21, 2.5, 2.5, 'FD');

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(6.5);
    doc.setTextColor(k.accent[0], k.accent[1], k.accent[2]);
    doc.text(k.label, cx + 3, y + 5.5);

    doc.setFontSize(12);
    doc.setTextColor(15, 23, 42);
    doc.text(k.value, cx + 3, y + 12.5);

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(6.3);
    doc.setTextColor(71, 85, 105);
    const subLines = doc.splitTextToSize(cleanPdfText(k.sub), cardW - 6);
    doc.text(subLines[0] || '', cx + 3, y + 17.5);
  });
  y += 28;

  // Overall class-average comparison bar
  if (overallClassAvg !== null) {
    ensureSpace(22);
    doc.setFillColor(248, 250, 252);
    doc.setDrawColor(226, 232, 240);
    doc.roundedRect(margin, y, contentW, 18, 2.5, 2.5, 'FD');

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8);
    doc.setTextColor(30, 41, 59);
    doc.text('Overall Student vs. Class Average Comparison', margin + 4, y + 6);

    const diff = Math.round(report.tests.avgPercentage - overallClassAvg);
    doc.setTextColor(diff >= 0 ? 4 : 185, diff >= 0 ? 120 : 28, diff >= 0 ? 87 : 28);
    doc.text(formatDelta(report.tests.avgPercentage, overallClassAvg), pageW - margin - 4, y + 6, {
      align: 'right',
    });

    const barX = margin + 4;
    const barW = contentW - 8;
    const barY = y + 9.5;
    // Track
    doc.setFillColor(226, 232, 240);
    doc.roundedRect(barX, barY, barW, 4, 1.5, 1.5, 'F');
    // Student fill
    const fillW = Math.max(2, (Math.min(100, Math.max(0, report.tests.avgPercentage)) / 100) * barW);
    doc.setFillColor(diff >= 0 ? 16 : 245, diff >= 0 ? 185 : 158, diff >= 0 ? 129 : 11);
    doc.roundedRect(barX, barY, fillW, 4, 1.5, 1.5, 'F');
    // Class average marker
    const markerX = barX + (Math.min(100, Math.max(0, overallClassAvg)) / 100) * barW;
    doc.setDrawColor(30, 41, 59);
    doc.setLineWidth(0.7);
    doc.line(markerX, barY - 1, markerX, barY + 5);

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(6.5);
    doc.setTextColor(71, 85, 105);
    doc.text(`Student Avg: ${report.tests.avgPercentage}%  |  Class Avg Marker: ${overallClassAvg}%`, barX, y + 16);

    y += 24;
  }

  // Faculty remark
  if (report.teacherRemark?.remark) {
    const remarkLines = doc.splitTextToSize(cleanPdfText(report.teacherRemark.remark), contentW - 8);
    const boxH = 14 + remarkLines.length * 4.2;
    ensureSpace(boxH + 4);
    doc.setFillColor(245, 243, 255);
    doc.setDrawColor(196, 181, 253);
    doc.setLineWidth(0.35);
    doc.roundedRect(margin, y, contentW, boxH, 2.5, 2.5, 'FD');

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8);
    doc.setTextColor(91, 33, 182);
    doc.text('FACULTY REMARK', margin + 4, y + 6);

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(9);
    doc.setTextColor(30, 41, 59);
    doc.text(remarkLines, margin + 4, y + 11.5);

    doc.setFontSize(7.2);
    doc.setTextColor(100, 116, 139);
    doc.text(
      cleanPdfText(
        `- ${report.teacherRemark.authorName} (${report.teacherRemark.authorRole === 'admin' ? 'Admin' : 'Teacher'})`
      ),
      margin + 4,
      y + boxH - 3
    );
    y += boxH + 6;
  }

  // Test Scores & Class Average Table
  if (report.tests.recentScores.length > 0) {
    ensureSpace(22);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(10);
    doc.setTextColor(15, 23, 42);
    doc.text('Test Scores & Class-Average Comparison', margin, y + 4);
    y += 7;

    // Header row
    doc.setFillColor(241, 245, 249);
    doc.rect(margin, y, contentW, 7.5, 'F');
    doc.setFontSize(7.2);
    doc.setTextColor(71, 85, 105);
    doc.text('TEST TITLE', margin + 3, y + 5);
    doc.text('SCORE', margin + 96, y + 5, { align: 'right' });
    doc.text('STUDENT %', margin + 118, y + 5, { align: 'right' });
    doc.text('CLASS AVG', margin + 140, y + 5, { align: 'right' });
    doc.text('DIFF', margin + 160, y + 5, { align: 'right' });
    doc.text('RANK', pageW - margin - 3, y + 5, { align: 'right' });
    y += 7.5;

    report.tests.recentScores.forEach((s, idx) => {
      ensureSpace(9);
      if (idx % 2 === 1) {
        doc.setFillColor(248, 250, 252);
        doc.rect(margin, y, contentW, 8, 'F');
      }
      doc.setDrawColor(226, 232, 240);
      doc.setLineWidth(0.2);
      doc.line(margin, y + 8, margin + contentW, y + 8);

      const title = cleanPdfText(s.quizTitle);
      const truncatedTitle = doc.splitTextToSize(title, 78)[0] || title;
      const classAvg =
        typeof s.classAvgPercentage === 'number' && s.totalParticipants > 0
          ? s.classAvgPercentage
          : null;
      const diffNum = classAvg !== null ? Math.round(s.percentage - classAvg) : null;

      doc.setFont('helvetica', 'bold');
      doc.setFontSize(7.8);
      doc.setTextColor(15, 23, 42);
      doc.text(truncatedTitle, margin + 3, y + 5.2);

      doc.setFont('helvetica', 'normal');
      doc.text(`${s.score}/${s.total}`, margin + 96, y + 5.2, { align: 'right' });

      doc.setFont('helvetica', 'bold');
      doc.text(`${s.percentage}%`, margin + 118, y + 5.2, { align: 'right' });

      doc.setFont('helvetica', 'normal');
      doc.setTextColor(71, 85, 105);
      doc.text(classAvg !== null ? `${classAvg}%` : '-', margin + 140, y + 5.2, { align: 'right' });

      if (diffNum !== null) {
        doc.setFont('helvetica', 'bold');
        doc.setTextColor(diffNum >= 0 ? 4 : 185, diffNum >= 0 ? 120 : 28, diffNum >= 0 ? 87 : 28);
        doc.text(`${diffNum >= 0 ? '+' : ''}${diffNum}%`, margin + 160, y + 5.2, { align: 'right' });
      } else {
        doc.text('-', margin + 160, y + 5.2, { align: 'right' });
      }

      doc.setFont('helvetica', 'normal');
      doc.setTextColor(71, 85, 105);
      doc.text(
        s.rank ? `#${s.rank}/${s.totalParticipants}` : '-',
        pageW - margin - 3,
        y + 5.2,
        { align: 'right' }
      );
      y += 8;
    });
    y += 7;
  }

  // Recent Live Class Attendance
  if (report.attendance.recentClasses.length > 0) {
    ensureSpace(22);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(10);
    doc.setTextColor(15, 23, 42);
    doc.text('Recent Live Class Attendance', margin, y + 4);
    y += 7;

    doc.setFillColor(241, 245, 249);
    doc.rect(margin, y, contentW, 7.5, 'F');
    doc.setFontSize(7.2);
    doc.setTextColor(71, 85, 105);
    doc.text('CLASS', margin + 3, y + 5);
    doc.text('SUBJECT & FACULTY', margin + 92, y + 5);
    doc.text('DURATION', pageW - margin - 3, y + 5, { align: 'right' });
    y += 7.5;

    report.attendance.recentClasses.forEach((c, idx) => {
      ensureSpace(8.5);
      if (idx % 2 === 1) {
        doc.setFillColor(248, 250, 252);
        doc.rect(margin, y, contentW, 7.8, 'F');
      }
      doc.setDrawColor(226, 232, 240);
      doc.setLineWidth(0.2);
      doc.line(margin, y + 7.8, margin + contentW, y + 7.8);

      doc.setFont('helvetica', 'bold');
      doc.setFontSize(7.8);
      doc.setTextColor(15, 23, 42);
      doc.text(doc.splitTextToSize(cleanPdfText(c.classTitle), 84)[0] || '', margin + 3, y + 5.2);

      doc.setFont('helvetica', 'normal');
      doc.setTextColor(71, 85, 105);
      doc.text(
        doc.splitTextToSize(cleanPdfText(`${c.subjectName} | ${c.teacherName}`), 62)[0] || '',
        margin + 92,
        y + 5.2
      );

      doc.text(
        `${Math.max(1, Math.round((c.durationSeconds || 0) / 60))} min`,
        pageW - margin - 3,
        y + 5.2,
        { align: 'right' }
      );
      y += 7.8;
    });
  }

  addFooters(doc, `EduNova Progress Report Card | ${report.studentName}`);
  doc.save(`report-card-${safeFileName(report.studentName)}.pdf`);
}

export function exportTestAnswerKeyPdf(params: ExportTestAnswerKeyParams): void {
  const {
    quiz,
    userName,
    score,
    total,
    earnedMarks,
    maxMarks,
    weightedPct,
    passThresholdPct = 40,
    positiveMarks = 1,
    negativeMarks = 0,
    correctCount,
    wrongCount,
    skippedCount,
    timeTakenSeconds,
    tabSwitches = 0,
    answers,
    timePerQuestionSec = [],
    classAvgPct = null,
    myRank = null,
    totalParticipants = null,
    percentile = null,
    leaderboardEntries = [],
  } = params;

  const doc = new jsPDF({ unit: 'mm', format: 'a4' });
  const pageW = doc.internal.pageSize.getWidth();
  const pageH = doc.internal.pageSize.getHeight();
  const margin = 14;
  const contentW = pageW - margin * 2;
  let y = 0;

  const ensureSpace = (needed: number) => {
    if (y + needed > pageH - 18) {
      doc.addPage();
      y = 18;
    }
  };

  const scorePct =
    typeof weightedPct === 'number'
      ? weightedPct
      : total > 0
      ? Math.round((score / total) * 100)
      : 0;
  const passed = scorePct >= passThresholdPct;
  const hasWeighted = positiveMarks !== 1 || negativeMarks > 0;

  // Header
  doc.setFillColor(15, 23, 42);
  doc.rect(0, 0, pageW, 36, 'F');
  doc.setFillColor(passed ? 16 : 245, passed ? 185 : 158, passed ? 129 : 11);
  doc.rect(0, 32, pageW, 4, 'F');

  doc.setTextColor(148, 163, 184);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8);
  doc.text('EDUNOVA | TEST SCORECARD & PRINTABLE ANSWER KEY', margin, 11);

  doc.setTextColor(255, 255, 255);
  doc.setFontSize(15);
  const titleLines = doc.splitTextToSize(cleanPdfText(quiz.title), contentW);
  doc.text(titleLines[0] || 'Test Answer Key', margin, 20);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.2);
  doc.setTextColor(203, 213, 225);
  const subParts = [
    userName ? `Student: ${cleanPdfText(userName)}` : null,
    `Time: ${formatClock(timeTakenSeconds)}`,
    quiz.gradingLabel ? cleanPdfText(quiz.gradingLabel) : null,
    `Marking: +${positiveMarks}${negativeMarks > 0 ? ` / -${negativeMarks}` : ''}`,
    `Result: ${passed ? 'PASS' : 'NEEDS PRACTICE'}`,
  ].filter(Boolean);
  doc.text(subParts.join('  |  '), margin, 27.5);

  y = 44;

  // KPI row
  const kpiCards = [
    {
      label: hasWeighted ? 'MARKS' : 'SCORE',
      value:
        hasWeighted && typeof earnedMarks === 'number' && typeof maxMarks === 'number'
          ? `${earnedMarks}/${maxMarks}`
          : `${score}/${total}`,
      sub: `${correctCount ?? score} right | ${wrongCount ?? 0} wrong | ${skippedCount ?? 0} skipped`,
    },
    {
      label: 'YOUR PERCENTAGE',
      value: `${scorePct}%`,
      sub: `Passing threshold: ${passThresholdPct}%`,
    },
    {
      label: 'CLASS AVERAGE',
      value: typeof classAvgPct === 'number' ? `${classAvgPct}%` : 'N/A',
      sub:
        typeof classAvgPct === 'number'
          ? formatDelta(scorePct, classAvgPct)
          : 'Waiting for more attempts',
    },
    {
      label: 'RANK & PERCENTILE',
      value: myRank ? `#${myRank}/${totalParticipants || '-'}` : '-',
      sub: typeof percentile === 'number' ? `${percentile}th percentile` : 'Practice mode',
    },
  ];

  const gap = 3.5;
  const cw = (contentW - gap * 3) / 4;
  kpiCards.forEach((c, idx) => {
    const cx = margin + idx * (cw + gap);
    doc.setFillColor(248, 250, 252);
    doc.setDrawColor(226, 232, 240);
    doc.setLineWidth(0.3);
    doc.roundedRect(cx, y, cw, 20, 2.5, 2.5, 'FD');

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(6.5);
    doc.setTextColor(71, 85, 105);
    doc.text(c.label, cx + 3, y + 5.5);

    doc.setFontSize(11.5);
    doc.setTextColor(15, 23, 42);
    doc.text(c.value, cx + 3, y + 12.2);

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(6.2);
    doc.setTextColor(100, 116, 139);
    doc.text(doc.splitTextToSize(cleanPdfText(c.sub), cw - 6)[0] || '', cx + 3, y + 17);
  });
  y += 25;

  // Class average comparison strip
  if (typeof classAvgPct === 'number') {
    ensureSpace(16);
    const diff = Math.round(scorePct - classAvgPct);
    doc.setFillColor(diff >= 0 ? 236 : 254, diff >= 0 ? 253 : 242, diff >= 0 ? 245 : 242);
    doc.setDrawColor(diff >= 0 ? 167 : 254, diff >= 0 ? 243 : 202, diff >= 0 ? 208 : 202);
    doc.roundedRect(margin, y, contentW, 10, 2, 2, 'FD');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8);
    doc.setTextColor(diff >= 0 ? 4 : 185, diff >= 0 ? 120 : 28, diff >= 0 ? 87 : 28);
    doc.text(
      `Class Average Comparison: You scored ${scorePct}% vs Class Avg ${classAvgPct}% (${formatDelta(scorePct, classAvgPct)}).`,
      margin + 3.5,
      y + 6.3
    );
    y += 14;
  }

  if (tabSwitches > 0) {
    ensureSpace(8);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7.8);
    doc.setTextColor(180, 83, 9);
    doc.text(
      `Exam Integrity Log: ${tabSwitches} tab switch${tabSwitches === 1 ? '' : 'es'} detected during exam.`,
      margin,
      y + 3
    );
    y += 7;
  }

  // Optional leaderboard snapshot
  if (leaderboardEntries.length > 0) {
    ensureSpace(16);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(9.5);
    doc.setTextColor(15, 23, 42);
    doc.text('Top Rankers Snapshot', margin, y + 4);
    y += 6.5;

    doc.setFillColor(241, 245, 249);
    doc.rect(margin, y, contentW, 6.5, 'F');
    doc.setFontSize(6.8);
    doc.setTextColor(71, 85, 105);
    doc.text('RANK', margin + 3, y + 4.4);
    doc.text('STUDENT', margin + 18, y + 4.4);
    doc.text('SCORE', margin + 118, y + 4.4, { align: 'right' });
    doc.text('%', margin + 144, y + 4.4, { align: 'right' });
    doc.text('TIME', pageW - margin - 3, y + 4.4, { align: 'right' });
    y += 6.5;

    leaderboardEntries.slice(0, 5).forEach((entry) => {
      ensureSpace(6.8);
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(7.3);
      doc.setTextColor(30, 41, 59);
      doc.text(`#${entry.rank}`, margin + 3, y + 4.5);
      doc.text(doc.splitTextToSize(cleanPdfText(entry.userName), 88)[0] || '', margin + 18, y + 4.5);
      doc.text(`${entry.score}/${entry.total}`, margin + 118, y + 4.5, { align: 'right' });
      doc.text(`${entry.percentage}%`, margin + 144, y + 4.5, { align: 'right' });
      doc.text(formatClock(entry.timeTakenSeconds), pageW - margin - 3, y + 4.5, { align: 'right' });
      doc.setDrawColor(226, 232, 240);
      doc.setLineWidth(0.15);
      doc.line(margin, y + 6.4, margin + contentW, y + 6.4);
      y += 6.4;
    });
    y += 7;
  }

  // Answer Key Header
  ensureSpace(12);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10.5);
  doc.setTextColor(15, 23, 42);
  doc.text('Detailed Answer Key & Explanations', margin, y + 4);
  y += 8;

  quiz.questions.forEach((q, idx) => {
    const userPick = answers[idx];
    const isCorrect = userPick === q.correctOption;
    const isSkipped = userPick === undefined || userPick === -1;
    const timeSec = timePerQuestionSec[idx] ?? 0;

    const qLines = doc.splitTextToSize(cleanPdfText(`${idx + 1}. ${q.question}`), contentW - 36);
    const optLinesList = q.options.map((opt, optIdx) => {
      const marker =
        optIdx === q.correctOption && optIdx === userPick
          ? '[CORRECT - YOUR PICK]'
          : optIdx === q.correctOption
          ? '[CORRECT]'
          : optIdx === userPick
          ? '[YOUR PICK]'
          : '';
      return {
        isAns: optIdx === q.correctOption,
        isWrongPick: optIdx === userPick && optIdx !== q.correctOption,
        lines: doc.splitTextToSize(
          cleanPdfText(`${String.fromCharCode(65 + optIdx)}. ${opt} ${marker}`),
          contentW - 10
        ),
      };
    });
    const expLines = q.explanation
      ? doc.splitTextToSize(cleanPdfText(`Explanation: ${q.explanation}`), contentW - 10)
      : [];

    const optionsH = optLinesList.reduce((acc, o) => acc + o.lines.length * 3.8 + 1.5, 0);
    const expH = expLines.length > 0 ? expLines.length * 3.7 + 4.5 : 0;
    const cardH = Math.max(18, 7 + qLines.length * 4.2 + optionsH + expH + 4);

    ensureSpace(Math.min(cardH + 3, pageH - 36));

    doc.setFillColor(255, 255, 255);
    doc.setDrawColor(isCorrect ? 167 : 254, isCorrect ? 243 : 202, isCorrect ? 208 : 202);
    doc.setLineWidth(0.35);
    doc.roundedRect(margin, y, contentW, cardH, 2.2, 2.2, 'FD');

    // Status pill
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(6.5);
    const statusLabel = isCorrect ? 'CORRECT' : isSkipped ? 'SKIPPED' : 'INCORRECT';
    doc.setFillColor(isCorrect ? 22 : isSkipped ? 100 : 225, isCorrect ? 163 : isSkipped ? 116 : 29, isCorrect ? 74 : isSkipped ? 139 : 72);
    doc.roundedRect(pageW - margin - 24, y + 3, 21, 5, 1.5, 1.5, 'F');
    doc.setTextColor(255, 255, 255);
    doc.text(statusLabel, pageW - margin - 13.5, y + 6.5, { align: 'center' });

    doc.setTextColor(100, 116, 139);
    doc.text(`${timeSec}s`, pageW - margin - 27, y + 6.5, { align: 'right' });

    // Question text
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8.5);
    doc.setTextColor(15, 23, 42);
    doc.text(qLines, margin + 3.5, y + 6.5);
    let cy = y + 6.5 + qLines.length * 4.2 + 1.5;

    // Options
    optLinesList.forEach((o) => {
      doc.setFont('helvetica', o.isAns || o.isWrongPick ? 'bold' : 'normal');
      doc.setFontSize(7.6);
      if (o.isAns) {
        doc.setTextColor(4, 120, 87);
      } else if (o.isWrongPick) {
        doc.setTextColor(190, 18, 60);
      } else {
        doc.setTextColor(71, 85, 105);
      }
      doc.text(o.lines, margin + 5, cy);
      cy += o.lines.length * 3.8 + 1.5;
    });

    // Explanation
    if (expLines.length > 0) {
      const boxY = cy + 0.5;
      const boxH = expLines.length * 3.7 + 3;
      doc.setFillColor(248, 250, 252);
      doc.roundedRect(margin + 3.5, boxY - 2.5, contentW - 7, boxH, 1.5, 1.5, 'F');
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(7.4);
      doc.setTextColor(51, 65, 85);
      doc.text(expLines, margin + 5.5, boxY + 0.8);
    }

    y += cardH + 3.5;
  });

  addFooters(doc, `EduNova Answer Key | ${quiz.title}`);
  doc.save(`answer-key-${safeFileName(quiz.title)}.pdf`);
}
