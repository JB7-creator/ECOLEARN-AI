-- EcoLearn AI — Supabase PostgreSQL 16+ Full Bootstrap Script
-- Generated from SQLAlchemy 2.0 metadata (matches Alembic revision 0001_initial_baseline).
-- Safe to paste & run directly in Supabase Dashboard -> SQL Editor.

BEGIN;

-- Table: badges
CREATE TABLE IF NOT EXISTS badges (
	id UUID NOT NULL,
	code VARCHAR(64) NOT NULL,
	title VARCHAR(120) NOT NULL,
	description VARCHAR(300) NOT NULL,
	min_verified_points INTEGER NOT NULL,
	CONSTRAINT pk_badges PRIMARY KEY (id),
	CONSTRAINT uq_badges_code UNIQUE (code)
);

-- Table: emission_factors
CREATE TABLE IF NOT EXISTS emission_factors (
	id UUID NOT NULL,
	category VARCHAR(40) NOT NULL,
	factor_key VARCHAR(80) NOT NULL,
	label VARCHAR(160) NOT NULL,
	region VARCHAR(16) NOT NULL,
	value NUMERIC(14, 6) NOT NULL,
	unit VARCHAR(48) NOT NULL,
	factor_version VARCHAR(40) NOT NULL,
	source_citation VARCHAR(400) NOT NULL,
	verification_status VARCHAR(32) NOT NULL,
	created_at TIMESTAMP WITH TIME ZONE DEFAULT now() NOT NULL,
	CONSTRAINT pk_emission_factors PRIMARY KEY (id),
	CONSTRAINT uq_factor_version UNIQUE (category, factor_key, factor_version),
	CONSTRAINT ck_emission_factors_factor_value_non_negative CHECK (value >= 0)
);

-- Table: institutions
CREATE TABLE IF NOT EXISTS institutions (
	id UUID NOT NULL,
	name VARCHAR(200) NOT NULL,
	code VARCHAR(50) NOT NULL,
	country_code VARCHAR(8) NOT NULL,
	timezone VARCHAR(64) NOT NULL,
	created_at TIMESTAMP WITH TIME ZONE DEFAULT now() NOT NULL,
	CONSTRAINT pk_institutions PRIMARY KEY (id),
	CONSTRAINT uq_institutions_name UNIQUE (name),
	CONSTRAINT uq_institutions_code UNIQUE (code)
);

-- Table: topics
CREATE TABLE IF NOT EXISTS topics (
	id UUID NOT NULL,
	slug VARCHAR(80) NOT NULL,
	title VARCHAR(160) NOT NULL,
	description TEXT NOT NULL,
	sdg_tags JSON NOT NULL,
	created_at TIMESTAMP WITH TIME ZONE DEFAULT now() NOT NULL,
	CONSTRAINT pk_topics PRIMARY KEY (id),
	CONSTRAINT uq_topics_slug UNIQUE (slug)
);

-- Table: waste_disposal_rules
CREATE TABLE IF NOT EXISTS waste_disposal_rules (
	id UUID NOT NULL,
	category_key VARCHAR(64) NOT NULL,
	display_name VARCHAR(120) NOT NULL,
	bin_label VARCHAR(120) NOT NULL,
	bin_color_hint VARCHAR(40) NOT NULL,
	instructions TEXT NOT NULL,
	collector_note VARCHAR(240) NOT NULL,
	recyclable BOOLEAN NOT NULL,
	requires_special_handling BOOLEAN NOT NULL,
	updated_at TIMESTAMP WITH TIME ZONE DEFAULT now() NOT NULL,
	CONSTRAINT pk_waste_disposal_rules PRIMARY KEY (id),
	CONSTRAINT uq_waste_disposal_rules_category_key UNIQUE (category_key)
);

-- Table: assessments
CREATE TABLE IF NOT EXISTS assessments (
	id UUID NOT NULL,
	topic_id UUID NOT NULL,
	title VARCHAR(200) NOT NULL,
	assessment_kind VARCHAR(24) NOT NULL,
	pass_threshold_pct FLOAT NOT NULL,
	is_active BOOLEAN NOT NULL,
	CONSTRAINT pk_assessments PRIMARY KEY (id),
	CONSTRAINT ck_assessments_valid_assessment_kind CHECK (assessment_kind IN ('pre_test', 'post_test', 'quiz')),
	CONSTRAINT fk_assessments_topic_id_topics FOREIGN KEY(topic_id) REFERENCES topics (id) ON DELETE RESTRICT
);

-- Table: departments
CREATE TABLE IF NOT EXISTS departments (
	id UUID NOT NULL,
	institution_id UUID NOT NULL,
	name VARCHAR(160) NOT NULL,
	code VARCHAR(50) NOT NULL,
	CONSTRAINT pk_departments PRIMARY KEY (id),
	CONSTRAINT dept_institution_code UNIQUE (institution_id, code),
	CONSTRAINT fk_departments_institution_id_institutions FOREIGN KEY(institution_id) REFERENCES institutions (id) ON DELETE RESTRICT
);

-- Table: users
CREATE TABLE IF NOT EXISTS users (
	id UUID NOT NULL,
	institution_id UUID,
	auth_provider VARCHAR(40) NOT NULL,
	auth_subject VARCHAR(180) NOT NULL,
	email VARCHAR(255) NOT NULL,
	full_name VARCHAR(180) NOT NULL,
	role VARCHAR(32) NOT NULL,
	is_active BOOLEAN NOT NULL,
	created_at TIMESTAMP WITH TIME ZONE DEFAULT now() NOT NULL,
	updated_at TIMESTAMP WITH TIME ZONE DEFAULT now() NOT NULL,
	CONSTRAINT pk_users PRIMARY KEY (id),
	CONSTRAINT ck_users_valid_role CHECK (role IN ('student', 'educator', 'waste_staff', 'facilities_staff', 'admin', 'management')),
	CONSTRAINT user_provider_subject UNIQUE (auth_provider, auth_subject),
	CONSTRAINT fk_users_institution_id_institutions FOREIGN KEY(institution_id) REFERENCES institutions (id) ON DELETE RESTRICT
);
CREATE UNIQUE INDEX IF NOT EXISTS ix_users_email_lower ON users (lower(email));

