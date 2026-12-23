#!/usr/bin/env python3
"""Offline validator for EcoLearn AI curriculum seed JSON files.

Validates every ``backend/seed_data/curriculum/<topic_slug>/<lesson_slug>.json``
file against the agreed lesson contract. Stdlib only, fully offline, no network.

Usage:
    python backend/seed_data/curriculum/validate_curriculum.py

Exit codes:
    0 - every file that exists passed (also 0 when no lesson files exist yet)
    1 - at least one file failed validation
"""

import json
import re
import sys
from pathlib import Path

CURRICULUM_DIR = Path(__file__).resolve().parent

# ---------------------------------------------------------------------------
# Contract constants
# ---------------------------------------------------------------------------

TOPIC_SLUGS = {
    "climate-change",
    "biodiversity",
    "renewable-energy",
    "food-security",
    "water-conservation",
    "waste-management",
    "responsible-consumption",
}

TOP_LEVEL_KEYS = {
    "lesson_slug",
    "topic_slug",
    "is_new_lesson",
    "estimated_minutes",
    "sdg_focus",
    "translations",
}

TRANSLATION_LANGS = {"en", "sw"}

LANG_KEYS = {
    "title",
    "learning_objective",
    "body_markdown",
    "source_url",
    "source_citation",
    "content_blocks",
    "assessment_questions",
    "misconception_check",
    "reflection_prompt",
}

# Discriminated union on "type" -- the block allow-list.
BLOCK_TYPES = {
    "scenario_decision",
    "explanation_card",
    "visual_card",
    "predict_reveal",
    "drag_sort",
    "quiz",
    "misconception_check",
    "reflection",
    "mission_link",
    "calculation",
}

CALCULATION_FORMULA_KINDS = {"electricity_co2e", "waste_diverted_pct"}

CHALLENGE_DOMAINS = {"education", "waste", "resources", "campaign"}

# Every lesson must include at least these block types (quiz needs 2+ questions).
REQUIRED_BLOCK_TYPES = {"visual_card", "quiz", "misconception_check", "reflection"}
MIN_QUIZ_QUESTIONS = 2

BODY_WORD_MIN = 200
BODY_WORD_MAX = 300

ESTIMATED_MINUTES_MIN = 8
ESTIMATED_MINUTES_MAX = 15


def is_nonempty_str(value) -> bool:
    return isinstance(value, str) and bool(value.strip())


def is_int(value) -> bool:
    """True for real ints (bool is an int subclass in Python and must not count)."""
    return isinstance(value, int) and not isinstance(value, bool)


def word_count(text) -> int:
    return len(re.findall(r"\S+", text))


# ---------------------------------------------------------------------------
# Per-language checks
# ---------------------------------------------------------------------------

