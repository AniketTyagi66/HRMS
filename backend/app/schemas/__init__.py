from datetime import date, datetime, time
from decimal import Decimal
from typing import Generic, Literal, TypeVar

from pydantic import BaseModel, ConfigDict, EmailStr, Field, field_validator, model_validator

T = TypeVar("T")

Role = Literal["admin", "hr", "manager", "employee"]
EmploymentType = Literal["full_time", "part_time", "contract", "intern"]
EmployeeStatus = Literal["active", "on_leave", "terminated"]
AttendanceStatus = Literal["present", "absent", "half_day", "on_leave", "wfh"]
LeaveStatus = Literal["pending", "approved", "rejected", "cancelled"]
CandidateStage = Literal["applied", "screening", "interview", "offer", "hired", "rejected"]
JobStatus = Literal["open", "on_hold", "closed"]
DocCategory = Literal["policy", "handbook", "benefits", "compliance", "other"]


class ORM(BaseModel):
    model_config = ConfigDict(from_attributes=True)


class Page(BaseModel, Generic[T]):
    items: list[T]
    total: int
    page: int
    page_size: int


def _strip(v):
    return v.strip() if isinstance(v, str) else v


# ---------------------------------------------------------------- auth
class LoginRequest(BaseModel):
    email: EmailStr
    password: str = Field(min_length=1)


class UserOut(ORM):
    id: int
    email: EmailStr
    role: Role
    is_active: bool
    employee_id: int | None
    full_name: str | None = None
    designation: str | None = None


class TokenResponse(BaseModel):
    access_token: str
    token_type: str = "bearer"
    user: UserOut


class PasswordChange(BaseModel):
    current_password: str
    new_password: str = Field(min_length=8)


# ---------------------------------------------------------------- departments
class DepartmentIn(BaseModel):
    name: str = Field(min_length=2, max_length=100)
    description: str | None = None
    head_id: int | None = None
    _s = field_validator("name")(_strip)


class DepartmentOut(ORM):
    id: int
    name: str
    description: str | None
    head_id: int | None
    head_name: str | None = None
    employee_count: int = 0


# ---------------------------------------------------------------- employees
class EmployeeBase(BaseModel):
    full_name: str = Field(min_length=2, max_length=150)
    email: EmailStr
    phone: str | None = Field(default=None, max_length=30)
    department_id: int | None = None
    designation: str = Field(default="Associate", max_length=100)
    employment_type: EmploymentType = "full_time"
    status: EmployeeStatus = "active"
    date_of_joining: date
    date_of_birth: date | None = None
    manager_id: int | None = None
    annual_salary: Decimal = Field(default=Decimal(0), ge=0)
    location: str | None = None
    _s = field_validator("full_name", "designation")(_strip)


class EmployeeCreate(EmployeeBase):
    employee_code: str | None = Field(default=None, max_length=30)
    create_login: bool = True
    role: Role = "employee"


class EmployeeUpdate(BaseModel):
    full_name: str | None = Field(default=None, min_length=2, max_length=150)
    email: EmailStr | None = None
    phone: str | None = None
    department_id: int | None = None
    designation: str | None = None
    employment_type: EmploymentType | None = None
    status: EmployeeStatus | None = None
    date_of_joining: date | None = None
    date_of_birth: date | None = None
    manager_id: int | None = None
    annual_salary: Decimal | None = Field(default=None, ge=0)
    location: str | None = None


class EmployeeOut(ORM):
    id: int
    employee_code: str
    full_name: str
    email: str
    phone: str | None
    department_id: int | None
    department_name: str | None = None
    designation: str
    employment_type: str
    status: str
    date_of_joining: date
    date_of_birth: date | None
    manager_id: int | None
    manager_name: str | None = None
    annual_salary: Decimal | None = None  # hidden for non-HR viewers
    location: str | None
    created_at: datetime


# ---------------------------------------------------------------- attendance
class AttendanceIn(BaseModel):
    employee_id: int
    date: date
    status: AttendanceStatus
    check_in: time | None = None
    check_out: time | None = None
    notes: str | None = Field(default=None, max_length=255)

    @model_validator(mode="after")
    def _times(self):
        if self.check_in and self.check_out and self.check_out < self.check_in:
            raise ValueError("check_out must be after check_in")
        return self


class AttendanceBulkIn(BaseModel):
    date: date
    records: list[AttendanceIn] = Field(min_length=1, max_length=500)


class AttendanceOut(ORM):
    id: int
    employee_id: int
    employee_name: str | None = None
    employee_code: str | None = None
    date: date
    status: str
    check_in: time | None
    check_out: time | None
    hours: float | None = None
    notes: str | None


class ClockAction(BaseModel):
    action: Literal["in", "out"]


# ---------------------------------------------------------------- leave
class LeaveTypeOut(ORM):
    id: int
    name: str
    code: str
    annual_quota: float
    is_paid: bool
    color: str


class LeaveRequestIn(BaseModel):
    employee_id: int | None = None  # defaults to the caller's own employee record
    leave_type_id: int
    start_date: date
    end_date: date
    reason: str | None = Field(default=None, max_length=1000)

    @model_validator(mode="after")
    def _range(self):
        if self.end_date < self.start_date:
            raise ValueError("end_date must be on or after start_date")
        return self


