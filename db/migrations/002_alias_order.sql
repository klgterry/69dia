-- 별명 순서·원문 보존용 열 추가 (2026-12-20 이전에 schema.sql을 실행한 DB에만 필요)
alter table player_aliases add column if not exists sort_order int not null default 0;
alter table players add column if not exists nickname text;
