-- Click counts: one row per day, kind and label. No visitor data.
CREATE TABLE IF NOT EXISTS clicks (
  day   TEXT    NOT NULL, -- YYYY-MM-DD, Edinburgh
  event TEXT    NOT NULL, -- book | cal | filter
  label TEXT    NOT NULL, -- session title | google/outlook/office/ics | e.g. days:sat, what:golf
  n     INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (day, event, label)
);
