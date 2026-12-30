export type UserRole = 'student' | 'teacher' | 'admin';

export interface UserBadge {
  id: string;
  title: string;
  description: string;
  category: 'doubts' | 'flashcards' | 'quiz' | 'streak' | 'materials' | 'tutor';
  icon: string;
  milestoneReq: number;
  currentProgress: number;
  unlocked: boolean;
  earnedAt?: string;
  tier: 'bronze' | 'silver' | 'gold' | 'platinum';
  xpReward: number;
}

export interface EarnedBadgeRecord {
  badgeId: string;
  earnedAt: string;
}

export interface DailyStudyStat {
  day: string;
  date: string;
  studyMinutes: number;
  doubtsSolved: number;
  flashcardsCount: number;
  quizScoreAvg: number;
}

export interface UserProfile {
  id: string;
  email: string;
  displayName: string;
  photoURL?: string;
  role: UserRole;
  grade?: string; // e.g., 'Class 9', 'Class 10', 'Class 11', 'Class 12'
  stream?: 'PCM' | 'PCB' | 'PCMB' | string;
  onboarded?: boolean;
  subjects?: string[]; // for teachers: ['physics', 'chemistry', 'biology', 'mathematics']
  activeAssignmentId?: string | null;
  assignedSubjects?: string[];
  assignmentPermissionStatus?: 'active' | 'unassigned' | 'suspended' | 'revoked' | 'expired';
  bio?: string;
  badges?: string[]; // IDs of unlocked badges
  earnedBadges?: EarnedBadgeRecord[];
  nameChangeDates?: string[]; // ISO timestamps for annual limit tracking (max 2/year)
  classChangeDates?: string[]; // ISO timestamps for annual limit tracking (max 2/year)
  createdAt: string;
}

export type DoubtStatus = 'pending' | 'accepted' | 'solving' | 'solved' | 'closed';

export interface Doubt {
  id: string;
  studentId: string;
  studentName: string;
  studentPhoto?: string;
  teacherId?: string | null;
  teacherName?: string | null;
  subjectId: string;
  subjectName: string;
  classLevel?: string;
  classLevels?: string[];
  stream?: 'PCM' | 'PCB' | 'PCMB' | string | null;
  batchId?: string;
  chapterTitle: string;
  topicTitle?: string;
  title?: string;
  questionText: string;
  questionImageUrl?: string | null;
  status: DoubtStatus;
  assignmentStatus?: 'assigned' | 'unassigned_queue';
  assignedTeacherIds?: string[];
  helpful?: boolean | null;
  createdAt: string;
  acceptedAt?: string | null;
  solvedAt?: string | null;
  studentDeleted?: boolean; // When true, hidden from student view
  studentDeletedAt?: string | null;
  teacherDeleted?: boolean; // When true, hidden from teacher view
  teacherDeletedAt?: string | null;
  adminDeleted?: boolean;
  deletedAt?: string | null;
  fullyDeletedAt?: string | null; // Set when deleted from all relevant ends; auto-purged within 24h
}

export interface Solution {
  id: string;
  doubtId: string;
  teacherId: string;
  teacherName: string;
  text: string;
  videoUrl?: string | null;
  videoDuration?: number; // seconds
  createdAt: string;
}

export interface Flashcard {
  id: string;
  userId: string;
  question: string;
  answer: string;
  concept: string;
  difficulty: 'Easy' | 'Medium' | 'Hard';
  subject: string;
  chapter: string;
  status: 'review' | 'known' | 'bookmarked';
  createdAt: string;
  isCalculation?: boolean;
  stepByStepCalculation?: string[];
}

export interface QuizQuestion {
  question: string;
  options: string[];
  correctOption: number; // 0-indexed
  explanation: string;
}

export interface Quiz {
  id: string;
  title: string;
  subject: string;
  chapter: string;
  subjectFolderId?: string;
  chapterFolderId?: string;
  category?: 'dpp' | 'test';
  classLevel?: string;
  durationMinutes?: number;
  source?: 'ai' | 'teacher';
  createdBy?: string;
  attachmentUrl?: string;
  attachmentName?: string;
  description?: string;
  questions: QuizQuestion[];
  createdAt: string;
  isCalculation?: boolean;
}

