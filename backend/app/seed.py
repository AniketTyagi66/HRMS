"""Deterministic demo data so a fresh deploy is immediately explorable.

Runs only when the database has no users. Demo logins (password Demo@1234):
admin@nexus.io, hr@nexus.io, manager@nexus.io, employee@nexus.io
"""
import logging
import random
from datetime import date, datetime, time, timedelta
from decimal import Decimal
from pathlib import Path

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.core.security import hash_password
from app.models import (
    Announcement,
    Attendance,
    Candidate,
    Department,
    Employee,
    Holiday,
    JobOpening,
    LeaveRequest,
    LeaveType,
    PayrollRun,
    PerformanceReview,
    User,
)
from app.rag.ingest import ingest_document
from app.services import hr

log = logging.getLogger(__name__)
DEMO_PASSWORD = "Demo@1234"
SEED_DOCS = Path(__file__).resolve().parents[1] / "seed_docs"

DEPARTMENTS = [
    ("Engineering", "Builds and runs the Nexus platform."),
    ("Product", "Owns roadmap, discovery and product strategy."),
    ("Design", "Product, brand and research."),
    ("Sales", "New business and account management."),
    ("Marketing", "Demand generation, content and events."),
    ("People Ops", "Hiring, HR operations and culture."),
    ("Finance", "Accounting, payroll and FP&A."),
]

# (name, dept, designation, salary_lakh, manager_name|None, location)
PEOPLE = [
    ("Aanya Kapoor", "Product", "Chief Executive Officer", 60, None, "Bengaluru"),
    ("Priya Sharma", "People Ops", "Head of People", 32, "Aanya Kapoor", "Bengaluru"),
    ("Rohan Mehta", "Engineering", "Engineering Manager", 42, "Aanya Kapoor", "Bengaluru"),
    ("Ishaan Verma", "Engineering", "Software Engineer II", 22, "Rohan Mehta", "Bengaluru"),
    ("Kavya Nair", "Engineering", "Senior Software Engineer", 34, "Rohan Mehta", "Bengaluru"),
    ("Arjun Reddy", "Engineering", "Software Engineer", 16, "Rohan Mehta", "Hyderabad"),
    ("Meera Iyer", "Engineering", "Staff Engineer", 48, "Rohan Mehta", "Remote"),
    ("Vikram Singh", "Engineering", "DevOps Engineer", 26, "Rohan Mehta", "Bengaluru"),
    ("Sneha Pillai", "Engineering", "QA Engineer", 14, "Rohan Mehta", "Kochi"),
    ("Aditya Rao", "Engineering", "Software Engineer", 17, "Rohan Mehta", "Bengaluru"),
    ("Neha Gupta", "Product", "Senior Product Manager", 38, "Aanya Kapoor", "Bengaluru"),
    ("Siddharth Jain", "Product", "Product Manager", 26, "Neha Gupta", "Mumbai"),
    ("Tara Menon", "Product", "Product Analyst", 15, "Neha Gupta", "Bengaluru"),
    ("Zoya Khan", "Design", "Design Lead", 30, "Aanya Kapoor", "Bengaluru"),
    ("Kabir Malhotra", "Design", "Product Designer", 18, "Zoya Khan", "Delhi"),
    ("Riya Desai", "Design", "UX Researcher", 16, "Zoya Khan", "Pune"),
    ("Manish Agarwal", "Sales", "VP Sales", 45, "Aanya Kapoor", "Mumbai"),
    ("Pooja Bhatt", "Sales", "Account Executive", 14, "Manish Agarwal", "Mumbai"),
    ("Rahul Choudhary", "Sales", "Account Executive", 13, "Manish Agarwal", "Delhi"),
    ("Ananya Bose", "Sales", "Sales Development Rep", 8, "Manish Agarwal", "Kolkata"),
    ("Karan Thakur", "Sales", "Account Manager", 16, "Manish Agarwal", "Mumbai"),
    ("Divya Krishnan", "Marketing", "Marketing Manager", 24, "Aanya Kapoor", "Bengaluru"),
    ("Nikhil Joshi", "Marketing", "Content Strategist", 12, "Divya Krishnan", "Pune"),
    ("Isha Saxena", "Marketing", "Growth Marketer", 14, "Divya Krishnan", "Remote"),
    ("Farhan Ali", "People Ops", "Talent Partner", 13, "Priya Sharma", "Bengaluru"),
    ("Lakshmi Venkat", "People Ops", "HR Generalist", 10, "Priya Sharma", "Chennai"),
    ("Suresh Patel", "Finance", "Finance Controller", 30, "Aanya Kapoor", "Mumbai"),
    ("Deepa Kulkarni", "Finance", "Payroll Specialist", 11, "Suresh Patel", "Pune"),
    ("Gaurav Mishra", "Finance", "Financial Analyst", 13, "Suresh Patel", "Mumbai"),
    ("Simran Kaur", "Engineering", "Software Engineering Intern", 4, "Rohan Mehta", "Bengaluru"),
]
DEMO_USERS = {
    "Aanya Kapoor": ("admin@nexus.io", "admin"),
    "Priya Sharma": ("hr@nexus.io", "hr"),
    "Rohan Mehta": ("manager@nexus.io", "manager"),
    "Ishaan Verma": ("employee@nexus.io", "employee"),
}
MANAGER_NAMES = {"Neha Gupta", "Zoya Khan", "Manish Agarwal", "Divya Krishnan", "Suresh Patel"}