def check_lang(lang_code, lang, errors):
    """Validate one language object ("en" or "sw")."""
    if not isinstance(lang, dict):
        errors.append(f"translations.{lang_code} must be an object")
        return

    for key in sorted(LANG_KEYS - set(lang.keys())):
        errors.append(f"translations.{lang_code} is missing required key '{key}'")
    for key in sorted(set(lang.keys()) - LANG_KEYS):
        errors.append(f"translations.{lang_code} has unexpected key '{key}'")

    # Title + objective
    if "title" in lang and not is_nonempty_str(lang.get("title")):
        errors.append(f"translations.{lang_code}.title must be a non-empty string")
    if "title" in lang and is_nonempty_str(lang.get("title")) and len(lang["title"]) > 200:
        errors.append(f"translations.{lang_code}.title exceeds 200 characters")
    if "learning_objective" in lang and not is_nonempty_str(lang.get("learning_objective")):
        errors.append(
            f"translations.{lang_code}.learning_objective must be a non-empty string"
        )

    # Body word count (200-300 words per language version)
    body = lang.get("body_markdown")
    if "body_markdown" in lang:
        if not isinstance(body, str):
            errors.append(f"translations.{lang_code}.body_markdown must be a string")
        else:
            wc = word_count(body)
            if not (BODY_WORD_MIN <= wc <= BODY_WORD_MAX):
                errors.append(
                    f"translations.{lang_code}.body_markdown word count is {wc}, "
                    f"expected {BODY_WORD_MIN}-{BODY_WORD_MAX}"
                )
            if "<" in body and ">" in body:
                errors.append(
                    f"translations.{lang_code}.body_markdown appears to contain "
                    f"HTML tags; only plain markdown is allowed"
                )

    # Source fields
    if "source_url" in lang:
        url = lang.get("source_url")
        if not is_nonempty_str(url):
            errors.append(f"translations.{lang_code}.source_url must be a non-empty string")
        elif not url.strip().startswith("http"):
            errors.append(
                f"translations.{lang_code}.source_url must start with http "
                f"(got: {url.strip()[:60]!r})"
            )
    if "source_citation" in lang and not is_nonempty_str(lang.get("source_citation")):
        errors.append(
            f"translations.{lang_code}.source_citation must be a non-empty string"
        )

    # Assessment questions: exactly 3, 3-4 options, exactly one correct, explanation
    if "assessment_questions" in lang:
        questions = lang.get("assessment_questions")
        if not isinstance(questions, list):
            errors.append(f"translations.{lang_code}.assessment_questions must be a list")
        else:
            if len(questions) != 3:
                errors.append(
                    f"translations.{lang_code}.assessment_questions must contain exactly "
                    f"3 questions (found {len(questions)})"
                )
            for qi, question in enumerate(questions, start=1):
                label = f"translations.{lang_code}.assessment_questions[{qi}]"
                if not isinstance(question, dict):
                    errors.append(f"{label} must be an object")
                    continue
                if not is_nonempty_str(question.get("prompt")):
                    errors.append(f"{label}.prompt must be a non-empty string")
                if not is_nonempty_str(question.get("explanation")):
                    errors.append(f"{label}.explanation must be non-empty")
                options = question.get("options")
                if not isinstance(options, list) or not (3 <= len(options) <= 4):
                    errors.append(
                        f"{label}.options must contain 3-4 options (found "
                        f"{len(options) if isinstance(options, list) else 'non-list'})"
                    )
                    continue
                correct = 0
                for oi, option in enumerate(options, start=1):
                    if not isinstance(option, dict):
                        errors.append(f"{label}.options[{oi}] must be an object")
                        continue
                    if not is_nonempty_str(option.get("label")):
                        errors.append(f"{label}.options[{oi}].label must be non-empty")
                    if not isinstance(option.get("is_correct"), bool):
                        errors.append(
                            f"{label}.options[{oi}].is_correct must be true or false"
                        )
                    elif option["is_correct"]:
                        correct += 1
                if correct != 1:
                    errors.append(
                        f"{label} must have exactly one option with is_correct=true "
                        f"(found {correct})"
                    )

    # Misconception check object
    mc = lang.get("misconception_check")
    if "misconception_check" in lang:
        if not isinstance(mc, dict):
            errors.append(f"translations.{lang_code}.misconception_check must be an object")
        else:
            if not is_nonempty_str(mc.get("claim")):
                errors.append(f"translations.{lang_code}.misconception_check.claim must be non-empty")
            if mc.get("verdict") not in {"myth", "partly_true", "true"}:
                errors.append(
                    f"translations.{lang_code}.misconception_check.verdict must be one of "
                    f"'myth', 'partly_true', 'true' (found: {mc.get('verdict')!r})"
                )
            if not is_nonempty_str(mc.get("correction")):
                errors.append(
                    f"translations.{lang_code}.misconception_check.correction must be non-empty"
                )

    # Reflection prompt
    if "reflection_prompt" in lang and not is_nonempty_str(lang.get("reflection_prompt")):
        errors.append(f"translations.{lang_code}.reflection_prompt must be a non-empty string")

    # Content blocks (shared checker below)
    if "content_blocks" in lang:
        blocks = lang.get("content_blocks")
        if not isinstance(blocks, list):
            errors.append(f"translations.{lang_code}.content_blocks must be a list")
        else:
            if not blocks:
                errors.append(f"translations.{lang_code}.content_blocks must not be empty")
            for bi, block in enumerate(blocks, start=1):
                block_errors = check_block(f"translations.{lang_code}.content_blocks[{bi}]", block)
                errors.extend(block_errors)
            found_types = {
                b.get("type") for b in blocks if isinstance(b, dict) and isinstance(b.get("type"), str)
            }
            for required in sorted(REQUIRED_BLOCK_TYPES - found_types):
                errors.append(
                    f"translations.{lang_code}.content_blocks is missing at least one "
                    f"'{required}' block (required block minimum)"
                )


# ---------------------------------------------------------------------------
# Content block checks
# ---------------------------------------------------------------------------