export interface QuizAttempt {
  id: string;
  quizId: string;
  quizTitle: string;
  userId: string;
  score: number;
  total: number;
  answers: number[];
  completedAt: string;
}

export interface SubjectFolder {
  id: string;
  name: string;
  classLevels: string[]; // e.g., ['Class 11', 'Class 12'] or ['All Classes']
  description?: string;
  imageUrl?: string;
  order?: number;
  createdBy?: string;
  createdAt: string;
  updatedAt?: string;
}

export interface ChapterFolder {
  id: string;
  subjectFolderId: string;
  subjectName: string;
  name: string;
  description?: string;
  imageUrl?: string;
  order?: number;
  createdBy?: string;
  createdAt: string;
  updatedAt?: string;
}

export type MaterialCategory = 'lecture' | 'note' | 'dpp' | 'dpp_solution' | 'test';

export interface StudyMaterial {
  id: string;
  title: string;
  subject: string;
  chapter: string;
  topic: string;
  subjectFolderId?: string;
  chapterFolderId?: string;
  category?: MaterialCategory;
  classLevels?: string[];
  type: 'note' | 'pdf' | 'formula' | 'diagram' | '3d-model';
  content: string;
  fileUrl?: string;
  fileName?: string;
  fileSizeBytes?: number;
  videoUrl?: string;
  summary?: string;
  tags?: string[];
  createdAt: string;
}

export interface NotificationItem {
  id: string;
  userId: string;
  type:
    | 'doubt_received'
    | 'doubt_accepted'
    | 'doubt_solved'
    | 'new_material'
    | 'quiz_completed'
    | 'assignment_created'
    | 'assignment_updated'
    | 'assignment_suspended'
    | 'assignment_revoked'
    | 'class_scheduled'
    | 'class_rescheduled'
    | 'class_cancelled'
    | 'unassigned_doubt';
  title: string;
  message: string;
  relatedId?: string;
  subjectId?: string;
  classLevel?: string;
  batchId?: string;
  read: boolean;
  createdAt: string;
}

export interface BookmarkItem {
  id: string;
  userId: string;
  itemType: 'doubt' | 'material' | 'flashcard' | 'quiz';
  itemId: string;
  title: string;
  snippet: string;
  createdAt: string;
}

export interface ActivityItem {
  id: string;
  userId: string;
  action: string;
  details: string;
  createdAt: string;
}

export interface SubjectInfo {
  id: string;
  name: string;
  icon: string;
  color: string;
  chapters: string[];
}

export interface TopicItem {
  id: string;
  subjectId: string;
  subjectName: string;
  chapterTitle: string;
  title: string;
  description?: string;
  createdAt: string;
}

export type TabType = 'home' | 'live' | 'learn' | 'doubts' | 'community' | 'ai' | 'profile';

export interface CommunityBlockedMember {
  userId: string;
  userName: string;
  reason: string;
  blockedBy: string;
  blockedAt: string;
  autoTerminated: boolean;
}

export interface CommunityGroup {
  id: string;
  name: string;
  description: string;
  classLevel: string; // 'All Classes' | 'Class 9' | ...
  termsAndConditions: string;
  chatEnabled: boolean;
  bannedKeywords: string[];
  createdBy: string;
  createdByName: string;
  createdAt: string;
  updatedAt: string;
  blockedMembers: CommunityBlockedMember[];
  acceptedTermsBy: string[];
  messageCount?: number;
  postCount?: number;
  timetableCount?: number;
  violationCount?: number;
  isBlockedForMe?: boolean;
  blockedReasonForMe?: string | null;
  hasAcceptedTermsForMe?: boolean;
}

export interface CommunityMessage {
  id: string;
  groupId: string;
  userId: string;
  userName: string;
  userRole: UserRole;
  userPhoto?: string | null;
  text: string;
  replyToId?: string | null;
  replyToName?: string | null;
  replyToText?: string | null;
  classLevel?: string;
  createdAt: string;
}

export type CommunityFontStyle = 'normal' | 'serif_italic' | 'bold' | 'mono';

