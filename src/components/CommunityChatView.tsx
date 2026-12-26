import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Ban,
  Bell,
  CalendarClock,
  CheckCircle2,
  ChevronDown,
  ChevronLeft,
  Eye,
  GraduationCap,
  Image as ImageIcon,
  Info,
  Loader2,
  Lock,
  Menu,
  MessageSquare,
  MessageSquareOff,
  MoreVertical,
  Plus,
  Reply,
  RotateCcw,
  Check,
  Copy,
  Send,
  ShieldAlert,
  ShieldCheck,
  SmilePlus,
  ThumbsUp,
  Trash2,
  Type,
  User,
  X,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { convertImageFileToWebP } from '../lib/imageOptimizer';
import {
  CommunityComment,
  CommunityFontStyle,
  CommunityGroup,
  CommunityPost,
  CommunityTimetableEntry,
  CommunityViolation,
} from '../types';

type FeedTab = 'all' | 'mine' | 'timetable';
type ScreenMode = 'feed' | 'create_post' | 'post_detail' | 'rules' | 'moderation' | 'create_group';

const DAYS_OF_WEEK = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
const CLASS_OPTIONS = ['All Classes', 'Class 6', 'Class 7', 'Class 8', 'Class 9', 'Class 10', 'Class 11', 'Class 12', 'Competitive'];
const REACTION_EMOJIS = ['👍', '❤️', '😍', '😂', '🔥', '👏'];
const FONT_OPTIONS: Array<{ id: CommunityFontStyle; label: string; sampleClass: string }> = [
  { id: 'normal', label: 'Normal', sampleClass: 'font-sans' },
  { id: 'serif_italic', label: 'Italic Serif', sampleClass: 'font-serif italic' },
  { id: 'bold', label: 'Bold', sampleClass: 'font-bold' },
  { id: 'mono', label: 'Mono', sampleClass: 'font-mono text-[14px]' },
];

function formatRelativeTime(iso: string): string {
  try {
    const ms = Date.now() - new Date(iso).getTime();
    if (!Number.isFinite(ms) || ms < 0) return 'Just now';
    const sec = Math.floor(ms / 1000);
    if (sec < 60) return 'Just now';
    const min = Math.floor(sec / 60);
    if (min < 60) return `${min} ${min === 1 ? 'Min' : 'Mins'} Ago`;
    const hr = Math.floor(min / 60);
    if (hr < 24) return `${hr} ${hr === 1 ? 'Hour' : 'Hours'} Ago`;
    const days = Math.floor(hr / 24);
    if (days < 30) return `${days} ${days === 1 ? 'Day' : 'Days'} Ago`;
    return new Date(iso).toLocaleDateString([], { month: 'short', day: 'numeric' });
  } catch {
    return '';
  }
}

function formatClock(iso: string): string {
  try {
    return new Date(iso).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  } catch {
    return '';
  }
}

function getFontClass(style?: CommunityFontStyle): string {
  if (style === 'serif_italic') return 'font-serif italic text-[17px]';
  if (style === 'bold') return 'font-bold text-[16px]';
  if (style === 'mono') return 'font-mono text-[14px]';
  return 'font-normal text-[15.5px]';
}

function isSafeDisplayUrl(url?: string | null): url is string {
  if (!url) return false;
  return url.startsWith('/uploads/') || /^https?:\/\//i.test(url) || /^data:image\/(png|jpeg|jpg|webp|gif);base64,/i.test(url);
}

const SafeAvatar: React.FC<{ src?: string | null; name: string; size?: 'sm' | 'md' }> = ({ src, name, size = 'md' }) => {
  const [failed, setFailed] = useState(false);
  const cls = size === 'sm' ? 'w-8 h-8' : 'w-10 h-10';
  if (isSafeDisplayUrl(src) && !failed) {
    return (
      <img
        src={src}
        alt={name}
        loading="lazy"
        decoding="async"
        referrerPolicy="no-referrer"
        onError={() => setFailed(true)}
        className={`${cls} rounded-full object-cover bg-slate-200 dark:bg-slate-700 shrink-0`}
      />
    );
  }
  return (
    <div className={`${cls} rounded-full bg-slate-200 dark:bg-slate-700 text-slate-500 dark:text-slate-300 flex items-center justify-center shrink-0`}>
      <User className={size === 'sm' ? 'w-4 h-4' : 'w-5 h-5'} />
    </div>
  );
};

interface CommunityChatViewProps {
  onClose?: () => void;
}