-- Table: assessment_attempts
CREATE TABLE IF NOT EXISTS assessment_attempts (
	id UUID NOT NULL,
	user_id UUID NOT NULL,
	assessment_id UUID NOT NULL,
	score_pct FLOAT NOT NULL,
	correct_count INTEGER NOT NULL,
	total_questions INTEGER NOT NULL,
	passed BOOLEAN NOT NULL,
	answers_json JSON NOT NULL,
	submitted_at TIMESTAMP WITH TIME ZONE DEFAULT now() NOT NULL,
	CONSTRAINT pk_assessment_attempts PRIMARY KEY (id),
	CONSTRAINT ck_assessment_attempts_valid_score_pct CHECK (score_pct >= 0 AND score_pct <= 100),
	CONSTRAINT fk_assessment_attempts_user_id_users FOREIGN KEY(user_id) REFERENCES users (id) ON DELETE CASCADE,
	CONSTRAINT fk_assessment_attempts_assessment_id_assessments FOREIGN KEY(assessment_id) REFERENCES assessments (id) ON DELETE RESTRICT
);
CREATE INDEX IF NOT EXISTS ix_attempts_user_assessment ON assessment_attempts (user_id, assessment_id);

-- Table: audit_logs
CREATE TABLE IF NOT EXISTS audit_logs (
	id UUID NOT NULL,
	actor_user_id UUID,
	action VARCHAR(120) NOT NULL,
	entity_type VARCHAR(80) NOT NULL,
	entity_id VARCHAR(120),
	before_json JSON,
	after_json JSON,
	request_id VARCHAR(80),
	ip_address VARCHAR(64),
	created_at TIMESTAMP WITH TIME ZONE DEFAULT now() NOT NULL,
	CONSTRAINT pk_audit_logs PRIMARY KEY (id),
	CONSTRAINT fk_audit_logs_actor_user_id_users FOREIGN KEY(actor_user_id) REFERENCES users (id) ON DELETE RESTRICT
);
CREATE INDEX IF NOT EXISTS ix_audit_logs_actor_created ON audit_logs (actor_user_id, created_at);
CREATE INDEX IF NOT EXISTS ix_audit_logs_entity ON audit_logs (entity_type, entity_id);

-- Table: buildings
CREATE TABLE IF NOT EXISTS buildings (
	id UUID NOT NULL,
	institution_id UUID NOT NULL,
	name VARCHAR(160) NOT NULL,
	code VARCHAR(50) NOT NULL,
	department_id UUID,
	CONSTRAINT pk_buildings PRIMARY KEY (id),
	CONSTRAINT bldg_institution_code UNIQUE (institution_id, code),
	CONSTRAINT fk_buildings_institution_id_institutions FOREIGN KEY(institution_id) REFERENCES institutions (id) ON DELETE RESTRICT,
	CONSTRAINT fk_buildings_department_id_departments FOREIGN KEY(department_id) REFERENCES departments (id) ON DELETE SET NULL
);

-- Table: certificates
CREATE TABLE IF NOT EXISTS certificates (
	id UUID NOT NULL,
	user_id UUID NOT NULL,
	title VARCHAR(200) NOT NULL,
	verification_code VARCHAR(64) NOT NULL,
	storage_key VARCHAR(260),
	issued_at TIMESTAMP WITH TIME ZONE DEFAULT now() NOT NULL,
	CONSTRAINT pk_certificates PRIMARY KEY (id),
	CONSTRAINT fk_certificates_user_id_users FOREIGN KEY(user_id) REFERENCES users (id) ON DELETE RESTRICT,
	CONSTRAINT uq_certificates_verification_code UNIQUE (verification_code)
);

-- Table: challenges
CREATE TABLE IF NOT EXISTS challenges (
	id UUID NOT NULL,
	title VARCHAR(200) NOT NULL,
	description TEXT NOT NULL,
	domain VARCHAR(40) NOT NULL,
	points_reward INTEGER NOT NULL,
	allowed_verifier_roles JSON NOT NULL,
	is_active BOOLEAN NOT NULL,
	created_by UUID NOT NULL,
	created_at TIMESTAMP WITH TIME ZONE DEFAULT now() NOT NULL,
	CONSTRAINT pk_challenges PRIMARY KEY (id),
	CONSTRAINT ck_challenges_challenge_points_positive CHECK (points_reward > 0),
	CONSTRAINT fk_challenges_created_by_users FOREIGN KEY(created_by) REFERENCES users (id) ON DELETE RESTRICT
);

-- Table: generated_reports
CREATE TABLE IF NOT EXISTS generated_reports (
	id UUID NOT NULL,
	generated_by UUID NOT NULL,
	report_format VARCHAR(16) NOT NULL,
	period_start VARCHAR(10) NOT NULL,
	period_end VARCHAR(10) NOT NULL,
	filters_json JSON NOT NULL,
	storage_backend VARCHAR(32) NOT NULL,
	storage_key VARCHAR(260) NOT NULL,
	created_at TIMESTAMP WITH TIME ZONE DEFAULT now() NOT NULL,
	CONSTRAINT pk_generated_reports PRIMARY KEY (id),
	CONSTRAINT fk_generated_reports_generated_by_users FOREIGN KEY(generated_by) REFERENCES users (id) ON DELETE RESTRICT
);

-- Table: lessons
CREATE TABLE IF NOT EXISTS lessons (
	id UUID NOT NULL,
	topic_id UUID NOT NULL,
	slug VARCHAR(100) NOT NULL,
	title VARCHAR(200) NOT NULL,
	body_markdown TEXT NOT NULL,
	source_ref VARCHAR(400) NOT NULL,
	is_approved BOOLEAN NOT NULL,
	approved_by UUID,
	estimated_minutes INTEGER NOT NULL,
	created_at TIMESTAMP WITH TIME ZONE DEFAULT now() NOT NULL,
	updated_at TIMESTAMP WITH TIME ZONE DEFAULT now() NOT NULL,
	CONSTRAINT pk_lessons PRIMARY KEY (id),
	CONSTRAINT fk_lessons_topic_id_topics FOREIGN KEY(topic_id) REFERENCES topics (id) ON DELETE RESTRICT,
	CONSTRAINT uq_lessons_slug UNIQUE (slug),
	CONSTRAINT fk_lessons_approved_by_users FOREIGN KEY(approved_by) REFERENCES users (id) ON DELETE SET NULL
);
CREATE INDEX IF NOT EXISTS ix_lessons_topic_approved ON lessons (topic_id, is_approved);