def check_option_list(label, options, min_options, max_options, errors):
    """Validate a list of option objects. Returns (correct_count, ids_seen)."""
    correct = 0
    ids_seen = set()
    if not isinstance(options, list) or not (min_options <= len(options) <= max_options):
        errors.append(
            f"{label} must contain {min_options}"
            + (f"-{max_options}" if max_options != min_options else "")
            + f" options (found {len(options) if isinstance(options, list) else 'non-list'})"
        )
        return correct, ids_seen
    for oi, option in enumerate(options, start=1):
        if not isinstance(option, dict):
            errors.append(f"{label}[{oi}] must be an object")
            continue
        if is_nonempty_str(option.get("id")):
            ids_seen.add(option["id"])
        if not is_nonempty_str(option.get("label")):
            errors.append(f"{label}[{oi}].label must be a non-empty string")
        if not isinstance(option.get("is_correct"), bool):
            errors.append(f"{label}[{oi}].is_correct must be true or false")
        elif option["is_correct"]:
            correct += 1
    return correct, ids_seen


def check_quiz_questions(label, questions, errors, min_questions=1):
    if not isinstance(questions, list) or len(questions) < min_questions:
        errors.append(
            f"{label} must contain at least {min_questions} question(s) "
            f"(found {len(questions) if isinstance(questions, list) else 'non-list'})"
        )
        return
    for qi, question in enumerate(questions, start=1):
        qlabel = f"{label}.questions[{qi}]"
        if not isinstance(question, dict):
            errors.append(f"{qlabel} must be an object")
            continue
        if not is_nonempty_str(question.get("prompt")):
            errors.append(f"{qlabel}.prompt must be a non-empty string")
        if not is_nonempty_str(question.get("explanation")):
            errors.append(f"{qlabel}.explanation must be non-empty")
        correct, _ = check_option_list(f"{qlabel}.options", question.get("options"), 3, 4, errors)
        if correct != 1:
            errors.append(
                f"{qlabel} must have exactly one correct option (found {correct})"
            )


