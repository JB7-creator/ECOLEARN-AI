"""Central SQLAlchemy model registry (imported by Alembic env.py and tests)."""

from app.core.database import Base
from app.modules.ai.models import (
    AICacheEntryModel,
    AIDailyUsageModel,
    AIRecommendationModel,
    AIUsageEventModel,
)
from app.modules.auth.models import AuditLog, Building, Department, Institution, User
from app.modules.carbon.models import CarbonCalculation, EmissionFactor
from app.modules.challenges.models import (
    Badge,
    Certificate,
    Challenge,
    ChallengeSubmission,
    PointLedger,
    UserBadge,
)
from app.modules.education.models import (
    Assessment,
    AssessmentAttempt,
    Lesson,
    LessonDraft,
    LessonTranslation,
    PathwayItem,
    Question,
    QuestionOption,
    Topic,
    UserLessonProgress,
)
from app.modules.notifications.models import Notification
from app.modules.reporting.models import GeneratedReport
from app.modules.resources.models import (
    Meter,
    ResourceAnomaly,
    ResourceForecast,
    ResourceReading,
)
from app.modules.waste.models import (
    WasteClassification,
    WasteCollection,
    WasteDisposalRule,
    WasteRecoveryRecord,
)

__all__ = [
    "Base",
    "Institution",
    "Department",
    "Building",
    "User",
    "AuditLog",
    "Topic",
    "Lesson",
    "LessonTranslation",
    "LessonDraft",
    "Assessment",
    "Question",
    "QuestionOption",
    "UserLessonProgress",
    "AssessmentAttempt",
    "PathwayItem",
    "WasteDisposalRule",
    "WasteClassification",
    "WasteCollection",
    "WasteRecoveryRecord",
    "Meter",
    "ResourceReading",
    "ResourceAnomaly",
    "ResourceForecast",
    "EmissionFactor",
    "CarbonCalculation",
    "Challenge",
    "ChallengeSubmission",
    "PointLedger",
    "Badge",
    "UserBadge",
    "Certificate",
    "Notification",
    "GeneratedReport",
    "AIUsageEventModel",
    "AIDailyUsageModel",
    "AICacheEntryModel",
    "AIRecommendationModel",
]
