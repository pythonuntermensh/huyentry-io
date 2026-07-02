-- Migration 002: Full-text Search on Issues
-- Adds a generated tsvector column and GIN index for fast full-text search.

DO $$ BEGIN
  -- Add search_vector column if it doesn't exist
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

-- GIN index for fast full-text search
CREATE INDEX IF NOT EXISTS issues_search_vector_idx ON issues USING GIN (search_vector);
