-- Stand-in for the LIVE schema as of 25 Nov 2026 (column names = live OpenAPI list; types from repo SQL files).
-- Used only in the local PGlite stand-in. Not a migration.
-- gen_random_uuid() is built into PG13+

create table if not exists users (
  id uuid primary key default gen_random_uuid(),
  email varchar(255) unique not null,
  password_hash varchar(255) not null,
  full_name varchar(255),
  role varchar(50) not null check (role in ('admin','expert','client')),
  phone varchar(50),
  avatar_url text,
  bio text,
  is_verified boolean default false,
  created_at timestamptz default now(),
  updated_at timestamptz default now()
);

create table if not exists domains (
  id uuid primary key default gen_random_uuid(),
  name text not null unique,
  slug text unique,
  color text,
  sort_order int default 0,
  is_active boolean default true,
  created_at timestamptz default now()
);

create table if not exists experts (
  id varchar(255) primary key,
  user_id uuid references users(id) on delete cascade,
  name varchar(255) not null,
  field varchar(255) not null,
  years_of_experience integer,
  base_rate numeric(10,2),
  admin_markup numeric(10,2) default 0,
  rate numeric(10,2),
  project_rate numeric(10,2),
  rating numeric(3,2) default 0,
  total_sessions integer default 0,
  verified boolean default false,
  initials varchar(10),
  title varchar(255),
  phone varchar(50),
  email varchar(255),
  bio text,
  skills text[],
  documents jsonb,
  created_at timestamptz default now(),
  updated_at timestamptz default now(),
  domain_id uuid references domains(id) on delete restrict
);
create index if not exists idx_experts_email on experts(email);
create index if not exists idx_experts_field on experts(field);

create table if not exists expert_availability (
  id varchar(255) primary key,
  expert_id varchar(255) references experts(id) on delete cascade,
  availability_date date not null,
  start_time varchar(100) not null,
  end_time varchar(100) not null,
  status varchar(20) default 'AVAILABLE' check (status in ('AVAILABLE','BOOKED','DISABLED')),
  booking_id varchar(255),
  client_id varchar(255),
  client_name varchar(255),
  created_at timestamptz default now(),
  updated_at timestamptz default now()
);
create index if not exists idx_expert_availability_expert_id on expert_availability(expert_id);
create index if not exists idx_expert_availability_date on expert_availability(availability_date);

create table if not exists project_reviews (
  project_review_id varchar(255) primary key,
  client_id varchar(255) not null,
  client_name varchar(255) default 'Client',
  client_email varchar(255) not null,
  expert_id varchar(255) not null,
  expert_name varchar(255) default 'Expert',
  expert_email varchar(255) not null,
  package_id varchar(255) default 'project_review',
  package_name varchar(255) default 'Dedicated Project Review',
  price numeric(10,2) not null,
  expert_earning numeric(10,2) not null,
  platform_fee numeric(10,2) default 0,
  platform_charge_type varchar(20),
  status varchar(50) default 'PendingExpertAcceptance',
  payment_status varchar(50) default 'PaymentPending',
  expert_earning_status varchar(50) default 'EarningPending',
  request_notes text,
  expected_scope text,
  review_type varchar(100),
  submission jsonb,
  chat jsonb default '[]',
  proposed_times jsonb default '[]',
  meetings jsonb default '[]',
  completed_meeting_count integer default 0,
  review_feedback jsonb,
  client_wallet_tx_id varchar(255),
  expert_wallet_tx_id varchar(255),
  client_archived boolean default false,
  expert_archived boolean default false,
  activity_timeline jsonb default '[]',
  created_at timestamptz default now(),
  updated_at timestamptz default now()
);
create index if not exists idx_project_reviews_client_id on project_reviews(client_id);
create index if not exists idx_project_reviews_expert_id on project_reviews(expert_id);
create index if not exists idx_project_reviews_status on project_reviews(status);

create table if not exists bookings (
  id varchar(255) primary key default gen_random_uuid()::text,
  client_id varchar(255) not null,
  client_name varchar(255),
  client_email varchar(255) not null,
  expert_id varchar(255) not null,
  expert_name varchar(255),
  expert_email varchar(255) not null,
  availability_id varchar(255),
  booking_date varchar(100),
  start_time varchar(100),
  end_time varchar(100),
  status varchar(50) default 'pending',
  price numeric(10,2) default 600.00,
  platform_fee numeric(10,2) default 0,
  payment_status varchar(50) default 'PAID',
  meeting_link text,
  notes text,
  created_at timestamptz default now(),
  updated_at timestamptz default now(),
  topic text not null default 'Consultation',
  scheduled_date varchar(100),
  scheduled_time varchar(100),
  scheduled_start timestamptz,
  scheduled_end timestamptz,
  duration_minutes integer default 60,
  package_type varchar(100) default 'Hourly Consultation',
  value numeric(10,2) default 600.00,
  meet_link text,
  meeting_link_sent_at timestamptz
);
create index if not exists idx_bookings_client_id on bookings(client_id);
create index if not exists idx_bookings_client_email on bookings(client_email);
create index if not exists idx_bookings_expert_id on bookings(expert_id);
create index if not exists idx_bookings_expert_email on bookings(expert_email);
create index if not exists idx_bookings_status on bookings(status);
create index if not exists idx_bookings_created_at on bookings(created_at desc);

create table if not exists notifications (
  id uuid primary key default gen_random_uuid(),
  user_id varchar(255) not null,
  user_role varchar(50) not null,
  title varchar(255) not null,
  message text not null,
  type varchar(50) not null,
  link text,
  is_read boolean default false,
  metadata jsonb,
  created_at timestamptz default now()
);
create index if not exists idx_notifications_user_id on notifications(user_id);
create index if not exists idx_notifications_is_read on notifications(is_read);

create table if not exists wallet_transactions (
  id varchar(255) primary key,
  user_id varchar(255) not null,
  user_email varchar(255) not null,
  user_role varchar(50) not null,
  amount numeric(10,2) not null,
  type varchar(20) not null check (type in ('CREDIT','DEBIT')),
  status varchar(20) default 'SUCCESS',
  description text,
  related_booking_id varchar(255),
  related_project_review_id varchar(255),
  created_at timestamptz default now()
);
create index if not exists idx_wallet_transactions_user_id on wallet_transactions(user_id);

create table if not exists blogs (
  id uuid primary key default gen_random_uuid(),
  title varchar(255) not null,
  slug varchar(255) unique not null,
  excerpt text,
  content text not null,
  author_name varchar(255),
  author_email varchar(255),
  cover_image_url text,
  category varchar(100),
  tags text[],
  is_published boolean default false,
  views integer default 0,
  created_at timestamptz default now(),
  updated_at timestamptz default now(),
  status text,
  featured boolean not null default false,
  type text not null default 'article',
  display_order integer not null default 0,
  published_at timestamptz,
  meta jsonb not null default '{}'::jsonb
);

create table if not exists blog_categories (
  id uuid primary key default gen_random_uuid(),
  name text not null unique,
  slug text not null unique,
  description text not null default '',
  created_at timestamptz not null default now()
);

create table if not exists platform_settings (
  id uuid primary key default gen_random_uuid(),
  key varchar(255) unique not null,
  value jsonb not null,
  description text,
  updated_at timestamptz default now()
);

-- live has only this one RPC
create or replace function rls_auto_enable() returns void language sql as $$ select null::void $$;
