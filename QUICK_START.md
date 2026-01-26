# 🚀 Quick Start - Deploy HRMS to Render

## Prerequisites
- GitHub repo: https://github.com/AniketTyagi66/HRMS
- Render account: https://render.com

## 📦 Step 1: Push to GitHub (Choose One Method)

### Method A: GitHub Desktop (Easiest)
1. Download GitHub Desktop: https://desktop.github.com/
2. Open GitHub Desktop → `File` → `Add Local Repository`
3. Select folder: `C:\Users\Dell\Documents\AniketTyagi\HRMS`
4. Click "Initialize Git Repository"
5. Commit message: "Initial commit"
6. Click "Publish repository"
7. Change remote URL to: `https://github.com/AniketTyagi66/HRMS.git`
8. Push to GitHub

### Method B: Zip & Upload
1. Go to https://github.com/AniketTyagi66/HRMS
2. Drag and drop all files from HRMS folder
3. Commit changes

## 🌐 Step 2: Deploy on Render

### Backend Deployment
1. Go to https://dashboard.render.com/
2. Click `New +` → `Web Service`
3. Connect GitHub and select `AniketTyagi66/HRMS`
4. Configure:
   - Name: `hrms-backend`
   - Root Directory: `backend`
   - Build: `pip install -r requirements.txt`
   - Start: `uvicorn main:app --host 0.0.0.0 --port $PORT`
   - Add env var: `DATABASE_URL=sqlite:///./hrms.db`
5. Click "Create Web Service"
6. **Copy the backend URL** (e.g., `https://hrms-backend-xyz.onrender.com`)

### Frontend Deployment
1. Before deploying, update `frontend/.env`:
   ```
   VITE_API_URL=https://hrms-backend-xyz.onrender.com
   ```
   (Use your actual backend URL from above)

2. Push this change to GitHub

3. In Render, click `New +` → `Static Site`
4. Select `AniketTyagi66/HRMS`
5. Configure:
   - Name: `hrms-frontend`
   - Root Directory: `frontend`
   - Build: `npm install && npm run build`
   - Publish: `dist`
   - Add env var: `VITE_API_URL=https://hrms-backend-xyz.onrender.com`
6. Click "Create Static Site"

## ✅ Done!

Your URLs:
- **Frontend**: `https://hrms-frontend-xyz.onrender.com`
- **Backend**: `https://hrms-backend-xyz.onrender.com`
- **API Docs**: `https://hrms-backend-xyz.onrender.com/docs`

Test your app by adding employees and marking attendance!

---
**Need detailed instructions?** See [DEPLOYMENT_GUIDE.md](./DEPLOYMENT_GUIDE.md)