HOLIDAYS = [
    ("Republic Day", date(2026, 1, 26)), ("Holi", date(2026, 3, 4)), ("Good Friday", date(2026, 4, 3)),
    ("Labour Day", date(2026, 5, 1)), ("Independence Day", date(2026, 8, 15)),
    ("Gandhi Jayanti", date(2026, 10, 2)), ("Dussehra", date(2026, 10, 20)),
    ("Diwali (observed)", date(2026, 11, 9)), ("Guru Nanak Jayanti", date(2026, 11, 24)),
    ("Christmas", date(2026, 12, 25)), ("New Year's Day", date(2027, 1, 1)), ("Republic Day", date(2027, 1, 26)),
]

LEAVE_TYPES = [
    ("Casual Leave", "CL", 12, True, "violet"),
    ("Sick Leave", "SL", 10, True, "rose"),
    ("Earned Leave", "EL", 18, True, "emerald"),
    ("Unpaid Leave", "UL", 30, False, "amber"),
]


def _email(name: str) -> str:
    return name.lower().replace(" ", ".") + "@nexus.io"


def seed_if_empty(db: Session) -> None:
    if db.scalar(select(func.count()).select_from(User)):
        return
    log.info("Seeding demo data…")
    rng = random.Random(42)
    today = date.today()

    depts = {n: Department(name=n, description=d) for n, d in DEPARTMENTS}
    db.add_all(depts.values())
    db.flush()

    emps: dict[str, Employee] = {}
    for i, (name, dept, title, lakh, _, loc) in enumerate(PEOPLE):
        email = DEMO_USERS[name][0] if name in DEMO_USERS else _email(name)
        joined = today - timedelta(days=rng.randint(120, 1800)) if i > 3 else today - timedelta(days=900 + i * 200)
        if name == "Simran Kaur":
            joined = today - timedelta(days=40)
        e = Employee(
            employee_code=f"EMP{1001 + i:04d}", full_name=name, email=email,
            phone=f"+91 9{rng.randint(100000000, 999999999)}", department_id=depts[dept].id,
            designation=title, employment_type="intern" if "Intern" in title else "full_time",
            status="active", date_of_joining=joined,
            date_of_birth=date(rng.randint(1982, 2001), rng.randint(1, 12), rng.randint(1, 28)),
            annual_salary=Decimal(lakh * 100000), location=loc,
        )
        db.add(e)
        emps[name] = e
    db.flush()
    for name, *_rest in PEOPLE:
        mgr = _rest[3]
        if mgr:
            emps[name].manager_id = emps[mgr].id
    heads = {"Engineering": "Rohan Mehta", "Product": "Neha Gupta", "Design": "Zoya Khan", "Sales": "Manish Agarwal",
             "Marketing": "Divya Krishnan", "People Ops": "Priya Sharma", "Finance": "Suresh Patel"}
    for d, h in heads.items():
        depts[d].head_id = emps[h].id

    pw = hash_password(DEMO_PASSWORD)
    for name, e in emps.items():
        if name in DEMO_USERS:
            email, role = DEMO_USERS[name]
        else:
            email, role = e.email, ("manager" if name in MANAGER_NAMES else "employee")
        db.add(User(email=email, hashed_password=pw, role=role, employee_id=e.id))

    db.add_all(Holiday(name=n, date=d) for n, d in HOLIDAYS)
    lts = {code: LeaveType(name=n, code=code, annual_quota=q, is_paid=p, color=c) for n, code, q, p, c in LEAVE_TYPES}
    db.add_all(lts.values())
    db.flush()

    # ---- leave (approved past + this week, pending upcoming)
    leave_plan = [
        ("Kavya Nair", "EL", -20, -16, "approved", "Family trip"),
        ("Arjun Reddy", "SL", -9, -8, "approved", "Fever"),
        ("Pooja Bhatt", "CL", -3, -3, "approved", "Personal errand"),
        ("Meera Iyer", "EL", 1, 5, "approved", "Diwali with family"),
        ("Riya Desai", "CL", 2, 3, "approved", "Wedding in the family"),
        ("Karan Thakur", "SL", 0, 1, "approved", "Recovering from surgery"),
        ("Ishaan Verma", "CL", 12, 13, "pending", "Moving apartments"),
        ("Aditya Rao", "EL", 18, 22, "pending", "Vacation"),
        ("Sneha Pillai", "CL", 5, 5, "pending", "Bank work"),
        ("Nikhil Joshi", "EL", 30, 34, "pending", "Year-end break"),
        ("Rahul Choudhary", "CL", -35, -34, "rejected", "Overlaps quarter close"),
        ("Gaurav Mishra", "UL", -26, -25, "approved", "Extended personal leave"),
    ]
    reviewer = None
    for name, code, s_off, e_off, status, reason in leave_plan:
        start, end = today + timedelta(days=s_off), today + timedelta(days=e_off)
        days = len(hr.working_days(db, start, end)) or 1
        r = LeaveRequest(employee_id=emps[name].id, leave_type_id=lts[code].id, start_date=start, end_date=end,
                         days=float(days), reason=reason, status=status)
        if status != "pending":
            r.reviewed_at = hr.utcnow() - timedelta(days=max(1, -s_off))
            r.review_note = "Enjoy!" if status == "approved" else "Please reschedule after quarter close."
        db.add(r)
    db.flush()

    approved = {
        (lr.employee_id, d)
        for lr in db.scalars(select(LeaveRequest).where(LeaveRequest.status == "approved"))
        for d in hr.working_days(db, lr.start_date, lr.end_date)
    }

    # ---- attendance for ~45 working days (today only if it's a weekday; the demo employee stays unmarked)
    start = today - timedelta(days=65)
    for d in hr.working_days(db, start, today):
        for name, e in emps.items():
            if d < e.date_of_joining or (d == today and (name == "Ishaan Verma" or rng.random() < 0.3)):
                continue
            if (e.id, d) in approved:
                db.add(Attendance(employee_id=e.id, date=d, status="on_leave", notes="Approved leave"))
                continue
            roll = rng.random()
            remote = e.location == "Remote"
            if roll < (0.70 if remote else 0.78):
                status = "wfh" if remote else "present"
            elif roll < 0.88:
                status = "wfh"
            elif roll < 0.93:
                status = "half_day"
            else:
                status = "absent"
            ci = co = None
            if status in ("present", "wfh", "half_day"):
                ci = time(9, rng.randint(0, 59)) if rng.random() < 0.7 else time(10, rng.randint(0, 40))
                if d == today:
                    co = None
                elif status == "half_day":
                    co = time(ci.hour + 3, rng.randint(0, 59))
                else:
                    co = time(rng.randint(17, 19), rng.randint(0, 59))
            db.add(Attendance(employee_id=e.id, date=d, status=status, check_in=ci, check_out=co))
    db.commit()

    # ---- payroll for the previous two months
    first = today.replace(day=1)
    prev1 = first - timedelta(days=1)
    prev2 = prev1.replace(day=1) - timedelta(days=1)
    for d in (prev2, prev1):
        hr.run_payroll(db, f"{d.year}-{d.month:02d}")
    older = db.scalar(select(PayrollRun).where(PayrollRun.period == f"{prev2.year}-{prev2.month:02d}"))
    older.status, older.paid_at = "paid", hr.utcnow()

    # ---- recruitment
    jobs = [
        ("Senior Backend Engineer", "Engineering", "Bengaluru", "open", 2, "Python/FastAPI, distributed systems, Postgres."),
        ("Product Designer", "Design", "Remote", "open", 1, "End-to-end product design for our HR suite."),
        ("Enterprise Account Executive", "Sales", "Mumbai", "open", 2, "Own enterprise deals from discovery to close."),
        ("ML Engineer — LLM Agents", "Engineering", "Bengaluru", "open", 1, "Build multi-agent and RAG systems in production."),
        ("Finance Associate", "Finance", "Pune", "on_hold", 1, "AP/AR and month-end close."),
    ]
    first_names = ["Aarav", "Diya", "Vihaan", "Saanvi", "Reyansh", "Myra", "Advait", "Anika", "Kiaan", "Navya",
                   "Atharv", "Pari", "Dhruv", "Kiara", "Ayaan", "Ira", "Shaurya", "Aadhya", "Rudra", "Mira"]
    last_names = ["Sharma", "Iyer", "Banerjee", "Shetty", "Chopra", "Rao", "Menon", "Ghosh", "Patil", "Sinha"]
    stages = ["applied", "applied", "screening", "screening", "interview", "interview", "offer", "hired", "rejected"]
    for title, dept, loc, status, openings, desc in jobs:
        j = JobOpening(title=title, department_id=depts[dept].id, location=loc, status=status, openings=openings,
                       description=desc)
        db.add(j)
        db.flush()
        for _ in range(rng.randint(3, 6)):
            fn, ln = rng.choice(first_names), rng.choice(last_names)
            db.add(Candidate(job_id=j.id, full_name=f"{fn} {ln}", email=f"{fn}.{ln}{rng.randint(1, 99)}@mail.com".lower(),
                             stage=rng.choice(stages), rating=rng.choice([None, 3, 4, 4, 5]),
                             years_experience=round(rng.uniform(1, 12), 1)))

    # ---- performance reviews (H1)
    hr_user = db.scalar(select(User).where(User.email == "hr@nexus.io"))
    notes = [
        ("Ship the billing revamp; mentor two juniors.", "Ownership, clear communication.", "Delegate more; document decisions."),
        ("Hit quarterly quota; expand two key accounts.", "Customer empathy, persistence.", "Forecast accuracy."),
        ("Lead the design system refresh.", "Craft and attention to detail.", "Push back earlier on scope."),
        ("Reduce incident MTTR by 30%.", "Calm under pressure, deep debugging skills.", "Share context with the wider team."),
    ]
    for name, e in list(emps.items())[2:24]:
        g, s, i = rng.choice(notes)
        db.add(PerformanceReview(employee_id=e.id, reviewer_id=hr_user.id, period="2026-H1",
                                 rating=rng.choices([2, 3, 4, 5], weights=[1, 5, 4, 2])[0],
                                 goals=g, strengths=s, improvements=i))

    db.add_all([
        Announcement(title="Diwali celebrations on Friday 🎆", priority="normal", pinned=True, author_id=hr_user.id,
                     body="Join us in the Bengaluru office cafeteria at 4 PM for sweets, rangoli and the annual awards. "
                          "Remote folks — a gift box is on its way to you. The office is closed on Monday for Diwali (observed)."),
        Announcement(title="Open enrolment: add parents to health insurance", priority="important", author_id=hr_user.id,
                     body="You can add parents or parents-in-law to the group medical policy at a subsidised premium until 30 November. "
                          "See the Benefits Guide in the knowledge base or ask the AI assistant for details."),
        Announcement(title="Meet the Nexus AI assistant", priority="normal", author_id=hr_user.id,
                     body="Ask questions about leave, policy, payroll or your team in plain English. Seven specialist agents "
                          "answer from live HR data and our handbook, with citations. Press ⌘K anywhere to open it."),
    ])
    db.commit()

    # ---- knowledge base
    for f in sorted(SEED_DOCS.glob("*.md")):
        title = f.stem.replace("_", " ").title()
        category = "benefits" if "benefit" in f.stem else "handbook"
        ingest_document(db, data=f.read_bytes(), filename=f.name, content_type="text/markdown",
                        title=title, category=category, uploaded_by_id=hr_user.id)
    log.info("Demo data seeded (%d employees)", len(emps))
