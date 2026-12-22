"""Shared strict Pydantic v2 vocabulary for EcoLearn AI education content.

ONE vocabulary validates ALL THREE content sources:
1. Curriculum JSON seed files (backend/seed_data/curriculum/<topic>/<lesson>.json)
2. Lesson Studio AI generation output (StudioGenerationSchema)
3. Educator/admin edits of studio drafts (PATCH bodies)

Block models form a discriminated union on the literal ``type`` field so an
unknown or misspelled block type fails validation loudly instead of silently
rendering nothing. Every field is required unless an explicit default is noted;
all strings are non-empty (min_length=1). Cross-field integrity (e.g. "the
quiz must have exactly one correct option") is enforced with model validators
so corrupt content can never reach students.
"""

from __future__ import annotations

import re
from typing import Annotated, Literal

from pydantic import BaseModel, ConfigDict, Field, StringConstraints, field_validator, model_validator

# ---------------------------------------------------------------------------
# Field constraints
# ---------------------------------------------------------------------------

NonEmptyStr = Annotated[str, StringConstraints(min_length=1)]
KebabSlug = Annotated[str, StringConstraints(min_length=1, max_length=100, pattern=r"^[a-z0-9]+(-[a-z0-9]+)*$")]

_KEBAB_RE = re.compile(r"^[a-z0-9]+(-[a-z0-9]+)*$")

# The 7 canonical topic slugs (mirrors seed.py TOPICS and the offline validator).
TopicSlug = Literal[
    "climate-change",
    "biodiversity",
    "renewable-energy",
    "food-security",
    "water-conservation",
    "waste-management",
    "responsible-consumption",
]


# ---------------------------------------------------------------------------
# Content block models (discriminated union on "type")
# ---------------------------------------------------------------------------


class ScenarioOption(BaseModel):
    model_config = ConfigDict(extra="forbid")

    id: NonEmptyStr
    label: NonEmptyStr
    feedback: NonEmptyStr


class ScenarioDecisionBlock(BaseModel):
    model_config = ConfigDict(extra="forbid")

    type: Literal["scenario_decision"]
    situation: NonEmptyStr
    options: list[ScenarioOption] = Field(min_length=2)
    best_option_id: NonEmptyStr
    teaching_note: NonEmptyStr

    @model_validator(mode="after")
    def _best_option_must_reference_an_option(self) -> "ScenarioDecisionBlock":
        option_ids = {option.id for option in self.options}
        if self.best_option_id not in option_ids:
            raise ValueError(
                f"best_option_id '{self.best_option_id}' does not match any option id "
                f"({', '.join(sorted(option_ids))})"
            )
        return self


class ExplanationCardBlock(BaseModel):
    model_config = ConfigDict(extra="forbid")

    type: Literal["explanation_card"]
    heading: NonEmptyStr
    body: NonEmptyStr


class VisualCardBlock(BaseModel):
    model_config = ConfigDict(extra="forbid")

    type: Literal["visual_card"]
    heading: NonEmptyStr
    stat: NonEmptyStr
    stat_label: NonEmptyStr
    body: NonEmptyStr
    source: NonEmptyStr


class TypedLabel(BaseModel):
    model_config = ConfigDict(extra="forbid")

    id: NonEmptyStr
    label: NonEmptyStr


class SortItem(BaseModel):
    model_config = ConfigDict(extra="forbid")

    id: NonEmptyStr
    label: NonEmptyStr
    correct_category_id: NonEmptyStr
    explanation: NonEmptyStr


class DragSortBlock(BaseModel):
    model_config = ConfigDict(extra="forbid")

    type: Literal["drag_sort"]
    instruction: NonEmptyStr
    categories: list[TypedLabel] = Field(min_length=2)
    items: list[SortItem] = Field(min_length=3)

    @model_validator(mode="after")
    def _items_must_reference_categories(self) -> "DragSortBlock":
        category_ids = {category.id for category in self.categories}
        for item in self.items:
            if item.correct_category_id not in category_ids:
                raise ValueError(
                    f"item '{item.id}' correct_category_id '{item.correct_category_id}' "
                    f"does not match any category id ({', '.join(sorted(category_ids))})"
                )
        return self


class PredictRevealBlock(BaseModel):
    model_config = ConfigDict(extra="forbid")

    type: Literal["predict_reveal"]
    prompt: NonEmptyStr
    reveal: NonEmptyStr
    explanation: NonEmptyStr


class CalcInput(BaseModel):
    model_config = ConfigDict(extra="forbid")

    key: NonEmptyStr
    label: NonEmptyStr
    unit: NonEmptyStr
    default: float


class CalculationBlock(BaseModel):
    model_config = ConfigDict(extra="forbid")

    type: Literal["calculation"]
    title: NonEmptyStr
    formula_kind: Literal["electricity_co2e", "waste_diverted_pct"]
    inputs: list[CalcInput] = Field(min_length=1)
    note: NonEmptyStr


class QuizOption(BaseModel):
    model_config = ConfigDict(extra="forbid")

    label: NonEmptyStr
    is_correct: bool


