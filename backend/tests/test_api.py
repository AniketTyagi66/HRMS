from datetime import date, timedelta


def next_weekday(d: date, n: int = 0) -> date:
    d = d + timedelta(days=n)
    while d.weekday() >= 5:
        d += timedelta(days=1)
    return d


def test_health(client):
    assert client.get("/api/health").json()["database"] is True


def test_login_rejects_bad_password(client):
    r = client.post("/api/auth/login", json={"email": "admin@nexus.io", "password": "nope"})
    assert r.status_code == 401


def test_requires_auth(client):
    assert client.get("/api/employees").status_code == 401


def test_me(client, employee):
    me = client.get("/api/auth/me", headers=employee).json()
    assert me["role"] == "employee" and me["full_name"] == "Ishaan Verma"


def test_employee_crud_and_validation(client, hr_user):
    body = {"full_name": "Test Person", "email": "test.person@nexus.io", "date_of_joining": "2026-01-05",
            "annual_salary": 1200000, "designation": "Analyst"}
    r = client.post("/api/employees", json=body, headers=hr_user)
    assert r.status_code == 201, r.text
    emp = r.json()
    assert emp["employee_code"].startswith("EMP")
    assert client.post("/api/employees", json=body, headers=hr_user).status_code == 409  # duplicate email
    bad = client.post("/api/employees", json={**body, "email": "not-an-email"}, headers=hr_user)
    assert bad.status_code == 422
    r = client.patch(f"/api/employees/{emp['id']}", json={"designation": "Senior Analyst"}, headers=hr_user)
    assert r.json()["designation"] == "Senior Analyst"
    assert client.delete(f"/api/employees/{emp['id']}", headers=hr_user).status_code == 204


def test_employee_cannot_create_or_see_salary(client, employee):
    assert client.post("/api/employees", json={}, headers=employee).status_code in (403, 422)
    items = client.get("/api/employees?page_size=50", headers=employee).json()["items"]
    others = [e for e in items if e["full_name"] != "Ishaan Verma"]
    assert all(e["annual_salary"] is None for e in others)


def test_employee_attendance_is_scoped(client, employee):
    items = client.get("/api/attendance?page_size=200", headers=employee).json()["items"]
    assert items and {i["employee_name"] for i in items} == {"Ishaan Verma"}


def test_manager_sees_only_reports(client, manager):
    names = {i["employee_name"] for i in client.get("/api/attendance/summary", headers=manager).json()}
    assert "Ishaan Verma" in names and "Priya Sharma" not in names


def test_clock_in_out(client, employee):
    r = client.post("/api/attendance/clock", json={"action": "in"}, headers=employee)
    assert r.status_code == 200, r.text
    assert client.post("/api/attendance/clock", json={"action": "in"}, headers=employee).status_code == 400
    r = client.post("/api/attendance/clock", json={"action": "out"}, headers=employee)
    assert r.status_code == 200 and r.json()["check_out"]


def test_leave_rules(client, employee, manager):
    start = next_weekday(date.today(), 40)
    body = {"leave_type_id": 1, "start_date": start.isoformat(), "end_date": start.isoformat(), "reason": "test"}
    r = client.post("/api/leaves", json=body, headers=employee)
    assert r.status_code == 201, r.text
    leave_id = r.json()["id"]
    assert client.post("/api/leaves", json=body, headers=employee).status_code == 409  # overlap
    # employees can't approve
    assert client.post(f"/api/leaves/{leave_id}/review", json={"status": "approved"}, headers=employee).status_code == 403
    r = client.post(f"/api/leaves/{leave_id}/review", json={"status": "approved"}, headers=manager)
    assert r.status_code == 200 and r.json()["status"] == "approved"
    assert client.post(f"/api/leaves/{leave_id}/review", json={"status": "rejected"}, headers=manager).status_code == 409


def test_leave_balance_enforced(client, employee):
    start = next_weekday(date.today(), 60)
    end = start + timedelta(days=40)
    r = client.post("/api/leaves", json={"leave_type_id": 2, "start_date": start.isoformat(),
                                         "end_date": end.isoformat()}, headers=employee)
    assert r.status_code == 400 and "Insufficient" in r.json()["detail"]


def test_weekend_only_leave_rejected(client, employee):
    d = date.today() + timedelta(days=70)
    while d.weekday() != 5:
        d += timedelta(days=1)
    r = client.post("/api/leaves", json={"leave_type_id": 1, "start_date": d.isoformat(),
                                         "end_date": (d + timedelta(days=1)).isoformat()}, headers=employee)
    assert r.status_code == 400


