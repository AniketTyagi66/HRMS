# Deploy HRMS to Render - Complete Guide

## Prerequisites

✅ Code pushed to GitHub: https://github.com/AniketTyagi66/HRMS
✅ Render account: https://render.com (sign up free if needed)

---

## 🎯 PART 1: Deploy Backend API

### Step 1: Create Web Service

1. Go to https://dashboard.render.com/
2. Click **"New +"** → **"Web Service"**
3. Click **"Connect GitHub"** (if not already connected)
4. Select repository: **"AniketTyagi66/HRMS"**

### Step 2: Configure Backend Service

Fill in the following settings:

| Field | Value |
|-------|-------|
| **Name** | `hrms-backend` (or any name you prefer) |
| **Region** | `Oregon (US West)` or closest region |
| **Branch** | `main` |
| **Root Directory** | `backend` |
| **Runtime** | `Python 3` |
| **Build Command** | `pip install -r requirements.txt` |
| **Start Command** | `uvicorn main:app --host 0.0.0.0 --port $PORT` |
| **Instance Type** | `Free` |

### Step 3: Add Environment Variables

Click **"Advanced"** → **"Add Environment Variable"**

Add this variable:
- **Key**: `DATABASE_URL`
- **Value**: `sqlite:///./hrms.db`

### Step 4: Create Service

1. Click **"Create Web Service"**
2. Wait 5-10 minutes for deployment
3. **IMPORTANT**: Copy your backend URL when deployment completes
   - It will look like: `https://hrms-backend-xxxx.onrender.com`
   - **SAVE THIS URL** - you'll need it for frontend!

### Step 5: Verify Backend is Live

Open your backend URL in browser: `https://hrms-backend-xxxx.onrender.com`

You should see:
```json
{
  "message": "Welcome to HRMS Lite API",
  "version": "1.0.0",
  "docs": "/docs"
}
```

✅ **Backend is live!** Test API docs at: `https://your-backend-url.onrender.com/docs`

---

## 🎨 PART 2: Deploy Frontend

### Step 1: Update Frontend Environment Variable

**IMPORTANT**: Before deploying frontend, update the API URL:

1. Open file: `frontend/.env`
2. Change the content to:
   ```
   VITE_API_URL=https://hrms-backend-xxxx.onrender.com
   ```
   **Replace `xxxx` with your actual backend URL from Part 1!**

3. Save the file
4. Push this change to GitHub:
   ```bash
   # In Git Bash in HRMS folder
   git add frontend/.env
   git commit -m "Update API URL for production"
   git push origin main
   ```

### Step 2: Create Static Site

1. In Render Dashboard, click **"New +"** → **"Static Site"**
2. Select repository: **"AniketTyagi66/HRMS"**

### Step 3: Configure Frontend Service

Fill in the following settings:

| Field | Value |
|-------|-------|
| **Name** | `hrms-frontend` (or any name you prefer) |
| **Branch** | `main` |
| **Root Directory** | `frontend` |
| **Build Command** | `npm install && npm run build` |
| **Publish Directory** | `dist` |

### Step 4: Add Environment Variable (Important!)

Click **"Advanced"** → **"Add Environment Variable"**

Add:
- **Key**: `VITE_API_URL`
- **Value**: `https://hrms-backend-xxxx.onrender.com`
  
**Use your actual backend URL!**

### Step 5: Create Static Site

1. Click **"Create Static Site"**
2. Wait 5-10 minutes for build and deployment
3. **Copy your frontend URL** when deployment completes
   - It will look like: `https://hrms-frontend-xxxx.onrender.com`

---

## ✅ PART 3: Test Your Live Application

### Step 1: Open Frontend

Visit your frontend URL: `https://hrms-frontend-xxxx.onrender.com`

You should see the HRMS Dashboard!

### Step 2: Test All Features

1. **Test Employees Page:**
   - Click "Employees" in sidebar
   - Click "➕ Add Employee"
   - Add a test employee:
     - Employee ID: `EMP001`
     - Name: `Test User`
     - Email: `test@company.com`
     - Department: `Testing`
   - Submit - employee should appear in table

2. **Test Attendance Page:**
   - Click "Attendance"
   - Click "➕ Mark Attendance"
   - Select the employee you just created
   - Mark as Present
   - Submit - record should appear

3. **Test Dashboard:**
   - Click "Dashboard"
   - Should show statistics:
     - Total Employees: 1
     - Attendance records
     - Employee attendance table

### Step 3: Verify Backend API

Visit: `https://your-backend-url.onrender.com/docs`

You should see interactive API documentation (Swagger UI)

---

## 🎉 SUCCESS! Your URLs

**Save these URLs:**

1. **GitHub Repository**: https://github.com/AniketTyagi66/HRMS
2. **Live Application**: `https://hrms-frontend-xxxx.onrender.com`
3. **Backend API**: `https://hrms-backend-xxxx.onrender.com`
4. **API Docs**: `https://hrms-backend-xxxx.onrender.com/docs`

---

## 🐛 Troubleshooting

### Frontend Shows Blank Page

**Problem**: White screen or nothing loads

**Solution**:
1. Check browser console (F12) for errors
2. Verify `VITE_API_URL` environment variable is set correctly in Render
3. Ensure backend URL doesn't have trailing slash
4. Redeploy frontend

### CORS Errors in Console

**Problem**: "Access to XMLHttpRequest blocked by CORS policy"

**Solution**:
1. Backend `main.py` already has CORS configuration
2. If still having issues, add your specific frontend URL to CORS origins
3. Redeploy backend

### Backend Not Responding

**Problem**: Backend URL shows error

**Solution**:
1. Check Render logs for backend service
2. Verify environment variables are set
3. Ensure build command and start command are correct
4. Free tier services sleep after 15 min - first request may be slow

### API Calls Failing

**Problem**: Frontend can't connect to backend

**Solution**:
1. Verify `VITE_API_URL` in frontend `.env` matches backend URL exactly
2. No trailing slash in URL
3. Backend must be deployed and running first
4. Check Render logs for both services

### Database Data Lost After Redeploy

**Problem**: SQLite data disappears

**Note**: This is expected with SQLite on Render free tier. For persistent data:
1. Use Render PostgreSQL (free tier available)
2. Or accept that SQLite data is temporary

---

## 📊 Free Tier Notes

### Backend Limitations
- Sleeps after 15 minutes of inactivity
- First request after sleep: 30-60 seconds delay
- Monthly limit: 750 hours (plenty for testing)

### Solutions
- Use UptimeRobot to ping every 14 minutes
- Upgrade to paid plan ($7/month for always-on)

---

## 🔄 Updating Your App

When you make changes:

1. **Update code locally**
2. **Commit and push to GitHub:**
   ```bash
   git add .
   git commit -m "Description of changes"
   git push origin main
   ```
3. **Render auto-deploys** - changes live in 5-10 min!

---

## 🎯 Next Steps

✅ Application is live!
✅ Share your URLs with others
✅ Test all features
✅ Monitor using Render dashboard

**Need help?** Check Render logs in the dashboard for detailed error messages.
