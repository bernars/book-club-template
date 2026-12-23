-- Fictional seed data for a fresh instance (test or adopter).
-- Run AFTER the schema. Everything here is invented — no real people (#177).
--
-- To sign in: magic-link auth matches on a member's email, so the one email you
-- must make real is the admin's. Replace 'admin@example.com' below with an inbox
-- YOU control before running, then sign in with it to reach the admin panel.
-- auth_user_id is left null and links automatically on that first sign-in.

-- ── Members ────────────────────────────────────────────────────────────────────
insert into members (name, email, is_admin, is_active) values
  ('Club Admin',       'admin@example.com',    true,  true),   -- ← replace the email
  ('Dev Okonkwo',      'dev@example.com',       false, true),
  ('Marisol Vega',     'marisol@example.com',   false, true),
  ('Priya Raghunathan','priya@example.com',     false, true),
  ('Tomas Lindqvist',  'tomas@example.com',     false, true),
  ('Nadia Haddad',     'nadia@example.com',     false, true),
  ('Former Member',    'former@example.com',    false, false); -- inactive, to test that path

-- ── Books ──────────────────────────────────────────────────────────────────────
insert into books (title, author, is_nonfiction) values
  ('The Wind-Up Bird Chronicle', 'Haruki Murakami',   false),
  ('Piranesi',                   'Susanna Clarke',     false),
  ('Trust',                      'Hernan Diaz',        false),
  ('The Overstory',              'Richard Powers',     false),
  ('Sapiens',                    'Yuval Noah Harari',  true),
  ('Braiding Sweetgrass',        'Robin Wall Kimmerer',true);

-- ── Meetings ────────────────────────────────────────────────────────────────────
-- One completed (gives a Past record + book history) and one upcoming with a
-- book + host so there's something to exercise cancel/delete/reschedule against.
-- The rest of the runway is generated automatically on first visit to /meetings.
insert into meetings (date, status, book_id, host_id, start_time)
select
  '2026-06-06', 'completed',
  (select id from books where title = 'The Overstory'),
  (select id from members where email = 'dev@example.com'),
  '19:00:00';

insert into meetings (date, status, book_id, host_id, start_time)
select
  '2026-09-05', 'upcoming',
  (select id from books where title = 'The Wind-Up Bird Chronicle'),
  (select id from members where email = 'priya@example.com'),
  '19:00:00';
