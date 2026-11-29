from collections.abc import Callable

import jwt
from fastapi import Depends, HTTPException, status
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.security import decode_token
from app.db.session import get_db
from app.models import Employee, User

bearer = HTTPBearer(auto_error=False)

ROLE_RANK = {"employee": 0, "manager": 1, "hr": 2, "admin": 3}


def get_current_user(
    creds: HTTPAuthorizationCredentials | None = Depends(bearer),
    db: Session = Depends(get_db),
) -> User:
    unauthorized = HTTPException(
        status_code=status.HTTP_401_UNAUTHORIZED,
        detail="Not authenticated",
        headers={"WWW-Authenticate": "Bearer"},
    )
    if not creds:
        raise unauthorized
    try:
        payload = decode_token(creds.credentials)
        user_id = int(payload["sub"])
    except (jwt.PyJWTError, KeyError, ValueError):
        raise unauthorized
    user = db.get(User, user_id)
    if not user or not user.is_active:
        raise unauthorized
    return user


def require_role(min_role: str) -> Callable[[User], User]:
    """Dependency factory: caller must have at least `min_role`."""

    def checker(user: User = Depends(get_current_user)) -> User:
        if ROLE_RANK.get(user.role, -1) < ROLE_RANK[min_role]:
            raise HTTPException(status.HTTP_403_FORBIDDEN, "You don't have permission to do that")
        return user

    return checker


def is_hr(user: User) -> bool:
    return ROLE_RANK.get(user.role, 0) >= ROLE_RANK["hr"]


def is_manager(user: User) -> bool:
    return ROLE_RANK.get(user.role, 0) >= ROLE_RANK["manager"]


def visible_employee_ids(db: Session, user: User) -> set[int] | None:
    """Which employees' private records (attendance, leave, payslips, reviews) the user may see.

    None means "everyone" (HR/admin). Managers see themselves and their direct reports;
    employees see only themselves.
    """
    if is_hr(user):
        return None
    ids: set[int] = set()
    if user.employee_id:
        ids.add(user.employee_id)
        if user.role == "manager":
            reports = db.scalars(select(Employee.id).where(Employee.manager_id == user.employee_id))
            ids.update(reports)
    return ids


def ensure_can_see(db: Session, user: User, employee_id: int) -> None:
    allowed = visible_employee_ids(db, user)
    if allowed is not None and employee_id not in allowed:
        raise HTTPException(status.HTTP_403_FORBIDDEN, "You can't access this employee's records")