-- Table: point_ledger
CREATE TABLE IF NOT EXISTS point_ledger (
	id UUID NOT NULL,
	user_id UUID NOT NULL,
	source_type VARCHAR(40) NOT NULL,
	source_id VARCHAR(120) NOT NULL,
	points INTEGER NOT NULL,
	awarded_by UUID NOT NULL,
	created_at TIMESTAMP WITH TIME ZONE DEFAULT now() NOT NULL,
	CONSTRAINT pk_point_ledger PRIMARY KEY (id),
	CONSTRAINT uq_ledger_award UNIQUE (source_type, source_id, user_id),
	CONSTRAINT ck_point_ledger_ledger_points_nonzero CHECK (points != 0),
	CONSTRAINT fk_point_ledger_user_id_users FOREIGN KEY(user_id) REFERENCES users (id) ON DELETE RESTRICT,
	CONSTRAINT fk_point_ledger_awarded_by_users FOREIGN KEY(awarded_by) REFERENCES users (id) ON DELETE RESTRICT
);

-- Table: questions
CREATE TABLE IF NOT EXISTS questions (
	id UUID NOT NULL,
	assessment_id UUID NOT NULL,
	prompt TEXT NOT NULL,
	explanation TEXT NOT NULL,
	sort_order INTEGER NOT NULL,
	CONSTRAINT pk_questions PRIMARY KEY (id),
	CONSTRAINT fk_questions_assessment_id_assessments FOREIGN KEY(assessment_id) REFERENCES assessments (id) ON DELETE CASCADE
);

-- Table: user_badges
CREATE TABLE IF NOT EXISTS user_badges (
	id UUID NOT NULL,
	user_id UUID NOT NULL,
	badge_id UUID NOT NULL,
	awarded_at TIMESTAMP WITH TIME ZONE DEFAULT now() NOT NULL,
	CONSTRAINT pk_user_badges PRIMARY KEY (id),
	CONSTRAINT uq_user_badge UNIQUE (user_id, badge_id),
	CONSTRAINT fk_user_badges_user_id_users FOREIGN KEY(user_id) REFERENCES users (id) ON DELETE CASCADE,
	CONSTRAINT fk_user_badges_badge_id_badges FOREIGN KEY(badge_id) REFERENCES badges (id) ON DELETE CASCADE
);

-- Table: carbon_calculations
CREATE TABLE IF NOT EXISTS carbon_calculations (
	id UUID NOT NULL,
	user_id UUID NOT NULL,
	building_id UUID,
	scope VARCHAR(24) NOT NULL,
	period_label VARCHAR(40) NOT NULL,
	formula_version VARCHAR(32) NOT NULL,
	inputs_json JSON NOT NULL,
	breakdown_json JSON NOT NULL,
	factors_snapshot_json JSON NOT NULL,
	assumptions_json JSON NOT NULL,
	recommendations_json JSON NOT NULL,
	total_kg_co2e NUMERIC(14, 4) NOT NULL,
	largest_category VARCHAR(40) NOT NULL,
	created_at TIMESTAMP WITH TIME ZONE DEFAULT now() NOT NULL,
	CONSTRAINT pk_carbon_calculations PRIMARY KEY (id),
	CONSTRAINT ck_carbon_calculations_valid_carbon_scope CHECK (scope IN ('individual', 'institutional')),
	CONSTRAINT ck_carbon_calculations_carbon_total_non_negative CHECK (total_kg_co2e >= 0),
	CONSTRAINT fk_carbon_calculations_user_id_users FOREIGN KEY(user_id) REFERENCES users (id) ON DELETE RESTRICT,
	CONSTRAINT fk_carbon_calculations_building_id_buildings FOREIGN KEY(building_id) REFERENCES buildings (id) ON DELETE SET NULL
);
CREATE INDEX IF NOT EXISTS ix_carbon_user_created ON carbon_calculations (user_id, created_at);

-- Table: challenge_submissions
CREATE TABLE IF NOT EXISTS challenge_submissions (
	id UUID NOT NULL,
	challenge_id UUID NOT NULL,
	user_id UUID NOT NULL,
	prior_submission_id UUID,
	summary_note TEXT NOT NULL,
	evidence_storage_backend VARCHAR(32),
	evidence_storage_key VARCHAR(260),
	verification_status VARCHAR(24) NOT NULL,
	verified_by UUID,
	verification_note TEXT,
	verified_at TIMESTAMP WITH TIME ZONE,
	created_at TIMESTAMP WITH TIME ZONE DEFAULT now() NOT NULL,
	CONSTRAINT pk_challenge_submissions PRIMARY KEY (id),
	CONSTRAINT ck_challenge_submissions_valid_verification_status CHECK (verification_status IN ('self_reported', 'verified', 'rejected')),
	CONSTRAINT fk_challenge_submissions_challenge_id_challenges FOREIGN KEY(challenge_id) REFERENCES challenges (id) ON DELETE RESTRICT,
	CONSTRAINT fk_challenge_submissions_user_id_users FOREIGN KEY(user_id) REFERENCES users (id) ON DELETE RESTRICT,
	CONSTRAINT fk_challenge_submissions_prior_submission_id_challenge__f4c8 FOREIGN KEY(prior_submission_id) REFERENCES challenge_submissions (id) ON DELETE SET NULL,
	CONSTRAINT fk_challenge_submissions_verified_by_users FOREIGN KEY(verified_by) REFERENCES users (id) ON DELETE RESTRICT
);
CREATE INDEX IF NOT EXISTS ix_submissions_status_created ON challenge_submissions (verification_status, created_at);

