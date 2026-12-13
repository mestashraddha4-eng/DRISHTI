import os, secrets, hashlib
from pathlib import Path
from datetime import datetime, timedelta, timezone
from typing import Optional
from fastapi import FastAPI, Depends, HTTPException, status
from fastapi.security import OAuth2PasswordBearer, OAuth2PasswordRequestForm
from fastapi.staticfiles import StaticFiles
from fastapi.responses import FileResponse
from jose import jwt, JWTError
from pydantic import BaseModel, Field
from sqlalchemy import create_engine, Column, Integer, String, Float, DateTime, ForeignKey, Text, inspect, text
from sqlalchemy.orm import declarative_base, sessionmaker, Session, relationship


# For a real deployment, set SECRET_KEY in your environment.
SECRET_KEY = os.getenv("SECRET_KEY", "dev-only-change-this-secret-before-deployment")
ALGORITHM = "HS256"
TOKEN_MINUTES = 60 * 8
DATABASE_URL = os.getenv("DATABASE_URL", "sqlite:///./drishti.db")

engine = create_engine(DATABASE_URL, connect_args={"check_same_thread": False} if DATABASE_URL.startswith("sqlite") else {})
SessionLocal = sessionmaker(bind=engine, autoflush=False, autocommit=False)
Base = declarative_base()

class User(Base):
    __tablename__ = "users"
    id = Column(Integer, primary_key=True)
    username = Column(String(60), unique=True, nullable=False, index=True)
    password_hash = Column(String(256), nullable=False)
    created_at = Column(DateTime, default=datetime.utcnow)

class Server(Base):
    __tablename__ = "servers"
    id = Column(Integer, primary_key=True)
    name = Column(String(100), nullable=False)
    hostname = Column(String(150), nullable=False)
    owner_id = Column(Integer, ForeignKey("users.id"), nullable=False)
    created_at = Column(DateTime, default=datetime.utcnow)
    metrics = relationship("Metric", back_populates="server", cascade="all, delete-orphan")

class Metric(Base):
    __tablename__ = "metrics"
    id = Column(Integer, primary_key=True)
    server_id = Column(Integer, ForeignKey("servers.id"), nullable=False, index=True)
    cpu = Column(Float, nullable=False)
    memory = Column(Float, nullable=False)
    disk = Column(Float, nullable=False)
    network_in = Column(Float, default=0)
    network_out = Column(Float, default=0)
    disk_read = Column(Float, default=0)
    disk_write = Column(Float, default=0)
    health = Column(String(20), default="Good")
    recorded_at = Column(DateTime, default=datetime.utcnow, index=True)
    server = relationship("Server", back_populates="metrics")

class Alert(Base):
    __tablename__ = "alerts"
    id = Column(Integer, primary_key=True)
    server_id = Column(Integer, ForeignKey("servers.id"), nullable=False)
    severity = Column(String(20), nullable=False)
    message = Column(String(300), nullable=False)
    created_at = Column(DateTime, default=datetime.utcnow)
    resolved = Column(Integer, default=0)

class Insight(Base):
    __tablename__ = "insights"
    id = Column(Integer, primary_key=True)
    server_id = Column(Integer, ForeignKey("servers.id"), nullable=False)
    title = Column(String(160), nullable=False)
    explanation = Column(Text, nullable=False)
    recommendation = Column(Text, nullable=False)
    created_at = Column(DateTime, default=datetime.utcnow)

Base.metadata.create_all(bind=engine)

# Lightweight SQLite migration for existing DRISHTI databases.
# create_all() creates new tables but does not add columns to existing tables.
with engine.begin() as connection:
    metric_columns = {column["name"] for column in inspect(engine).get_columns("metrics")}
    if "disk_read" not in metric_columns:
        connection.execute(text("ALTER TABLE metrics ADD COLUMN disk_read FLOAT DEFAULT 0"))
    if "disk_write" not in metric_columns:
        connection.execute(text("ALTER TABLE metrics ADD COLUMN disk_write FLOAT DEFAULT 0"))

app = FastAPI(title="DRISHTI AIOps API", version="1.0")
oauth2_scheme = OAuth2PasswordBearer(tokenUrl="/api/login")

def get_db():
    db = SessionLocal()
    try: yield db
    finally: db.close()

def hash_password(password: str, salt: Optional[str] = None):
    salt = salt or secrets.token_hex(16)
    digest = hashlib.pbkdf2_hmac("sha256", password.encode(), bytes.fromhex(salt), 240000).hex()
    return f"{salt}${digest}"

def verify_password(password, stored):
    try:
        salt, digest = stored.split("$", 1)
        return secrets.compare_digest(hash_password(password, salt).split("$", 1)[1], digest)
    except Exception:
        return False

def make_token(user_id: int):
    exp = datetime.now(timezone.utc) + timedelta(minutes=TOKEN_MINUTES)
    return jwt.encode({"sub": str(user_id), "exp": exp}, SECRET_KEY, algorithm=ALGORITHM)

