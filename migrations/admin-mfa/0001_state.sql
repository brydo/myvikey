CREATE TABLE admin_mfa_state (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  last_step INTEGER NOT NULL DEFAULT -1,
  window_start INTEGER NOT NULL DEFAULT 0,
  attempts INTEGER NOT NULL DEFAULT 0
);

INSERT INTO admin_mfa_state (id) VALUES (1);