-- Table: meters
CREATE TABLE IF NOT EXISTS meters (
	id UUID NOT NULL,
	building_id UUID NOT NULL,
	code VARCHAR(80) NOT NULL,
	label VARCHAR(160) NOT NULL,
	utility_type VARCHAR(24) NOT NULL,
	unit VARCHAR(16) NOT NULL,
	reading_kind VARCHAR(24) NOT NULL,
	is_active BOOLEAN NOT NULL,
	created_at TIMESTAMP WITH TIME ZONE DEFAULT now() NOT NULL,
	CONSTRAINT pk_meters PRIMARY KEY (id),
	CONSTRAINT ck_meters_valid_utility_type CHECK (utility_type IN ('water', 'electricity')),
	CONSTRAINT ck_meters_valid_reading_kind CHECK (reading_kind IN ('cumulative', 'interval_delta')),
	CONSTRAINT fk_meters_building_id_buildings FOREIGN KEY(building_id) REFERENCES buildings (id) ON DELETE RESTRICT,
	CONSTRAINT uq_meters_code UNIQUE (code)
);

-- Table: pathway_items
CREATE TABLE IF NOT EXISTS pathway_items (
	id UUID NOT NULL,
	user_id UUID NOT NULL,
	topic_id UUID NOT NULL,
	lesson_id UUID NOT NULL,
	reason_code VARCHAR(64) NOT NULL,
	reason_text VARCHAR(300) NOT NULL,
	is_resolved BOOLEAN NOT NULL,
	created_at TIMESTAMP WITH TIME ZONE DEFAULT now() NOT NULL,
	CONSTRAINT pk_pathway_items PRIMARY KEY (id),
	CONSTRAINT uq_user_pathway_item UNIQUE (user_id, lesson_id, reason_code),
	CONSTRAINT fk_pathway_items_user_id_users FOREIGN KEY(user_id) REFERENCES users (id) ON DELETE CASCADE,
	CONSTRAINT fk_pathway_items_topic_id_topics FOREIGN KEY(topic_id) REFERENCES topics (id) ON DELETE CASCADE,
	CONSTRAINT fk_pathway_items_lesson_id_lessons FOREIGN KEY(lesson_id) REFERENCES lessons (id) ON DELETE CASCADE
);

-- Table: question_options
CREATE TABLE IF NOT EXISTS question_options (
	id UUID NOT NULL,
	question_id UUID NOT NULL,
	label TEXT NOT NULL,
	is_correct BOOLEAN NOT NULL,
	CONSTRAINT pk_question_options PRIMARY KEY (id),
	CONSTRAINT fk_question_options_question_id_questions FOREIGN KEY(question_id) REFERENCES questions (id) ON DELETE CASCADE
);

-- Table: user_lesson_progress
CREATE TABLE IF NOT EXISTS user_lesson_progress (
	id UUID NOT NULL,
	user_id UUID NOT NULL,
	lesson_id UUID NOT NULL,
	completed BOOLEAN NOT NULL,
	completed_at TIMESTAMP WITH TIME ZONE,
	CONSTRAINT pk_user_lesson_progress PRIMARY KEY (id),
	CONSTRAINT uq_user_lesson UNIQUE (user_id, lesson_id),
	CONSTRAINT fk_user_lesson_progress_user_id_users FOREIGN KEY(user_id) REFERENCES users (id) ON DELETE CASCADE,
	CONSTRAINT fk_user_lesson_progress_lesson_id_lessons FOREIGN KEY(lesson_id) REFERENCES lessons (id) ON DELETE CASCADE
);

-- Table: waste_classifications
CREATE TABLE IF NOT EXISTS waste_classifications (
	id UUID NOT NULL,
	user_id UUID NOT NULL,
	building_id UUID,
	category_key VARCHAR(64) NOT NULL,
	confidence FLOAT NOT NULL,
	top2_margin FLOAT NOT NULL,
	needs_human_review BOOLEAN NOT NULL,
	model_version VARCHAR(80) NOT NULL,
	image_storage_backend VARCHAR(32) NOT NULL,
	image_storage_key VARCHAR(260) NOT NULL,
	advisory_second_opinion JSON,
	reviewed_by UUID,
	reviewed_category_key VARCHAR(64),
	created_at TIMESTAMP WITH TIME ZONE DEFAULT now() NOT NULL,
	CONSTRAINT pk_waste_classifications PRIMARY KEY (id),
	CONSTRAINT ck_waste_classifications_valid_confidence CHECK (confidence >= 0 AND confidence <= 1),
	CONSTRAINT fk_waste_classifications_user_id_users FOREIGN KEY(user_id) REFERENCES users (id) ON DELETE RESTRICT,
	CONSTRAINT fk_waste_classifications_building_id_buildings FOREIGN KEY(building_id) REFERENCES buildings (id) ON DELETE SET NULL,
	CONSTRAINT fk_waste_classifications_reviewed_by_users FOREIGN KEY(reviewed_by) REFERENCES users (id) ON DELETE SET NULL
);
CREATE INDEX IF NOT EXISTS ix_waste_class_user_created ON waste_classifications (user_id, created_at);

-- Table: waste_collections
CREATE TABLE IF NOT EXISTS waste_collections (
	id UUID NOT NULL,
	building_id UUID,
	category_key VARCHAR(64) NOT NULL,
	weight_kg NUMERIC(12, 3) NOT NULL,
	source_type VARCHAR(24) NOT NULL,
	recorded_by UUID NOT NULL,
	notes TEXT NOT NULL,
	collected_at TIMESTAMP WITH TIME ZONE NOT NULL,
	created_at TIMESTAMP WITH TIME ZONE DEFAULT now() NOT NULL,
	CONSTRAINT pk_waste_collections PRIMARY KEY (id),
	CONSTRAINT ck_waste_collections_collection_weight_positive CHECK (weight_kg > 0),
	CONSTRAINT fk_waste_collections_building_id_buildings FOREIGN KEY(building_id) REFERENCES buildings (id) ON DELETE SET NULL,
	CONSTRAINT fk_waste_collections_recorded_by_users FOREIGN KEY(recorded_by) REFERENCES users (id) ON DELETE RESTRICT
);

