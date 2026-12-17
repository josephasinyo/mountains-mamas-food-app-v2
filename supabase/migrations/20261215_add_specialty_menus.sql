-- Add Specialty Menus support: company-scoped meals & per-company toggles
ALTER TABLE meals ADD COLUMN IF NOT EXISTS company_id UUID NULL REFERENCES tour_companies(id) ON DELETE CASCADE;
ALTER TABLE meals ADD COLUMN IF NOT EXISTS source_meal_id UUID NULL REFERENCES meals(id) ON DELETE SET NULL;
CREATE INDEX IF NOT EXISTS idx_meals_company_id ON meals(company_id);

ALTER TABLE company_app_config ADD COLUMN IF NOT EXISTS use_custom_menu BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE company_app_config ADD COLUMN IF NOT EXISTS allow_company_menu_editing BOOLEAN NOT NULL DEFAULT false;
