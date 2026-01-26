# Git Commands - Run These in Git Bash

## Open Git Bash and Navigate to Your Project

1. **Open Git Bash** (Right-click in your HRMS folder → "Git Bash Here")
   OR open Git Bash and run:
   ```bash
   cd /c/Users/Dell/Documents/AniketTyagi/HRMS
   ```

## Step 1: Initialize Git Repository

```bash
git init
```

## Step 2: Configure Git (Use your GitHub email)

```bash
git config user.name "AniketTyagi66"
git config user.email "your-github-email@example.com"
```
**Replace `your-github-email@example.com` with your actual GitHub email**

## Step 3: Add All Files

```bash
git add .
```

## Step 4: Create Initial Commit

```bash
git commit -m "Initial commit: HRMS Lite application with React, FastAPI, and SQLite"
```

## Step 5: Rename Branch to Main

```bash
git branch -M main
```

## Step 6: Connect to GitHub Repository

```bash
git remote add origin https://github.com/AniketTyagi66/HRMS.git
```

## Step 7: Push to GitHub

```bash
git push -u origin main
```

**Note:** You may be prompted to login to GitHub. Use your GitHub credentials.

## Verify Upload

After pushing, visit: https://github.com/AniketTyagi66/HRMS

You should see all your files there!

---

## If You Get "Repository Already Exists" Error

If the remote repository already has files, use:

```bash
git pull origin main --allow-unrelated-histories
git push -u origin main
```

## If You Need to Force Push (⚠️ Use Carefully)

```bash
git push -u origin main --force
```

This will overwrite anything in the GitHub repository.

---

## After Successful Push

Once code is on GitHub, proceed to: **RENDER_DEPLOYMENT.md** for deployment steps!
