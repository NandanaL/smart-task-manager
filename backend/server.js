
const express = require("express");
const { Pool } = require("pg");
const bcrypt = require("bcryptjs");
const jwt = require("jsonwebtoken");
const cookieParser = require("cookie-parser");
const helmet = require("helmet");
const rateLimit = require("express-rate-limit");

const app = express();
const PORT = 3000;

const JWT_SECRET = process.env.JWT_SECRET;

if (!JWT_SECRET || JWT_SECRET.length < 32) {
    throw new Error("JWT_SECRET must contain at least 32 characters");
}

const pool = new Pool({
    host: process.env.DB_HOST || "localhost",
    port: process.env.DB_PORT || 5432,
    database: process.env.DB_NAME || "taskdb",
    user: process.env.DB_USER || "appuser",
    password: process.env.DB_PASSWORD
});

app.use(helmet());
app.use(express.json());
app.use(cookieParser());

const authLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: 10
});

function createToken(user) {
    return jwt.sign(
        { id: user.id, email: user.email },
        JWT_SECRET,
        { expiresIn: "8h" }
    );
}

function setAuthCookie(res, user) {
    res.cookie("taskmanager_token", createToken(user), {
        httpOnly: true,
        secure: process.env.COOKIE_SECURE === "true",
        sameSite: "strict",
        maxAge: 8 * 60 * 60 * 1000
    });
}

function authenticate(req, res, next) {
    const token = req.cookies.taskmanager_token;

    if (!token) {
        return res.status(401).json({ message: "Please login first" });
    }

    try {
        req.user = jwt.verify(token, JWT_SECRET);
        next();
    } catch {
        return res.status(401).json({ message: "Invalid or expired session" });
    }
}

async function initializeDatabase() {
    await pool.query(`
        CREATE TABLE IF NOT EXISTS users (
            id SERIAL PRIMARY KEY,
            name VARCHAR(100) NOT NULL,
            email VARCHAR(255) UNIQUE NOT NULL,
            password VARCHAR(255) NOT NULL,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
        )
    `);

    await pool.query(`
        CREATE TABLE IF NOT EXISTS tasks (
            id SERIAL PRIMARY KEY,
            user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
            title VARCHAR(200) NOT NULL,
            description TEXT,
            priority VARCHAR(20) DEFAULT 'Medium',
            due_date DATE,
            completed BOOLEAN DEFAULT FALSE,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
        )
    `);

    console.log("Database tables are ready");
}

app.get("/api/health", (req, res) => {
    res.json({ status: "Backend is running" });
});

app.post("/api/auth/register", authLimiter, async (req, res) => {
    try {
        const { name, email, password } = req.body;

        if (!name || !email || !password || password.length < 8) {
            return res.status(400).json({
                message: "Enter name, email and a password of at least 8 characters"
            });
        }

        const normalizedEmail = email.trim().toLowerCase();
        const hashedPassword = await bcrypt.hash(password, 12);

        const result = await pool.query(
            `INSERT INTO users (name, email, password)
             VALUES ($1, $2, $3)
             RETURNING id, name, email`,
            [name.trim(), normalizedEmail, hashedPassword]
        );

        const user = result.rows[0];
        setAuthCookie(res, user);

        res.status(201).json({ message: "Registration successful", user });
    } catch (error) {
        if (error.code === "23505") {
            return res.status(409).json({ message: "Email already registered" });
        }
        console.error(error);
        res.status(500).json({ message: "Registration failed" });
    }
});

app.post("/api/auth/login", authLimiter, async (req, res) => {
    try {
        const { email, password } = req.body;

        const result = await pool.query(
            "SELECT * FROM users WHERE email = $1",
            [String(email || "").trim().toLowerCase()]
        );

        if (!result.rows.length ||
            !(await bcrypt.compare(password || "", result.rows[0].password))) {
            return res.status(401).json({ message: "Invalid email or password" });
        }

        const user = result.rows[0];
        setAuthCookie(res, user);

        res.json({
            message: "Login successful",
            user: { id: user.id, name: user.name, email: user.email }
        });
    } catch (error) {
        console.error(error);
        res.status(500).json({ message: "Login failed" });
    }
});

app.get("/api/auth/me", authenticate, async (req, res) => {
    const result = await pool.query(
        "SELECT id, name, email FROM users WHERE id = $1",
        [req.user.id]
    );

    if (!result.rows.length) {
        return res.status(401).json({ message: "User not found" });
    }

    res.json({ user: result.rows[0] });
});

app.post("/api/auth/logout", (req, res) => {
    res.clearCookie("taskmanager_token", {
        httpOnly: true,
        secure: process.env.COOKIE_SECURE === "true",
        sameSite: "strict"
    });

    res.json({ message: "Logged out successfully" });
});

app.get("/api/tasks", authenticate, async (req, res) => {
    try {
        const result = await pool.query(
            "SELECT * FROM tasks WHERE user_id = $1 ORDER BY created_at DESC",
            [req.user.id]
        );

        res.json({ tasks: result.rows });
    } catch (error) {
        console.error(error);
        res.status(500).json({ message: "Could not load tasks" });
    }
});

app.post("/api/tasks", authenticate, async (req, res) => {
    try {
        const { title, description, priority, due_date } = req.body;

        if (!title || !title.trim()) {
            return res.status(400).json({ message: "Task title is required" });
        }

        const result = await pool.query(
            `INSERT INTO tasks
             (user_id, title, description, priority, due_date)
             VALUES ($1, $2, $3, $4, $5)
             RETURNING *`,
            [
                req.user.id,
                title.trim(),
                description || null,
                ["Low", "Medium", "High"].includes(priority) ? priority : "Medium",
                due_date || null
            ]
        );

        res.status(201).json({ task: result.rows[0] });
    } catch (error) {
        console.error(error);
        res.status(500).json({ message: "Could not create task" });
    }
});

app.patch("/api/tasks/:id", authenticate, async (req, res) => {
    try {
        const { title, description, priority, due_date, completed } = req.body;

        const result = await pool.query(
            `UPDATE tasks SET
                title = COALESCE($1, title),
                description = COALESCE($2, description),
                priority = COALESCE($3, priority),
                due_date = COALESCE($4, due_date),
                completed = COALESCE($5, completed)
             WHERE id = $6 AND user_id = $7
             RETURNING *`,
            [
                title ?? null,
                description ?? null,
                priority ?? null,
                due_date ?? null,
                completed ?? null,
                req.params.id,
                req.user.id
            ]
        );

        if (!result.rows.length) {
            return res.status(404).json({ message: "Task not found" });
        }

        res.json({ task: result.rows[0] });
    } catch (error) {
        console.error(error);
        res.status(500).json({ message: "Could not update task" });
    }
});

app.delete("/api/tasks/:id", authenticate, async (req, res) => {
    try {
        const result = await pool.query(
            "DELETE FROM tasks WHERE id = $1 AND user_id = $2 RETURNING id",
            [req.params.id, req.user.id]
        );

        if (!result.rows.length) {
            return res.status(404).json({ message: "Task not found" });
        }

        res.json({ message: "Task deleted successfully" });
    } catch (error) {
        console.error(error);
        res.status(500).json({ message: "Could not delete task" });
    }
});

async function startServer() {
    try {
        await pool.query("SELECT 1");
        console.log("PostgreSQL connected");

        await initializeDatabase();

        app.listen(PORT, "0.0.0.0", () => {
            console.log(`TaskFlow backend running on port ${PORT}`);
        });
    } catch (error) {
        console.error("Startup failed:", error);
        process.exit(1);
    }
}

startServer();

