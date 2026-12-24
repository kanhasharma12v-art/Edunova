-- Initial EduNova / StudyFlow schema for Supabase
-- Includes: Database tables, Row Level Security (RLS), Realtime publication, and Storage buckets.
-- Review carefully before running: npx supabase db push --yes --remote (preview with --dry-run first)

create extension if not exists "pgcrypto";

-- 1. Profiles (linked to auth.users)
create table if not exists public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  email text not null,
  display_name text,
  photo_url text,
  role text not null default 'student' check (role in ('student', 'teacher', 'admin')),
  grade text,
  stream text check (stream in ('PCM', 'PCB', 'PCMB') or stream is null),
  onboarded boolean not null default false,
  bio text,
  badges jsonb not null default '[]'::jsonb,
  earned_badges jsonb not null default '[]'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- 2. Doubts
create table if not exists public.doubts (
  id text primary key default gen_random_uuid()::text,
  student_id text not null,
  student_name text,
  teacher_id text,
  subject_id text not null,
  subject_name text,
  class_level text,
  stream text,
  batch_id text,
  assignment_status text not null default 'assigned' check (assignment_status in ('assigned', 'unassigned_queue')),
  assigned_teacher_ids jsonb not null default '[]'::jsonb,
  chapter_title text,
  topic_title text,
  question_text text not null,
  question_image_url text,
  status text not null default 'pending' check (status in ('pending', 'accepted', 'solving', 'solved', 'closed')),
  helpful boolean,
  student_deleted boolean not null default false,
  accepted_at timestamptz,
  solved_at timestamptz,
  created_at timestamptz not null default now()
);

-- 3. Solutions
create table if not exists public.solutions (
  id text primary key default gen_random_uuid()::text,
  doubt_id text not null references public.doubts (id) on delete cascade,
  teacher_id text not null,
  teacher_name text,
  text text not null,
  video_url text,
  created_at timestamptz not null default now()
);

-- 4. Flashcards
create table if not exists public.flashcards (
  id text primary key default gen_random_uuid()::text,
  user_id text not null,
  question text not null,
  answer text not null,
  concept text not null,
  difficulty text not null default 'Medium' check (difficulty in ('Easy', 'Medium', 'Hard')),
  subject text,
  chapter text,
  status text not null default 'review' check (status in ('review', 'known', 'bookmarked')),
  created_at timestamptz not null default now()
);

-- 5. Quizzes & Quiz Attempts
create table if not exists public.quizzes (
  id text primary key default gen_random_uuid()::text,
  title text not null,
  subject text not null,
  chapter text not null,
  questions jsonb not null default '[]'::jsonb,
  created_at timestamptz not null default now()
);

create table if not exists public.quiz_attempts (
  id text primary key default gen_random_uuid()::text,
  quiz_id text not null references public.quizzes (id) on delete cascade,
  user_id text not null,
  score numeric not null,
  total numeric not null,
  completed_at timestamptz not null default now()
);

-- 6. Study Materials
create table if not exists public.materials (
  id text primary key default gen_random_uuid()::text,
  title text not null,
  subject text not null,
  chapter text not null,
  topic text,
  type text not null check (type in ('note', 'pdf', 'formula', 'diagram')),
  content text,
  file_url text,
  created_at timestamptz not null default now()
);

-- 7. Notifications
create table if not exists public.notifications (
  id text primary key default gen_random_uuid()::text,
  user_id text not null,
  type text not null,
  title text not null,
  message text not null,
  related_id text,
  read boolean not null default false,
  created_at timestamptz not null default now()
);

-- 8. Bookmarks & Activity
create table if not exists public.bookmarks (
  id text primary key default gen_random_uuid()::text,
  user_id text not null,
  item_type text not null check (item_type in ('doubt', 'material', 'flashcard', 'quiz')),
  item_id text not null,
  title text not null,
  snippet text,
  created_at timestamptz not null default now()
);

create table if not exists public.activity (
  id text primary key default gen_random_uuid()::text,
  user_id text not null,
  action text not null,
  details text,
  created_at timestamptz not null default now()
);

