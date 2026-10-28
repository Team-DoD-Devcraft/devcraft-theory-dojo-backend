# DevCraft: Theory Dojo Microservice Backend (Module 01)

<div align="center">

![Node.js](https://img.shields.io/badge/Node.js-20.x-339933?style=for-the-badge&logo=nodedotjs&logoColor=white)
![Express](https://img.shields.io/badge/Express-4.x-000000?style=for-the-badge&logo=express&logoColor=white)
![MongoDB](https://img.shields.io/badge/MongoDB-Atlas-47A248?style=for-the-badge&logo=mongodb&logoColor=white)
![Mongoose](https://img.shields.io/badge/Mongoose-8.x-880000?style=for-the-badge&logo=mongoose&logoColor=white)

**Independent REST API microservice powering the Theory Dojo module for the DevCraft Guided Developer Learning Platform.**

Developed by **Kaushalya Wijesiri** (Module 01 Lead)  
Faculty of Information Technology · University of Moratuwa

</div>

---

## 📌 Architectural Overview

This service is part of DevCraft's polyrepo microservice architecture. It isolates all backend responsibilities for **Theory Dojo** (Interactive bite-sized lessons, syntax theory, AST-validated code puzzle evaluations, and learner XP telemetry) while sharing the central team database on MongoDB Atlas.

```
       ┌──────────────────────────────┐
       │   DevCraft Shared Frontend   │
       │   (React + Vite + TS SPA)    │
       └──────────────┬───────────────┘
                      │ HTTP REST (Port 5001)
                      ▼
       ┌──────────────────────────────┐
       │  Theory Dojo Express Server  │
       │   (Controllers & Routes)     │
       └──────────────┬───────────────┘
                      │ Mongoose Models
                      ▼
       ┌──────────────────────────────┐
       │   Shared MongoDB Atlas DB    │
       │  • lessons     • puzzles     │
       │  • courses     • progress    │
       └──────────────────────────────┘
```

---

## 🚀 API Endpoints

### 1. Health Check
* `GET /api/health` — Verifies service status and heartbeat.

### 2. Courses
* `GET /api/courses` — List all available curricula.
* `GET /api/courses/:courseId` — Get curriculum details.

### 3. Lessons
* `GET /api/lessons?courseId=react-fundamentals` — List all lessons in sequence.
* `GET /api/lessons/:lessonId` — Get lesson content, code snippets, notes & resources.

### 4. Code Puzzles
* `GET /api/puzzles?courseId=react-fundamentals` — Fetch puzzle challenges.
* `GET /api/puzzles/:puzzleId` — Fetch single puzzle challenge.
* `POST /api/puzzles/:puzzleId/verify` — Verify user's code answer and award XP.
  ```json
  // Request Body
  {
    "answer": "props",
    "userEmail": "kaushalya@devcraft.io"
  }
  ```

### 5. Learner Progress & Telemetry
* `GET /api/progress?userEmail=kaushalya@devcraft.io` — Fetch user XP, completed lessons, streaks.
* `POST /api/progress/complete-lesson` — Mark lesson completed and record progress.

---

## 🛠️ Local Development & Setup

### 1. Install Dependencies
```bash
npm install
```

### 2. Configure Environment (.env)
Create a `.env` file from `.env.example`:
```env
PORT=5001
MONGO_URI=mongodb://127.0.0.1:27017/devcraft_db
CLIENT_URL=http://localhost:5173
```

### 3. Seed Initial Database Data
```bash
npm run seed
```

### 4. Run Development Server
```bash
npm run dev
```
Service will be live at `http://localhost:5001`.

---

## 📝 License
Licensed under the MIT License. Built for University of Moratuwa L1S2 Software Engineering Project.