def current_user(token: str = Depends(oauth2_scheme), db: Session = Depends(get_db)):
    error = HTTPException(status_code=401, detail="Invalid or expired login", headers={"WWW-Authenticate": "Bearer"})
    try:
        payload = jwt.decode(token, SECRET_KEY, algorithms=[ALGORITHM])
        user_id = int(payload.get("sub"))
    except (JWTError, TypeError, ValueError):
        raise error
    user = db.query(User).filter(User.id == user_id).first()
    if not user: raise error
    return user

class RegisterInput(BaseModel):
    username: str = Field(min_length=3, max_length=60)
    password: str = Field(min_length=8, max_length=128)

class ServerInput(BaseModel):
    name: str = Field(min_length=1, max_length=100)
    hostname: str = Field(min_length=1, max_length=150)

class MetricInput(BaseModel):
    # Allow-list: only these numeric operational metrics are accepted.
    cpu: float = Field(ge=0, le=100)
    memory: float = Field(ge=0, le=100)
    disk: float = Field(ge=0, le=100)
    network_in: float = Field(ge=0)
    network_out: float = Field(ge=0)
    disk_read: float = Field(default=0, ge=0)
    disk_write: float = Field(default=0, ge=0)

@app.post("/api/register")
def register(data: RegisterInput, db: Session = Depends(get_db)):
    username = data.username.strip()
    if db.query(User).filter(User.username == username).first():
        raise HTTPException(409, "Username already exists")
    user = User(username=username, password_hash=hash_password(data.password))
    db.add(user); db.commit(); db.refresh(user)
    return {"message": "Account created. Please log in."}

@app.post("/api/login")
def login(form: OAuth2PasswordRequestForm = Depends(), db: Session = Depends(get_db)):
    user = db.query(User).filter(User.username == form.username).first()
    if not user or not verify_password(form.password, user.password_hash):
        raise HTTPException(401, "Incorrect username or password")
    return {"access_token": make_token(user.id), "token_type": "bearer", "username": user.username}

@app.get("/api/me")
def me(user: User = Depends(current_user)):
    return {"id": user.id, "username": user.username}

@app.get("/api/servers")
def list_servers(db: Session = Depends(get_db), user: User = Depends(current_user)):
    servers = db.query(Server).filter(Server.owner_id == user.id).all()
    result = []
    for s in servers:
        latest = db.query(Metric).filter(Metric.server_id == s.id).order_by(Metric.recorded_at.desc()).first()
        result.append({"id": s.id, "name": s.name, "hostname": s.hostname,
                       "health": latest.health if latest else "No data",
                       "cpu": latest.cpu if latest else 0,
                       "memory": latest.memory if latest else 0,
                       "disk": latest.disk if latest else 0})
    return result

@app.post("/api/servers")
def add_server(data: ServerInput, db: Session = Depends(get_db), user: User = Depends(current_user)):
    server = Server(name=data.name, hostname=data.hostname, owner_id=user.id)
    db.add(server); db.commit(); db.refresh(server)
    return {"id": server.id, "name": server.name, "hostname": server.hostname}

def owned_server(server_id: int, user: User, db: Session):
    server = db.query(Server).filter(Server.id == server_id, Server.owner_id == user.id).first()
    if not server: raise HTTPException(404, "Server not found")
    return server
@app.delete("/api/servers/{server_id}")
def delete_server(
    server_id: int,
    db: Session = Depends(get_db),
    user: User = Depends(current_user)
):
    server = owned_server(server_id, user, db)

    db.query(Metric).filter(
        Metric.server_id == server_id
    ).delete(synchronize_session=False)

    db.query(Alert).filter(
        Alert.server_id == server_id
    ).delete(synchronize_session=False)

    db.query(Insight).filter(
        Insight.server_id == server_id
    ).delete(synchronize_session=False)

    db.delete(server)
    db.commit()

    return {"message": "Server deleted successfully"}
def analyze_metrics(m: MetricInput):
    issues = []
    if m.cpu >= 85: issues.append(("Critical", "CPU usage is very high", "Inspect busy processes and recent workload changes."))
    elif m.cpu >= 70: issues.append(("Warning", "CPU usage is elevated", "Check workload trends and investigate unusually busy processes."))
    if m.memory >= 90: issues.append(("Critical", "Memory usage is very high", "Check memory-heavy services and possible memory leaks."))
    elif m.memory >= 80: issues.append(("Warning", "Memory usage is elevated", "Review memory usage by service and available capacity."))
    if m.disk >= 90: issues.append(("Critical", "Disk usage is almost full", "Review large files and logs; expand storage if required."))
    elif m.disk >= 80: issues.append(("Warning", "Disk usage is elevated", "Review disk growth and configure log retention."))
    health = "Poor" if any(x[0] == "Critical" for x in issues) else ("Fair" if issues else "Good")
    return health, issues

