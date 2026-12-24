import { doc, getDoc, updateDoc, setDoc } from 'firebase/firestore';
import confetti from 'canvas-confetti';
import { db, handleFirestoreError, OperationType } from './firebase';
import { UserBadge, UserProfile, EarnedBadgeRecord } from '../types';

export interface MilestoneStats {
  doubtsAsked: number;
  doubtsSolved: number;
  flashcardsReviewed: number;
  quizzesAttempted: number;
  bookmarksCount?: number;
  streakDays?: number;
}

export const MASTER_BADGES: Omit<UserBadge, 'unlocked' | 'currentProgress' | 'earnedAt'>[] = [
  {
    id: 'doubts-10',
    title: '10 Doubts Solved',
    description: 'Resolved 10 academic doubts with verified educator solutions.',
    category: 'doubts',
    icon: 'CheckCircle2',
    milestoneReq: 10,
    tier: 'gold',
    xpReward: 500,
  },
  {
    id: 'flashcard-master',
    title: 'Flashcard Master',
    description: 'Mastered 20 revision flashcards through spaced active recall.',
    category: 'flashcards',
    icon: 'Layers',
    milestoneReq: 20,
    tier: 'gold',
    xpReward: 400,
  },
  {
    id: 'doubts-1',
    title: 'Curious Pioneer',
    description: 'Asked your first academic doubt to clarify a core concept.',
    category: 'doubts',
    icon: 'HelpCircle',
    milestoneReq: 1,
    tier: 'bronze',
    xpReward: 100,
  },
  {
    id: 'doubts-5',
    title: 'Concept Seeker',
    description: 'Submitted 5 academic doubts across science and mathematics.',
    category: 'doubts',
    icon: 'Sparkles',
    milestoneReq: 5,
    tier: 'silver',
    xpReward: 250,
  },
  {
    id: 'flashcard-starter',
    title: 'Memory Spark',
    description: 'Reviewed your first 5 flashcards for exam retention.',
    category: 'flashcards',
    icon: 'BrainCircuit',
    milestoneReq: 5,
    tier: 'bronze',
    xpReward: 100,
  },
  {
    id: 'quiz-ace',
    title: 'Quiz Prodigy',
    description: 'Completed 5 multiple-choice assessment quizzes.',
    category: 'quiz',
    icon: 'Award',
    milestoneReq: 5,
    tier: 'silver',
    xpReward: 300,
  },
  {
    id: 'streak-champion',
    title: 'Relentless Learner',
    description: 'Maintained a consistent 5-day continuous study streak.',
    category: 'streak',
    icon: 'Flame',
    milestoneReq: 5,
    tier: 'silver',
    xpReward: 250,
  },
  {
    id: 'curator-scholar',
    title: 'Knowledge Vault',
    description: 'Saved 3 or more high-yield study materials & formula notes.',
    category: 'materials',
    icon: 'Bookmark',
    milestoneReq: 3,
    tier: 'bronze',
    xpReward: 150,
  },
];

/**
 * Computes active badge statuses by comparing stats against requirements
 */
export function evaluateUserBadges(
  stats: MilestoneStats,
  userProfile?: UserProfile | null
): { badges: UserBadge[]; newlyUnlocked: UserBadge[] } {
  const existingBadgesMap = new Map<string, string>(); // badgeId -> earnedAt
  if (userProfile?.earnedBadges) {
    userProfile.earnedBadges.forEach((b) => {
      existingBadgesMap.set(b.badgeId, b.earnedAt);
    });
  } else if (userProfile?.badges) {
    userProfile.badges.forEach((id) => {
      existingBadgesMap.set(id, userProfile.createdAt || new Date().toISOString());
    });
  }

  // Also check localStorage fallback for seamless persistence in demo mode
  if (typeof window !== 'undefined' && userProfile?.id) {
    try {
      const cached = localStorage.getItem(`studyflow_badges_${userProfile.id}`);
      if (cached) {
        const parsed = JSON.parse(cached) as EarnedBadgeRecord[];
        parsed.forEach((b) => {
          if (!existingBadgesMap.has(b.badgeId)) {
            existingBadgesMap.set(b.badgeId, b.earnedAt);
          }
        });
      }
    } catch {
      // fallback
    }
  }

  const badges: UserBadge[] = [];
  const newlyUnlocked: UserBadge[] = [];

  for (const master of MASTER_BADGES) {
    let currentVal = 0;
    switch (master.id) {
      case 'doubts-10':
        currentVal = stats.doubtsSolved;
        break;
      case 'flashcard-master':
        currentVal = stats.flashcardsReviewed;
        break;
      case 'doubts-1':
        currentVal = stats.doubtsAsked;
        break;
      case 'doubts-5':
        currentVal = stats.doubtsAsked;
        break;
      case 'flashcard-starter':
        currentVal = stats.flashcardsReviewed;
        break;
      case 'quiz-ace':
        currentVal = stats.quizzesAttempted;
        break;
      case 'streak-champion':
        currentVal = stats.streakDays ?? 5; // default 5-day active streak
        break;
      case 'curator-scholar':
        currentVal = stats.bookmarksCount ?? 3;
        break;
      default:
        currentVal = 0;
    }

    const isEarnedAlready = existingBadgesMap.has(master.id);
    const meetsCriteria = currentVal >= master.milestoneReq;
    const isUnlocked = isEarnedAlready || meetsCriteria;

    const earnedAt = isUnlocked
      ? existingBadgesMap.get(master.id) || new Date().toISOString()
      : undefined;

    const evaluatedBadge: UserBadge = {
      ...master,
      currentProgress: Math.min(currentVal, master.milestoneReq),
      unlocked: isUnlocked,
      earnedAt,
    };

    if (meetsCriteria && !isEarnedAlready) {
      newlyUnlocked.push(evaluatedBadge);
    }

    badges.push(evaluatedBadge);
  }

  return { badges, newlyUnlocked };
}

/**
 * Persists newly unlocked badges to Firestore user profile
 */
export async function persistBadgesToFirestore(
  userId: string,
  badgesToSave: EarnedBadgeRecord[]
): Promise<void> {
  if (!userId) return;

  // Persist locally for instant responsiveness
  if (typeof window !== 'undefined') {
    try {
      localStorage.setItem(`studyflow_badges_${userId}`, JSON.stringify(badgesToSave));
    } catch (e) {
      console.warn('Could not cache badges locally:', e);
    }
  }

  const badgeIds = badgesToSave.map((b) => b.badgeId);

  try {
    const userRef = doc(db, 'users', userId);
    const snap = await getDoc(userRef);

    if (snap.exists()) {
      await updateDoc(userRef, {
        badges: badgeIds,
        earnedBadges: badgesToSave,
      });
    } else {
      await setDoc(
        userRef,
        {
          id: userId,
          badges: badgeIds,
          earnedBadges: badgesToSave,
        },
        { merge: true }
      );
    }
  } catch (error) {
    console.warn('Firestore badge persistence fallback:', error);
    // Silent failover to localStorage for offline / unauthenticated states
  }
}

/**
 * Fires celebration confetti on badge unlock
 */
export function fireBadgeConfetti() {
  try {
    confetti({
      particleCount: 80,
      spread: 70,
      origin: { y: 0.6 },
      colors: ['#6366f1', '#a855f7', '#f59e0b', '#10b981'],
    });
  } catch {
    // ignore
  }
}