export interface CommunityComment {
  id: string;
  userId: string;
  userName: string;
  userRole: UserRole;
  userPhoto?: string | null;
  text: string;
  replyToId?: string | null;
  replyToName?: string | null;
  likes: string[];
  reportedBy: string[];
  createdAt: string;
}

export interface CommunityPost {
  id: string;
  groupId: string;
  userId: string;
  userName: string;
  userRole: UserRole;
  userPhoto?: string | null;
  subject: string;
  studyingNow: string;
  details: string;
  fontStyle?: CommunityFontStyle;
  photos?: string[];
  reactions?: Record<string, string[]>;
  views?: number;
  comments?: CommunityComment[];
  reportedBy?: string[];
  classLevel?: string;
  createdAt: string;
}

export interface CommunityTimetableEntry {
  id: string;
  groupId: string;
  userId: string;
  userName: string;
  day: string;
  startTime: string;
  endTime: string;
  subject: string;
  topic: string;
  classLevel?: string;
  createdAt: string;
}

export interface CommunityViolation {
  id: string;
  groupId: string;
  userId: string;
  userName: string;
  userRole: UserRole;
  excerpt: string;
  matchedTerm: string;
  actionTaken: 'auto_blocked';
  createdAt: string;
}

export interface MistakeItem {
  id: string;
  userId?: string;
  quizId?: string;
  subject?: string;
  chapter?: string;
  topic?: string;
  concept?: string;
  question: string;
  studentAnswer?: string;
  selectedAnswer?: string;
  correctAnswer?: string;
  explanation?: string;
  diagnosis?: string;
  resolved?: boolean;
  createdAt: string;
}

export type LiveClassStatus = 'SCHEDULED' | 'LIVE' | 'ENDED' | 'PROCESSING' | 'AVAILABLE' | 'CANCELLED';
export type RecordingStatus = 'NOT_STARTED' | 'RECORDING' | 'STOPPED' | 'PROCESSING' | 'READY' | 'PUBLISHED' | 'FAILED';
export type LiveClassType = 'Regular Lecture' | 'Doubt Session' | 'Revision Class' | 'Test Discussion' | 'Special Lecture';
export type StudentAccessScope = 'all' | 'batch' | 'class_group';

export interface LiveClass {
  id: string;
  title: string;
  description: string;
  teacherId: string;
  teacherName: string;
  teacherAvatar?: string | null;
  posterUrl?: string | null;
  classLevel: string; // 'Class 9' | 'Class 10' | 'Class 11' | 'Class 12'
  stream?: 'PCM' | 'PCB' | 'PCMB' | null;
  batchId: string;
  subjectId: string;
  subjectName: string;
  subjectFolderId?: string;
  chapterId?: string;
  chapterFolderId?: string;
  chapterTitle?: string;
  scheduledDate: string;
  scheduledStartAt: string;
  scheduledEndAt?: string;
  expectedDurationMinutes: number;
  classType: LiveClassType;
  recordingPreference: 'record' | 'no_record';
  studentAccess: StudentAccessScope;
  status: LiveClassStatus;
  mediaRoomId: string;
  recordingStatus: RecordingStatus;
  recordingUrl?: string;
  recordingDurationSeconds?: number;
  publishedAt?: string;
  actualStartedAt?: string;
  actualEndedAt?: string;
  chatDisabled?: boolean;
  reactionsEnabled?: boolean;
  questionsEnabled?: boolean;
  slowModeSeconds?: number;
  isPaused?: boolean;
  entryLocked?: boolean;
  hideStudentNameInQuestion?: boolean;
  chatMutedUserIds?: string[];
  presentedQuestion?: LiveQuestion | null;
  spotlightUserId?: string | null;
  spotlightUserName?: string | null;
  spotlightPhotoURL?: string | null;
  stageLayout?: 'teacher' | 'split' | 'student';
  stageLocked?: boolean;
  dvrEnabled?: boolean;
  stageAllowedUserIds?: string[];
  allowStudentCamera?: boolean;
  allowStudentMic?: boolean;
  notesText?: string;
  createdAt: string;
  updatedAt: string;
}

export type LiveConnectionState = 'EXCELLENT' | 'GOOD' | 'POOR' | 'RECONNECTING' | 'DISCONNECTED';
export type VideoQualityPreset = 'auto' | 'audio-board' | '720p' | '480p' | '360p' | '240p';
export type TeachingMode = 'camera' | 'whiteboard' | 'screen' | 'presentation' | 'audio-only';