-- Table: resource_anomalies
CREATE TABLE IF NOT EXISTS resource_anomalies (
	id UUID NOT NULL,
	meter_id UUID NOT NULL,
	bucket_date VARCHAR(10) NOT NULL,
	observed_delta NUMERIC(14, 4) NOT NULL,
	expected_value NUMERIC(14, 4),
	upper_bound NUMERIC(14, 4),
	detector_method VARCHAR(80) NOT NULL,
	severity_score FLOAT NOT NULL,
	explanation TEXT NOT NULL,
	anomaly_status VARCHAR(32) NOT NULL,
	investigated_by UUID,
	investigation_note TEXT,
	created_at TIMESTAMP WITH TIME ZONE DEFAULT now() NOT NULL,
	CONSTRAINT pk_resource_anomalies PRIMARY KEY (id),
	CONSTRAINT ck_resource_anomalies_valid_anomaly_status CHECK (anomaly_status IN ('open_investigation', 'confirmed_issue', 'false_positive', 'resolved')),
	CONSTRAINT fk_resource_anomalies_meter_id_meters FOREIGN KEY(meter_id) REFERENCES meters (id) ON DELETE CASCADE,
	CONSTRAINT fk_resource_anomalies_investigated_by_users FOREIGN KEY(investigated_by) REFERENCES users (id) ON DELETE SET NULL
);

-- Table: resource_forecasts
CREATE TABLE IF NOT EXISTS resource_forecasts (
	id UUID NOT NULL,
	meter_id UUID NOT NULL,
	model_name VARCHAR(80) NOT NULL,
	tier VARCHAR(32) NOT NULL,
	horizon_days INTEGER NOT NULL,
	forecast_json JSON NOT NULL,
	metrics_json JSON,
	generated_at TIMESTAMP WITH TIME ZONE DEFAULT now() NOT NULL,
	CONSTRAINT pk_resource_forecasts PRIMARY KEY (id),
	CONSTRAINT fk_resource_forecasts_meter_id_meters FOREIGN KEY(meter_id) REFERENCES meters (id) ON DELETE CASCADE
);

-- Table: resource_readings
CREATE TABLE IF NOT EXISTS resource_readings (
	id UUID NOT NULL,
	meter_id UUID NOT NULL,
	recorded_at TIMESTAMP WITH TIME ZONE NOT NULL,
	value NUMERIC(14, 4) NOT NULL,
	delta_value NUMERIC(14, 4),
	source_type VARCHAR(24) NOT NULL,
	is_meter_reset BOOLEAN NOT NULL,
	idempotency_key VARCHAR(120),
	voided_at TIMESTAMP WITH TIME ZONE,
	void_reason VARCHAR(240),
	replaces_reading_id UUID,
	recorded_by UUID NOT NULL,
	created_at TIMESTAMP WITH TIME ZONE DEFAULT now() NOT NULL,
	CONSTRAINT pk_resource_readings PRIMARY KEY (id),
	CONSTRAINT uq_meter_recorded_at UNIQUE (meter_id, recorded_at),
	CONSTRAINT ck_resource_readings_reading_value_non_negative CHECK (value >= 0),
	CONSTRAINT ck_resource_readings_valid_reading_source_type CHECK (source_type IN ('manual', 'iot', 'synthetic_demo')),
	CONSTRAINT fk_resource_readings_meter_id_meters FOREIGN KEY(meter_id) REFERENCES meters (id) ON DELETE RESTRICT,
	CONSTRAINT uq_resource_readings_idempotency_key UNIQUE (idempotency_key),
	CONSTRAINT fk_resource_readings_replaces_reading_id_resource_readings FOREIGN KEY(replaces_reading_id) REFERENCES resource_readings (id) ON DELETE SET NULL,
	CONSTRAINT fk_resource_readings_recorded_by_users FOREIGN KEY(recorded_by) REFERENCES users (id) ON DELETE RESTRICT
);
CREATE INDEX IF NOT EXISTS ix_readings_meter_time ON resource_readings (meter_id, recorded_at);

-- Table: waste_recovery_records
CREATE TABLE IF NOT EXISTS waste_recovery_records (
	id UUID NOT NULL,
	collection_id UUID,
	category_key VARCHAR(64) NOT NULL,
	weight_kg NUMERIC(12, 3) NOT NULL,
	recovery_partner VARCHAR(180) NOT NULL,
	evidence_storage_backend VARCHAR(32),
	evidence_storage_key VARCHAR(260),
	source_type VARCHAR(24) NOT NULL,
	recorded_by UUID NOT NULL,
	verified_by UUID,
	verified_at TIMESTAMP WITH TIME ZONE,
	recovered_at TIMESTAMP WITH TIME ZONE NOT NULL,
	created_at TIMESTAMP WITH TIME ZONE DEFAULT now() NOT NULL,
	CONSTRAINT pk_waste_recovery_records PRIMARY KEY (id),
	CONSTRAINT ck_waste_recovery_records_recovery_weight_positive CHECK (weight_kg > 0),
	CONSTRAINT ck_waste_recovery_records_verified_requires_evidence CHECK (verified_by IS NULL OR evidence_storage_key IS NOT NULL),
	CONSTRAINT ck_waste_recovery_records_valid_recovery_source_type CHECK (source_type IN ('manual', 'partner', 'synthetic_demo')),
	CONSTRAINT fk_waste_recovery_records_collection_id_waste_collections FOREIGN KEY(collection_id) REFERENCES waste_collections (id) ON DELETE SET NULL,
	CONSTRAINT fk_waste_recovery_records_recorded_by_users FOREIGN KEY(recorded_by) REFERENCES users (id) ON DELETE RESTRICT,
	CONSTRAINT fk_waste_recovery_records_verified_by_users FOREIGN KEY(verified_by) REFERENCES users (id) ON DELETE RESTRICT
);

-- Hardening: Immutable append-only audit_logs trigger
CREATE OR REPLACE FUNCTION prevent_audit_log_mutation()
RETURNS trigger AS $$
BEGIN
    RAISE EXCEPTION 'audit_logs is append-only; % is prohibited.', TG_OP;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_audit_logs_immutable ON audit_logs;
CREATE TRIGGER trg_audit_logs_immutable
BEFORE UPDATE OR DELETE ON audit_logs
FOR EACH ROW EXECUTE FUNCTION prevent_audit_log_mutation();

-- Hardening: Full-text search GIN index for grounded M1 learning assistant
CREATE INDEX IF NOT EXISTS ix_lessons_fts_gin
ON lessons
USING GIN (to_tsvector('english', coalesce(title, '') || ' ' || coalesce(body_markdown, '')));

-- Stamp Alembic revision table so future `alembic upgrade head` stays in sync
CREATE TABLE IF NOT EXISTS alembic_version (version_num VARCHAR(32) NOT NULL PRIMARY KEY);
INSERT INTO alembic_version (version_num) VALUES ('0001_initial_baseline') ON CONFLICT (version_num) DO NOTHING;

