-- 69dia PostgreSQL 스키마 (원본 데이터만 저장)
-- 순위·승수·듀오·상대전적·MMR 같은 통계는 저장하지 않고 db/views.sql의 뷰로 계산한다.

create table if not exists seasons (
  id             serial primary key,
  title          text not null unique,          -- 예: '26. 12월 시즌'
  starts_at      timestamptz not null,
  ends_at        timestamptz not null,
  sponsor        text,
  sponsor_detail text,
  winner         text,
  winner_detail  text,
  check (ends_at > starts_at)
);

create table if not exists players (
  id         serial primary key,
  name       text not null unique,
  nickname   text,                              -- 시트 NICKNAME 원문 (화면 표시용)
  classes    text[] not null default '{}',      -- 가능 클래스: 드/어/넥/슴
  base_mmr   numeric(8,2) not null default 5,   -- 시트의 MMR1
  is_active  boolean not null default true,
  created_at timestamptz not null default now()
);

create table if not exists player_aliases (
  player_id int  not null references players(id) on delete cascade,
  alias     text not null,
  sort_order int  not null default 0,          -- 시트 NICKNAME에 적힌 순서
  primary key (player_id, alias)
);

create table if not exists matches (
  id           serial primary key,
  game_number  bigint not null unique,          -- 예: 261101233218 (yyMMddHHmmss)
  played_at    timestamptz not null,
  season_id    int references seasons(id),      -- 시즌 범위 밖 경기는 null
  win_score    smallint not null,
  lose_score   smallint not null,
  submitted_by text,
  created_at   timestamptz not null default now(),
  check (lose_score >= 0 and win_score > lose_score)
);
create index if not exists matches_season_idx on matches(season_id, played_at);
create index if not exists matches_played_idx on matches(played_at);

-- 경기별 참가자 8명. 팀 안의 클래스는 드/어/넥/슴 하나씩.
create table if not exists match_players (
  match_id   int  not null references matches(id) on delete cascade,
  player_id  int  not null references players(id),
  is_winner  boolean not null,
  class      text not null check (class in ('드','어','넥','슴')),
  -- 시트 History의 MMR 기록(보관용). 새 경기부터는 등록 시점 값을 채운다.
  mmr_before numeric(8,2),
  mmr_after  numeric(8,2),
  primary key (match_id, player_id),
  unique (match_id, is_winner, class)
);
create index if not exists match_players_player_idx on match_players(player_id);

create table if not exists coefficients (
  key         text primary key,                 -- 'MMR#1' ~ 'MMR#5'
  value       numeric not null,
  description text
);

create table if not exists rules (
  id         serial primary key,
  sort_order int  not null,
  line       text not null                      -- '[공통]' 같은 머리줄도 한 줄로 저장
);

-- 순위 추이 그래프용 하루 1회 기록 (Vercel Cron으로 채움)
create table if not exists daily_rank_snapshots (
  snapshot_date date not null,
  season_id     int  not null references seasons(id),
  player_id     int  not null references players(id),
  rank          int  not null,
  wins          int  not null,
  primary key (snapshot_date, season_id, player_id)
);

-- Supabase는 public 스키마 테이블을 공개 API(anon 키)로도 열어 둔다.
-- 이 앱은 서버(Vercel)에서만 DB에 접속하므로, RLS를 켜고 정책을 두지 않아 공개 API 접근을 막는다.
alter table seasons              enable row level security;
alter table players              enable row level security;
alter table player_aliases       enable row level security;
alter table matches              enable row level security;
alter table match_players        enable row level security;
alter table coefficients         enable row level security;
alter table rules                enable row level security;
alter table daily_rank_snapshots enable row level security;