def check_block(label, block):
    """Validate one content block against the allow-list. Returns list of errors."""
    errors = []
    if not isinstance(block, dict):
        errors.append(f"{label} must be an object")
        return errors

    btype = block.get("type")
    if not is_nonempty_str(btype):
        errors.append(f"{label} is missing a 'type' string")
        return errors
    if btype not in BLOCK_TYPES:
        errors.append(
            f"{label} has type '{btype}' which is not in the block allow-list "
            f"({', '.join(sorted(BLOCK_TYPES))})"
        )
        return errors

    if btype == "scenario_decision":
        if not is_nonempty_str(block.get("situation")):
            errors.append(f"{label}.situation must be a non-empty string")
        options = block.get("options")
        if not isinstance(options, list) or len(options) < 2:
            errors.append(
                f"{label}.options must contain at least 2 options "
                f"(found {len(options) if isinstance(options, list) else 'non-list'})"
            )
        else:
            ids_seen = set()
            for oi, option in enumerate(options, start=1):
                if not isinstance(option, dict):
                    errors.append(f"{label}.options[{oi}] must be an object")
                    continue
                if is_nonempty_str(option.get("id")):
                    ids_seen.add(option["id"])
                else:
                    errors.append(f"{label}.options[{oi}].id must be a non-empty string")
                if not is_nonempty_str(option.get("label")):
                    errors.append(f"{label}.options[{oi}].label must be a non-empty string")
                if not is_nonempty_str(option.get("feedback")):
                    errors.append(f"{label}.options[{oi}].feedback must be a non-empty string")
            best = block.get("best_option_id")
            if not is_nonempty_str(best):
                errors.append(f"{label}.best_option_id must be a non-empty string")
            elif best not in ids_seen:
                errors.append(
                    f"{label}.best_option_id '{best}' does not match any option id "
                    f"({', '.join(sorted(ids_seen))})"
                )
        if not is_nonempty_str(block.get("teaching_note")):
            errors.append(f"{label}.teaching_note must be a non-empty string")

    elif btype == "explanation_card":
        if not is_nonempty_str(block.get("heading")):
            errors.append(f"{label}.heading must be a non-empty string")
        if not is_nonempty_str(block.get("body")):
            errors.append(f"{label}.body must be a non-empty string")

    elif btype == "visual_card":
        for field in ("heading", "stat", "stat_label", "body", "source"):
            if not is_nonempty_str(block.get(field)):
                errors.append(f"{label}.{field} must be a non-empty string")

    elif btype == "predict_reveal":
        for field in ("prompt", "reveal", "explanation"):
            if not is_nonempty_str(block.get(field)):
                errors.append(f"{label}.{field} must be a non-empty string")

    elif btype == "drag_sort":
        if not is_nonempty_str(block.get("instruction")):
            errors.append(f"{label}.instruction must be a non-empty string")
        categories = block.get("categories")
        category_ids = set()
        if not isinstance(categories, list) or len(categories) < 2:
            errors.append(
                f"{label}.categories must contain at least 2 categories "
                f"(found {len(categories) if isinstance(categories, list) else 'non-list'})"
            )
        else:
            for ci, category in enumerate(categories, start=1):
                if not isinstance(category, dict):
                    errors.append(f"{label}.categories[{ci}] must be an object")
                    continue
                if is_nonempty_str(category.get("id")):
                    category_ids.add(category["id"])
                else:
                    errors.append(f"{label}.categories[{ci}].id must be a non-empty string")
                if not is_nonempty_str(category.get("label")):
                    errors.append(f"{label}.categories[{ci}].label must be a non-empty string")
        items = block.get("items")
        if not isinstance(items, list) or len(items) < 3:
            errors.append(
                f"{label}.items must contain at least 3 items "
                f"(found {len(items) if isinstance(items, list) else 'non-list'})"
            )
        else:
            for ii, item in enumerate(items, start=1):
                if not isinstance(item, dict):
                    errors.append(f"{label}.items[{ii}] must be an object")
                    continue
                if not is_nonempty_str(item.get("id")):
                    errors.append(f"{label}.items[{ii}].id must be a non-empty string")
                if not is_nonempty_str(item.get("label")):
                    errors.append(f"{label}.items[{ii}].label must be a non-empty string")
                if not is_nonempty_str(item.get("explanation")):
                    errors.append(f"{label}.items[{ii}].explanation must be a non-empty string")
                correct_cat = item.get("correct_category_id")
                if not is_nonempty_str(correct_cat):
                    errors.append(f"{label}.items[{ii}].correct_category_id must be a non-empty string")
                elif correct_cat not in category_ids:
                    errors.append(
                        f"{label}.items[{ii}].correct_category_id '{correct_cat}' does not "
                        f"match any category id ({', '.join(sorted(category_ids))})"
                    )

    elif btype == "quiz":
        if not is_nonempty_str(block.get("title")):
            errors.append(f"{label}.title must be a non-empty string")
        if "practice" in block and not isinstance(block.get("practice"), bool):
            errors.append(f"{label}.practice must be a boolean if present")
        check_quiz_questions(label, block.get("questions"), errors, min_questions=MIN_QUIZ_QUESTIONS)

    elif btype == "misconception_check":
        if not is_nonempty_str(block.get("claim")):
            errors.append(f"{label}.claim must be a non-empty string")
        if not is_nonempty_str(block.get("correction")):
            errors.append(f"{label}.correction must be a non-empty string")

    elif btype == "reflection":
        if not is_nonempty_str(block.get("prompt")):
            errors.append(f"{label}.prompt must be a non-empty string")

    elif btype == "mission_link":
        if not is_nonempty_str(block.get("title")):
            errors.append(f"{label}.title must be a non-empty string")
        if not is_nonempty_str(block.get("description")):
            errors.append(f"{label}.description must be a non-empty string")
        if block.get("challenge_domain") not in CHALLENGE_DOMAINS:
            errors.append(
                f"{label}.challenge_domain must be one of "
                f"{', '.join(sorted(CHALLENGE_DOMAINS))} (found: {block.get('challenge_domain')!r})"
            )

    elif btype == "calculation":
        if block.get("formula_kind") not in CALCULATION_FORMULA_KINDS:
            errors.append(
                f"{label}.formula_kind must be one of "
                f"{', '.join(sorted(CALCULATION_FORMULA_KINDS))} "
                f"(found: {block.get('formula_kind')!r})"
            )

    return errors


# ---------------------------------------------------------------------------
# Per-file validation
# ---------------------------------------------------------------------------

