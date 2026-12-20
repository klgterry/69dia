-- 69dia 통계 뷰. 시트의 파생 탭(UserSummary, Players 통계·MMR 열 등)을 대신한다.

-- 참가자 한 명의 한 경기 (라운드 점수를 본인 기준으로 풀어 둠)
create or replace view v_match_players as
select
  mp.match_id, m.game_number, m.played_at, m.season_id, s.title as season,
  mp.player_id, p.name as player, mp.is_winner, mp.class,
  case when mp.is_winner then m.win_score  else m.lose_score end as rounds_won,
  case when mp.is_winner then m.lose_score else m.win_score  end as rounds_lost,
  m.win_score, m.lose_score
from match_players mp
join matches m on m.id = mp.match_id
join players p on p.id = mp.player_id
left join seasons s on s.id = m.season_id;

-- 시즌별 유저 요약 (시트 UserSummary / CurrentSeason)
-- 순위는 해당 승수가 1 이상인 유저끼리 공동순위(1,1,3) 방식
create or replace view v_season_player_stats as
with agg as (
  select
    season_id, season, player_id, player,
    count(*)                                        as games,
    count(*) filter (where is_winner)               as wins,
    count(*) filter (where is_winner and class='드') as d_wins,
    count(*) filter (where is_winner and class='어') as a_wins,
    count(*) filter (where is_winner and class='넥') as n_wins,
    count(*) filter (where is_winner and class='슴') as s_wins,
    sum(rounds_won)  as round_win,
    sum(rounds_lost) as round_lose
  from v_match_players
  where season_id is not null
  group by season_id, season, player_id, player
)
select a.*,
  case when wins   > 0 then rank() over (partition by season_id, wins   > 0 order by wins   desc) end as total_rank,
  case when d_wins > 0 then rank() over (partition by season_id, d_wins > 0 order by d_wins desc) end as d_rank,
  case when a_wins > 0 then rank() over (partition by season_id, a_wins > 0 order by a_wins desc) end as a_rank,
  case when n_wins > 0 then rank() over (partition by season_id, n_wins > 0 order by n_wins desc) end as n_rank,
  case when s_wins > 0 then rank() over (partition by season_id, s_wins > 0 order by s_wins desc) end as s_rank,
  case when games > 5 and round_win + round_lose > 0
       then round(100.0 * round_win / (round_win + round_lose), 1) end as round_rate,
  case when games > 5 and round_win + round_lose > 0
       then least(5.0, round(100.0 * round_win / (round_win + round_lose) * 0.092, 1)) end as rating_5pt
from agg a;

-- 유저별 전체 기간 MMR (시트 Players의 MMR6, DMMR6~SMMR6)
-- GAS updateMMR / updateClassMMR 공식을 그대로 옮김
create or replace view v_player_mmr as
with g as (
  select player_id, class, is_winner, rounds_won, rounds_lost,
         100.0 * rounds_won / nullif(rounds_won + rounds_lost, 0) as round_rate,
         row_number() over (partition by player_id order by played_at desc, match_id desc)        as rn_all,
         row_number() over (partition by player_id, class order by played_at desc, match_id desc) as rn_cls
  from v_match_players
),
tot as (
  select player_id,
    count(*) as games, count(*) filter (where is_winner) as set_win,
    sum(rounds_won) as round_win, sum(rounds_lost) as round_lose,
    round(avg(case when is_winner then 100.0 else 0 end) filter (where rn_all <= 10), 2) as last10_set_rate,
    round(avg(round_rate) filter (where rn_all <= 10), 2)                                as last10_round_rate
  from g group by player_id
),
cls as (
  select player_id, class,
    count(*) as games, count(*) filter (where is_winner) as set_win,
    sum(rounds_won) as round_win, sum(rounds_lost) as round_lose,
    round(avg(case when is_winner then 100.0 else 0 end) filter (where rn_cls <= 10), 2) as last10_set_rate,
    round(avg(round_rate) filter (where rn_cls <= 10), 2)                                as last10_round_rate
  from g group by player_id, class
),
c as (
  select
    max(value) filter (where key = 'MMR#2') as c2,
    max(value) filter (where key = 'MMR#3') as c3,
    max(value) filter (where key = 'MMR#4') as c4,
    max(value) filter (where key = 'MMR#5') as c5
  from coefficients
),
cls_mmr as (
  select cl.player_id, cl.class,
    p.base_mmr
    + case when t.games > 5 then coalesce(cl.last10_set_rate, 0)   * 0.01 * c.c2 else 0 end
    + case when t.games > 5 and cl.games > 0 then 100.0 * cl.set_win / cl.games * 0.01 * c.c3 else 0 end
    + case when t.games > 5 then coalesce(cl.last10_round_rate, 0) * 0.01 * c.c4 else 0 end
    + case when t.games > 5 and cl.round_win + cl.round_lose > 0
           then 100.0 * cl.round_win / (cl.round_win + cl.round_lose) * 0.01 * c.c5 else 0 end as mmr
  from cls cl join tot t using (player_id) join players p on p.id = cl.player_id cross join c
)
select
  p.id as player_id, p.name as player, p.classes,
  coalesce(t.games, 0) as games, coalesce(t.set_win, 0) as set_win,
  round(p.base_mmr
    + case when t.games > 5 then t.last10_set_rate   * 0.01 * c.c2 else 0 end
    + case when t.games > 5 then 100.0 * t.set_win / t.games * 0.01 * c.c3 else 0 end
    + case when t.games > 5 then t.last10_round_rate * 0.01 * c.c4 else 0 end
    + case when t.games > 5 then 100.0 * t.round_win / nullif(t.round_win + t.round_lose, 0) * 0.01 * c.c5 else 0 end
  , 2) as mmr,
  -- 해당 클래스 경기가 없으면 기본 MMR + (전체 경기 5판 초과 시에도 0점 항목들) = base_mmr
  round(coalesce((select mmr from cls_mmr x where x.player_id = p.id and x.class = '드'), p.base_mmr), 2) as mmr_d,
  round(coalesce((select mmr from cls_mmr x where x.player_id = p.id and x.class = '어'), p.base_mmr), 2) as mmr_a,
  round(coalesce((select mmr from cls_mmr x where x.player_id = p.id and x.class = '넥'), p.base_mmr), 2) as mmr_n,
  round(coalesce((select mmr from cls_mmr x where x.player_id = p.id and x.class = '슴'), p.base_mmr), 2) as mmr_s
from players p
left join tot t on t.player_id = p.id
cross join c;

-- 뷰도 공개 API에서 보이지 않게 한다 (서버 접속 계정인 postgres는 영향 없음)
revoke all on v_match_players, v_season_player_stats, v_player_mmr from anon, authenticated;
