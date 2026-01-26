# HRMS Lite - Deployment Guide

## 📋 Prerequisites

- GitHub account
- Render account (sign up at https://render.com)
- Your GitHub repository: https://github.com/AniketTyagi66/HRMS

## 🚀 Step 1: Push Code to GitHub

### Option A: Using GitHub Desktop (Recommended)

1. **Install GitHub Desktop** (if not already installed)
   - Download from: https://desktop.github.com/

2. **Add the Repository**
   - Open GitHub Desktop
   - Click `File` → `Add Local Repository`
   - Navigate to: `C:\Users\Dell\Documents\AniketTyagi\HRMS`
   - Click `Add Repository`

3. **Initialize and Commit**
   - GitHub Desktop will detect it's not a Git repository yet
   - Click `Create a repository` or `Initialize Git Repository`
   - Enter commit message: "Initial commit: HRMS Lite application"
   - Click `Commit to main`

4. **Publish to GitHub**
   - Click `Publish repository`
   - Uncheck "Keep this code private" (or keep it private if you prefer)
   - Repository name: `HRMS`
   - Click `Publish Repository`

5. **Link to Existing Repository**
   - If you need to link to your existing repo at https://github.com/AniketTyagi66/HRMS:
   - Go to `Repository` → `Repository Settings`
   - Under `Remote`, change the URL to: `https://github.com/AniketTyagi66/HRMS.git`
   - Click `Save`
   - Then click `Push origin`

### Option B: Using Git Command Line

If Git is installed:

```bash
cd C:\Users\Dell\Documents\AniketTyagi\HRMS
git init
git add .
git commit -m "Initial commit: HRMS Lite application"
git branch -M main
git remote add origin https://github.com/AniketTyagi66/HRMS.git
git push -u origin main
```

### Option C: Using GitHub Web Interface

1. Go to https://github.com/AniketTyagi66/HRMS
2. Click `uploading an existing file`
3. Drag and drop the entire HRMS folder
4. Commit the changes

## 🌐 Step 2: Deploy Backend to Render

### 2.1 Create Backend Web Service

1. **Go to Render Dashboard**
   - Visit: https://dashboard.render.com/

2. **Create New Web Service**
   - Click `New +` → `Web Service`
   - Connect your GitHub account if not already connected
   - Select the repository: `AniketTyagi66/HRMS`

3. **Configure Backend Service**
   
   | Setting | Value |
   |---------|-------|
   | **Name** | `hrms-backend` |
   | **Region** | `Oregon (US West)` or closest to you |
   | **Branch** | `main` |
   | **Root Directory** | `backend` |
   | **Runtime** | `Python 3` |
   | **Build Command** | `pip install -r requirements.txt` |
   | **Start Command** | `uvicorn main:app --host 0.0.0.0 --port $PORT` |
   | **Plan** | `Free` |

4. **Add Environment Variables**
   - Click `Advanced` → `Add Environment Variable`
   - Add the following:
   
   ```
   DATABASE_URL=sqlite:///./hrms.db
   PYTHON_VERSION=3.11.0
   ```

5. **Deploy**
   - Click `Create Web Service`
   - Wait for deployment (5-10 minutes)
   - Note the backend URL (e.g., `https://hrms-backend-xxxx.onrender.com`)

## 🎨 Step 3: Deploy Frontend to Render

### 3.1 Update Frontend Environment Variable

1. **Before deploying frontend**, update the API URL:
   - Open `C:\Users\Dell\Documents\AniketTyagi\HRMS\frontend\.env`
   - Change to:
   ```
   VITE_API_URL=https://hrms-backend-xxxx.onrender.com
   ```
   - Replace `xxxx` with your actual backend URL from Step 2

2. **Commit and Push Changes**
   - Use GitHub Desktop to commit this change
   - Push to GitHub

### 3.2 Create Frontend Static Site

1. **Go to Render Dashboard**
   - Click `New +` → `Static Site`
   - Select repository: `AniketTyagi66/HRMS`

2. **Configure Frontend Service**
   
   | Setting | Value |
   |---------|-------|
   | **Name** | `hrms-frontend` |
   | **Branch** | `main` |
   | **Root Directory** | `frontend` |
   | **Build Command** | `npm install && npm run build` |
   | **Publish Directory** | `dist` |

3. **Add Environment Variables**
   - Click `Advanced` → `Add Environment Variable`
   - Add:
   ```
   VITE_API_URL=https://hrms-backend-xxxx.onrender.com
   ```
   - Replace with your actual backend URL

4. **Deploy**
   - Click `Create Static Site`
   - Wait for deployment (5-10 minutes)
   - Note the frontend URL (e.g., `https://hrms-frontend-xxxx.onrender.com`)

## ✅ Step 4: Verify Deployment

### 4.1 Test Backend API

1. Open your backend URL in browser: `https://hrms-backend-xxxx.onrender.com`
2. Should see: `{"message": "Welcome to HRMS Lite API", ...}`
3. Test API docs: `https://hrms-backend-xxxx.onrender.com/docs`

### 4.2 Test Frontend Application

1. Open your frontend URL: `https://hrms-frontend-xxxx.onrender.com`
2. Should see the HRMS Lite dashboard
3. Test the following:
   - Navigate to Employees page
   - Add a test employee
   - Navigate to Attendance page
   - Mark attendance
   - Check Dashboard for statistics

## 🔧 Step 5: Update CORS (If Needed)

If you see CORS errors in the browser console:

1. Go to your backend code: `backend/main.py`
2. Update the CORS middleware to include your frontend URL:
   ```python
   origins = [
       "http://localhost:5173",
       "https://hrms-frontend-xxxx.onrender.com",  # Add your frontend URL
   ]
   ```
3. Commit and push to GitHub
4. Render will automatically redeploy

## 📝 Important Notes

### Free Tier Limitations

- **Backend**: May sleep after 15 minutes of inactivity
  - First request after sleep takes 30-60 seconds
  - Solution: Use a service like UptimeRobot to ping every 14 minutes

- **Database**: SQLite data may be lost on redeploys
  - For production, consider using PostgreSQL (Render offers free PostgreSQL)

### PostgreSQL Setup (Optional but Recommended)

1. In Render Dashboard, create a new PostgreSQL database
2. Copy the Internal Database URL
3. Update backend environment variable:
   ```
   DATABASE_URL=postgresql://user:password@host/database
   ```
4. Update `backend/requirements.txt` to include:
   ```
   psycopg2-binary==2.9.9
   ```
5. Redeploy

## 🎯 Final URLs

After deployment, you'll have:

- **GitHub Repository**: https://github.com/AniketTyagi66/HRMS
- **Live Frontend**: `https://hrms-frontend-xxxx.onrender.com`
- **Live Backend API**: `https://hrms-backend-xxxx.onrender.com`
- **API Documentation**: `https://hrms-backend-xxxx.onrender.com/docs`

## 🐛 Troubleshooting

### Backend Not Starting

- Check build logs in Render dashboard
- Verify all dependencies in `requirements.txt`
- Check environment variables are set correctly

### Frontend Shows Blank Page

- Check browser console for errors
- Verify `VITE_API_URL` is set correctly
- Ensure backend is running and accessible

### CORS Errors

- Add your frontend URL to CORS origins in `backend/main.py`
- Redeploy backend

### Database Errors

- SQLite might not persist on Render free tier
- Consider upgrading to PostgreSQL

## 📞 Support

If you encounter issues:
1. Check Render logs in the dashboard
2. Verify all environment variables
3. Test API endpoints using the `/docs` interface
4. Check browser console for frontend errors

---

**Congratulations! Your HRMS Lite application is now live! 🎉**
