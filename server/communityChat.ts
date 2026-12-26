import type { Express, Request, Response } from 'express';
import fs from 'fs';
import path from 'path';
import crypto from 'crypto';

type ActorRole = 'admin' | 'teacher' | 'student';
type CommunityFontStyle = 'normal' | 'serif_italic' | 'bold' | 'mono';

interface ResolvedActor {
  role: ActorRole;
  uid: string;
  name: string;
}

interface CommunityBlockedMember {
  userId: string;
  userName: string;
  reason: string;
  blockedBy: string;
  blockedAt: string;
  autoTerminated: boolean;
}

interface CommunityGroupRecord {
  id: string;
  name: string;
  description: string;
  classLevel: string;
  termsAndConditions: string;
  chatEnabled: boolean;
  repliesEnabled: boolean;
  bannedKeywords: string[];
  createdBy: string;
  createdByName: string;
  createdAt: string;
  updatedAt: string;
  blockedMembers: CommunityBlockedMember[];
  acceptedTermsBy: string[];
}

interface CommunityMessageRecord {
  id: string;
  groupId: string;
  userId: string;
  userName: string;
  userRole: ActorRole;
  userPhoto?: string | null;
  text: string;
  replyToId?: string | null;
  replyToName?: string | null;
  replyToText?: string | null;
  createdAt: string;
}

interface CommunityCommentRecord {
  id: string;
  userId: string;
  userName: string;
  userRole: ActorRole;
  userPhoto?: string | null;
  text: string;
  replyToId?: string | null;
  replyToName?: string | null;
  likes: string[];
  reportedBy: string[];
  createdAt: string;
}

interface CommunityPostRecord {
  id: string;
  groupId: string;
  userId: string;
  userName: string;
  userRole: ActorRole;
  userPhoto?: string | null;
  subject: string;
  studyingNow: string;
  details: string;
  fontStyle?: CommunityFontStyle;
  photos?: string[];
  reactions?: Record<string, string[]>;
  views?: number;
  comments?: CommunityCommentRecord[];
  reportedBy?: string[];
  createdAt: string;
}

interface CommunityTimetableRecord {
  id: string;
  groupId: string;
  userId: string;
  userName: string;
  day: string;
  startTime: string;
  endTime: string;
  subject: string;
  topic: string;
  createdAt: string;
}

interface CommunityViolationRecord {
  id: string;
  groupId: string;
  userId: string;
  userName: string;
  userRole: ActorRole;
  excerpt: string;
  matchedTerm: string;
  actionTaken: 'auto_blocked' | 'reported';
  createdAt: string;
}

interface CommunityStore {
  groups: CommunityGroupRecord[];
  messages: Record<string, CommunityMessageRecord[]>;
  posts: Record<string, CommunityPostRecord[]>;
  timetable: Record<string, CommunityTimetableRecord[]>;
  violations: Record<string, CommunityViolationRecord[]>;
}

const DEFAULT_ABUSIVE_PATTERNS: Array<{ label: string; regex: RegExp }> = [
  { label: 'abusive language', regex: /\b(fuck|fucking|fucker|motherfucker|bitch|bastard|asshole|dickhead|slut|whore|cunt|retard|idiot|moron|stfu)\b/i },
  { label: 'abusive language', regex: /\b(madarchod|behenchod|bhosdike|chutiya|chutiye|harami|kamina|kamine|gandu|randi|lodu|laude|saala|saale|bc|mc)\b/i },
  { label: 'harassment/threat', regex: /\b(kill yourself|go die|i will kill you|threat|hate you all)\b/i },
];

const DEFAULT_TERMS = [
  '1. Respect all classmates, teachers, and admins at all times.',
  '2. Use strictly academic and constructive language—no abusive words, bullying, or spam.',
  '3. Share your study progress, notes, subject questions, and study timetable honestly.',
  '4. Violation of these Terms & Conditions (including abusive language) results in immediate termination and blocking from this group.',
].join('\n');

const SAFE_ID_RE = /^[a-zA-Z0-9_\-:.@]{1,90}$/;
const DAYS_ALLOWED = new Set(['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday']);
const TIME_RE = /^\d{2}:\d{2}$/;
const ALLOWED_REACTIONS = new Set(['👍', '❤️', '😍', '😂', '🔥', '👏']);
const ALLOWED_FONT_STYLES = new Set<CommunityFontStyle>(['normal', 'serif_italic', 'bold', 'mono']);

function cleanText(raw: unknown, maxLen: number): string {
  if (typeof raw !== 'string') return '';
  return raw.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '').trim().slice(0, maxLen);
}

function safeUserId(raw: unknown, fallback: string): string {
  if (typeof raw === 'string' && SAFE_ID_RE.test(raw.trim())) return raw.trim();
  return fallback;
}