def validate_file(path: Path):
    """Validate one lesson JSON file. Returns (errors, warnings)."""
    errors = []
    warnings = []

    try:
        # utf-8-sig tolerates a byte-order mark sometimes added by Windows editors.
        with path.open("r", encoding="utf-8-sig") as fh:
            data = json.load(fh)
    except json.JSONDecodeError as exc:
        errors.append(f"invalid JSON: {exc}")
        return errors, warnings
    except OSError as exc:
        errors.append(f"could not read file: {exc}")
        return errors, warnings

    if not isinstance(data, dict):
        errors.append("top-level JSON value must be an object")
        return errors, warnings

    # 1. Top-level keys (exactly), topic slug, scalar fields
    actual_keys = set(data.keys())
    for key in sorted(TOP_LEVEL_KEYS - actual_keys):
        errors.append(f"missing top-level key '{key}'")
    for key in sorted(actual_keys - TOP_LEVEL_KEYS):
        errors.append(f"unexpected top-level key '{key}'")

    topic_slug = data.get("topic_slug")
    if not is_nonempty_str(topic_slug):
        errors.append("topic_slug must be a non-empty string")
    elif topic_slug not in TOPIC_SLUGS:
        errors.append(
            f"topic_slug '{topic_slug}' is not one of the canonical slugs "
            f"({', '.join(sorted(TOPIC_SLUGS))})"
        )

    lesson_slug = data.get("lesson_slug")
    if not is_nonempty_str(lesson_slug):
        errors.append("lesson_slug must be a non-empty string")

    if not isinstance(data.get("is_new_lesson"), bool):
        errors.append("is_new_lesson must be a boolean")

    minutes = data.get("estimated_minutes")
    if not is_int(minutes):
        errors.append("estimated_minutes must be an integer")
    elif not (ESTIMATED_MINUTES_MIN <= minutes <= ESTIMATED_MINUTES_MAX):
        errors.append(
            f"estimated_minutes must be between {ESTIMATED_MINUTES_MIN} and "
            f"{ESTIMATED_MINUTES_MAX} (found {minutes})"
        )

    sdg_focus = data.get("sdg_focus")
    if not isinstance(sdg_focus, list) or not sdg_focus:
        errors.append("sdg_focus must be a non-empty list")
    elif not all(is_nonempty_str(item) for item in sdg_focus):
        errors.append("every sdg_focus entry must be a non-empty string")

    # 2. Translations: exactly "en" and "sw", each with the full key set
    translations = data.get("translations")
    if not isinstance(translations, dict):
        errors.append("translations must be an object with 'en' and 'sw'")
        return errors, warnings

    for lang in sorted(TRANSLATION_LANGS - set(translations.keys())):
        errors.append(f"translations is missing required language '{lang}'")
    for lang in sorted(set(translations.keys()) - TRANSLATION_LANGS):
        errors.append(f"translations has unexpected language '{lang}' (only 'en' and 'sw')")

    for lang_code in sorted(TRANSLATION_LANGS & set(translations.keys())):
        check_lang(lang_code, translations[lang_code], errors)

    # 7. Slug == filename stem; directory name == topic_slug
    if is_nonempty_str(lesson_slug) and path.stem != lesson_slug:
        errors.append(
            f"lesson_slug '{lesson_slug}' must equal the filename stem '{path.stem}'"
        )
    if is_nonempty_str(topic_slug) and path.parent.name != topic_slug:
        errors.append(
            f"topic_slug '{topic_slug}' must equal the directory name '{path.parent.name}'"
        )

    return errors, warnings


# ---------------------------------------------------------------------------
# Runner
# ---------------------------------------------------------------------------

def main() -> int:
    files = sorted(f for f in CURRICULUM_DIR.glob("*/*.json") if f.is_file())

    print("=" * 72)
    print("EcoLearn AI - curriculum validator (offline)")
    print(f"Scanning: {CURRICULUM_DIR}")
    print("=" * 72)

    if not files:
        print("\nNo lesson JSON files found in topic subdirectories yet.")
        print("Nothing to validate - exiting 0. (Other lessons may not be authored.)")
        return 0

    total_failed = 0
    total_warnings = 0
    for path in files:
        rel = path.relative_to(CURRICULUM_DIR.parent.parent)
        errors, warnings = validate_file(path)
        total_warnings += len(warnings)
        if errors:
            total_failed += 1
            print(f"\nFAIL  {rel}")
            for error in errors:
                print(f"  - {error}")
        else:
            print(f"\nPASS  {rel}")
        for warning in warnings:
            print(f"  ~ warning: {warning}")

    print("\n" + "=" * 72)
    passed = len(files) - total_failed
    print(f"Summary: {len(files)} file(s) checked - {passed} passed, {total_failed} failed"
          f"{f', {total_warnings} warning(s)' if total_warnings else ''}")
    print("=" * 72)

    return 1 if total_failed else 0


if __name__ == "__main__":
    sys.exit(main())
