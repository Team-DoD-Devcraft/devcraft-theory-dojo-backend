# DevCraft - Theory Dojo Backend

Backend API service for the **Theory Dojo** module in DevCraft. It handles interactive coding lessons, code puzzle submissions, and learner progress tracking.

---

## Tech Stack

- **Runtime:** Node.js
- **Framework:** Express.js
- **Database:** MongoDB (via Mongoose)
- **Testing:** Jest & Supertest
- **Containerization:** Docker & Docker Compose

---

## Features

- **Lessons & Content:** Fetch course lessons, theory notes, code snippets, and video timeline markers.
- **Code Puzzles:** Validate puzzle submissions and calculate XP rewards.
- **Progress Tracking:** Keep track of completed lessons, streak days, and total XP.
- **Security:** Helmet for HTTP security headers and rate-limiting to prevent API abuse.

---

## Getting Started

### 1. Prerequisites
- Node.js (v18 or v20+)
- MongoDB Atlas connection string (or local MongoDB)

### 2. Installation
Clone the repository and install dependencies:
```bash
npm install
```

### 3. Environment Setup
Create a `.env` file in the root directory (you can copy `.env.example`):
```env
PORT=5001
MONGO_URI=your_mongodb_connection_string
CLIENT_URL=http://localhost:5173
```

### 4. Seed Database
To populate the database with initial lessons and code puzzles:
```bash
npm run seed
```

### 5. Run Server
Start the development server with auto-reload:
```bash
npm run dev
```
The API will run at `http://localhost:5001`.

---

## Running with Docker

To build and run the service inside a Docker container:
```bash
docker compose up --build
```

---

## Running Tests

Run the automated API tests:
```bash
npm test
```

---

## API Endpoints

| Method | Endpoint | Description |
| :--- | :--- | :--- |
| `GET` | `/api/health` | Check service health |
| `GET` | `/api/courses` | Get all courses |
| `GET` | `/api/lessons` | List lessons (`?courseId=react-fundamentals`) |
| `GET` | `/api/lessons/:id` | Get lesson details by ID |
| `GET` | `/api/puzzles` | List puzzles (`?courseId=react-fundamentals`) |
| `POST` | `/api/puzzles/:id/verify` | Submit and verify puzzle answer |
| `GET` | `/api/progress` | Get user progress (`?userEmail=...`) |
| `POST` | `/api/progress/complete-lesson` | Mark lesson as completed |

---

## Author
Kaushalya Wijesiri  
DevCraft - University of Moratuwa