-- =======================================================================
-- Idempotent Starter Seed Data (Mama Ngina University College baseline)
-- =======================================================================

INSERT INTO institutions (id, name, code, country_code, timezone)
VALUES ('dd99a55a-5133-4862-966e-53ffa7a63e2c', 'Mama Ngina University College', 'MNUC', 'KE', 'Africa/Nairobi')
ON CONFLICT (code) DO NOTHING;

INSERT INTO departments (id, institution_id, name, code) SELECT 'eabdffab-8076-4351-913b-2d40fd986759', id, 'Computing and Information Technology', 'CIT' FROM institutions WHERE code = 'MNUC' ON CONFLICT (institution_id, code) DO NOTHING;
INSERT INTO departments (id, institution_id, name, code) SELECT 'f192e63e-435c-42ac-820b-3a81718b4724', id, 'Pure and Applied Sciences', 'SCI' FROM institutions WHERE code = 'MNUC' ON CONFLICT (institution_id, code) DO NOTHING;
INSERT INTO departments (id, institution_id, name, code) SELECT 'bb0d4f0c-5100-4af1-ae86-5b88332b33be', id, 'Campus Operations and Facilities', 'OPS' FROM institutions WHERE code = 'MNUC' ON CONFLICT (institution_id, code) DO NOTHING;

INSERT INTO buildings (id, institution_id, name, code, department_id) SELECT 'cadaa0d0-2a9a-4be9-b1ac-809a09b2388c', i.id, 'Administration Block', 'ADMIN', d.id FROM institutions i LEFT JOIN departments d ON d.institution_id = i.id AND d.code = 'OPS' WHERE i.code = 'MNUC' ON CONFLICT (institution_id, code) DO NOTHING;
INSERT INTO buildings (id, institution_id, name, code, department_id) SELECT '69af4613-c10d-4de1-87df-2dc2a3f6a449', i.id, 'Computing & Innovation Block', 'LAB_CIT', d.id FROM institutions i LEFT JOIN departments d ON d.institution_id = i.id AND d.code = 'CIT' WHERE i.code = 'MNUC' ON CONFLICT (institution_id, code) DO NOTHING;
INSERT INTO buildings (id, institution_id, name, code, department_id) SELECT '1d089b9a-dc43-421e-935f-489aa584a018', i.id, 'Student Residence Block A', 'HOSTEL_A', d.id FROM institutions i LEFT JOIN departments d ON d.institution_id = i.id AND d.code = 'OPS' WHERE i.code = 'MNUC' ON CONFLICT (institution_id, code) DO NOTHING;

INSERT INTO topics (id, slug, title, description, sdg_tags) VALUES ('c2c0897d-a815-4c3e-923d-e443473820b8', 'climate-change', 'Climate Change & Mitigation', 'Greenhouse gases, global warming, and campus decarbonization.', '["SDG 13"]'::json) ON CONFLICT (slug) DO NOTHING;
INSERT INTO topics (id, slug, title, description, sdg_tags) VALUES ('ace35488-99d7-4171-9d72-9c79710826a1', 'biodiversity', 'Biodiversity & Ecosystems', 'Protecting Kenyan habitats, native flora, and urban green spaces.', '["SDG 15"]'::json) ON CONFLICT (slug) DO NOTHING;
INSERT INTO topics (id, slug, title, description, sdg_tags) VALUES ('47c6c205-6eab-43ac-be08-47dc82598d8d', 'renewable-energy', 'Renewable Energy', 'Solar, geothermal, wind, and Kenya''s clean electricity grid mix.', '["SDG 7"]'::json) ON CONFLICT (slug) DO NOTHING;
INSERT INTO topics (id, slug, title, description, sdg_tags) VALUES ('eb9c7f7c-12d9-4eae-ac22-f8cdc4294d0a', 'food-security', 'Sustainable Food Security', 'Food waste reduction, low-carbon diets, and resilient agriculture.', '["SDG 2", "SDG 12"]'::json) ON CONFLICT (slug) DO NOTHING;
INSERT INTO topics (id, slug, title, description, sdg_tags) VALUES ('876c0ef9-20ab-4367-9703-ea564261e53f', 'water-conservation', 'Water Conservation', 'Leak investigation, harvesting, and efficient campus water use.', '["SDG 6"]'::json) ON CONFLICT (slug) DO NOTHING;
INSERT INTO topics (id, slug, title, description, sdg_tags) VALUES ('44ab6b2b-8cc0-4d15-82ae-6e4c257d2aa8', 'waste-management', 'Waste Management & Circularity', 'Segregation, recycling realities, e-waste handling, and recovery proof.', '["SDG 11", "SDG 12"]'::json) ON CONFLICT (slug) DO NOTHING;
INSERT INTO topics (id, slug, title, description, sdg_tags) VALUES ('6fb84fd0-fb3c-46a1-934a-ffe476da5a79', 'responsible-consumption', 'Responsible Consumption', 'Lifecycle thinking, reuse, and procurement choices.', '["SDG 12"]'::json) ON CONFLICT (slug) DO NOTHING;