export type WhiteboardTool =
  | 'select'
  | 'lasso'
  | 'pen'
  | 'pencil'
  | 'calligraphy'
  | 'fountain'
  | 'finePen'
  | 'thickPen'
  | 'marker'
  | 'brush'
  | 'magicPen'
  | 'shapePen'
  | 'highlighter'
  | 'eraser'
  | 'areaEraser'
  | 'laser'
  | 'eyedropper'
  | 'compass'
  // Basic Shapes (18)
  | 'point'
  | 'line'
  | 'lineSegment'
  | 'ray'
  | 'dashedLine'
  | 'arrow'
  | 'doubleArrow'
  | 'rect'
  | 'square'
  | 'roundedRect'
  | 'circle'
  | 'semicircle'
  | 'quarterCircle'
  | 'ellipse'
  | 'triangle'
  | 'equilateralTriangle'
  | 'isoscelesTriangle'
  | 'scaleneTriangle'
  | 'rightTriangle'
  // Polygons (13)
  | 'pentagon'
  | 'hexagon'
  | 'heptagon'
  | 'octagon'
  | 'nonagon'
  | 'decagon'
  | 'irregularPolygon'
  | 'diamond'
  | 'parallelogram'
  | 'trapezium'
  | 'kite'
  | 'star'
  | 'freeformShape'
  // Advanced Geometry
  | 'arc'
  | 'chord'
  | 'sector'
  | 'circularSegment'
  | 'tangent'
  | 'secant'
  | 'parallelLines'
  | 'perpendicularLines'
  | 'angleBisector'
  | 'perpendicularBisector'
  | 'midpoint'
  | 'axes'
  | 'coordinatePlane'
  | 'numberLine'
  | 'vennDiagram'
  | 'parabola'
  | 'sineWave'
  // 3D Geometry (9)
  | 'cube'
  | 'cuboid'
  | 'sphere'
  | 'cylinder'
  | 'cone'
  | 'pyramid'
  | 'prism'
  | 'hemisphere'
  | 'tetrahedron'
  // Content
  | 'text'
  | 'note'
  | 'pan';

export type WhiteboardBackground =
  | 'blank'
  | 'grid'
  | 'dotted'
  | 'graph'
  | 'ruled'
  | 'chalk'
  | 'greenboard'
  | 'blackboard'
  | 'sepia'
  | 'isometric'
  | 'coordinate'
  | 'custom';

export interface WhiteboardPoint {
  x: number;
  y: number;
}

export interface WhiteboardLayer {
  id: string;
  name: string;
  visible: boolean;
  locked: boolean;
}

export interface WhiteboardElement {
  id: string;
  tool: Exclude<WhiteboardTool, 'pan' | 'laser' | 'select' | 'eyedropper' | 'lasso'> | 'image';
  color: string;
  width: number;
  opacity?: number;
  filled?: boolean;
  fillStyle?: 'none' | 'tint' | 'solid';
  fillColor?: string;
  strokeStyle?: 'solid' | 'dashed' | 'dotted' | 'spray' | 'rainbow';
  strokeGradient?: string; // optional secondary gradient color
  smoothness?: number; // 0-1
  pressureSensitive?: boolean;
  flipX?: boolean;
  flipY?: boolean;
  rotation?: number; // degrees
  noteColor?: string;
  frameBg?: string;
  pageLabel?: string;
  points?: WhiteboardPoint[];
  x1?: number;
  y1?: number;
  x2?: number;
  y2?: number;
  text?: string;
  fontSize?: number;
  fontFamily?: string;
  fontWeight?: 'normal' | 'bold';
  fontStyle?: 'normal' | 'italic';
  textUnderline?: boolean;
  textAlign?: 'left' | 'center' | 'right';
  textBg?: string;
  lineSpacing?: number;
  imageUrl?: string;
  fitMode?: 'contain' | 'cover';
  locked?: boolean;
  hidden?: boolean;
  layerId?: string;
  groupId?: string;
  showMeasurements?: boolean;
  sides?: number;
  createdAt: number;
}

