# SynthMon Quick Start Guide

## 🚀 Get Started in 3 Steps

### 1. Configure Environment
```bash
cp .env.example .env
# Edit .env with your MongoDB Atlas URI
```

### 2. Start with Docker
```bash
docker-compose up -d
```

### 3. Access the Application
- **Application**: http://localhost:5000
- **MinIO Console**: http://localhost:9001 (minioadmin/minioadmin)

---

## 📋 Quick Commands

### Docker
```bash
docker-compose up -d          # Start all services
docker-compose down           # Stop all services
docker-compose logs -f        # View logs
docker-compose ps             # Check status
docker-compose restart app    # Restart app
```

### Development (Local - No Docker)
```bash
npm install                   # Install dependencies
npm run dev                   # Start development server
```

---

## 🔧 Configuration Files

- `.env` - Environment variables (MongoDB, MinIO, etc.)
- `docker-compose.yml` - Docker services configuration
- `dockerfile` - Application container definition

---

## 📚 Documentation

- **[DOCKER_SETUP.md](./DOCKER_SETUP.md)** - Complete Docker deployment guide
- **[APPLICATION_ANALYSIS.md](./APPLICATION_ANALYSIS.md)** - Full architecture overview
- **[MINIO_SETUP.md](./MINIO_SETUP.md)** - MinIO configuration details

---

## 🎯 Key Features

- Browser automation flows (Playwright)
- API testing flows
- Scheduled executions
- Performance analytics
- Email/Webhook alerts
- Encrypted credential storage
- Screenshot capture (MinIO)

---

## 🆘 Common Issues

### Port 5000 Already in Use
```bash
# Windows
netstat -ano | findstr :5000
Stop-Process -Id <PID> -Force

# Linux/macOS
lsof -ti:5000 | xargs kill -9
```

### MongoDB Connection Failed
- Check `MONGODB_URI` in `.env`
- Verify MongoDB Atlas network access (whitelist your IP)
- Check database user credentials

### MinIO Not Working
```bash
docker-compose restart minio
curl http://localhost:5000/api/minio/test
```

---

## 📊 Architecture

```
┌─────────────────────────────────────┐
│         Docker Services              │
│                                     │
│  ┌──────────┐    ┌──────────────┐  │
│  │  MinIO   │◄───│  SynthMon    │  │
│  │ Storage  │    │     App      │  │
│  └──────────┘    └──────┬───────┘  │
│                          │          │
└──────────────────────────┼──────────┘
                           │
                           ▼
                  ┌────────────────┐
                  │ MongoDB Atlas  │
                  │    (Cloud)     │
                  └────────────────┘
```

---