-- 9. Live Classes & Realtime Classroom Data
create table if not exists public.live_classes (
  id text primary key default gen_random_uuid()::text,
  title text not null,
  description text,
  teacher_id text not null,
  teacher_name text,
  class_level text,
  batch_id text,
  subject_id text not null,
  subject_name text,
  scheduled_start_at timestamptz,
  status text not null default 'SCHEDULED' check (status in ('SCHEDULED', 'LIVE', 'ENDED', 'PROCESSING', 'AVAILABLE', 'CANCELLED')),
  media_room_id text,
  recording_status text not null default 'NOT_STARTED' check (recording_status in ('NOT_STARTED', 'RECORDING', 'STOPPED', 'PROCESSING', 'READY', 'PUBLISHED', 'FAILED')),
  recording_url text,
  created_at timestamptz not null default now()
);

create table if not exists public.live_chat_messages (
  id text primary key default gen_random_uuid()::text,
  class_id text not null references public.live_classes (id) on delete cascade,
  sender_id text not null,
  sender_name text not null,
  sender_role text not null default 'student',
  text text not null,
  created_at timestamptz not null default now()
);

create table if not exists public.live_questions (
  id text primary key default gen_random_uuid()::text,
  class_id text not null references public.live_classes (id) on delete cascade,
  student_id text not null,
  student_name text not null,
  question text not null,
  upvotes integer not null default 0,
  answered boolean not null default false,
  created_at timestamptz not null default now()
);

create table if not exists public.live_polls (
  id text primary key default gen_random_uuid()::text,
  class_id text not null references public.live_classes (id) on delete cascade,
  question text not null,
  options jsonb not null default '[]'::jsonb,
  active boolean not null default true,
  created_at timestamptz not null default now()
);

create table if not exists public.live_poll_votes (
  id text primary key default gen_random_uuid()::text,
  poll_id text not null references public.live_polls (id) on delete cascade,
  class_id text not null references public.live_classes (id) on delete cascade,
  user_id text not null,
  option_index integer not null,
  created_at timestamptz not null default now(),
  unique (poll_id, user_id)
);

