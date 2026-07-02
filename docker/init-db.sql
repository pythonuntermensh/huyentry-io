-- PostgreSQL init
CREATE EXTENSION IF NOT EXISTS "uuid-ossp";
CREATE EXTENSION IF NOT EXISTS "pgcrypto";

-- Will be populated by migrations

-- Migration 002: Full-text Search on Issues
DO $$ BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_name = 'issues' AND column_name = 'search_vector'
  ) THEN
    ALTER TABLE issues
      ADD COLUMN search_vector tsvector
      GENERATED ALWAYS AS (
        to_tsvector('english', coalesce(title, '') || ' ' || coalesce(culprit, ''))
      ) STORED;
  END IF;
END $$;
CREATE INDEX IF NOT EXISTS issues_search_vector_idx ON issues USING GIN (search_vector);