class QuizQuestion(BaseModel):
    model_config = ConfigDict(extra="forbid")

    prompt: NonEmptyStr
    explanation: NonEmptyStr
    options: list[QuizOption] = Field(min_length=1)

    @model_validator(mode="after")
    def _exactly_one_correct(self) -> "QuizQuestion":
        correct = sum(1 for option in self.options if option.is_correct)
        if correct != 1:
            raise ValueError(f"question must have exactly one is_correct=true option (found {correct})")
        return self


class QuizBlock(BaseModel):
    """Practice quiz embedded in lesson content. NEVER written to assessment_attempts —
    server-graded assessments remain the only official record."""

    model_config = ConfigDict(extra="forbid")

    type: Literal["quiz"]
    title: NonEmptyStr
    practice: Literal[True]
    questions: list[QuizQuestion] = Field(min_length=1)


class MisconceptionCheckBlock(BaseModel):
    model_config = ConfigDict(extra="forbid")

    type: Literal["misconception_check"]
    claim: NonEmptyStr
    correction: NonEmptyStr


class ReflectionBlock(BaseModel):
    model_config = ConfigDict(extra="forbid")

    type: Literal["reflection"]
    prompt: NonEmptyStr


class MissionLinkBlock(BaseModel):
    model_config = ConfigDict(extra="forbid")

    type: Literal["mission_link"]
    title: NonEmptyStr
    description: NonEmptyStr
    challenge_domain: Literal["education", "waste", "resources", "campaign"]


LessonBlock = Annotated[
    ScenarioDecisionBlock
    | ExplanationCardBlock
    | VisualCardBlock
    | DragSortBlock
    | PredictRevealBlock
    | CalculationBlock
    | QuizBlock
    | MisconceptionCheckBlock
    | ReflectionBlock
    | MissionLinkBlock,
    Field(discriminator="type"),
]


# ---------------------------------------------------------------------------
# Assessment questions (server-graded materialization source)
# ---------------------------------------------------------------------------


class AssessmentOption(BaseModel):
    model_config = ConfigDict(extra="forbid")

    label: NonEmptyStr
    is_correct: bool


class AssessmentQuestion(BaseModel):
    model_config = ConfigDict(extra="forbid")

    prompt: NonEmptyStr
    explanation: NonEmptyStr
    options: list[AssessmentOption] = Field(min_length=3, max_length=4)

    @model_validator(mode="after")
    def _exactly_one_correct(self) -> "AssessmentQuestion":
        correct = sum(1 for option in self.options if option.is_correct)
        if correct != 1:
            raise ValueError(f"question must have exactly one is_correct=true option (found {correct})")
        return self


class MisconceptionPayload(BaseModel):
    model_config = ConfigDict(extra="forbid")

    claim: NonEmptyStr
    verdict: Literal["myth", "partly_true", "true"]
    correction: NonEmptyStr


# ---------------------------------------------------------------------------
# Per-language lesson content
# ---------------------------------------------------------------------------


class LanguageLessonContent(BaseModel):
    """One language version of a lesson (also the studio per-language draft shape)."""

    model_config = ConfigDict(extra="forbid")

    title: Annotated[str, StringConstraints(min_length=1, max_length=200)]
    learning_objective: Annotated[str, StringConstraints(min_length=1, max_length=300)]
    body_markdown: NonEmptyStr
    source_url: Annotated[str, StringConstraints(min_length=1, max_length=400)]
    source_citation: Annotated[str, StringConstraints(min_length=1, max_length=400)]
    content_blocks: list[LessonBlock] = Field(default_factory=list)
    assessment_questions: list[AssessmentQuestion] = Field(min_length=3, max_length=3)
    misconception_check: MisconceptionPayload
    reflection_prompt: NonEmptyStr

    @field_validator("source_url")
    @classmethod
    def _source_url_must_be_http(cls, value: str) -> str:
        if not value.strip().startswith("http"):
            raise ValueError("source_url must start with http")
        return value


# ---------------------------------------------------------------------------
# Curriculum seed file
# ---------------------------------------------------------------------------


class CurriculumLessonFile(BaseModel):
    """Schema for backend/seed_data/curriculum/<topic_slug>/<lesson_slug>.json."""

    model_config = ConfigDict(extra="forbid")

    lesson_slug: KebabSlug
    topic_slug: TopicSlug
    is_new_lesson: bool
    estimated_minutes: int = Field(ge=5, le=60)
    sdg_focus: list[NonEmptyStr]
    translations: dict[Literal["en", "sw"], LanguageLessonContent]

    @model_validator(mode="after")
    def _both_languages_present(self) -> "CurriculumLessonFile":
        if set(self.translations.keys()) != {"en", "sw"}:
            raise ValueError("translations must include exactly 'en' and 'sw'")
        return self


# ---------------------------------------------------------------------------
# Lesson Studio AI generation output
# ---------------------------------------------------------------------------


class StudioGenerationSchema(BaseModel):
    """Strict output contract for DEEP_REASONING_SYNTHESIS lesson drafting."""

    model_config = ConfigDict(extra="forbid")

    sufficient_source: bool
    en: LanguageLessonContent
    sw: LanguageLessonContent