-- 10. Teacher Assignments & Audit Logs
create table if not exists public.teacher_assignments (
  id text primary key default gen_random_uuid()::text,
  teacher_id text not null,
  teacher_name text,
  teacher_email text,
  subject_id text not null,
  subject_name text,
  class_level text not null,
  stream text,
  batch_id text not null,
  status text not null default 'active' check (status in ('active', 'inactive', 'suspended', 'revoked')),
  role_type text not null default 'primary' check (role_type in ('primary', 'secondary', 'substitute')),
  permissions jsonb not null default '{}'::jsonb,
  assigned_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.audit_logs (
  id text primary key default gen_random_uuid()::text,
  action text not null,
  actor_id text not null,
  actor_name text,
  actor_role text,
  details text,
  created_at timestamptz not null default now()
);

-- Enable Row Level Security on every table
alter table public.profiles enable row level security;
alter table public.doubts enable row level security;
alter table public.solutions enable row level security;
alter table public.flashcards enable row level security;
alter table public.quizzes enable row level security;
alter table public.quiz_attempts enable row level security;
alter table public.materials enable row level security;
alter table public.notifications enable row level security;
alter table public.bookmarks enable row level security;
alter table public.activity enable row level security;
alter table public.live_classes enable row level security;
alter table public.live_chat_messages enable row level security;
alter table public.live_questions enable row level security;
alter table public.live_polls enable row level security;
alter table public.live_poll_votes enable row level security;
alter table public.teacher_assignments enable row level security;
alter table public.audit_logs enable row level security;

-- Helper function to check role safely without recursion
create or replace function public.current_user_role()
returns text
language sql
stable
security definer
set search_path = public
as $$
  select role from public.profiles where id = auth.uid();
$$;

-- RLS Policies
create policy "profiles_select_own_or_staff" on public.profiles
  for select to authenticated
  using (id = auth.uid() or public.current_user_role() in ('teacher', 'admin'));

create policy "profiles_insert_own" on public.profiles
  for insert to authenticated
  with check (id = auth.uid() and role = 'student');

create policy "profiles_update_own" on public.profiles
  for update to authenticated
  using (id = auth.uid())
  with check (id = auth.uid() and role = (select role from public.profiles where id = auth.uid()));

create policy "doubts_select_auth" on public.doubts
  for select to authenticated
  using (student_id = auth.uid()::text or public.current_user_role() in ('teacher', 'admin'));

create policy "doubts_insert_student" on public.doubts
  for insert to authenticated
  with check (student_id = auth.uid()::text);

create policy "doubts_update_owner_or_staff" on public.doubts
  for update to authenticated
  using (student_id = auth.uid()::text or public.current_user_role() in ('teacher', 'admin'));

create policy "solutions_select_auth" on public.solutions
  for select to authenticated using (true);

create policy "solutions_write_staff" on public.solutions
  for insert to authenticated
  with check (public.current_user_role() in ('teacher', 'admin'));

create policy "flashcards_owner" on public.flashcards
  for all to authenticated
  using (user_id = auth.uid()::text)
  with check (user_id = auth.uid()::text);

create policy "quizzes_read_all" on public.quizzes
  for select to authenticated using (true);

create policy "quiz_attempts_owner" on public.quiz_attempts
  for all to authenticated
  using (user_id = auth.uid()::text)
  with check (user_id = auth.uid()::text);

create policy "materials_read_all" on public.materials
  for select to authenticated using (true);

create policy "materials_write_staff" on public.materials
  for insert to authenticated
  with check (public.current_user_role() in ('teacher', 'admin'));

create policy "notifications_owner_read" on public.notifications
  for select to authenticated
  using (user_id = auth.uid()::text);

create policy "notifications_owner_update" on public.notifications
  for update to authenticated
  using (user_id = auth.uid()::text);

create policy "bookmarks_owner" on public.bookmarks
  for all to authenticated
  using (user_id = auth.uid()::text)
  with check (user_id = auth.uid()::text);

create policy "activity_owner" on public.activity
  for all to authenticated
  using (user_id = auth.uid()::text)
  with check (user_id = auth.uid()::text);

create policy "live_classes_read_auth" on public.live_classes
  for select to authenticated using (true);

create policy "live_classes_write_staff" on public.live_classes
  for all to authenticated
  using (public.current_user_role() in ('teacher', 'admin'))
  with check (public.current_user_role() in ('teacher', 'admin'));

create policy "live_chat_read_auth" on public.live_chat_messages
  for select to authenticated using (true);

create policy "live_chat_insert_own" on public.live_chat_messages
  for insert to authenticated
  with check (sender_id = auth.uid()::text);

create policy "live_questions_read_auth" on public.live_questions
  for select to authenticated using (true);

create policy "live_questions_insert_own" on public.live_questions
  for insert to authenticated
  with check (student_id = auth.uid()::text);

create policy "live_polls_read_auth" on public.live_polls
  for select to authenticated using (true);

create policy "live_polls_write_staff" on public.live_polls
  for all to authenticated
  using (public.current_user_role() in ('teacher', 'admin'))
  with check (public.current_user_role() in ('teacher', 'admin'));

create policy "live_poll_votes_read_auth" on public.live_poll_votes
  for select to authenticated using (true);

create policy "live_poll_votes_insert_own" on public.live_poll_votes
  for insert to authenticated
  with check (user_id = auth.uid()::text);

create policy "teacher_assignments_read_auth" on public.teacher_assignments
  for select to authenticated using (true);

create policy "audit_logs_admin_only" on public.audit_logs
  for select to authenticated
  using (public.current_user_role() = 'admin');

-- Enable Realtime on live & collaborative tables
alter publication supabase_realtime add table
  public.doubts,
  public.solutions,
  public.notifications,
  public.live_classes,
  public.live_chat_messages,
  public.live_questions,
  public.live_polls,
  public.live_poll_votes;

-- Storage buckets (public read, authenticated upload)
insert into storage.buckets (id, name, public) values
  ('images', 'images', true),
  ('whiteboard_images', 'whiteboard_images', true),
  ('videos', 'videos', true),
  ('live_recordings', 'live_recordings', true),
  ('materials', 'materials', true),
  ('audio', 'audio', true)
on conflict (id) do nothing;

create policy "storage_public_read" on storage.objects
  for select to anon, authenticated
  using (bucket_id in ('images', 'whiteboard_images', 'videos', 'live_recordings', 'materials', 'audio'));

create policy "storage_auth_insert" on storage.objects
  for insert to authenticated
  with check (bucket_id in ('images', 'whiteboard_images', 'videos', 'live_recordings', 'materials', 'audio'));