def test_payroll(client, hr_user, employee):
    runs = client.get("/api/payroll/runs", headers=hr_user).json()
    assert len(runs) == 2
    slips = client.get(f"/api/payroll/runs/{runs[0]['id']}/payslips", headers=hr_user).json()
    s = slips[0]
    assert float(s["net"]) <= float(s["gross"])
    assert abs(float(s["basic"]) + float(s["hra"]) + float(s["allowances"]) - float(s["gross"])) < 0.05
    assert client.post("/api/payroll/runs", json={"period": runs[0]["period"]}, headers=hr_user).status_code == 409
    assert client.get("/api/payroll/runs", headers=employee).status_code == 403
    mine = client.get("/api/payroll/my-payslips", headers=employee).json()
    assert mine and all(p["employee_name"] == "Ishaan Verma" for p in mine)


def test_recruitment_hr_only(client, employee, hr_user):
    assert client.get("/api/recruitment/jobs", headers=employee).status_code == 403
    cands = client.get("/api/recruitment/candidates", headers=hr_user).json()
    r = client.patch(f"/api/recruitment/candidates/{cands[0]['id']}", json={"stage": "interview"}, headers=hr_user)
    assert r.json()["stage"] == "interview"


def test_dashboard(client, employee):
    d = client.get("/api/dashboard/overview", headers=employee).json()
    assert d["headcount"] >= 30 and len(d["hiring_funnel"]) == 5
    assert d["last_payroll_net"] is None  # payroll totals hidden from non-HR


def test_knowledge_upload_search_delete(client, hr_user, employee):
    files = {"file": ("travel.md", b"# Travel Policy\n\n## Per diem\n\nThe per diem for international travel is USD 75 per day.", "text/markdown")}
    r = client.post("/api/knowledge/documents", files=files, data={"category": "policy"}, headers=hr_user)
    assert r.status_code == 201, r.text
    doc = r.json()
    hits = client.get("/api/knowledge/search?q=international per diem", headers=employee).json()
    assert hits[0]["document_id"] == doc["id"] and "USD 75" in hits[0]["text"]
    bad = client.post("/api/knowledge/documents", files={"file": ("x.exe", b"MZ....", "application/octet-stream")}, headers=hr_user)
    assert bad.status_code == 415
    assert client.post("/api/knowledge/documents", files=files, headers=employee).status_code == 403
    assert client.delete(f"/api/knowledge/documents/{doc['id']}", headers=hr_user).status_code == 204
    hits = client.get("/api/knowledge/search?q=international per diem", headers=employee).json()
    assert all(h["document_id"] != doc["id"] for h in hits)


def test_offline_chat_streams_rag_answer(client, employee):
    import json

    with client.stream("POST", "/api/ai/chat", json={"message": "How many sick leave days can I carry forward?"},
                       headers=employee) as r:
        assert r.status_code == 200
        events = [json.loads(line[5:]) for line in r.iter_lines() if line.startswith("data:")]
    types = [e["type"] for e in events]
    assert types[0] == "session" and types[-1] == "done"
    text = "".join(e["delta"] for e in events if e["type"] == "text")
    assert "carried forward" in text or "carry" in text.lower()
    sources = next(e for e in events if e["type"] == "sources")["sources"]
    assert any(s["heading"] == "Sick Leave" for s in sources)
    sid = events[0]["session_id"]
    msgs = client.get(f"/api/ai/sessions/{sid}/messages", headers=employee).json()
    assert [m["role"] for m in msgs] == ["user", "assistant"] and msgs[1]["meta"]["trace"]


def test_timestamps_are_utc_aware(client, hr_user):
    a = client.get("/api/announcements", headers=hr_user).json()[0]
    assert a["created_at"].endswith(("Z", "+00:00"))


def test_retrieval_drops_weak_matches(client, employee):
    hits = client.get("/api/knowledge/search?q=work from home policy&k=6", headers=employee).json()
    assert hits and hits[0]["heading"] == "Remote Work And Work From Home" or "Remote" in (hits[0]["heading"] or "")
    assert all(h["score"] >= hits[0]["score"] * 0.3 for h in hits)


def test_cors_origins_env_formats(monkeypatch):
    from app.core.config import Settings

    monkeypatch.setenv("CORS_ORIGINS", "http://a.com, https://b.com")
    assert Settings().CORS_ORIGINS == ["http://a.com", "https://b.com"]
    monkeypatch.setenv("CORS_ORIGINS", '["http://x.com"]')
    assert Settings().CORS_ORIGINS == ["http://x.com"]


def test_postgres_url_normalised(monkeypatch):
    from app.core.config import Settings

    monkeypatch.setenv("DATABASE_URL", "postgres://u:p@h:5432/d")
    assert Settings().DATABASE_URL == "postgresql+psycopg://u:p@h:5432/d"