INSERT INTO lessons (id, topic_id, slug, title, body_markdown, source_ref, is_approved, estimated_minutes) SELECT '424a72de-5afb-46e0-84f2-ad0f7a88c561', t.id, 'waste-segregation-basics', 'Source Segregation: Why Classification Is Not Recycling', 'Proper source segregation separates plastic, paper, cardboard, metal, glass, organic waste, and e-waste before contamination occurs. Critically, classifying an item as recyclable only guides sorting — actual recovery happens only when collected materials reach an authorized recycler with verifiable weight and receipt records.', 'UNEP Waste Management Guidelines / EcoLearn AI Curriculum Baseline (verify exact edition)', true, 10 FROM topics t WHERE t.slug = 'waste-management' ON CONFLICT (slug) DO NOTHING;
INSERT INTO lessons (id, topic_id, slug, title, body_markdown, source_ref, is_approved, estimated_minutes) SELECT '7ee0cf17-fc05-424d-96de-d9a51cd3b0f0', t.id, 'water-anomaly-investigation', 'Understanding Water Meter Anomalies', 'A sudden spike in daily water consumption is an indicator for physical investigation, not automatic proof of a pipe leak. Facilities teams should check for open taps, irrigation schedules, tank refills, cleaning days, or meter reading typos before confirming an issue.', 'UN-Water Efficiency Guidance / EcoLearn AI Curriculum Baseline (verify exact edition)', true, 10 FROM topics t WHERE t.slug = 'water-conservation' ON CONFLICT (slug) DO NOTHING;
INSERT INTO lessons (id, topic_id, slug, title, body_markdown, source_ref, is_approved, estimated_minutes) SELECT '423d9ac6-c851-4cd3-8cdb-43d6ebe3baba', t.id, 'kenya-grid-context', 'Renewable Electricity in Kenya', 'Kenya''s electricity grid features a high share of renewable generation including geothermal, hydro, wind, and solar power. Carbon footprint calculations must always cite the specific year, methodology (location-based vs. marginal), and official EPRA source.', 'Kenya EPRA Energy & Petroleum Statistics Report (primary PDF citation pending verification)', true, 10 FROM topics t WHERE t.slug = 'renewable-energy' ON CONFLICT (slug) DO NOTHING;

INSERT INTO waste_disposal_rules (id, category_key, display_name, bin_label, bin_color_hint, instructions, collector_note, recyclable, requires_special_handling) VALUES ('0697fd26-a837-48c9-92e5-a4ab391ba9e3', 'plastic', 'Plastic', 'Blue Bin — Clean Plastics', 'blue', 'Empty, rinse, and flatten PET bottles/containers. Remove food residue before disposal.', 'Authorized plastics recycler', true, false) ON CONFLICT (category_key) DO NOTHING;
INSERT INTO waste_disposal_rules (id, category_key, display_name, bin_label, bin_color_hint, instructions, collector_note, recyclable, requires_special_handling) VALUES ('e61c74f4-691c-42b7-8260-16cff9bde2ed', 'paper', 'Paper', 'Green Bin — Clean Paper', 'green', 'Keep paper dry and free from oil or food stains. Do not mix laminated sheets.', 'Paper recovery partner', true, false) ON CONFLICT (category_key) DO NOTHING;
INSERT INTO waste_disposal_rules (id, category_key, display_name, bin_label, bin_color_hint, instructions, collector_note, recyclable, requires_special_handling) VALUES ('53ac3333-e2f1-473f-888e-5a4d887290ac', 'cardboard', 'Cardboard', 'Green Bin — Flattened Cardboard', 'green', 'Flatten dry boxes and remove heavy tape where practical.', 'Cardboard recycler', true, false) ON CONFLICT (category_key) DO NOTHING;
INSERT INTO waste_disposal_rules (id, category_key, display_name, bin_label, bin_color_hint, instructions, collector_note, recyclable, requires_special_handling) VALUES ('d7fd5e5e-cf74-44d7-9df1-d0e310dd2ec1', 'metal', 'Metal', 'Yellow Bin — Metals & Cans', 'yellow', 'Empty beverage cans and clean tins. Avoid sharp exposed edges.', 'Scrap metal recovery', true, false) ON CONFLICT (category_key) DO NOTHING;
INSERT INTO waste_disposal_rules (id, category_key, display_name, bin_label, bin_color_hint, instructions, collector_note, recyclable, requires_special_handling) VALUES ('2dcf868a-ea4e-4c45-a5ed-cd4c94629091', 'glass', 'Glass', 'Clear/White Bin — Glass', 'white', 'Handle intact bottles carefully. Wrap broken glass separately for staff pickup.', 'Glass recycler', true, true) ON CONFLICT (category_key) DO NOTHING;
INSERT INTO waste_disposal_rules (id, category_key, display_name, bin_label, bin_color_hint, instructions, collector_note, recyclable, requires_special_handling) VALUES ('9221e895-11ce-45cf-9898-70e0e329a886', 'e_waste', 'Electronic Waste', 'Designated E-Waste Drop-Off', 'amber', 'Never place batteries, cables, phones, or circuit boards in general bins. Hand to facilities/IT.', 'Licensed NEMA e-waste handler', true, true) ON CONFLICT (category_key) DO NOTHING;
INSERT INTO waste_disposal_rules (id, category_key, display_name, bin_label, bin_color_hint, instructions, collector_note, recyclable, requires_special_handling) VALUES ('5904f6ae-ec4a-407f-b7e9-0919e3948cc6', 'general_waste', 'General / Non-Recyclable', 'Black Bin — General Waste', 'slate', 'Contaminated wrappers, tissues, and mixed residual items that cannot be cleanly recycled.', 'Municipal collection', false, false) ON CONFLICT (category_key) DO NOTHING;