@app.post("/api/servers/{server_id}/metrics")
def ingest_metrics(server_id: int, data: MetricInput, db: Session = Depends(get_db), user: User = Depends(current_user)):
    owned_server(server_id, user, db)
    health, issues = analyze_metrics(data)
    metric = Metric(server_id=server_id, cpu=data.cpu, memory=data.memory, disk=data.disk,
                    network_in=data.network_in, network_out=data.network_out,
                    disk_read=data.disk_read, disk_write=data.disk_write, health=health)
    db.add(metric)
    alerts_created = 0
    for severity, message, recommendation in issues:
        active = db.query(Alert).filter(
            Alert.server_id == server_id, Alert.message == message, Alert.resolved == 0
        ).first()
        if not active:
            db.add(Alert(server_id=server_id, severity=severity, message=message))
            db.add(Insight(server_id=server_id, title=message,
                           explanation=f"Rule-based analysis detected a threshold crossing. CPU {data.cpu:.1f}%, memory {data.memory:.1f}%, disk {data.disk:.1f}%.",
                           recommendation=recommendation))
            alerts_created += 1
    # Resolve alerts automatically when the corresponding threshold is no longer active.
    active_alerts = db.query(Alert).filter(Alert.server_id == server_id, Alert.resolved == 0).all()
    active_messages = {message for _, message, _ in issues}
    for alert in active_alerts:
        if alert.message not in active_messages:
            alert.resolved = 1
    db.commit()
    return {"health": health, "alerts_created": alerts_created, "note": "Only approved numeric metrics were stored."}

@app.get("/api/servers/{server_id}/metrics")
def get_metrics(server_id: int, limit: int = 50, db: Session = Depends(get_db), user: User = Depends(current_user)):
    owned_server(server_id, user, db)
    rows = db.query(Metric).filter(Metric.server_id == server_id).order_by(Metric.recorded_at.desc()).limit(min(max(limit, 1), 2000)).all()
    return [{"cpu": x.cpu, "memory": x.memory, "disk": x.disk, "network_in": x.network_in,
             "network_out": x.network_out, "disk_read": x.disk_read or 0,
             "disk_write": x.disk_write or 0, "health": x.health,
             "recorded_at": x.recorded_at.isoformat()} for x in reversed(rows)]

@app.get("/api/alerts")
def get_alerts(db: Session = Depends(get_db), user: User = Depends(current_user)):
    rows = db.query(Alert).join(Server).filter(Server.owner_id == user.id).order_by(Alert.created_at.desc()).limit(100).all()
    return [{"id": a.id, "server": db.query(Server).get(a.server_id).name, "severity": a.severity,
             "message": a.message, "created_at": a.created_at.isoformat(), "resolved": bool(a.resolved)} for a in rows]

@app.post("/api/alerts/{alert_id}/resolve")
def resolve_alert(alert_id: int, db: Session = Depends(get_db), user: User = Depends(current_user)):
    alert = db.query(Alert).join(Server).filter(Alert.id == alert_id, Server.owner_id == user.id).first()
    if not alert: raise HTTPException(404, "Alert not found")
    alert.resolved = 1; db.commit()
    return {"message": "Alert marked resolved"}

@app.get("/api/insights")
def get_insights(db: Session = Depends(get_db), user: User = Depends(current_user)):
    rows = db.query(Insight).join(Server).filter(Server.owner_id == user.id).order_by(Insight.created_at.desc()).limit(100).all()
    return [{"id": x.id, "server": db.query(Server).get(x.server_id).name, "title": x.title,
             "explanation": x.explanation, "recommendation": x.recommendation,
             "created_at": x.created_at.isoformat()} for x in rows]

@app.get("/api/reports")
def reports(db: Session = Depends(get_db), user: User = Depends(current_user)):
    servers = db.query(Server).filter(Server.owner_id == user.id).all()
    output = []
    for s in servers:
        rows = db.query(Metric).filter(Metric.server_id == s.id).order_by(Metric.recorded_at.desc()).limit(100).all()
        output.append({"server": s.name, "samples": len(rows),
                       "avg_cpu": round(sum(x.cpu for x in rows)/len(rows), 1) if rows else 0,
                       "avg_memory": round(sum(x.memory for x in rows)/len(rows), 1) if rows else 0,
                       "avg_disk": round(sum(x.disk for x in rows)/len(rows), 1) if rows else 0})
    return output

@app.get("/api/privacy")
def privacy():
    return {"architecture": "Local collector -> approved numeric metrics -> dashboard API",
            "sent_fields": ["cpu", "memory", "disk", "network_in", "network_out", "disk_read", "disk_write"],
            "not_collected": ["file contents", "passwords", "process command lines", "customer payloads"],
            "storage": "SQLite database on this machine in the demo. No external cloud service is configured."}

STATIC_DIR = Path(__file__).resolve().parent / "static"
app.mount("/static", StaticFiles(directory=str(STATIC_DIR)), name="static")

@app.get("/")
def home():
    return FileResponse(STATIC_DIR / "index.html")
