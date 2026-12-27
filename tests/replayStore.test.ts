import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { ReplayStore, mergeWatchedRanges, sumWatchedRanges } from '../server/replayStore.ts';

function makeTempDir(): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'edunova-replay-test-'));
}

test('ReplayStore persists comments, nested teacher replies, likes, reports, moderation, and enforces delete ownership across restarts', () => {
  const dir = makeTempDir();
  try {
    const store1 = new ReplayStore(dir);

    const root = store1.addComment({
      classId: 'cls_phys_101',
      userId: 'stu_1',
      userName: 'Aarav',
      userRole: 'student',
      text: 'Sir please explain step 3 again.',
    });
    assert.ok(root, 'root comment should be created');

    const reply = store1.addComment({
      classId: 'cls_phys_101',
      parentId: root!.id,
      userId: 'tea_1',
      userName: 'Prof. Sharma',
      userRole: 'teacher',
      text: 'In step 3 we apply conservation of angular momentum.',
    });
    assert.ok(reply, 'teacher reply should be created');
    assert.equal(reply!.parentId, root!.id);

    // Likes toggle & report
    store1.toggleLike('cls_phys_101', root!.id, 'stu_2');
    store1.toggleLike('cls_phys_101', root!.id, 'stu_3');
    store1.toggleLike('cls_phys_101', root!.id, 'stu_2'); // un-like
    store1.reportComment('cls_phys_101', root!.id, 'stu_9');

    // Pin root comment
    store1.moderateComment('cls_phys_101', root!.id, 'pin');

    // Second comment hidden by moderator
    const second = store1.addComment({
      classId: 'cls_phys_101',
      userId: 'stu_2',
      userName: 'Priya',
      userRole: 'student',
      text: 'Off-topic comment',
    });
    assert.ok(second);
    store1.moderateComment('cls_phys_101', second!.id, 'hide');

    // Unauthorized delete by another student must fail with 403
    const denied = store1.deleteComment('cls_phys_101', root!.id, 'stu_2', false);
    assert.equal(denied.ok, false);
    assert.equal(denied.status, 403);

    // Restart simulation: construct fresh ReplayStore from same directory
    const store2 = new ReplayStore(dir);
    const studentView = store2.listComments({
      classId: 'cls_phys_101',
      viewerId: 'stu_3',
      isModerator: false,
      sort: 'newest',
    });
    assert.equal(studentView.total, 1, 'hidden comment should not be visible to other students');
    assert.equal(studentView.comments[0].pinned, true);
    assert.equal(studentView.comments[0].likeCount, 1);
    assert.equal(studentView.comments[0].likedByMe, true);
    assert.equal(studentView.comments[0].reportCount, 1);
    assert.equal(studentView.comments[0].replies?.length, 1);
    assert.equal(studentView.comments[0].replies?.[0].userRole, 'teacher');

    // Moderator sees hidden comment too
    const modView = store2.listComments({
      classId: 'cls_phys_101',
      viewerId: 'tea_1',
      isModerator: true,
    });
    assert.equal(modView.total, 2);

    // Owner delete succeeds
    const deleted = store2.deleteComment('cls_phys_101', root!.id, 'stu_1', false);
    assert.equal(deleted.ok, true);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('Anti-scrub watch progress prevents fake completion on seek-to-end and marks Watched only at >=85% real playback', () => {
  const dir = makeTempDir();
  try {
    const store1 = new ReplayStore(dir);

    // Case 1: Student opens video (0..2s) and immediately scrubs straight to end (positionSec: 599 of 600s)
    const afterOpen = store1.recordWatchProgress({
      userId: 'stu_anti',
      classId: 'cls_600',
      positionSec: 2,
      durationSec: 600,
      watchedSegments: [[0, 2]],
    });
    assert.ok(afterOpen);
    assert.equal(afterOpen!.status, 'in_progress');
    assert.ok(afterOpen!.progressPct < 5);

    const afterScrub = store1.recordWatchProgress({
      userId: 'stu_anti',
      classId: 'cls_600',
      positionSec: 599,
      durationSec: 600,
      // Single huge segment should be rejected by mergeWatchedRanges anti-scrub check
      watchedSegments: [[0, 599]],
    });
    assert.ok(afterScrub);
    assert.notEqual(afterScrub!.status, 'watched', 'scrubbing straight to end must NOT mark lecture watched');
    assert.equal(afterScrub!.status, 'in_progress');

    // Case 2: Student watches genuine contiguous chunks covering >= 85% (520s / 600s = 86.7%)
    let latest = afterScrub!;
    for (let start = 0; start < 520; start += 20) {
      latest = store1.recordWatchProgress({
        userId: 'stu_anti',
        classId: 'cls_600',
        positionSec: start + 20,
        durationSec: 600,
        watchedSegments: [[start, start + 20]],
      })!;
    }
    assert.equal(latest.status, 'watched');
    assert.equal(latest.progressPct, 100);
    assert.ok(latest.completedAt);

    // Case 3: Restart & Watch Again from 0 preserves Watched status
    const store2 = new ReplayStore(dir);
    const rewatched = store2.recordWatchProgress({
      userId: 'stu_anti',
      classId: 'cls_600',
      positionSec: 12,
      durationSec: 600,
      watchedSegments: [[0, 12]],
    });
    assert.ok(rewatched);
    assert.equal(rewatched!.status, 'watched', 're-watching must keep green Watched state');
    assert.equal(rewatched!.positionSec, 12);

    // Pure range merge check
    const merged = mergeWatchedRanges([[0, 10], [8, 20]], [[21, 30]], 100);
    assert.equal(sumWatchedRanges(merged), 30);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('Quiz draft persists across restarts, clears on submit, and preserves attempt history', () => {
  const dir = makeTempDir();
  try {
    const store1 = new ReplayStore(dir);
    const draft = store1.saveQuizDraft({
      userId: 'stu_q1',
      quizId: 'quiz_rot_1',
      answers: [1, -1, 2, -1],
      currentIndex: 2,
    });
    assert.ok(draft);

    // Reload after restart -> draft still present
    const store2 = new ReplayStore(dir);
    const beforeSubmit = store2.getQuizStateForUser('stu_q1');
    assert.ok(beforeSubmit.drafts.quiz_rot_1);
    assert.equal(beforeSubmit.drafts.quiz_rot_1.currentIndex, 2);
    assert.deepEqual(beforeSubmit.drafts.quiz_rot_1.answers, [1, -1, 2, -1]);

    // Submit attempt -> clears draft and appends attempt history
    const saved = store2.submitQuizAttempt({
      id: 'att_1001',
      quizId: 'quiz_rot_1',
      quizTitle: 'Rotational Motion DPP',
      userId: 'stu_q1',
      score: 3,
      total: 4,
      answers: [1, 0, 2, 3],
      completedAt: new Date().toISOString(),
    });
    assert.ok(saved);

    const store3 = new ReplayStore(dir);
    const afterSubmit = store3.getQuizStateForUser('stu_q1');
    assert.equal(afterSubmit.drafts.quiz_rot_1, undefined, 'draft must be cleared after submission');
    assert.equal(afterSubmit.attempts.length, 1);
    assert.equal(afterSubmit.attempts[0].score, 3);
    assert.equal(afterSubmit.attempts[0].total, 4);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