export interface WhiteboardPage {
  id: string;
  title: string;
  background: WhiteboardBackground;
  customBgColor?: string;
  elements: WhiteboardElement[];
  layers?: WhiteboardLayer[];
}

export interface LectureNoteRecord {
  id: string;
  classId: string;
  title: string;
  subject: string;
  chapter?: string;
  summary: string;
  keyConcepts: string[];
  formulas: string[];
  workedExamples: string[];
  revisionPoints: string[];
  faqs: Array<{ question: string; answer: string }>;
  practiceQuestions: string[];
  homeworkSuggestions: string[];
  isAiGenerated: boolean;
  approvedByTeacher: boolean;
  teacherEditedBy?: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface AuditLogEntry {
  id: string;
  action: string;
  actorId: string;
  actorName: string;
  actorRole: string;
  targetType?: string;
  targetId?: string;
  details?: string;
  createdAt: string;
}

export interface LiveConnectionStats {
  state: LiveConnectionState;
  rttMs: number | null;
  packetLossPct: number | null;
  bitrateKbps: number | null;
  resolution: string | null;
  activePeers: number;
  engine: string;
}

export interface LiveReactionEvent {
  id: string;
  userId: string;
  userName: string;
  emoji: string;
  label: string;
  timestamp: number;
  count?: number;
}

export interface LiveParticipant {
  id: string;
  classId: string;
  userId: string;
  displayName: string;
  role: 'teacher' | 'student';
  photoURL?: string | null;
  joinedAt: string;
  lastLeftAt?: string;
  totalConnectedSeconds: number;
  rejoinCount: number;
  attendanceStatus: 'present' | 'late' | 'rejoined';
  isHandRaised?: boolean;
  handRaisedAt?: string | null;
  isMuted?: boolean;
  hasVideo?: boolean;
  isScreenSharing?: boolean;
  facingMode?: 'user' | 'environment';
  connectionState?: LiveConnectionState;
  isOnline?: boolean;
  removed?: boolean;
  muteRequestedAt?: string | null;
  handAcceptedAt?: string | null;
  isOnStage?: boolean;
  cameraAllowed?: boolean;
  micAllowed?: boolean;
  lastReaction?: {
    id: string;
    emoji: string;
    label: string;
    timestamp: number;
  } | null;
}

export interface LiveMessage {
  id: string;
  classId: string;
  senderId: string;
  senderName: string;
  senderRole: 'teacher' | 'student' | 'moderator';
  message: string;
  messageType: 'text' | 'announcement' | 'system';
  isPinned?: boolean;
  isDeleted?: boolean;
  status?: 'sending' | 'sent' | 'failed';
  error?: string;
  clientTempId?: string;
  replyToId?: string;
  replyToSender?: string;
  replyToSnippet?: string;
  createdAt: string;
}

export type LiveQuestionStatus =
  | 'SUBMITTED'
  | 'UNDER_REVIEW'
  | 'ACCEPTED'
  | 'BEING_ANSWERED'
  | 'ANSWERED'
  | 'RESOLVED'
  | 'REJECTED'
  | 'PENDING'
  | 'DISMISSED';

export type LiveQuestionCategory =
  | 'current_topic'
  | 'previous_topic'
  | 'conceptual'
  | 'numerical'
  | 'homework'
  | 'exam'
  | 'technical'
  | 'duplicate'
  | 'potential_spam';

export interface LiveQuestion {
  id: string;
  classId: string;
  studentId: string;
  studentName: string;
  studentPhoto?: string;
  subject?: string;
  classLevel?: string;
  chapter?: string;
  question: string;
  status: LiveQuestionStatus;
  category?: LiveQuestionCategory;
  relevanceScore?: number;
  isDuplicate?: boolean;
  duplicateOfId?: string | null;
  mergedCount?: number;
  isFlagged?: boolean;
  isPinned?: boolean;
  savedForLater?: boolean;
  priorityBoost?: number;
  upvotes?: string[];
  rejectionReason?: string;
  teacherResponse?: string;
  createdAt: string;
  answeredAt?: string;
  answerNotes?: string;
}

export interface PollOption {
  id: string;
  text: string;
  votesCount?: number;
}

export type LivePollType = 'single' | 'multiple' | 'boolean' | 'understanding' | 'numerical';

export interface LivePoll {
  id: string;
  classId: string;
  question: string;
  pollType?: LivePollType;
  options: PollOption[];
  status: 'active' | 'ended';
  correctOptionId?: string | null;
  correctOptionIds?: string[];
  correctNumericAnswer?: string | null;
  timeLimitSeconds?: number;
  expiresAt?: string | null;
  hideResultsFromStudents?: boolean;
  createdAt: string;
  endedAt?: string;
  responses?: Record<string, string>; // studentId -> optionId (or comma-joined / numeric string)
  responseMeta?: Record<string, { name: string; timeMs: number; answeredAt: string }>;
}

export interface LiveResource {
  id: string;
  classId: string;
  name: string;
  fileUrl: string;
  fileType: string;
  fileSize?: number;
  uploadedBy: string;
  uploadedByName: string;
  createdAt: string;
}

export interface LiveAttendanceRecord {
  id: string;
  classId: string;
  studentId: string;
  studentName: string;
  classLevel?: string;
  stream?: string;
  firstJoinAt: string;
  lastLeaveAt?: string;
  totalConnectedSeconds: number;
  rejoinCount: number;
  status: 'present' | 'late' | 'rejoined' | 'absent';
  updatedAt: string;
}

export type TeacherAssignmentStatus = 'active' | 'inactive' | 'suspended' | 'revoked';
export type TeacherRoleType = 'primary' | 'secondary' | 'substitute';

export interface TeacherAssignmentPermissions {
  canManageDoubts: boolean;
  canScheduleClasses: boolean;
  canStartLive: boolean;
  canManageMaterials: boolean;
  canViewAttendance: boolean;
  canViewProgress: boolean;
  canManageRecordings: boolean;
}

export interface TeacherAssignment {
  id: string;
  teacherId: string;
  teacherName: string;
  teacherEmail: string;
  subjectId: string;
  subjectName: string;
  classLevel: string;
  stream: 'PCM' | 'PCB' | 'PCMB' | string;
  batchId: string;
  status: TeacherAssignmentStatus;
  roleType: TeacherRoleType;
  permissions: TeacherAssignmentPermissions;
  singleUse: boolean;
  isUsed: boolean;
  usedAt?: string | null;
  usedByTeacherId?: string | null;
  expiresAt?: string | null;
  lastActiveAt?: string | null;
  assignedAt: string;
  updatedAt: string;
  createdBy: string;
  codeMasked: string;
  version: number;
  notes?: string;
}

export interface TeacherProfileRecord {
  id: string;
  displayName: string;
  email: string;
  status: 'active' | 'unassigned' | 'suspended';
  activeAssignmentsCount: number;
  totalAssignmentsCount: number;
  assignedSubjects: string[];
  lastActiveAt?: string | null;
  createdAt: string;
}

export interface AssignmentAuditEntry {
  id: string;
  action:
    | 'assignment_created'
    | 'assignment_edited'
    | 'code_regenerated'
    | 'code_verified'
    | 'code_verification_failed'
    | 'teacher_assigned'
    | 'subject_changed'
    | 'assignment_suspended'
    | 'assignment_revoked'
    | 'assignment_reactivated'
    | 'assignment_deleted'
    | 'class_scheduled'
    | 'class_rescheduled'
    | 'class_cancelled'
    | 'doubt_routed'
    | 'doubt_answered'
    | 'unassigned_doubt_queued'
    | 'access_denied';
  actorId: string;
  actorName: string;
  actorRole: string;
  teacherId?: string;
  teacherName?: string;
  assignmentId?: string;
  subjectName?: string;
  classLevel?: string;
  batchId?: string;
  details: string;
  createdAt: string;
}

export interface AssignmentDashboardStats {
  totalTeachers: number;
  activeTeachers: number;
  unassignedTeachers: number;
  suspendedTeachers: number;
  totalAssignments: number;
  activeAssignments: number;
  suspendedAssignments: number;
  revokedAssignments: number;
  pendingUnassignedDoubts: number;
  upcomingClassesCount: number;
  subjectWiseTeacherCount: Record<string, number>;
  classWiseTeacherCount: Record<string, number>;
}


