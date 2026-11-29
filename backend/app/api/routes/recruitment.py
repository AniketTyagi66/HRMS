from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy import func, select
from sqlalchemy.orm import Session, joinedload

from app.api.deps import require_role
from app.db.session import get_db
from app.models import Candidate, Department, JobOpening
from app.schemas import CandidateIn, CandidateOut, CandidateUpdate, JobIn, JobOut

router = APIRouter(prefix="/recruitment", tags=["recruitment"], dependencies=[Depends(require_role("hr"))])


def job_dict(db: Session, j: JobOpening) -> dict:
    n = db.scalar(select(func.count()).select_from(Candidate).where(Candidate.job_id == j.id))
    return {
        **{k: getattr(j, k) for k in ("id", "title", "department_id", "location", "employment_type",
                                       "description", "openings", "status", "created_at")},
        "department_name": j.department.name if j.department else None,
        "candidate_count": n or 0,
    }


def cand_dict(c: Candidate) -> dict:
    return {
        **{k: getattr(c, k) for k in ("id", "job_id", "full_name", "email", "phone", "stage", "rating",
                                       "years_experience", "notes", "created_at")},
        "job_title": c.job.title if c.job else None,
    }


@router.get("/jobs", response_model=list[JobOut])
def jobs(status: str | None = None, db: Session = Depends(get_db)):
    q = select(JobOpening).options(joinedload(JobOpening.department)).order_by(JobOpening.created_at.desc())
    if status:
        q = q.where(JobOpening.status == status)
    return [job_dict(db, j) for j in db.scalars(q).unique()]


@router.post("/jobs", response_model=JobOut, status_code=201)
def create_job(body: JobIn, db: Session = Depends(get_db)):
    if body.department_id and not db.get(Department, body.department_id):
        raise HTTPException(404, "Department not found")
    j = JobOpening(**body.model_dump())
    db.add(j)
    db.commit()
    db.refresh(j)
    return job_dict(db, j)


@router.patch("/jobs/{job_id}", response_model=JobOut)
def update_job(job_id: int, body: JobIn, db: Session = Depends(get_db)):
    j = db.get(JobOpening, job_id)
    if not j:
        raise HTTPException(404, "Job not found")
    for k, v in body.model_dump(exclude_unset=True).items():
        setattr(j, k, v)
    db.commit()
    db.refresh(j)
    return job_dict(db, j)


@router.get("/candidates", response_model=list[CandidateOut])
def candidates(job_id: int | None = None, db: Session = Depends(get_db)):
    q = select(Candidate).options(joinedload(Candidate.job)).order_by(Candidate.created_at.desc())
    if job_id:
        q = q.where(Candidate.job_id == job_id)
    return [cand_dict(c) for c in db.scalars(q).unique()]


@router.post("/candidates", response_model=CandidateOut, status_code=201)
def create_candidate(body: CandidateIn, db: Session = Depends(get_db)):
    job = db.get(JobOpening, body.job_id)
    if not job:
        raise HTTPException(404, "Job not found")
    if job.status == "closed":
        raise HTTPException(400, "This opening is closed")
    dupe = db.scalar(
        select(Candidate.id).where(Candidate.job_id == body.job_id, func.lower(Candidate.email) == body.email.lower())
    )
    if dupe:
        raise HTTPException(409, "This candidate has already applied for this opening")
    c = Candidate(**body.model_dump())
    db.add(c)
    db.commit()
    db.refresh(c)
    return cand_dict(c)


@router.patch("/candidates/{cand_id}", response_model=CandidateOut)
def update_candidate(cand_id: int, body: CandidateUpdate, db: Session = Depends(get_db)):
    c = db.get(Candidate, cand_id)
    if not c:
        raise HTTPException(404, "Candidate not found")
    for k, v in body.model_dump(exclude_unset=True).items():
        setattr(c, k, v)
    db.commit()
    db.refresh(c)
    return cand_dict(c)