function safeImageUrl(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const s = raw.trim();
  if (!s) return null;
  if (s.startsWith('/uploads/') && !s.includes('..')) return s.slice(0, 300);
  if (/^https?:\/\//i.test(s)) return s.slice(0, 500);
  if (/^data:image\/(png|jpeg|jpg|webp|gif);base64,/i.test(s) && s.length < 3_500_000) return s;
  return null;
}

function detectViolation(text: string, customKeywords: string[]): string | null {
  const normalized = text.toLowerCase().replace(/[@$!*_.-]/g, (m) => (m === '@' ? 'a' : m === '$' ? 's' : m === '!' ? 'i' : ''));
  for (const pat of DEFAULT_ABUSIVE_PATTERNS) {
    if (pat.regex.test(text) || pat.regex.test(normalized)) {
      return pat.label;
    }
  }
  for (const kw of customKeywords) {
    const clean = kw.trim().toLowerCase();
    if (!clean || clean.length < 2) continue;
    const escaped = clean.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const re = new RegExp(`\\b${escaped}\\b`, 'i');
    if (re.test(text) || re.test(normalized)) {
      return `banned term "${clean}"`;
    }
  }
  return null;
}

export function registerCommunityChatRoutes(deps: {
  app: Express;
  dataDir: string;
  resolveRequesterRole: (req: Request) => ResolvedActor;
}) {
  const { app, dataDir, resolveRequesterRole } = deps;
  const storeFile = path.join(dataDir, 'community_store.json');

  const createInitialStore = (): CommunityStore => {
    const now = new Date().toISOString();
    const defaultId = 'grp_general_study';
    return {
      groups: [
        {
          id: defaultId,
          name: 'General Study Hub',
          description: 'Discuss daily lessons, share what you are studying, and coordinate your study timetable.',
          classLevel: 'All Classes',
          termsAndConditions: DEFAULT_TERMS,
          chatEnabled: true,
          repliesEnabled: true,
          bannedKeywords: [],
          createdBy: 'system',
          createdByName: 'Edunova Admin',
          createdAt: now,
          updatedAt: now,
          blockedMembers: [],
          acceptedTermsBy: [],
        },
      ],
      messages: {
        [defaultId]: [
          {
            id: 'cmsg_welcome',
            groupId: defaultId,
            userId: 'system',
            userName: 'Edunova Admin',
            userRole: 'admin',
            text: 'Welcome to the General Study Hub! Please read and accept the group Terms & Conditions before chatting. Share your daily study updates, photos, and timetable anytime.',
            createdAt: now,
          },
        ],
      },
      posts: {
        [defaultId]: [
          {
            id: 'cpost_welcome',
            groupId: defaultId,
            userId: 'system',
            userName: 'Edunova Admin',
            userRole: 'admin',
            subject: 'Announcement',
            studyingNow: 'Welcome to EduNova Community Discussion',
            details: 'Welcome to EduNova Community Discussion! Use the + button below to post what you are studying, attach up to 5 photos, react to classmates, or add comments.',
            fontStyle: 'normal',
            photos: [],
            reactions: { '👍': ['system'] },
            views: 12,
            comments: [],
            reportedBy: [],
            createdAt: now,
          },
        ],
      },
      timetable: { [defaultId]: [] },
      violations: { [defaultId]: [] },
    };
  };

  let store: CommunityStore = createInitialStore();

  const loadStore = () => {
    try {
      if (!fs.existsSync(dataDir)) fs.mkdirSync(dataDir, { recursive: true });
      if (fs.existsSync(storeFile)) {
        const raw = fs.readFileSync(storeFile, 'utf8');
        const parsed = JSON.parse(raw) as Partial<CommunityStore>;
        if (parsed && Array.isArray(parsed.groups)) {
          store = {
            groups: parsed.groups,
            messages: parsed.messages && typeof parsed.messages === 'object' ? parsed.messages : {},
            posts: parsed.posts && typeof parsed.posts === 'object' ? parsed.posts : {},
            timetable: parsed.timetable && typeof parsed.timetable === 'object' ? parsed.timetable : {},
            violations: parsed.violations && typeof parsed.violations === 'object' ? parsed.violations : {},
          };
          return;
        }
      }
      saveStore();
    } catch (err) {
      console.warn('Community store load warning:', err);
    }
  };

  const saveStore = () => {
    try {
      if (!fs.existsSync(dataDir)) fs.mkdirSync(dataDir, { recursive: true });
      const tmpFile = `${storeFile}.tmp`;
      fs.writeFileSync(tmpFile, JSON.stringify(store, null, 2), 'utf8');
      fs.renameSync(tmpFile, storeFile);
    } catch (err) {
      console.warn('Community store save warning:', err);
    }
  };

  loadStore();

  const isPrivileged = (actor: ResolvedActor) => actor.role === 'admin' || actor.role === 'teacher';
  const getGroup = (groupId: string) => store.groups.find((g) => g.id === groupId) || null;

  const formatGroupForUser = (g: CommunityGroupRecord, userId: string) => {
    const blocked = g.blockedMembers.find((b) => b.userId === userId);
    return {
      ...g,
      messageCount: (store.messages[g.id] || []).length,
      postCount: (store.posts[g.id] || []).length,
      timetableCount: (store.timetable[g.id] || []).length,
      violationCount: (store.violations[g.id] || []).length,
      isBlockedForMe: Boolean(blocked),
      blockedReasonForMe: blocked ? blocked.reason : null,
      hasAcceptedTermsForMe: g.acceptedTermsBy.includes(userId),
    };
  };

  const recordViolationAndBlock = (
    group: CommunityGroupRecord,
    userId: string,
    userName: string,
    userRole: ActorRole,
    excerpt: string,
    matchedTerm: string
  ) => {
    const now = new Date().toISOString();
    const violation: CommunityViolationRecord = {
      id: `viol_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`,
      groupId: group.id,
      userId,
      userName,
      userRole,
      excerpt: excerpt.slice(0, 180),
      matchedTerm,
      actionTaken: 'auto_blocked',
      createdAt: now,
    };
    if (!Array.isArray(store.violations[group.id])) store.violations[group.id] = [];
    store.violations[group.id].unshift(violation);
    if (store.violations[group.id].length > 300) {
      store.violations[group.id] = store.violations[group.id].slice(0, 300);
    }
    if (!group.blockedMembers.some((b) => b.userId === userId)) {
      group.blockedMembers.push({
        userId,
        userName,
        reason: `Violated group Terms & Conditions (${matchedTerm})`,
        blockedBy: 'Auto-Moderation',
        blockedAt: now,
        autoTerminated: true,
      });
      group.updatedAt = now;
    }
    saveStore();
    return violation;
  };

  const recordReportLog = (
    group: CommunityGroupRecord,
    targetUserId: string,
    targetUserName: string,
    targetRole: ActorRole,
    excerpt: string,
    reporterName: string
  ) => {
    if (!Array.isArray(store.violations[group.id])) store.violations[group.id] = [];
    store.violations[group.id].unshift({
      id: `rep_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`,
      groupId: group.id,
      userId: targetUserId,
      userName: targetUserName,
      userRole: targetRole,
      excerpt: excerpt.slice(0, 180),
      matchedTerm: `Reported by ${reporterName}`,
      actionTaken: 'reported',
      createdAt: new Date().toISOString(),
    });
    if (store.violations[group.id].length > 300) {
      store.violations[group.id] = store.violations[group.id].slice(0, 300);
    }
    saveStore();
  };

  // List groups
  app.get('/api/community/groups', (req: Request, res: Response) => {
    const actor = resolveRequesterRole(req);
    const reqUid = safeUserId(req.query.userId, actor.uid);
    const groups = store.groups
      .slice()
      .sort((a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime())
      .map((g) => {
        const dto = formatGroupForUser(g, reqUid);
        if (!isPrivileged(actor)) {
          return {
            ...dto,
            blockedMembers: dto.blockedMembers.filter((b) => b.userId === reqUid),
          };
        }
        return dto;
      });
    return res.json({ groups });
  });

  // Create group (Admin / Teacher only)
  app.post('/api/community/groups', (req: Request, res: Response) => {
    const actor = resolveRequesterRole(req);
    if (!isPrivileged(actor)) {
      return res.status(403).json({ error: 'Only admins and teachers can create community groups.' });
    }
    const name = cleanText(req.body?.name, 80);
    if (name.length < 2) {
      return res.status(400).json({ error: 'Group name must be at least 2 characters.' });
    }
    const description = cleanText(req.body?.description, 320);
    const classLevel = cleanText(req.body?.classLevel, 40) || 'All Classes';
    const termsAndConditions = cleanText(req.body?.termsAndConditions, 2500) || DEFAULT_TERMS;
    const chatEnabled = req.body?.chatEnabled !== false;
    const repliesEnabled = req.body?.repliesEnabled !== false;
    const rawKeywords = Array.isArray(req.body?.bannedKeywords)
      ? req.body.bannedKeywords
      : typeof req.body?.bannedKeywords === 'string'
        ? req.body.bannedKeywords.split(',')
        : [];
    const bannedKeywords = rawKeywords
      .map((k: unknown) => cleanText(k, 40).toLowerCase())
      .filter((k: string) => k.length >= 2)
      .slice(0, 50);

    const now = new Date().toISOString();
    const id = `grp_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`;
    const group: CommunityGroupRecord = {
      id,
      name,
      description,
      classLevel,
      termsAndConditions,
      chatEnabled,
      repliesEnabled,
      bannedKeywords,
      createdBy: actor.uid,
      createdByName: actor.name || (actor.role === 'admin' ? 'Admin' : 'Teacher'),
      createdAt: now,
      updatedAt: now,
      blockedMembers: [],
      acceptedTermsBy: [actor.uid],
    };

    store.groups.unshift(group);
    store.messages[id] = [
      {
        id: `cmsg_${Date.now()}`,
        groupId: id,
        userId: actor.uid,
        userName: group.createdByName,
        userRole: actor.role,
        text: `Group "${name}" created. Please review and accept the Terms & Conditions before participating.`,
        createdAt: now,
      },
    ];
    store.posts[id] = [];
    store.timetable[id] = [];
    store.violations[id] = [];
    saveStore();
    return res.status(201).json({ group: formatGroupForUser(group, actor.uid) });
  });

  // Update group controls (Admin / Teacher only)
  app.patch('/api/community/groups/:id', (req: Request, res: Response) => {
    const actor = resolveRequesterRole(req);
    if (!isPrivileged(actor)) {
      return res.status(403).json({ error: 'Only admins and teachers can modify group settings.' });
    }
    const group = getGroup(String(req.params.id || ''));
    if (!group) return res.status(404).json({ error: 'Group not found.' });

    if (typeof req.body?.name === 'string') {
      const n = cleanText(req.body.name, 80);
      if (n.length >= 2) group.name = n;
    }
    if (typeof req.body?.description === 'string') {
      group.description = cleanText(req.body.description, 320);
    }
    if (typeof req.body?.classLevel === 'string') {
      group.classLevel = cleanText(req.body.classLevel, 40) || 'All Classes';
    }
    if (typeof req.body?.termsAndConditions === 'string') {
      const t = cleanText(req.body.termsAndConditions, 2500);
      if (t) group.termsAndConditions = t;
    }
    if (typeof req.body?.chatEnabled === 'boolean') {
      group.chatEnabled = req.body.chatEnabled;
    }
    if (typeof req.body?.repliesEnabled === 'boolean') {
      group.repliesEnabled = req.body.repliesEnabled;
    }
    if (req.body?.bannedKeywords !== undefined) {
      const rawKeywords = Array.isArray(req.body.bannedKeywords)
        ? req.body.bannedKeywords
        : typeof req.body.bannedKeywords === 'string'
          ? req.body.bannedKeywords.split(',')
          : [];
      group.bannedKeywords = rawKeywords
        .map((k: unknown) => cleanText(k, 40).toLowerCase())
        .filter((k: string) => k.length >= 2)
        .slice(0, 50);
    }
    group.updatedAt = new Date().toISOString();
    saveStore();
    return res.json({ group: formatGroupForUser(group, actor.uid) });
  });

  // Delete group (Admin only)
  app.delete('/api/community/groups/:id', (req: Request, res: Response) => {
    const actor = resolveRequesterRole(req);
    if (actor.role !== 'admin') {
      return res.status(403).json({ error: 'Only admins can delete community groups.' });
    }
    const id = String(req.params.id || '');
    const idx = store.groups.findIndex((g) => g.id === id);
    if (idx === -1) return res.status(404).json({ error: 'Group not found.' });
    store.groups.splice(idx, 1);
    delete store.messages[id];
    delete store.posts[id];
    delete store.timetable[id];
    delete store.violations[id];
    saveStore();
    return res.json({ ok: true });
  });

  // Fetch full group workspace data
  app.get('/api/community/groups/:id/data', (req: Request, res: Response) => {
    const actor = resolveRequesterRole(req);
    const id = String(req.params.id || '');
    const group = getGroup(id);
    if (!group) return res.status(404).json({ error: 'Group not found.' });
    const reqUid = safeUserId(req.query.userId, actor.uid);
    const privileged = isPrivileged(actor);
    const dto = formatGroupForUser(group, reqUid);
    if (!privileged) {
      dto.blockedMembers = dto.blockedMembers.filter((b) => b.userId === reqUid);
    }
    const normalizedPosts = (store.posts[id] || []).slice(0, 150).map((p) => ({
      ...p,
      photos: Array.isArray(p.photos) ? p.photos : [],
      reactions: p.reactions && typeof p.reactions === 'object' ? p.reactions : {},
      views: typeof p.views === 'number' ? p.views : 1,
      comments: Array.isArray(p.comments) ? p.comments : [],
      reportedBy: Array.isArray(p.reportedBy) ? p.reportedBy : [],
      fontStyle: p.fontStyle || 'normal',
    }));
    return res.json({
      group: dto,
      messages: (store.messages[id] || []).slice(-300),
      posts: normalizedPosts,
      timetable: (store.timetable[id] || []).slice(0, 200),
      violations: privileged ? (store.violations[id] || []).slice(0, 200) : [],
    });
  });

  // Accept group Terms & Conditions
  app.post('/api/community/groups/:id/accept-terms', (req: Request, res: Response) => {
    const actor = resolveRequesterRole(req);
    const group = getGroup(String(req.params.id || ''));
    if (!group) return res.status(404).json({ error: 'Group not found.' });
    const userId = actor.role === 'student' ? safeUserId(req.body?.userId, actor.uid) : actor.uid;
    if (!userId || userId === 'anonymous') {
      return res.status(400).json({ error: 'Valid user account is required to accept group terms.' });
    }
    if (!group.acceptedTermsBy.includes(userId)) {
      group.acceptedTermsBy.push(userId);
      saveStore();
    }
    return res.json({ ok: true, group: formatGroupForUser(group, userId) });
  });

  // Send a chat message
  app.post('/api/community/groups/:id/messages', (req: Request, res: Response) => {
    const actor = resolveRequesterRole(req);
    const group = getGroup(String(req.params.id || ''));
    if (!group) return res.status(404).json({ error: 'Group not found.' });

    const privileged = isPrivileged(actor);
    const userId = privileged ? actor.uid : safeUserId(req.body?.userId, actor.uid);
    const userName = cleanText(privileged ? actor.name || req.body?.userName : req.body?.userName, 60) || actor.name || 'Student';
    const userPhoto = safeImageUrl(req.body?.userPhoto);

    if (!userId || userId === 'anonymous') {
      return res.status(401).json({ error: 'Please sign in to send messages.' });
    }

    const blocked = group.blockedMembers.find((b) => b.userId === userId);
    if (blocked && !privileged) {
      return res.status(403).json({ error: `You are blocked from this group: ${blocked.reason}`, terminated: true });
    }

    if (!group.chatEnabled && !privileged) {
      return res.status(403).json({ error: 'Chatting is currently turned off by the group admin.' });
    }

    if (!privileged && !group.acceptedTermsBy.includes(userId)) {
      return res.status(403).json({ error: 'Please accept the group Terms & Conditions before chatting.', requiresTerms: true });
    }

    const text = cleanText(req.body?.text, 1200);
    if (!text) return res.status(400).json({ error: 'Message text cannot be empty.' });

    const replyToId = typeof req.body?.replyToId === 'string' && req.body.replyToId.trim() ? req.body.replyToId.trim() : null;
    if (replyToId && !group.repliesEnabled && !privileged) {
      return res.status(403).json({ error: 'Replies are currently turned off by the group admin.' });
    }

    if (actor.role !== 'admin') {
      const violationTerm = detectViolation(text, group.bannedKeywords || []);
      if (violationTerm) {
        recordViolationAndBlock(group, userId, userName, actor.role, text, violationTerm);
        return res.status(403).json({
          error: `Account blocked from this group for violating Terms & Conditions (${violationTerm}).`,
          terminated: true,
          violationTerm,
        });
      }
    }

    let replyToName: string | null = null;
    let replyToText: string | null = null;
    if (replyToId) {
      const target = (store.messages[group.id] || []).find((m) => m.id === replyToId);
      if (target) {
        replyToName = target.userName;
        replyToText = target.text.slice(0, 120);
      }
    }

    const msg: CommunityMessageRecord = {
      id: `cmsg_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`,
      groupId: group.id,
      userId,
      userName,
      userRole: actor.role,
      userPhoto,
      text,
      replyToId,
      replyToName,
      replyToText,
      createdAt: new Date().toISOString(),
    };
    if (!Array.isArray(store.messages[group.id])) store.messages[group.id] = [];
    store.messages[group.id].push(msg);
    if (store.messages[group.id].length > 500) {
      store.messages[group.id] = store.messages[group.id].slice(-500);
    }
    group.updatedAt = msg.createdAt;
    saveStore();
    return res.status(201).json({ message: msg });
  });

  app.delete('/api/community/groups/:id/messages/:msgId', (req: Request, res: Response) => {
    const actor = resolveRequesterRole(req);
    const group = getGroup(String(req.params.id || ''));
    if (!group) return res.status(404).json({ error: 'Group not found.' });
    const list = store.messages[group.id] || [];
    const idx = list.findIndex((m) => m.id === String(req.params.msgId || ''));
    if (idx === -1) return res.status(404).json({ error: 'Message not found.' });
    const reqUid = safeUserId(req.body?.userId ?? req.query.userId, actor.uid);
    if (!isPrivileged(actor) && list[idx].userId !== reqUid) {
      return res.status(403).json({ error: 'You can only delete your own messages.' });
    }
    list.splice(idx, 1);
    saveStore();
    return res.json({ ok: true });
  });

  // Create Community Post (up to 5 photos + font style + auto moderation!)
  app.post('/api/community/groups/:id/posts', (req: Request, res: Response) => {
    const actor = resolveRequesterRole(req);
    const group = getGroup(String(req.params.id || ''));
    if (!group) return res.status(404).json({ error: 'Group not found.' });
    const privileged = isPrivileged(actor);
    const userId = privileged ? actor.uid : safeUserId(req.body?.userId, actor.uid);
    const userName = cleanText(privileged ? actor.name || req.body?.userName : req.body?.userName, 60) || actor.name || 'Student';
    const userPhoto = safeImageUrl(req.body?.userPhoto);

    if (!userId || userId === 'anonymous') {
      return res.status(401).json({ error: 'Please sign in to create a post.' });
    }
    if (!privileged && group.blockedMembers.some((b) => b.userId === userId)) {
      return res.status(403).json({ error: 'You are blocked from posting in this group.', terminated: true });
    }
    if (!privileged && !group.acceptedTermsBy.includes(userId)) {
      return res.status(403).json({ error: 'Please accept the group Terms & Conditions before posting.', requiresTerms: true });
    }

    const subject = cleanText(req.body?.subject, 60) || 'Discussion';
    const details = cleanText(req.body?.details, 2000);
    const studyingNow = cleanText(req.body?.studyingNow, 180) || details.slice(0, 80);
    const fontStyleRaw = String(req.body?.fontStyle || 'normal') as CommunityFontStyle;
    const fontStyle: CommunityFontStyle = ALLOWED_FONT_STYLES.has(fontStyleRaw) ? fontStyleRaw : 'normal';

    const rawPhotos = Array.isArray(req.body?.photos) ? req.body.photos : [];
    const photos = rawPhotos
      .map((u: unknown) => safeImageUrl(u))
      .filter((u: string | null): u is string => Boolean(u))
      .slice(0, 5);

    if (!details && !studyingNow && photos.length === 0) {
      return res.status(400).json({ error: 'Write something or attach a photo before posting.' });
    }
    if (actor.role !== 'admin') {
      const violationTerm = detectViolation(`${subject} ${studyingNow} ${details}`, group.bannedKeywords || []);
      if (violationTerm) {
        recordViolationAndBlock(group, userId, userName, actor.role, `${studyingNow} ${details}`, violationTerm);
        return res.status(403).json({
          error: `Account blocked from this group for violating Terms & Conditions (${violationTerm}).`,
          terminated: true,
        });
      }
    }

    const post: CommunityPostRecord = {
      id: `cpost_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`,
      groupId: group.id,
      userId,
      userName,
      userRole: actor.role,
      userPhoto,
      subject,
      studyingNow,
      details: details || studyingNow,
      fontStyle,
      photos,
      reactions: {},
      views: 1,
      comments: [],
      reportedBy: [],
      createdAt: new Date().toISOString(),
    };
    if (!Array.isArray(store.posts[group.id])) store.posts[group.id] = [];
    store.posts[group.id].unshift(post);
    if (store.posts[group.id].length > 200) store.posts[group.id] = store.posts[group.id].slice(0, 200);
    group.updatedAt = post.createdAt;
    saveStore();
    return res.status(201).json({ post });
  });

  // React to a post (toggle emoji)
  app.post('/api/community/groups/:id/posts/:postId/react', (req: Request, res: Response) => {
    const actor = resolveRequesterRole(req);
    const group = getGroup(String(req.params.id || ''));
    if (!group) return res.status(404).json({ error: 'Group not found.' });
    const post = (store.posts[group.id] || []).find((p) => p.id === String(req.params.postId || ''));
    if (!post) return res.status(404).json({ error: 'Post not found.' });
    const emoji = String(req.body?.emoji || '').trim();
    if (!ALLOWED_REACTIONS.has(emoji)) return res.status(400).json({ error: 'Unsupported reaction.' });
    const userId = isPrivileged(actor) ? actor.uid : safeUserId(req.body?.userId, actor.uid);
    if (!userId || userId === 'anonymous') return res.status(401).json({ error: 'Sign in to react.' });

    if (!post.reactions || typeof post.reactions !== 'object') post.reactions = {};
    const list = Array.isArray(post.reactions[emoji]) ? post.reactions[emoji] : [];
    const idx = list.indexOf(userId);
    if (idx === -1) list.push(userId);
    else list.splice(idx, 1);
    if (list.length === 0) delete post.reactions[emoji];
    else post.reactions[emoji] = list;
    saveStore();
    return res.json({ reactions: post.reactions });
  });

  // Increment post view count
  app.post('/api/community/groups/:id/posts/:postId/view', (req: Request, res: Response) => {
    const group = getGroup(String(req.params.id || ''));
    if (!group) return res.status(404).json({ error: 'Group not found.' });
    const post = (store.posts[group.id] || []).find((p) => p.id === String(req.params.postId || ''));
    if (!post) return res.status(404).json({ error: 'Post not found.' });
    post.views = (typeof post.views === 'number' ? post.views : 0) + 1;
    saveStore();
    return res.json({ views: post.views });
  });

  // Report a post
  app.post('/api/community/groups/:id/posts/:postId/report', (req: Request, res: Response) => {
    const actor = resolveRequesterRole(req);
    const group = getGroup(String(req.params.id || ''));
    if (!group) return res.status(404).json({ error: 'Group not found.' });
    const post = (store.posts[group.id] || []).find((p) => p.id === String(req.params.postId || ''));
    if (!post) return res.status(404).json({ error: 'Post not found.' });
    const userId = isPrivileged(actor) ? actor.uid : safeUserId(req.body?.userId, actor.uid);
    const reporterName = cleanText(req.body?.userName || actor.name, 60) || 'Member';
    if (!Array.isArray(post.reportedBy)) post.reportedBy = [];
    if (!post.reportedBy.includes(userId)) {
      post.reportedBy.push(userId);
      recordReportLog(group, post.userId, post.userName, post.userRole, post.details || post.studyingNow, reporterName);
    }
    return res.json({ ok: true });
  });

  // Add comment to a post
  app.post('/api/community/groups/:id/posts/:postId/comments', (req: Request, res: Response) => {
    const actor = resolveRequesterRole(req);
    const group = getGroup(String(req.params.id || ''));
    if (!group) return res.status(404).json({ error: 'Group not found.' });
    const post = (store.posts[group.id] || []).find((p) => p.id === String(req.params.postId || ''));
    if (!post) return res.status(404).json({ error: 'Post not found.' });

    const privileged = isPrivileged(actor);
    const userId = privileged ? actor.uid : safeUserId(req.body?.userId, actor.uid);
    const userName = cleanText(privileged ? actor.name || req.body?.userName : req.body?.userName, 60) || actor.name || 'Student';
    const userPhoto = safeImageUrl(req.body?.userPhoto);
    if (!userId || userId === 'anonymous') return res.status(401).json({ error: 'Please sign in to comment.' });
    if (!privileged && group.blockedMembers.some((b) => b.userId === userId)) {
      return res.status(403).json({ error: 'You are blocked from commenting in this group.', terminated: true });
    }
    if (!privileged && !group.repliesEnabled) {
      return res.status(403).json({ error: 'Comments/replies are currently turned off by the group admin.' });
    }
    if (!privileged && !group.acceptedTermsBy.includes(userId)) {
      return res.status(403).json({ error: 'Please accept the group Terms & Conditions first.', requiresTerms: true });
    }

    const text = cleanText(req.body?.text, 800);
    if (!text) return res.status(400).json({ error: 'Comment cannot be empty.' });

    if (actor.role !== 'admin') {
      const violationTerm = detectViolation(text, group.bannedKeywords || []);
      if (violationTerm) {
        recordViolationAndBlock(group, userId, userName, actor.role, text, violationTerm);
        return res.status(403).json({
          error: `Account blocked from this group for violating Terms & Conditions (${violationTerm}).`,
          terminated: true,
        });
      }
    }

    const comment: CommunityCommentRecord = {
      id: `ccmt_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`,
      userId,
      userName,
      userRole: actor.role,
      userPhoto,
      text,
      replyToId: typeof req.body?.replyToId === 'string' ? req.body.replyToId.slice(0, 80) : null,
      replyToName: typeof req.body?.replyToName === 'string' ? cleanText(req.body.replyToName, 60) : null,
      likes: [],
      reportedBy: [],
      createdAt: new Date().toISOString(),
    };
    if (!Array.isArray(post.comments)) post.comments = [];
    post.comments.push(comment);
    saveStore();
    return res.status(201).json({ comment });
  });

  // Like/unlike comment
  app.post('/api/community/groups/:id/posts/:postId/comments/:commentId/like', (req: Request, res: Response) => {
    const actor = resolveRequesterRole(req);
    const group = getGroup(String(req.params.id || ''));
    if (!group) return res.status(404).json({ error: 'Group not found.' });
    const post = (store.posts[group.id] || []).find((p) => p.id === String(req.params.postId || ''));
    if (!post) return res.status(404).json({ error: 'Post not found.' });
    const comment = (post.comments || []).find((c) => c.id === String(req.params.commentId || ''));
    if (!comment) return res.status(404).json({ error: 'Comment not found.' });
    const userId = isPrivileged(actor) ? actor.uid : safeUserId(req.body?.userId, actor.uid);
    if (!Array.isArray(comment.likes)) comment.likes = [];
    const idx = comment.likes.indexOf(userId);
    if (idx === -1) comment.likes.push(userId);
    else comment.likes.splice(idx, 1);
    saveStore();
    return res.json({ likes: comment.likes });
  });

  // Report comment
  app.post('/api/community/groups/:id/posts/:postId/comments/:commentId/report', (req: Request, res: Response) => {
    const actor = resolveRequesterRole(req);
    const group = getGroup(String(req.params.id || ''));
    if (!group) return res.status(404).json({ error: 'Group not found.' });
    const post = (store.posts[group.id] || []).find((p) => p.id === String(req.params.postId || ''));
    if (!post) return res.status(404).json({ error: 'Post not found.' });
    const comment = (post.comments || []).find((c) => c.id === String(req.params.commentId || ''));
    if (!comment) return res.status(404).json({ error: 'Comment not found.' });
    const userId = isPrivileged(actor) ? actor.uid : safeUserId(req.body?.userId, actor.uid);
    const reporterName = cleanText(req.body?.userName || actor.name, 60) || 'Member';
    if (!Array.isArray(comment.reportedBy)) comment.reportedBy = [];
    if (!comment.reportedBy.includes(userId)) {
      comment.reportedBy.push(userId);
      recordReportLog(group, comment.userId, comment.userName, comment.userRole, comment.text, reporterName);
    }
    return res.json({ ok: true });
  });

  // Delete comment
  app.delete('/api/community/groups/:id/posts/:postId/comments/:commentId', (req: Request, res: Response) => {
    const actor = resolveRequesterRole(req);
    const group = getGroup(String(req.params.id || ''));
    if (!group) return res.status(404).json({ error: 'Group not found.' });
    const post = (store.posts[group.id] || []).find((p) => p.id === String(req.params.postId || ''));
    if (!post) return res.status(404).json({ error: 'Post not found.' });
    const list = post.comments || [];
    const idx = list.findIndex((c) => c.id === String(req.params.commentId || ''));
    if (idx === -1) return res.status(404).json({ error: 'Comment not found.' });
    const reqUid = safeUserId(req.body?.userId ?? req.query.userId, actor.uid);
    if (!isPrivileged(actor) && list[idx].userId !== reqUid) {
      return res.status(403).json({ error: 'You can only delete your own comments.' });
    }
    list.splice(idx, 1);
    saveStore();
    return res.json({ ok: true });
  });

  app.delete('/api/community/groups/:id/posts/:postId', (req: Request, res: Response) => {
    const actor = resolveRequesterRole(req);
    const group = getGroup(String(req.params.id || ''));
    if (!group) return res.status(404).json({ error: 'Group not found.' });
    const list = store.posts[group.id] || [];
    const idx = list.findIndex((p) => p.id === String(req.params.postId || ''));
    if (idx === -1) return res.status(404).json({ error: 'Post not found.' });
    const reqUid = safeUserId(req.body?.userId ?? req.query.userId, actor.uid);
    if (!isPrivileged(actor) && list[idx].userId !== reqUid) {
      return res.status(403).json({ error: 'You can only delete your own posts.' });
    }
    list.splice(idx, 1);
    saveStore();
    return res.json({ ok: true });
  });

  // Add timetable slot
  app.post('/api/community/groups/:id/timetable', (req: Request, res: Response) => {
    const actor = resolveRequesterRole(req);
    const group = getGroup(String(req.params.id || ''));
    if (!group) return res.status(404).json({ error: 'Group not found.' });
    const privileged = isPrivileged(actor);
    const userId = privileged ? actor.uid : safeUserId(req.body?.userId, actor.uid);
    const userName = cleanText(privileged ? actor.name || req.body?.userName : req.body?.userName, 60) || actor.name || 'Student';
    if (!userId || userId === 'anonymous') {
      return res.status(401).json({ error: 'Please sign in to add timetable slots.' });
    }
    if (!privileged && group.blockedMembers.some((b) => b.userId === userId)) {
      return res.status(403).json({ error: 'You are blocked from editing this group.', terminated: true });
    }
    const day = cleanText(req.body?.day, 16);
    const startTime = cleanText(req.body?.startTime, 10);
    const endTime = cleanText(req.body?.endTime, 10);
    const subject = cleanText(req.body?.subject, 60);
    const topic = cleanText(req.body?.topic, 140);
    if (!DAYS_ALLOWED.has(day)) return res.status(400).json({ error: 'Please select a valid day.' });
    if (!TIME_RE.test(startTime) || !TIME_RE.test(endTime)) {
      return res.status(400).json({ error: 'Please enter valid start and end times (HH:MM).' });
    }
    if (!subject) return res.status(400).json({ error: 'Subject is required.' });
    if (actor.role !== 'admin') {
      const violationTerm = detectViolation(`${subject} ${topic}`, group.bannedKeywords || []);
      if (violationTerm) {
        recordViolationAndBlock(group, userId, userName, actor.role, `${subject} ${topic}`, violationTerm);
        return res.status(403).json({ error: `Account blocked for violating Terms & Conditions (${violationTerm}).`, terminated: true });
      }
    }
    const entry: CommunityTimetableRecord = {
      id: `ctt_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`,
      groupId: group.id,
      userId,
      userName,
      day,
      startTime,
      endTime,
      subject,
      topic,
      createdAt: new Date().toISOString(),
    };
    if (!Array.isArray(store.timetable[group.id])) store.timetable[group.id] = [];
    store.timetable[group.id].push(entry);
    group.updatedAt = entry.createdAt;
    saveStore();
    return res.status(201).json({ entry });
  });

  app.delete('/api/community/groups/:id/timetable/:entryId', (req: Request, res: Response) => {
    const actor = resolveRequesterRole(req);
    const group = getGroup(String(req.params.id || ''));
    if (!group) return res.status(404).json({ error: 'Group not found.' });
    const list = store.timetable[group.id] || [];
    const idx = list.findIndex((e) => e.id === String(req.params.entryId || ''));
    if (idx === -1) return res.status(404).json({ error: 'Timetable entry not found.' });
    const reqUid = safeUserId(req.body?.userId ?? req.query.userId, actor.uid);
    if (!isPrivileged(actor) && list[idx].userId !== reqUid) {
      return res.status(403).json({ error: 'You can only delete your own timetable slots.' });
    }
    list.splice(idx, 1);
    saveStore();
    return res.json({ ok: true });
  });

  // Admin/Teacher manual block
  app.post('/api/community/groups/:id/block', (req: Request, res: Response) => {
    const actor = resolveRequesterRole(req);
    if (!isPrivileged(actor)) {
      return res.status(403).json({ error: 'Only admins and teachers can block members.' });
    }
    const group = getGroup(String(req.params.id || ''));
    if (!group) return res.status(404).json({ error: 'Group not found.' });
    const targetUserId = safeUserId(req.body?.targetUserId, '');
    const targetUserName = cleanText(req.body?.targetUserName, 60) || 'Member';
    const reason = cleanText(req.body?.reason, 200) || 'Blocked by administrator for policy violation';
    if (!targetUserId) return res.status(400).json({ error: 'Target user ID is required.' });
    if (!group.blockedMembers.some((b) => b.userId === targetUserId)) {
      group.blockedMembers.push({
        userId: targetUserId,
        userName: targetUserName,
        reason,
        blockedBy: actor.name || 'Admin',
        blockedAt: new Date().toISOString(),
        autoTerminated: false,
      });
      group.updatedAt = new Date().toISOString();
      saveStore();
    }
    return res.json({ group: formatGroupForUser(group, actor.uid) });
  });

  // Admin/Teacher unblock
  app.post('/api/community/groups/:id/unblock', (req: Request, res: Response) => {
    const actor = resolveRequesterRole(req);
    if (!isPrivileged(actor)) {
      return res.status(403).json({ error: 'Only admins and teachers can unblock members.' });
    }
    const group = getGroup(String(req.params.id || ''));
    if (!group) return res.status(404).json({ error: 'Group not found.' });
    const targetUserId = safeUserId(req.body?.targetUserId, '');
    if (!targetUserId) return res.status(400).json({ error: 'Target user ID is required.' });
    group.blockedMembers = group.blockedMembers.filter((b) => b.userId !== targetUserId);
    group.updatedAt = new Date().toISOString();
    saveStore();
    return res.json({ group: formatGroupForUser(group, actor.uid) });
  });
}
