-- Add approval workflow columns for company-submitted custom meals
ALTER TABLE meals ADD COLUMN IF NOT EXISTS approval_status TEXT NOT NULL DEFAULT 'approved';
ALTER TABLE meals ADD COLUMN IF NOT EXISTS rejection_reason TEXT NULL;
CREATE INDEX IF NOT EXISTS idx_meals_approval_status ON meals(approval_status);