class LeaveReview(BaseModel):
    status: Literal["approved", "rejected"]
    note: str | None = Field(default=None, max_length=255)


class LeaveRequestOut(ORM):
    id: int
    employee_id: int
    employee_name: str | None = None
    leave_type_id: int
    leave_type_name: str | None = None
    start_date: date
    end_date: date
    days: float
    reason: str | None
    status: str
    review_note: str | None
    reviewed_at: datetime | None
    created_at: datetime


class LeaveBalance(BaseModel):
    leave_type_id: int
    leave_type: str
    code: str
    color: str
    quota: float
    used: float
    pending: float
    available: float


class HolidayIn(BaseModel):
    name: str = Field(min_length=2, max_length=100)
    date: date
    description: str | None = None


class HolidayOut(ORM):
    id: int
    name: str
    date: date
    description: str | None


# ---------------------------------------------------------------- payroll
class PayrollRunIn(BaseModel):
    period: str = Field(pattern=r"^\d{4}-(0[1-9]|1[0-2])$")


class PayslipOut(ORM):
    id: int
    run_id: int
    period: str | None = None
    employee_id: int
    employee_name: str | None = None
    employee_code: str | None = None
    department_name: str | None = None
    working_days: int
    paid_days: float
    basic: Decimal
    hra: Decimal
    allowances: Decimal
    gross: Decimal
    provident_fund: Decimal
    tax: Decimal
    lop_deduction: Decimal
    net: Decimal


class PayrollRunOut(ORM):
    id: int
    period: str
    status: str
    total_gross: Decimal
    total_net: Decimal
    employee_count: int = 0
    created_at: datetime
    paid_at: datetime | None


# ---------------------------------------------------------------- recruitment
class JobIn(BaseModel):
    title: str = Field(min_length=2, max_length=150)
    department_id: int | None = None
    location: str | None = None
    employment_type: EmploymentType = "full_time"
    description: str | None = None
    openings: int = Field(default=1, ge=1, le=100)
    status: JobStatus = "open"


class JobOut(ORM):
    id: int
    title: str
    department_id: int | None
    department_name: str | None = None
    location: str | None
    employment_type: str
    description: str | None
    openings: int
    status: str
    candidate_count: int = 0
    created_at: datetime


class CandidateIn(BaseModel):
    job_id: int
    full_name: str = Field(min_length=2, max_length=150)
    email: EmailStr
    phone: str | None = None
    stage: CandidateStage = "applied"
    rating: int | None = Field(default=None, ge=1, le=5)
    years_experience: float | None = Field(default=None, ge=0, le=60)
    notes: str | None = None


class CandidateUpdate(BaseModel):
    stage: CandidateStage | None = None
    rating: int | None = Field(default=None, ge=1, le=5)
    notes: str | None = None


class CandidateOut(ORM):
    id: int
    job_id: int
    job_title: str | None = None
    full_name: str
    email: str
    phone: str | None
    stage: str
    rating: int | None
    years_experience: float | None
    notes: str | None
    created_at: datetime


# ---------------------------------------------------------------- performance
class ReviewIn(BaseModel):
    employee_id: int
    period: str = Field(min_length=4, max_length=20)
    rating: int = Field(ge=1, le=5)
    goals: str | None = None
    strengths: str | None = None
    improvements: str | None = None


class ReviewOut(ORM):
    id: int
    employee_id: int
    employee_name: str | None = None
    period: str
    rating: int
    goals: str | None
    strengths: str | None
    improvements: str | None
    status: str
    created_at: datetime


# ---------------------------------------------------------------- announcements
class AnnouncementIn(BaseModel):
    title: str = Field(min_length=2, max_length=200)
    body: str = Field(min_length=1)
    priority: Literal["normal", "important"] = "normal"
    pinned: bool = False


class AnnouncementOut(ORM):
    id: int
    title: str
    body: str
    priority: str
    pinned: bool
    author_email: str | None = None
    author_name: str | None = None
    created_at: datetime


# ---------------------------------------------------------------- knowledge base
class DocumentOut(ORM):
    id: int
    title: str
    filename: str
    content_type: str
    category: str
    size_bytes: int
    chunk_count: int
    status: str
    error: str | None
    created_at: datetime


class SearchHit(BaseModel):
    document_id: int
    document_title: str
    chunk_id: int
    heading: str | None
    text: str
    score: float


# ---------------------------------------------------------------- AI
class ChatRequest(BaseModel):
    message: str = Field(min_length=1, max_length=4000)
    session_id: int | None = None


class QuickChatMessage(BaseModel):
    role: Literal["user", "assistant"]
    content: str = Field(min_length=1, max_length=20000)


class QuickChatRequest(BaseModel):
    """Stateless general chat: the browser sends the recent conversation each turn."""
    messages: list[QuickChatMessage] = Field(min_length=1, max_length=40)

    @model_validator(mode="after")
    def _last_is_user(self):
        if self.messages[-1].role != "user":
            raise ValueError("the last message must be from the user")
        if len(self.messages[-1].content) > 4000:
            raise ValueError("message is too long (max 4000 characters)")
        return self


class ChatSessionOut(ORM):
    id: int
    title: str
    created_at: datetime
    updated_at: datetime


class ChatMessageOut(ORM):
    id: int
    role: str
    content: str
    meta: dict | None
    created_at: datetime