INSERT INTO emission_factors (id, category, factor_key, label, region, value, unit, factor_version, source_citation, verification_status) VALUES ('ba1d089c-6622-4d1a-8ef4-20ba27335a06', 'electricity', 'grid_ke', 'Kenya Grid Electricity (Location-based placeholder)', 'KE', 0.052000, 'kg CO2e/kWh', '2026.0-draft', 'Kenya EPRA statistics summary — verify primary PDF before publication', 'pending_primary_pdf_check') ON CONFLICT (category, factor_key, factor_version) DO NOTHING;
INSERT INTO emission_factors (id, category, factor_key, label, region, value, unit, factor_version, source_citation, verification_status) VALUES ('778a9b3a-c66c-42c0-b926-047dc103f836', 'transport', 'matatu_bus', 'Public Bus / Matatu (per passenger-km)', 'KE', 0.105000, 'kg CO2e/km', '2026.0-draft', 'UK DESNZ/DEFRA Conversion Factors — verify exact table year', 'pending_primary_pdf_check') ON CONFLICT (category, factor_key, factor_version) DO NOTHING;
INSERT INTO emission_factors (id, category, factor_key, label, region, value, unit, factor_version, source_citation, verification_status) VALUES ('06a7e5ed-d01b-4ae4-9ed9-f04c8e7953f5', 'transport', 'petrol_car', 'Petrol Car (average, per km)', 'KE', 0.171000, 'kg CO2e/km', '2026.0-draft', 'UK DESNZ/DEFRA Conversion Factors — verify exact table year', 'pending_primary_pdf_check') ON CONFLICT (category, factor_key, factor_version) DO NOTHING;
INSERT INTO emission_factors (id, category, factor_key, label, region, value, unit, factor_version, source_citation, verification_status) VALUES ('08ec8da1-e5a2-4ecb-928c-0a96a969519a', 'transport', 'boda_motorcycle', 'Motorcycle / Boda (per km)', 'KE', 0.113000, 'kg CO2e/km', '2026.0-draft', 'UK DESNZ/DEFRA Conversion Factors — verify exact table year', 'pending_primary_pdf_check') ON CONFLICT (category, factor_key, factor_version) DO NOTHING;
INSERT INTO emission_factors (id, category, factor_key, label, region, value, unit, factor_version, source_citation, verification_status) VALUES ('3cbaf11b-e570-47b5-8eab-12606fa974db', 'transport', 'bicycle_walk', 'Walking or Bicycle', 'KE', 0.000000, 'kg CO2e/km', '2026.0-draft', 'Zero direct tailpipe emissions', 'pending_primary_pdf_check') ON CONFLICT (category, factor_key, factor_version) DO NOTHING;
INSERT INTO emission_factors (id, category, factor_key, label, region, value, unit, factor_version, source_citation, verification_status) VALUES ('748959ea-aa72-4235-b081-1a6ddae33bf1', 'waste', 'landfill_mixed', 'Mixed Waste Sent to Landfill', 'KE', 0.467000, 'kg CO2e/kg', '2026.0-draft', 'IPCC / DEFRA municipal waste baseline — verify exact table year', 'pending_primary_pdf_check') ON CONFLICT (category, factor_key, factor_version) DO NOTHING;
INSERT INTO emission_factors (id, category, factor_key, label, region, value, unit, factor_version, source_citation, verification_status) VALUES ('175dd86a-5771-402c-8246-f4b3bd7a29a4', 'waste', 'diverted_recycled', 'Clean Diverted / Recycled Fraction', 'KE', 0.021000, 'kg CO2e/kg', '2026.0-draft', 'Sorting & transport handling estimate — verify exact table year', 'pending_primary_pdf_check') ON CONFLICT (category, factor_key, factor_version) DO NOTHING;
INSERT INTO emission_factors (id, category, factor_key, label, region, value, unit, factor_version, source_citation, verification_status) VALUES ('f293bd6a-45ae-4448-b660-35944f162e3b', 'diet', 'plant_forward', 'Plant-Forward Daily Diet', 'KE', 2.100000, 'kg CO2e/day', '2026.0-draft', 'Reference dietary footprint estimate — verify primary literature', 'pending_primary_pdf_check') ON CONFLICT (category, factor_key, factor_version) DO NOTHING;
INSERT INTO emission_factors (id, category, factor_key, label, region, value, unit, factor_version, source_citation, verification_status) VALUES ('54a08543-f05a-404f-bb76-b0f0101d84df', 'diet', 'mixed_omnivore', 'Mixed Omnivore Daily Diet', 'KE', 4.500000, 'kg CO2e/day', '2026.0-draft', 'Reference dietary footprint estimate — verify primary literature', 'pending_primary_pdf_check') ON CONFLICT (category, factor_key, factor_version) DO NOTHING;
INSERT INTO emission_factors (id, category, factor_key, label, region, value, unit, factor_version, source_citation, verification_status) VALUES ('9ddb8235-38b5-491b-ba99-6d6b63ed26d6', 'diet', 'high_red_meat', 'High Red-Meat Daily Diet', 'KE', 7.200000, 'kg CO2e/day', '2026.0-draft', 'Reference dietary footprint estimate — verify primary literature', 'pending_primary_pdf_check') ON CONFLICT (category, factor_key, factor_version) DO NOTHING;

INSERT INTO badges (id, code, title, description, min_verified_points) VALUES ('29952bbc-788e-4478-b2c5-aae57d5f4a20', 'first_verified', 'Verified Action Starter', 'Earned your first staff-verified sustainability challenge reward.', 1) ON CONFLICT (code) DO NOTHING;
INSERT INTO badges (id, code, title, description, min_verified_points) VALUES ('1f5d764f-829e-4a4d-86e1-f02e0ccf14f3', 'eco_champion', 'EcoLearn Champion', 'Reached 100 verified sustainability points.', 100) ON CONFLICT (code) DO NOTHING;
INSERT INTO badges (id, code, title, description, min_verified_points) VALUES ('b0a21852-8d71-496e-bfda-c5f3095be124', 'campus_steward', 'Campus Steward', 'Reached 250 verified sustainability points.', 250) ON CONFLICT (code) DO NOTHING;

-- Starter quiz (waste-management)
DO $$
DECLARE v_topic_id uuid; v_quiz_id uuid; v_q_id uuid;
BEGIN
  SELECT id INTO v_topic_id FROM topics WHERE slug = 'waste-management';
  IF v_topic_id IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM assessments WHERE topic_id = v_topic_id AND title = 'Waste Segregation & Honesty Check'
  ) THEN
    v_quiz_id := '0fb5e486-de30-4173-92a5-98ef97c85b84'::uuid;
    v_q_id := 'fbca0c25-2b78-4f7f-b9f3-6e8bcc96c2be'::uuid;
    INSERT INTO assessments (id, topic_id, title, assessment_kind, pass_threshold_pct, is_active)
    VALUES (v_quiz_id, v_topic_id, 'Waste Segregation & Honesty Check', 'quiz', 70.0, true);
    INSERT INTO questions (id, assessment_id, prompt, explanation, sort_order)
    VALUES (v_q_id, v_quiz_id, 'When can a waste item legitimately be counted as recycled/recovered in EcoLearn AI?', 'Classification only guides sorting; recovery requires authorized evidence.', 1);
    INSERT INTO question_options (id, question_id, label, is_correct) VALUES
      ('82794c57-cc58-45de-926f-debb4d917082', v_q_id, 'As soon as the AI classifies a photo as recyclable', false),
      ('7625d533-a1fe-4fd4-9d2f-9f73891dd207', v_q_id, 'Only after authorized staff log recovery with verifiable evidence', true),
      ('09319915-b35e-4b38-a2d3-c5a29e1d1b9a', v_q_id, 'Whenever a student self-reports dropping it in a bin', false);
  END IF;
END $$;

COMMIT;