export const CommunityChatView: React.FC<CommunityChatViewProps> = ({ onClose }) => {
  const { userProfile, currentUser, role, sessionToken } = useAuth();
  const userId = userProfile?.id || currentUser?.uid || 'student-guest';
  const userName = userProfile?.displayName || currentUser?.displayName || 'Student';
  const userPhoto = userProfile?.photoURL || currentUser?.photoURL || '';
  const isPrivileged = role === 'admin' || role === 'teacher';
  const isAdmin = role === 'admin';

  const authHeaders = useMemo(() => {
    let tok = sessionToken || '';
    if (!tok) {
      try {
        tok = localStorage.getItem('edunova_session_token') || '';
      } catch {}
    }
    const headers: Record<string, string> = { 'Content-Type': 'application/json' };
    if (tok) headers.Authorization = `Bearer ${tok}`;
    return headers;
  }, [sessionToken]);

  const [groups, setGroups] = useState<CommunityGroup[]>([]);
  const [selectedGroupId, setSelectedGroupId] = useState<string | null>(null);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [feedTab, setFeedTab] = useState<FeedTab>('all');
  const [screenMode, setScreenMode] = useState<ScreenMode>('feed');

  const [activeGroup, setActiveGroup] = useState<CommunityGroup | null>(null);
  const [posts, setPosts] = useState<CommunityPost[]>([]);
  const [timetable, setTimetable] = useState<CommunityTimetableEntry[]>([]);
  const [violations, setViolations] = useState<CommunityViolation[]>([]);

  const [loadingGroups, setLoadingGroups] = useState(true);
  const [loadingWorkspace, setLoadingWorkspace] = useState(false);
  const [toast, setToast] = useState<{ type: 'error' | 'success'; text: string } | null>(null);

  // Selected post detail
  const [detailPostId, setDetailPostId] = useState<string | null>(null);
  const [reactPickerPostId, setReactPickerPostId] = useState<string | null>(null);
  const [menuPostId, setMenuPostId] = useState<string | null>(null);
  const [previewPhoto, setPreviewPhoto] = useState<string | null>(null);

  // Comment composer (Post Detail)
  const [commentText, setCommentText] = useState('');
  const [replyTargetComment, setReplyTargetComment] = useState<CommunityComment | null>(null);
  const [sendingComment, setSendingComment] = useState(false);

  // Create Post screen state (Screenshot 1)
  const [draftPostText, setDraftPostText] = useState('');
  const [draftPostSubject, setDraftPostSubject] = useState('');
  const [draftPostFont, setDraftPostFont] = useState<CommunityFontStyle>('normal');
  const [showFontPicker, setShowFontPicker] = useState(false);
  const [draftPhotos, setDraftPhotos] = useState<string[]>([]);
  const [uploadingPhoto, setUploadingPhoto] = useState(false);
  const [publishingPost, setPublishingPost] = useState(false);
  const photoInputRef = useRef<HTMLInputElement | null>(null);

  const [copiedPostId, setCopiedPostId] = useState<string | null>(null);

  // Timetable state
  const [ttDay, setTtDay] = useState('Monday');
  const [ttStart, setTtStart] = useState('16:00');
  const [ttEnd, setTtEnd] = useState('17:00');
  const [ttSubject, setTtSubject] = useState('');
  const [ttTopic, setTtTopic] = useState('');
  const [savingTt, setSavingTt] = useState(false);

  // Create Group screen (Admin/Teacher)
  const [newGroupName, setNewGroupName] = useState('');
  const [newGroupDesc, setNewGroupDesc] = useState('');
  const [newGroupClass, setNewGroupClass] = useState('All Classes');
  const [newGroupTerms, setNewGroupTerms] = useState('');
  const [newGroupKeywords, setNewGroupKeywords] = useState('');
  const [creatingGroup, setCreatingGroup] = useState(false);

  // Rules editor
  const [editName, setEditName] = useState('');
  const [editDesc, setEditDesc] = useState('');
  const [editTerms, setEditTerms] = useState('');
  const [editKeywords, setEditKeywords] = useState('');
  const [savingRules, setSavingRules] = useState(false);
  const [confirmDeleteGroup, setConfirmDeleteGroup] = useState(false);

  // Moderation block form
  const [blockUserId, setBlockUserId] = useState('');
  const [blockUserName, setBlockUserName] = useState('');
  const [blockReason, setBlockReason] = useState('');

  const showToast = useCallback((type: 'error' | 'success', text: string) => {
    setToast({ type, text });
  }, []);

  useEffect(() => {
    if (!toast) return;
    const t = window.setTimeout(() => setToast(null), 4000);
    return () => window.clearTimeout(t);
  }, [toast]);

  const fetchGroups = useCallback(async () => {
    try {
      const res = await fetch(`/api/community/groups?userId=${encodeURIComponent(userId)}`, {
        headers: authHeaders,
      });
      if (!res.ok) throw new Error('Could not load community groups.');
      const data = await res.json();
      const list = Array.isArray(data.groups) ? (data.groups as CommunityGroup[]) : [];
      setGroups(list);
      setSelectedGroupId((prev) => {
        if (prev && list.some((g) => g.id === prev)) return prev;
        return list[0]?.id || null;
      });
    } catch (err: any) {
      showToast('error', err?.message || 'Could not load groups.');
    } finally {
      setLoadingGroups(false);
    }
  }, [userId, authHeaders, showToast]);

  const fetchGroupData = useCallback(
    async (groupId: string, silent = false) => {
      if (!silent) setLoadingWorkspace(true);
      try {
        const res = await fetch(
          `/api/community/groups/${encodeURIComponent(groupId)}/data?userId=${encodeURIComponent(userId)}`,
          { headers: authHeaders }
        );
        if (!res.ok) throw new Error('Could not load group data.');
        const data = await res.json();
        const grp = data.group as CommunityGroup;
        setActiveGroup(grp);
        setPosts(Array.isArray(data.posts) ? data.posts : []);
        setTimetable(Array.isArray(data.timetable) ? data.timetable : []);
        setViolations(Array.isArray(data.violations) ? data.violations : []);
        if (!silent) {
          setEditName(grp.name);
          setEditDesc(grp.description);
          setEditTerms(grp.termsAndConditions);
          setEditKeywords((grp.bannedKeywords || []).join(', '));
        }
      } catch (err: any) {
        if (!silent) showToast('error', err?.message || 'Failed to load group.');
      } finally {
        if (!silent) setLoadingWorkspace(false);
      }
    },
    [userId, authHeaders, showToast]
  );

  useEffect(() => {
    void fetchGroups();
  }, [fetchGroups]);

  useEffect(() => {
    if (!selectedGroupId) return;
    void fetchGroupData(selectedGroupId, false);
    const interval = window.setInterval(() => {
      void fetchGroupData(selectedGroupId, true);
    }, 6000);
    return () => window.clearInterval(interval);
  }, [selectedGroupId, fetchGroupData]);

  const detailPost = useMemo(() => posts.find((p) => p.id === detailPostId) || null, [posts, detailPostId]);

  const visiblePosts = useMemo(() => {
    if (feedTab === 'mine') return posts.filter((p) => p.userId === userId);
    return posts;
  }, [posts, feedTab, userId]);

  const groupedTimetable = useMemo(() => {
    const map: Record<string, CommunityTimetableEntry[]> = {};
    for (const d of DAYS_OF_WEEK) map[d] = [];
    for (const slot of timetable) {
      if (!map[slot.day]) map[slot.day] = [];
      map[slot.day].push(slot);
    }
    for (const d of Object.keys(map)) {
      map[d].sort((a, b) => a.startTime.localeCompare(b.startTime));
    }
    return map;
  }, [timetable]);

  const openPostDetail = async (post: CommunityPost) => {
    setDetailPostId(post.id);
    setReplyTargetComment(null);
    setCommentText('');
    setReactPickerPostId(null);
    setMenuPostId(null);
    setScreenMode('post_detail');
    if (activeGroup) {
      fetch(`/api/community/groups/${encodeURIComponent(activeGroup.id)}/posts/${encodeURIComponent(post.id)}/view`, {
        method: 'POST',
        headers: authHeaders,
      })
        .then((r) => r.json())
        .then((d) => {
          if (typeof d?.views === 'number') {
            setPosts((prev) => prev.map((p) => (p.id === post.id ? { ...p, views: d.views } : p)));
          }
        })
        .catch(() => {});
    }
  };

  const handlePhotoFilesSelected = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || []);
    e.target.value = '';
    if (files.length === 0) return;
    const remaining = 5 - draftPhotos.length;
    if (remaining <= 0) {
      showToast('error', 'Maximum 5 photos allowed per post.');
      return;
    }
    setUploadingPhoto(true);
    try {
      const nextUrls: string[] = [];
      for (const file of files.slice(0, remaining)) {
        if (!file.type.startsWith('image/')) {
          showToast('error', 'Only image files are allowed.');
          continue;
        }
        if (file.size > 5 * 1024 * 1024) {
          showToast('error', `"${file.name}" exceeds 5 MB limit.`);
          continue;
        }
        const optimized = await convertImageFileToWebP(file, { quality: 0.82, maxDimension: 1200 });
        try {
          const res = await fetch('/api/upload/media', {
            method: 'POST',
            headers: authHeaders,
            body: JSON.stringify({
              dataUrl: optimized.dataUrl,
              fileName: optimized.file.name,
              mimeType: optimized.file.type || 'image/webp',
              folder: 'community',
            }),
          });
          const data = await res.json().catch(() => null);
          if (res.ok && data?.url) {
            nextUrls.push(data.url);
          } else {
            nextUrls.push(optimized.dataUrl);
          }
        } catch {
          nextUrls.push(optimized.dataUrl);
        }
      }
      if (nextUrls.length > 0) {
        setDraftPhotos((prev) => [...prev, ...nextUrls].slice(0, 5));
      }
    } catch {
      showToast('error', 'Could not process selected photo.');
    } finally {
      setUploadingPhoto(false);
    }
  };

  const handleAcceptTerms = async () => {
    if (!activeGroup) return;
    try {
      const res = await fetch(`/api/community/groups/${encodeURIComponent(activeGroup.id)}/accept-terms`, {
        method: 'POST',
        headers: authHeaders,
        body: JSON.stringify({ userId }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Could not accept terms.');
      setActiveGroup(data.group);
      setGroups((prev) => prev.map((g) => (g.id === activeGroup.id ? data.group : g)));
      showToast('success', 'Terms & Conditions accepted!');
    } catch (err: any) {
      showToast('error', err?.message || 'Failed to accept terms.');
    }
  };

  const handlePublishPost = async () => {
    if (!activeGroup) return;
    if (!draftPostText.trim() && draftPhotos.length === 0) {
      showToast('error', 'Write something or attach a photo first.');
      return;
    }
    setPublishingPost(true);
    try {
      const res = await fetch(`/api/community/groups/${encodeURIComponent(activeGroup.id)}/posts`, {
        method: 'POST',
        headers: authHeaders,
        body: JSON.stringify({
          userId,
          userName,
          userPhoto,
          subject: draftPostSubject.trim() || 'Discussion',
          studyingNow: draftPostText.trim().slice(0, 120),
          details: draftPostText.trim(),
          fontStyle: draftPostFont,
          photos: draftPhotos,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        showToast('error', data.error || 'Could not publish post.');
        if (data.requiresTerms) setScreenMode('rules');
        if (data.terminated) {
          void fetchGroupData(activeGroup.id, true);
          setScreenMode('feed');
        }
        return;
      }
      setPosts((prev) => [data.post, ...prev]);
      setDraftPostText('');
      setDraftPostSubject('');
      setDraftPhotos([]);
      setDraftPostFont('normal');
      setShowFontPicker(false);
      setScreenMode('feed');
      setFeedTab('all');
      showToast('success', 'Post published!');
    } catch (err: any) {
      showToast('error', err?.message || 'Failed to publish post.');
    } finally {
      setPublishingPost(false);
    }
  };

  const handleReactPost = async (postId: string, emoji: string) => {
    if (!activeGroup) return;
    setReactPickerPostId(null);
    try {
      const res = await fetch(`/api/community/groups/${encodeURIComponent(activeGroup.id)}/posts/${encodeURIComponent(postId)}/react`, {
        method: 'POST',
        headers: authHeaders,
        body: JSON.stringify({ userId, emoji }),
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok && data.reactions) {
        setPosts((prev) => prev.map((p) => (p.id === postId ? { ...p, reactions: data.reactions } : p)));
      }
    } catch {
      showToast('error', 'Could not add reaction.');
    }
  };

  const handleCopyPost = async (post: CommunityPost) => {
    const copyText = [
      post.subject ? `[${post.subject}]` : '',
      post.details || post.studyingNow || '',
    ]
      .filter(Boolean)
      .join(' ')
      .trim();
    if (!copyText) {
      showToast('error', 'Nothing to copy.');
      return;
    }
    let copied = false;
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(copyText);
        copied = true;
      }
    } catch {
      copied = false;
    }
    if (!copied) {
      try {
        const ta = document.createElement('textarea');
        ta.value = copyText;
        ta.style.position = 'fixed';
        ta.style.opacity = '0';
        document.body.appendChild(ta);
        ta.select();
        copied = document.execCommand('copy');
        document.body.removeChild(ta);
      } catch {
        copied = false;
      }
    }
    if (copied) {
      setCopiedPostId(post.id);
      window.setTimeout(() => {
        setCopiedPostId((cur) => (cur === post.id ? null : cur));
      }, 2000);
      showToast('success', 'Post copied!');
    } else {
      showToast('error', 'Could not copy text.');
    }
  };

  const handleReportPost = async (postId: string) => {
    if (!activeGroup) return;
    setMenuPostId(null);
    try {
      await fetch(`/api/community/groups/${encodeURIComponent(activeGroup.id)}/posts/${encodeURIComponent(postId)}/report`, {
        method: 'POST',
        headers: authHeaders,
        body: JSON.stringify({ userId, userName }),
      });
      showToast('success', 'Post reported to group moderators.');
    } catch {
      showToast('error', 'Report failed.');
    }
  };

  const handleDeletePost = async (postId: string) => {
    if (!activeGroup) return;
    setMenuPostId(null);
    try {
      const res = await fetch(
        `/api/community/groups/${encodeURIComponent(activeGroup.id)}/posts/${encodeURIComponent(postId)}?userId=${encodeURIComponent(userId)}`,
        { method: 'DELETE', headers: authHeaders }
      );
      if (!res.ok) throw new Error('Delete failed.');
      setPosts((prev) => prev.filter((p) => p.id !== postId));
      if (detailPostId === postId) {
        setDetailPostId(null);
        setScreenMode('feed');
      }
      showToast('success', 'Post removed.');
    } catch (err: any) {
      showToast('error', err?.message || 'Delete failed.');
    }
  };

  const handleAddComment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeGroup || !detailPost || !commentText.trim()) return;
    setSendingComment(true);
    try {
      const res = await fetch(
        `/api/community/groups/${encodeURIComponent(activeGroup.id)}/posts/${encodeURIComponent(detailPost.id)}/comments`,
        {
          method: 'POST',
          headers: authHeaders,
          body: JSON.stringify({
            userId,
            userName,
            userPhoto,
            text: commentText.trim(),
            replyToId: replyTargetComment?.id || null,
            replyToName: replyTargetComment?.userName || null,
          }),
        }
      );
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        showToast('error', data.error || 'Could not post comment.');
        if (data.terminated) void fetchGroupData(activeGroup.id, true);
        return;
      }
      setPosts((prev) =>
        prev.map((p) =>
          p.id === detailPost.id ? { ...p, comments: [...(p.comments || []), data.comment] } : p
        )
      );
      setCommentText('');
      setReplyTargetComment(null);
    } catch (err: any) {
      showToast('error', err?.message || 'Failed to comment.');
    } finally {
      setSendingComment(false);
    }
  };

  const handleLikeComment = async (postId: string, commentId: string) => {
    if (!activeGroup) return;
    try {
      const res = await fetch(
        `/api/community/groups/${encodeURIComponent(activeGroup.id)}/posts/${encodeURIComponent(postId)}/comments/${encodeURIComponent(commentId)}/like`,
        { method: 'POST', headers: authHeaders, body: JSON.stringify({ userId }) }
      );
      const data = await res.json().catch(() => ({}));
      if (res.ok && Array.isArray(data.likes)) {
        setPosts((prev) =>
          prev.map((p) =>
            p.id === postId
              ? { ...p, comments: (p.comments || []).map((c) => (c.id === commentId ? { ...c, likes: data.likes } : c)) }
              : p
          )
        );
      }
    } catch {}
  };

  const handleReportComment = async (postId: string, commentId: string) => {
    if (!activeGroup) return;
    try {
      await fetch(
        `/api/community/groups/${encodeURIComponent(activeGroup.id)}/posts/${encodeURIComponent(postId)}/comments/${encodeURIComponent(commentId)}/report`,
        { method: 'POST', headers: authHeaders, body: JSON.stringify({ userId, userName }) }
      );
      showToast('success', 'Comment reported to admin.');
    } catch {}
  };

  const handleDeleteComment = async (postId: string, commentId: string) => {
    if (!activeGroup) return;
    try {
      const res = await fetch(
        `/api/community/groups/${encodeURIComponent(activeGroup.id)}/posts/${encodeURIComponent(postId)}/comments/${encodeURIComponent(commentId)}?userId=${encodeURIComponent(userId)}`,
        { method: 'DELETE', headers: authHeaders }
      );
      if (res.ok) {
        setPosts((prev) =>
          prev.map((p) =>
            p.id === postId ? { ...p, comments: (p.comments || []).filter((c) => c.id !== commentId) } : p
          )
        );
      }
    } catch {}
  };

  const handleToggleSetting = async (patch: Partial<Pick<CommunityGroup, 'chatEnabled' | 'repliesEnabled'>>) => {
    if (!activeGroup) return;
    try {
      const res = await fetch(`/api/community/groups/${encodeURIComponent(activeGroup.id)}`, {
        method: 'PATCH',
        headers: authHeaders,
        body: JSON.stringify(patch),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Failed to update setting.');
      setActiveGroup(data.group);
      setGroups((prev) => prev.map((g) => (g.id === activeGroup.id ? data.group : g)));
      showToast('success', 'Setting updated.');
    } catch (err: any) {
      showToast('error', err?.message || 'Update failed.');
    }
  };

  const handleCreateGroup = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newGroupName.trim()) return;
    setCreatingGroup(true);
    try {
      const res = await fetch('/api/community/groups', {
        method: 'POST',
        headers: authHeaders,
        body: JSON.stringify({
          name: newGroupName.trim(),
          description: newGroupDesc.trim(),
          classLevel: newGroupClass,
          termsAndConditions: newGroupTerms.trim(),
          bannedKeywords: newGroupKeywords,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Could not create group.');
      setNewGroupName('');
      setNewGroupDesc('');
      setNewGroupTerms('');
      setNewGroupKeywords('');
      await fetchGroups();
      if (data.group?.id) setSelectedGroupId(data.group.id);
      setScreenMode('feed');
      showToast('success', 'Group created!');
    } catch (err: any) {
      showToast('error', err?.message || 'Create failed.');
    } finally {
      setCreatingGroup(false);
    }
  };

  const handleSaveRules = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeGroup) return;
    setSavingRules(true);
    try {
      const res = await fetch(`/api/community/groups/${encodeURIComponent(activeGroup.id)}`, {
        method: 'PATCH',
        headers: authHeaders,
        body: JSON.stringify({
          name: editName.trim(),
          description: editDesc.trim(),
          termsAndConditions: editTerms.trim(),
          bannedKeywords: editKeywords,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Could not save rules.');
      setActiveGroup(data.group);
      setGroups((prev) => prev.map((g) => (g.id === activeGroup.id ? data.group : g)));
      showToast('success', 'Rules saved!');
    } catch (err: any) {
      showToast('error', err?.message || 'Save failed.');
    } finally {
      setSavingRules(false);
    }
  };

  const handleDeleteGroup = async () => {
    if (!activeGroup) return;
    try {
      const res = await fetch(`/api/community/groups/${encodeURIComponent(activeGroup.id)}`, {
        method: 'DELETE',
        headers: authHeaders,
      });
      if (!res.ok) throw new Error('Could not delete group.');
      setConfirmDeleteGroup(false);
      setScreenMode('feed');
      await fetchGroups();
      showToast('success', 'Group deleted.');
    } catch (err: any) {
      showToast('error', err?.message || 'Delete failed.');
    }
  };

  const handleAddTimetable = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeGroup || !ttSubject.trim()) return;
    setSavingTt(true);
    try {
      const res = await fetch(`/api/community/groups/${encodeURIComponent(activeGroup.id)}/timetable`, {
        method: 'POST',
        headers: authHeaders,
        body: JSON.stringify({
          userId,
          userName,
          day: ttDay,
          startTime: ttStart,
          endTime: ttEnd,
          subject: ttSubject.trim(),
          topic: ttTopic.trim(),
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Could not save timetable slot.');
      setTimetable((prev) => [...prev, data.entry]);
      setTtSubject('');
      setTtTopic('');
      showToast('success', 'Timetable added!');
    } catch (err: any) {
      showToast('error', err?.message || 'Save failed.');
    } finally {
      setSavingTt(false);
    }
  };

  const handleDeleteTimetable = async (entryId: string) => {
    if (!activeGroup) return;
    try {
      const res = await fetch(
        `/api/community/groups/${encodeURIComponent(activeGroup.id)}/timetable/${encodeURIComponent(entryId)}?userId=${encodeURIComponent(userId)}`,
        { method: 'DELETE', headers: authHeaders }
      );
      if (res.ok) setTimetable((prev) => prev.filter((t) => t.id !== entryId));
    } catch {}
  };

  const handleBlockMember = async (targetUserId: string, targetUserName: string, reason?: string) => {
    if (!activeGroup || !targetUserId.trim()) return;
    try {
      const res = await fetch(`/api/community/groups/${encodeURIComponent(activeGroup.id)}/block`, {
        method: 'POST',
        headers: authHeaders,
        body: JSON.stringify({
          targetUserId: targetUserId.trim(),
          targetUserName: targetUserName.trim() || 'Student',
          reason: reason?.trim() || 'Blocked by moderator',
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok) {
        setActiveGroup(data.group);
        setBlockUserId('');
        setBlockUserName('');
        setBlockReason('');
        showToast('success', `${targetUserName || 'Member'} blocked.`);
      }
    } catch {}
  };

  const handleUnblockMember = async (targetUserId: string) => {
    if (!activeGroup) return;
    try {
      const res = await fetch(`/api/community/groups/${encodeURIComponent(activeGroup.id)}/unblock`, {
        method: 'POST',
        headers: authHeaders,
        body: JSON.stringify({ targetUserId }),
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok) {
        setActiveGroup(data.group);
        showToast('success', 'Member unblocked.');
      }
    } catch {}
  };

  const renderPostCard = (post: CommunityPost, isDetail = false) => {
    const reactions = post.reactions || {};
    const reactionEntries = Object.entries(reactions).filter(([, list]) => Array.isArray(list) && list.length > 0);
    const commentCount = (post.comments || []).length;
    const canDelete = isPrivileged || post.userId === userId;
    const photos = Array.isArray(post.photos) ? post.photos.filter(isSafeDisplayUrl) : [];

    return (
      <article
        key={post.id}
        className={`bg-white dark:bg-slate-900 ${isDetail ? 'border-b border-slate-200 dark:border-slate-800' : ''}`}
      >
        <div className="px-4 sm:px-5 pt-4 pb-3 space-y-3">
          {/* Author Header */}
          <div className="flex items-start justify-between gap-2">
            <div className="flex items-center gap-3 min-w-0">
              <SafeAvatar src={post.userPhoto} name={post.userName} />
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <span className="font-bold text-[15px] text-slate-900 dark:text-white truncate">{post.userName}</span>
                  {post.userRole !== 'student' && (
                    <span className="text-[10px] font-bold uppercase px-1.5 py-0.5 rounded-full bg-indigo-100 text-indigo-700 dark:bg-indigo-500/20 dark:text-indigo-300">
                      {post.userRole}
                    </span>
                  )}
                </div>
                <p className="text-xs text-slate-500 dark:text-slate-400">{formatRelativeTime(post.createdAt)}</p>
              </div>
            </div>

            <div className="relative">
              <button
                type="button"
                onClick={() => setMenuPostId((cur) => (cur === post.id ? null : post.id))}
                className="p-1.5 rounded-full text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                aria-label="Post options"
              >
                <MoreVertical className="w-5 h-5" />
              </button>
              {menuPostId === post.id && (
                <div className="absolute right-0 top-9 z-30 w-44 rounded-xl bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 shadow-xl py-1 text-xs font-semibold">
                  <button
                    type="button"
                    onClick={() => handleReportPost(post.id)}
                    className="w-full px-3.5 py-2.5 text-left flex items-center gap-2 text-amber-700 dark:text-amber-300 hover:bg-slate-50 dark:hover:bg-slate-700 cursor-pointer"
                  >
                    <AlertTriangle className="w-3.5 h-3.5" /> Report Post
                  </button>
                  {canDelete && (
                    <button
                      type="button"
                      onClick={() => handleDeletePost(post.id)}
                      className="w-full px-3.5 py-2.5 text-left flex items-center gap-2 text-rose-600 dark:text-rose-400 hover:bg-slate-50 dark:hover:bg-slate-700 cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" /> Delete Post
                    </button>
                  )}
                  {isPrivileged && post.userRole === 'student' && post.userId !== userId && (
                    <button
                      type="button"
                      onClick={() => {
                        setMenuPostId(null);
                        void handleBlockMember(post.userId, post.userName, 'Blocked from post menu');
                      }}
                      className="w-full px-3.5 py-2.5 text-left flex items-center gap-2 text-rose-700 dark:text-rose-300 hover:bg-slate-50 dark:hover:bg-slate-700 cursor-pointer"
                    >
                      <Ban className="w-3.5 h-3.5" /> Block Member
                    </button>
                  )}
                </div>
              )}
            </div>
          </div>

          {/* Post Content */}
          <div
            onClick={!isDetail ? () => void openPostDetail(post) : undefined}
            className={!isDetail ? 'cursor-pointer' : ''}
          >
            <p className={`text-slate-900 dark:text-slate-100 whitespace-pre-wrap break-words leading-relaxed ${getFontClass(post.fontStyle)}`}>
              {post.details || post.studyingNow}
            </p>
          </div>

          {/* Uploaded Photos Grid (up to 5) */}
          {photos.length > 0 && (
            <div
              className={`grid gap-1.5 pt-1 ${
                photos.length === 1 ? 'grid-cols-1' : photos.length === 2 ? 'grid-cols-2' : 'grid-cols-2 sm:grid-cols-3'
              }`}
            >
              {photos.map((url, idx) => (
                <button
                  key={`${post.id}_img_${idx}`}
                  type="button"
                  onClick={() => setPreviewPhoto(url)}
                  className="overflow-hidden rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-100 dark:bg-slate-800 cursor-pointer"
                >
                  <img
                    src={url}
                    alt={`Attachment ${idx + 1}`}
                    loading="lazy"
                    decoding="async"
                    referrerPolicy="no-referrer"
                    className={`w-full object-cover ${photos.length === 1 ? 'max-h-[380px]' : 'h-40'}`}
                  />
                </button>
              ))}
            </div>
          )}

          {/* Reactions Chips + Views */}
          <div className="flex items-center justify-between gap-2 pt-1">
            <div className="flex flex-wrap items-center gap-1.5 min-h-[26px]">
              {reactionEntries.map(([emoji, users]) => {
                const mine = users.includes(userId);
                return (
                  <button
                    key={emoji}
                    type="button"
                    onClick={() => void handleReactPost(post.id, emoji)}
                    className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-semibold border transition cursor-pointer ${
                      mine
                        ? 'bg-indigo-50 dark:bg-indigo-950/60 border-indigo-300 dark:border-indigo-700 text-indigo-700 dark:text-indigo-200'
                        : 'bg-white dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300'
                    }`}
                  >
                    <span>{emoji}</span>
                    <span>{users.length}</span>
                  </button>
                );
              })}
            </div>
            <span className="inline-flex items-center gap-1 text-xs font-medium text-slate-500 dark:text-slate-400 shrink-0 tabular-nums">
              <Eye className="w-4 h-4" />
              {post.views || 1}
            </span>
          </div>

          {/* Inline Emoji Picker */}
          {reactPickerPostId === post.id && (
            <div className="flex items-center gap-1.5 px-2 py-1.5 rounded-full bg-slate-100 dark:bg-slate-800 w-fit">
              {REACTION_EMOJIS.map((em) => (
                <button
                  key={em}
                  type="button"
                  onClick={() => void handleReactPost(post.id, em)}
                  className="text-lg hover:scale-125 transition px-1 cursor-pointer"
                >
                  {em}
                </button>
              ))}
            </div>
          )}
        </div>

        {/* Hairline Action Bar: React | Comments(N) | Copy */}
        <div className="grid grid-cols-3 border-t border-slate-100 dark:border-slate-800 text-[13px] font-medium text-slate-600 dark:text-slate-300">
          <button
            type="button"
            onClick={() => setReactPickerPostId((cur) => (cur === post.id ? null : post.id))}
            className="h-11 flex items-center justify-center gap-1.5 hover:bg-slate-50 dark:hover:bg-slate-800/60 cursor-pointer"
          >
            <SmilePlus className="w-4 h-4" />
            <span>React</span>
          </button>
          <button
            type="button"
            onClick={() => void openPostDetail(post)}
            className="h-11 flex items-center justify-center gap-1.5 hover:bg-slate-50 dark:hover:bg-slate-800/60 cursor-pointer"
          >
            <MessageSquare className="w-4 h-4" />
            <span>Comments({commentCount})</span>
          </button>
          <button
            type="button"
            onClick={() => void handleCopyPost(post)}
            className="h-11 flex items-center justify-center gap-1.5 hover:bg-slate-50 dark:hover:bg-slate-800/60 cursor-pointer"
          >
            {copiedPostId === post.id ? (
              <>
                <Check className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
                <span className="text-emerald-600 dark:text-emerald-400 font-semibold">Copied</span>
              </>
            ) : (
              <>
                <Copy className="w-4 h-4" />
                <span>Copy</span>
              </>
            )}
          </button>
        </div>
      </article>
    );
  };

  return (
    <div className="fixed inset-0 z-50 bg-[#eceef2] dark:bg-slate-950 flex flex-col overflow-hidden text-slate-900 dark:text-slate-100">
      {/* Inline Top Toast */}
      {toast && (
        <div
          className={`fixed top-16 left-1/2 -translate-x-1/2 z-[90] px-4 py-2 rounded-full text-xs font-bold shadow-lg border ${
            toast.type === 'error'
              ? 'bg-rose-600 text-white border-rose-500'
              : 'bg-slate-900 text-white border-slate-700'
          }`}
        >
          {toast.text}
        </div>
      )}

      {/* Fullscreen Photo Preview */}
      {previewPhoto && (
        <div
          onClick={() => setPreviewPhoto(null)}
          className="fixed inset-0 z-[95] bg-black/92 flex items-center justify-center p-4"
        >
          <button
            type="button"
            onClick={() => setPreviewPhoto(null)}
            className="absolute top-4 right-4 w-10 h-10 rounded-full bg-white/15 text-white flex items-center justify-center cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
          <img
            src={previewPhoto}
            alt="Full preview"
            referrerPolicy="no-referrer"
            className="max-w-full max-h-[88vh] object-contain rounded-xl"
          />
        </div>
      )}

      {/* SLIDE-OVER GROUPS DRAWER (Screenshot 4) */}
      {drawerOpen && (
        <div className="fixed inset-0 z-[80] flex">
          <div onClick={() => setDrawerOpen(false)} className="absolute inset-0 bg-black/40 backdrop-blur-[1px]" />
          <aside className="relative z-10 w-[82vw] max-w-[320px] h-full bg-white dark:bg-slate-900 shadow-2xl flex flex-col">
            <div className="px-5 h-16 border-b border-slate-200 dark:border-slate-800 flex items-center gap-3">
              <div className="w-9 h-9 rounded-full bg-[#1d1d29] dark:bg-indigo-600 text-white flex items-center justify-center shrink-0">
                <GraduationCap className="w-5 h-5" />
              </div>
              <span className="font-extrabold text-lg tracking-tight text-slate-900 dark:text-white">EduNova Community</span>
            </div>

            <div className="px-5 py-3.5 border-b border-slate-100 dark:border-slate-800 flex items-center gap-3 text-sm font-semibold text-slate-700 dark:text-slate-200">
              <User className="w-4 h-4 text-slate-500" />
              <span className="truncate">{userName}</span>
            </div>

            <div className="flex-1 overflow-y-auto p-3 space-y-2.5">
              {loadingGroups ? (
                <p className="text-xs text-slate-500 p-4 text-center">Loading groups...</p>
              ) : (
                groups.map((g) => {
                  const active = g.id === selectedGroupId;
                  return (
                    <button
                      key={g.id}
                      type="button"
                      onClick={() => {
                        setSelectedGroupId(g.id);
                        setScreenMode('feed');
                        setDrawerOpen(false);
                      }}
                      className={`w-full rounded-xl px-4 py-3.5 flex items-center justify-between gap-2 text-left transition cursor-pointer ${
                        active
                          ? 'bg-[#ede9fe] dark:bg-indigo-950/70 text-slate-900 dark:text-white font-bold'
                          : 'bg-[#f7f8fb] dark:bg-slate-800/70 text-slate-800 dark:text-slate-200 font-semibold hover:bg-slate-100 dark:hover:bg-slate-800'
                      }`}
                    >
                      <div className="min-w-0">
                        <div className="text-sm leading-snug line-clamp-2">{g.name}</div>
                        <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 flex items-center gap-1.5">
                          <span>{g.classLevel}</span>
                          {!g.repliesEnabled && <span>· Replies Off</span>}
                        </div>
                      </div>
                      <ChevronDown className="w-4 h-4 text-slate-500 shrink-0" />
                    </button>
                  );
                })
              )}
            </div>

            {isPrivileged && (
              <div className="p-3 border-t border-slate-200 dark:border-slate-800">
                <button
                  type="button"
                  onClick={() => {
                    setDrawerOpen(false);
                    setScreenMode('create_group');
                  }}
                  className="w-full h-11 rounded-xl bg-[#5b4ce2] hover:bg-[#4c3ed1] text-white text-sm font-bold flex items-center justify-center gap-2 cursor-pointer"
                >
                  <Plus className="w-4 h-4" /> Create Group
                </button>
              </div>
            )}
          </aside>
        </div>
      )}

      {/* ================================================================= */}
      {/* SCREEN 1: CREATE COMMUNITY POST (Screenshot 1)                    */}
      {/* ================================================================= */}
      {screenMode === 'create_post' && (
        <div className="flex-1 flex flex-col bg-white dark:bg-slate-900 min-h-0">
          <header className="h-14 px-3 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between shrink-0">
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setScreenMode('feed')}
                className="p-2 rounded-full hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                aria-label="Back"
              >
                <ChevronLeft className="w-6 h-6" />
              </button>
              <h1 className="text-[17px] font-bold">Create Community Post</h1>
            </div>
            <button
              type="button"
              onClick={() => setScreenMode('rules')}
              className="p-2 rounded-full hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
              aria-label="Community rules"
            >
              <Info className="w-5 h-5" />
            </button>
          </header>

          <div className="flex-1 overflow-y-auto px-4 pt-5 pb-28 space-y-4">
            <textarea
              value={draftPostText}
              onChange={(e) => setDraftPostText(e.target.value)}
              placeholder="Write your post, doubt, or what you are studying..."
              rows={5}
              className={`w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 p-3.5 text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-[#5b4ce2] resize-y ${getFontClass(draftPostFont)}`}
            />

            <input
              type="text"
              value={draftPostSubject}
              onChange={(e) => setDraftPostSubject(e.target.value)}
              placeholder="Optional subject tag (e.g., Physics, Maths)"
              className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3.5 py-2.5 text-sm text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-[#5b4ce2]"
            />

            {/* Image + Font Style Toolbar */}
            <div className="flex items-center gap-2.5">
              <input
                ref={photoInputRef}
                type="file"
                accept="image/png,image/jpeg,image/webp,image/gif"
                multiple
                onChange={handlePhotoFilesSelected}
                className="hidden"
              />
              <button
                type="button"
                disabled={uploadingPhoto || draftPhotos.length >= 5}
                onClick={() => photoInputRef.current?.click()}
                className="w-11 h-11 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 flex items-center justify-center text-slate-700 dark:text-slate-200 hover:bg-slate-100 disabled:opacity-50 cursor-pointer"
                title="Upload photos"
              >
                {uploadingPhoto ? <Loader2 className="w-5 h-5 animate-spin" /> : <ImageIcon className="w-5 h-5" />}
              </button>
              <button
                type="button"
                onClick={() => setShowFontPicker((v) => !v)}
                className={`w-11 h-11 rounded-xl border flex items-center justify-center cursor-pointer ${
                  showFontPicker || draftPostFont !== 'normal'
                    ? 'border-[#5b4ce2] bg-indigo-50 dark:bg-indigo-950/60 text-[#5b4ce2] dark:text-indigo-300'
                    : 'border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-700 dark:text-slate-200'
                }`}
                title="Text style"
              >
                <Type className="w-5 h-5" />
              </button>
            </div>

            {showFontPicker && (
              <div className="flex flex-wrap gap-2">
                {FONT_OPTIONS.map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => setDraftPostFont(opt.id)}
                    className={`px-3 py-1.5 rounded-lg text-xs border cursor-pointer ${opt.sampleClass} ${
                      draftPostFont === opt.id
                        ? 'bg-[#5b4ce2] text-white border-[#5b4ce2]'
                        : 'bg-white dark:bg-slate-800 border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            )}

            <p className="text-xs text-slate-500 dark:text-slate-400 flex items-start gap-1.5 leading-relaxed">
              <Info className="w-3.5 h-3.5 mt-0.5 shrink-0" />
              <span>You can upload up to five photos. Each photo size not exceeding 5 MB.</span>
            </p>

            {/* Uploaded Photos Preview */}
            {draftPhotos.length > 0 && (
              <div className="grid grid-cols-3 sm:grid-cols-5 gap-2">
                {draftPhotos.map((url, idx) => (
                  <div key={`draft_p_${idx}`} className="relative rounded-xl overflow-hidden border border-slate-200 dark:border-slate-700 aspect-square bg-slate-100">
                    <img src={url} alt={`Upload ${idx + 1}`} className="w-full h-full object-cover" />
                    <button
                      type="button"
                      onClick={() => setDraftPhotos((prev) => prev.filter((_, i) => i !== idx))}
                      className="absolute top-1 right-1 w-6 h-6 rounded-full bg-black/70 text-white flex items-center justify-center cursor-pointer"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="shrink-0 p-4 pb-safe border-t border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 grid grid-cols-2 gap-3">
            <button
              type="button"
              onClick={() => setScreenMode('feed')}
              className="h-12 rounded-xl border border-slate-300 dark:border-slate-700 font-bold text-sm text-slate-800 dark:text-slate-100 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={publishingPost || (!draftPostText.trim() && draftPhotos.length === 0)}
              onClick={() => void handlePublishPost()}
              className="h-12 rounded-xl bg-[#5b4ce2] hover:bg-[#4c3ed1] disabled:bg-[#cfc8fb] dark:disabled:bg-indigo-900/50 text-white font-bold text-sm cursor-pointer disabled:cursor-not-allowed"
            >
              {publishingPost ? 'Posting...' : 'Add Post'}
            </button>
          </div>
        </div>
      )}

      {/* ================================================================= */}
      {/* SCREEN 2: POST DETAIL (Screenshot 2)                              */}
      {/* ================================================================= */}
      {screenMode === 'post_detail' && detailPost && (
        <div className="flex-1 flex flex-col bg-[#eceef2] dark:bg-slate-950 min-h-0">
          <header className="h-14 px-3 bg-white dark:bg-slate-900 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between shrink-0">
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setScreenMode('feed')}
                className="p-2 rounded-full hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                aria-label="Back to posts"
              >
                <ChevronLeft className="w-6 h-6" />
              </button>
              <h1 className="text-[17px] font-bold">Post Detail</h1>
            </div>
            <button
              type="button"
              onClick={() => setScreenMode('rules')}
              className="p-2 rounded-full hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
            >
              <Info className="w-5 h-5" />
            </button>
          </header>

          <div className="flex-1 overflow-y-auto space-y-2 pb-24">
            {renderPostCard(detailPost, true)}

            <div className="bg-white dark:bg-slate-900 px-4 py-3.5 space-y-3 min-h-[260px]">
              <h2 className="text-sm font-bold text-slate-900 dark:text-white border-b border-slate-100 dark:border-slate-800 pb-2.5">
                Comments({(detailPost.comments || []).length})
              </h2>

              {(detailPost.comments || []).length === 0 ? (
                <p className="text-sm text-slate-400 text-center py-8">No comments yet. Be the first to reply!</p>
              ) : (
                (detailPost.comments || []).map((c) => {
                  const liked = (c.likes || []).includes(userId);
                  return (
                    <div key={c.id} className="flex items-start gap-2.5">
                      <SafeAvatar src={c.userPhoto} name={c.userName} size="sm" />
                      <div className="flex-1 min-w-0 rounded-2xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800/50 px-3.5 py-2.5 space-y-1.5">
                        <div className="flex flex-wrap items-center gap-1.5 text-xs">
                          <span className="font-bold text-slate-900 dark:text-white">{c.userName}</span>
                          <span className="text-slate-400">• {formatRelativeTime(c.createdAt)}</span>
                        </div>
                        {c.replyToName && (
                          <div className="text-[11px] font-semibold text-[#5b4ce2] dark:text-indigo-300">
                            Replying to @{c.replyToName}
                          </div>
                        )}
                        <p className="text-[14.5px] text-slate-800 dark:text-slate-100 break-words whitespace-pre-wrap">{c.text}</p>
                        <div className="flex items-center justify-between pt-1">
                          <div className="flex items-center gap-3 text-xs font-semibold">
                            <button
                              type="button"
                              onClick={() => void handleLikeComment(detailPost.id, c.id)}
                              className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full cursor-pointer ${
                                liked
                                  ? 'bg-[#5b4ce2] text-white'
                                  : 'bg-[#eeeafd] dark:bg-indigo-950/60 text-[#5b4ce2] dark:text-indigo-300'
                              }`}
                            >
                              <ThumbsUp className="w-3 h-3" /> {(c.likes || []).length}
                            </button>
                            {(activeGroup?.repliesEnabled || isPrivileged) && (
                              <button
                                type="button"
                                onClick={() => setReplyTargetComment(c)}
                                className="inline-flex items-center gap-1 text-slate-600 dark:text-slate-300 hover:text-[#5b4ce2] cursor-pointer"
                              >
                                <Reply className="w-3.5 h-3.5" /> Reply
                              </button>
                            )}
                          </div>
                          <div className="flex items-center gap-2">
                            {(isPrivileged || c.userId === userId) && (
                              <button
                                type="button"
                                onClick={() => void handleDeleteComment(detailPost.id, c.id)}
                                className="text-rose-500 p-1 cursor-pointer"
                                title="Delete comment"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => void handleReportComment(detailPost.id, c.id)}
                              className="text-slate-400 hover:text-amber-500 p-1 cursor-pointer"
                              title="Report comment"
                            >
                              <AlertTriangle className="w-4 h-4" />
                            </button>
                          </div>
                        </div>
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </div>

          {/* Pinned Bottom Comment Bar */}
          <form
            onSubmit={handleAddComment}
            className="shrink-0 bg-white dark:bg-slate-900 border-t border-slate-200 dark:border-slate-800 px-3.5 py-2.5 pb-safe space-y-2"
          >
            {replyTargetComment && (
              <div className="flex items-center justify-between text-xs px-3 py-1 rounded-lg bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-200">
                <span>Replying to <strong>@{replyTargetComment.userName}</strong></span>
                <button type="button" onClick={() => setReplyTargetComment(null)} className="cursor-pointer">
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            )}
            <div className="flex items-center gap-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-[#f6f7f9] dark:bg-slate-800 px-3 py-2">
              <input
                type="text"
                value={commentText}
                disabled={sendingComment || Boolean(activeGroup?.isBlockedForMe && !isPrivileged)}
                onChange={(e) => setCommentText(e.target.value)}
                placeholder={
                  activeGroup?.isBlockedForMe && !isPrivileged
                    ? 'You are blocked from commenting'
                    : !activeGroup?.repliesEnabled && !isPrivileged
                      ? 'Replies are currently turned off'
                      : 'Add comment here...'
                }
                className="flex-1 bg-transparent text-sm text-slate-900 dark:text-white focus:outline-none"
              />
              <button
                type="submit"
                disabled={sendingComment || !commentText.trim()}
                className="w-9 h-9 rounded-lg bg-[#5b4ce2] hover:bg-[#4c3ed1] disabled:opacity-40 text-white flex items-center justify-center cursor-pointer shrink-0"
              >
                <Send className="w-4 h-4" />
              </button>
            </div>
          </form>
        </div>
      )}

      {/* ================================================================= */}
      {/* SCREEN 3: RULES / TERMS SCREEN                                    */}
      {/* ================================================================= */}
      {screenMode === 'rules' && activeGroup && (
        <div className="flex-1 flex flex-col bg-white dark:bg-slate-900 min-h-0">
          <header className="h-14 px-3 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between shrink-0">
            <div className="flex items-center gap-2">
              <button type="button" onClick={() => setScreenMode('feed')} className="p-2 rounded-full hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer">
                <ChevronLeft className="w-6 h-6" />
              </button>
              <h1 className="text-[17px] font-bold">Rules & Terms</h1>
            </div>
          </header>
          <div className="flex-1 overflow-y-auto p-4 sm:p-6 max-w-2xl mx-auto w-full space-y-5">
            <div className="rounded-2xl bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800 p-4 space-y-2.5">
              <div className="flex items-center gap-2 font-extrabold text-amber-900 dark:text-amber-200">
                <ShieldCheck className="w-5 h-5" /> Group Terms & Conditions
              </div>
              <p className="text-sm whitespace-pre-wrap text-amber-900 dark:text-amber-100 leading-relaxed">{activeGroup.termsAndConditions}</p>
              {!isPrivileged && !activeGroup.hasAcceptedTermsForMe && !activeGroup.isBlockedForMe && (
                <button
                  type="button"
                  onClick={() => void handleAcceptTerms()}
                  className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-amber-600 text-white text-xs font-bold cursor-pointer"
                >
                  <CheckCircle2 className="w-4 h-4" /> I Agree & Accept
                </button>
              )}
            </div>

            {isPrivileged && (
              <form onSubmit={handleSaveRules} className="space-y-3 rounded-2xl border border-slate-200 dark:border-slate-700 p-4">
                <h2 className="text-sm font-extrabold">Admin Group Settings</h2>
                <input
                  type="text"
                  value={editName}
                  onChange={(e) => setEditName(e.target.value)}
                  placeholder="Group Name"
                  className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 py-2 text-sm"
                />
                <input
                  type="text"
                  value={editDesc}
                  onChange={(e) => setEditDesc(e.target.value)}
                  placeholder="Description"
                  className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 py-2 text-sm"
                />
                <textarea
                  rows={5}
                  value={editTerms}
                  onChange={(e) => setEditTerms(e.target.value)}
                  className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 py-2 text-sm"
                />
                <input
                  type="text"
                  value={editKeywords}
                  onChange={(e) => setEditKeywords(e.target.value)}
                  placeholder="Extra banned words (comma separated)"
                  className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 py-2 text-sm"
                />
                <div className="flex items-center justify-between pt-1">
                  <button
                    type="submit"
                    disabled={savingRules}
                    className="px-5 py-2.5 rounded-xl bg-[#5b4ce2] text-white text-xs font-bold cursor-pointer"
                  >
                    {savingRules ? 'Saving...' : 'Save Rules'}
                  </button>
                  {isAdmin &&
                    (confirmDeleteGroup ? (
                      <div className="flex items-center gap-2 text-xs">
                        <span className="font-bold text-rose-600">Delete group?</span>
                        <button type="button" onClick={() => void handleDeleteGroup()} className="px-2.5 py-1 rounded-lg bg-rose-600 text-white font-bold cursor-pointer">Yes</button>
                        <button type="button" onClick={() => setConfirmDeleteGroup(false)} className="px-2.5 py-1 rounded-lg bg-slate-200 dark:bg-slate-700 font-bold cursor-pointer">No</button>
                      </div>
                    ) : (
                      <button type="button" onClick={() => setConfirmDeleteGroup(true)} className="text-xs font-bold text-rose-600 cursor-pointer">Delete Group</button>
                    ))}
                </div>
              </form>
            )}
          </div>
        </div>
      )}

      {/* ================================================================= */}
      {/* SCREEN 4: MODERATION SCREEN (Admin / Teacher)                     */}
      {/* ================================================================= */}
      {screenMode === 'moderation' && isPrivileged && activeGroup && (
        <div className="flex-1 flex flex-col bg-white dark:bg-slate-900 min-h-0">
          <header className="h-14 px-3 border-b border-slate-200 dark:border-slate-800 flex items-center gap-2 shrink-0">
            <button type="button" onClick={() => setScreenMode('feed')} className="p-2 rounded-full hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer">
              <ChevronLeft className="w-6 h-6" />
            </button>
            <h1 className="text-[17px] font-bold">Moderation & Blocked Members</h1>
          </header>
          <div className="flex-1 overflow-y-auto p-4 sm:p-6 max-w-3xl mx-auto w-full space-y-5">
            <form
              onSubmit={(e) => {
                e.preventDefault();
                void handleBlockMember(blockUserId, blockUserName, blockReason);
              }}
              className="rounded-2xl border border-slate-200 dark:border-slate-700 p-4 space-y-3"
            >
              <h2 className="text-sm font-extrabold">Block Member</h2>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                <input required value={blockUserId} onChange={(e) => setBlockUserId(e.target.value)} placeholder="User ID" className="rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 py-2 text-xs" />
                <input value={blockUserName} onChange={(e) => setBlockUserName(e.target.value)} placeholder="Name" className="rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 py-2 text-xs" />
                <input value={blockReason} onChange={(e) => setBlockReason(e.target.value)} placeholder="Reason" className="rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 py-2 text-xs" />
              </div>
              <button type="submit" className="px-4 py-2 rounded-xl bg-rose-600 text-white text-xs font-bold cursor-pointer">Block</button>
            </form>

            <div className="space-y-2">
              <h3 className="text-sm font-extrabold">Blocked Members ({activeGroup.blockedMembers.length})</h3>
              {activeGroup.blockedMembers.length === 0 ? (
                <p className="text-xs text-slate-400">No blocked members.</p>
              ) : (
                activeGroup.blockedMembers.map((b) => (
                  <div key={b.userId} className="rounded-xl border border-rose-200 dark:border-rose-900 bg-rose-50 dark:bg-rose-950/30 p-3 flex items-center justify-between gap-2 text-xs">
                    <div>
                      <div className="font-bold">{b.userName} ({b.userId})</div>
                      <div className="text-rose-700 dark:text-rose-300">{b.reason}</div>
                    </div>
                    <button type="button" onClick={() => void handleUnblockMember(b.userId)} className="px-3 py-1.5 rounded-lg bg-white dark:bg-slate-800 border font-bold inline-flex items-center gap-1 cursor-pointer">
                      <RotateCcw className="w-3 h-3" /> Unblock
                    </button>
                  </div>
                ))
              )}
            </div>

            <div className="space-y-2">
              <h3 className="text-sm font-extrabold">Violation & Report Log ({violations.length})</h3>
              {violations.length === 0 ? (
                <p className="text-xs text-slate-400">No violations recorded.</p>
              ) : (
                violations.map((v) => (
                  <div key={v.id} className="rounded-xl border border-slate-200 dark:border-slate-700 p-3 text-xs space-y-1">
                    <div className="flex items-center justify-between font-bold">
                      <span>{v.userName} ({v.userRole})</span>
                      <span className="text-[10px] text-slate-400">{formatRelativeTime(v.createdAt)}</span>
                    </div>
                    <div className="text-rose-600 font-semibold">{v.matchedTerm}</div>
                    <div className="text-slate-600 dark:text-slate-300 italic">"{v.excerpt}"</div>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}

      {/* ================================================================= */}
      {/* SCREEN 5: CREATE GROUP (Admin / Teacher)                          */}
      {/* ================================================================= */}
      {screenMode === 'create_group' && isPrivileged && (
        <div className="flex-1 flex flex-col bg-white dark:bg-slate-900 min-h-0">
          <header className="h-14 px-3 border-b border-slate-200 dark:border-slate-800 flex items-center gap-2 shrink-0">
            <button type="button" onClick={() => setScreenMode('feed')} className="p-2 rounded-full hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer">
              <ChevronLeft className="w-6 h-6" />
            </button>
            <h1 className="text-[17px] font-bold">Create Community Group</h1>
          </header>
          <form onSubmit={handleCreateGroup} className="flex-1 overflow-y-auto p-4 sm:p-6 max-w-2xl mx-auto w-full space-y-4">
            <input required value={newGroupName} onChange={(e) => setNewGroupName(e.target.value)} placeholder="Group Name" className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3.5 py-3 text-sm" />
            <select value={newGroupClass} onChange={(e) => setNewGroupClass(e.target.value)} className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3.5 py-3 text-sm">
              {CLASS_OPTIONS.map((c) => <option key={c} value={c}>{c}</option>)}
            </select>
            <input value={newGroupDesc} onChange={(e) => setNewGroupDesc(e.target.value)} placeholder="Description" className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3.5 py-3 text-sm" />
            <textarea rows={4} value={newGroupTerms} onChange={(e) => setNewGroupTerms(e.target.value)} placeholder="Terms & Conditions (optional)" className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3.5 py-3 text-sm" />
            <input value={newGroupKeywords} onChange={(e) => setNewGroupKeywords(e.target.value)} placeholder="Extra blocked words (comma separated)" className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3.5 py-3 text-sm" />
            <button type="submit" disabled={creatingGroup} className="w-full h-12 rounded-xl bg-[#5b4ce2] text-white font-bold text-sm cursor-pointer">
              {creatingGroup ? 'Creating...' : 'Create Group'}
            </button>
          </form>
        </div>
      )}

      {/* ================================================================= */}
      {/* MAIN FULL-SCREEN COMMUNITY FEED & CHAT (Screenshot 3)             */}
      {/* ================================================================= */}
      {screenMode === 'feed' && (
        <>
          {/* Sticky Top Bar */}
          <header className="h-14 px-2.5 sm:px-4 bg-white dark:bg-slate-900 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2 shrink-0">
            <div className="flex items-center gap-2 min-w-0">
              <button
                type="button"
                onClick={() => setDrawerOpen(true)}
                className="p-2 rounded-full text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer shrink-0"
                aria-label="Open groups drawer"
              >
                <Menu className="w-6 h-6" />
              </button>
              <div className="min-w-0">
                <h1 className="text-[16px] font-extrabold text-slate-900 dark:text-white truncate leading-tight">
                  Student Discussion
                </h1>
                <p className="text-[11.5px] text-slate-500 dark:text-slate-400 truncate leading-tight">
                  {activeGroup ? `${activeGroup.name}` : 'Loading...'}
                </p>
              </div>
            </div>

            <div className="flex items-center gap-1 shrink-0">
              <button
                type="button"
                onClick={() => setScreenMode(isPrivileged ? 'moderation' : 'rules')}
                className="relative p-2 rounded-full text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                title={isPrivileged ? 'Moderation alerts' : 'Group rules'}
              >
                <Bell className="w-5 h-5" />
                {isPrivileged && violations.length > 0 && (
                  <span className="absolute top-1.5 right-1.5 w-2 h-2 rounded-full bg-rose-500" />
                )}
              </button>
              {onClose && (
                <button
                  type="button"
                  onClick={onClose}
                  className="p-2 rounded-full text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                  title="Close community"
                >
                  <X className="w-5 h-5" />
                </button>
              )}
            </div>
          </header>

          {/* Underline Tab Bar (All Posts | My Posts | Timetable) */}
          <nav className="bg-white dark:bg-slate-900 border-b border-slate-200 dark:border-slate-800 px-3 flex items-center gap-5 overflow-x-auto scrollbar-none shrink-0">
            {(
              [
                { id: 'all', label: 'All Posts' },
                { id: 'mine', label: 'My Posts' },
                { id: 'timetable', label: 'Timetable' },
              ] as Array<{ id: FeedTab; label: string }>
            ).map((t) => {
              const active = feedTab === t.id;
              return (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setFeedTab(t.id)}
                  className={`relative py-3 text-sm whitespace-nowrap cursor-pointer transition ${
                    active
                      ? 'font-bold text-[#5b4ce2] dark:text-indigo-300'
                      : 'font-medium text-slate-600 dark:text-slate-400'
                  }`}
                >
                  {t.label}
                  {active && <span className="absolute left-0 right-0 bottom-0 h-[3px] rounded-t-full bg-[#5b4ce2]" />}
                </button>
              );
            })}
          </nav>

          {/* Slim Admin Controls Strip */}
          {isPrivileged && activeGroup && (
            <div className="bg-indigo-50/70 dark:bg-indigo-950/30 border-b border-indigo-100 dark:border-indigo-900/50 px-3 py-1.5 flex items-center gap-2 overflow-x-auto scrollbar-none shrink-0 text-[11px] font-bold">
              <button
                type="button"
                onClick={() => void handleToggleSetting({ repliesEnabled: !activeGroup.repliesEnabled })}
                className={`px-2.5 py-1 rounded-lg inline-flex items-center gap-1 whitespace-nowrap cursor-pointer ${
                  activeGroup.repliesEnabled ? 'bg-blue-100 text-blue-800 dark:bg-blue-900/40 dark:text-blue-300' : 'bg-slate-200 text-slate-700'
                }`}
              >
                <Reply className="w-3 h-3" />
                Replies {activeGroup.repliesEnabled ? 'ON' : 'OFF'}
              </button>
              <button
                type="button"
                onClick={() => setScreenMode('rules')}
                className="px-2.5 py-1 rounded-lg bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 whitespace-nowrap cursor-pointer"
              >
                Rules
              </button>
              <button
                type="button"
                onClick={() => setScreenMode('moderation')}
                className="px-2.5 py-1 rounded-lg bg-white dark:bg-slate-800 text-rose-700 dark:text-rose-300 whitespace-nowrap inline-flex items-center gap-1 cursor-pointer"
              >
                <ShieldAlert className="w-3 h-3" /> Moderation ({violations.length + activeGroup.blockedMembers.length})
              </button>
            </div>
          )}

          {/* FEED BODY (All Posts / My Posts) */}
          {(feedTab === 'all' || feedTab === 'mine') && (
            <div className="flex-1 overflow-y-auto pb-24">
              {loadingWorkspace ? (
                <div className="flex items-center justify-center py-16 text-sm text-slate-500 gap-2">
                  <Loader2 className="w-4 h-4 animate-spin" /> Loading discussion...
                </div>
              ) : visiblePosts.length === 0 ? (
                <div className="text-center py-16 px-6 text-slate-500 space-y-2">
                  <MessageSquare className="w-10 h-10 mx-auto text-slate-300" />
                  <p className="font-bold text-sm">No posts yet</p>
                  <p className="text-xs">Tap the + button below to add a post or photo.</p>
                </div>
              ) : (
                <div className="space-y-2 max-w-3xl mx-auto w-full">
                  {visiblePosts.map((p) => renderPostCard(p, false))}
                </div>
              )}

              {/* Floating Purple + Button (Screenshot 3) */}
              {!activeGroup?.isBlockedForMe && (
                <button
                  type="button"
                  onClick={() => {
                    if (!isPrivileged && activeGroup && !activeGroup.hasAcceptedTermsForMe) {
                      setScreenMode('rules');
                      showToast('error', 'Please accept group Terms & Conditions first.');
                      return;
                    }
                    setScreenMode('create_post');
                  }}
                  className="fixed right-5 bottom-6 z-40 w-14 h-14 rounded-full bg-[#5b4ce2] hover:bg-[#4c3ed1] text-white shadow-[0_10px_25px_-5px_rgba(91,76,226,0.55)] flex items-center justify-center cursor-pointer active:scale-95 transition"
                  aria-label="Create community post"
                >
                  <Plus className="w-7 h-7" />
                </button>
              )}
            </div>
          )}

          {/* TIMETABLE TAB */}
          {feedTab === 'timetable' && activeGroup && (
            <div className="flex-1 overflow-y-auto p-4 space-y-4 max-w-3xl mx-auto w-full pb-12">
              {!activeGroup.isBlockedForMe && (
                <form onSubmit={handleAddTimetable} className="bg-white dark:bg-slate-900 rounded-2xl p-4 border border-slate-200 dark:border-slate-800 space-y-3">
                  <h2 className="text-sm font-extrabold flex items-center gap-2"><CalendarClock className="w-4 h-4 text-[#5b4ce2]" /> Add Study Timetable</h2>
                  <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
                    <select value={ttDay} onChange={(e) => setTtDay(e.target.value)} className="rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-2.5 py-2 text-xs">
                      {DAYS_OF_WEEK.map((d) => <option key={d} value={d}>{d}</option>)}
                    </select>
                    <input type="time" value={ttStart} onChange={(e) => setTtStart(e.target.value)} className="rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-2.5 py-2 text-xs" />
                    <input type="time" value={ttEnd} onChange={(e) => setTtEnd(e.target.value)} className="rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-2.5 py-2 text-xs" />
                    <input required value={ttSubject} onChange={(e) => setTtSubject(e.target.value)} placeholder="Subject" className="rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-2.5 py-2 text-xs" />
                    <input value={ttTopic} onChange={(e) => setTtTopic(e.target.value)} placeholder="Topic" className="rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-2.5 py-2 text-xs col-span-2 sm:col-span-1" />
                  </div>
                  <button type="submit" disabled={savingTt} className="px-4 py-2 rounded-xl bg-[#5b4ce2] text-white text-xs font-bold cursor-pointer">
                    {savingTt ? 'Adding...' : 'Add Slot'}
                  </button>
                </form>
              )}
              <div className="space-y-2.5">
                {DAYS_OF_WEEK.map((day) => {
                  const slots = groupedTimetable[day] || [];
                  if (slots.length === 0) return null;
                  return (
                    <div key={day} className="bg-white dark:bg-slate-900 rounded-2xl p-4 border border-slate-200 dark:border-slate-800 space-y-2">
                      <h3 className="text-xs font-extrabold uppercase tracking-wider text-[#5b4ce2] dark:text-indigo-300">{day}</h3>
                      {slots.map((s) => (
                        <div key={s.id} className="flex items-start justify-between gap-2 text-xs border-t border-slate-100 dark:border-slate-800 pt-2">
                          <div>
                            <div className="font-bold">{s.startTime} – {s.endTime} · {s.subject}</div>
                            {s.topic && <div className="text-slate-600 dark:text-slate-300">{s.topic}</div>}
                            <div className="text-[10px] text-slate-400">By {s.userName}</div>
                          </div>
                          {(isPrivileged || s.userId === userId) && (
                            <button type="button" onClick={() => void handleDeleteTimetable(s.id)} className="text-rose-500 cursor-pointer"><Trash2 className="w-3.5 h-3.5" /></button>
                          )}
                        </div>
                      ))}
                    </div>
                  );
                })}
                {timetable.length === 0 && (
                  <p className="text-center text-sm text-slate-400 py-8">No study timetable slots added yet.</p>
                )}
              </div>
            </div>
          )}
        </>
      )}
    </div>
  );
};
