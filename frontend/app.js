
const API_URL = "/api";

const authSection = document.getElementById("auth-section");
const dashboard = document.getElementById("dashboard");
const authMessage = document.getElementById("auth-message");

let tasks = [];

async function apiRequest(endpoint, options = {}) {
    const response = await fetch(`${API_URL}${endpoint}`, {
        ...options,
        credentials: "same-origin",
        headers: {
            "Content-Type": "application/json",
            ...options.headers
        }
    });

    const data = await response.json();

    if (!response.ok) {
        throw new Error(data.message || "Something went wrong");
    }

    return data;
}

function showDashboard(user) {
    authSection.hidden = true;
    dashboard.hidden = false;
    document.getElementById("welcome-message").textContent =
        `Welcome, ${user.name}!`;
    loadTasks();
}

function showLogin() {
    authSection.hidden = false;
    dashboard.hidden = true;
}

document.getElementById("register-form").addEventListener("submit", async (e) => {
    e.preventDefault();

    try {
        const data = await apiRequest("/auth/register", {
            method: "POST",
            body: JSON.stringify({
                name: document.getElementById("register-name").value,
                email: document.getElementById("register-email").value,
                password: document.getElementById("register-password").value
            })
        });

        authMessage.textContent = "Registration successful!";
        showDashboard(data.user);
    } catch (error) {
        authMessage.textContent = error.message;
    }
});

document.getElementById("login-form").addEventListener("submit", async (e) => {
    e.preventDefault();

    try {
        const data = await apiRequest("/auth/login", {
            method: "POST",
            body: JSON.stringify({
                email: document.getElementById("login-email").value,
                password: document.getElementById("login-password").value
            })
        });

        authMessage.textContent = "";
        showDashboard(data.user);
    } catch (error) {
        authMessage.textContent = error.message;
    }
});

document.getElementById("logout-btn").addEventListener("click", async () => {
    try {
        await apiRequest("/auth/logout", { method: "POST" });
    } finally {
        showLogin();
    }
});

async function loadTasks() {
    try {
        const data = await apiRequest("/tasks");
        tasks = data.tasks;
        renderTasks();
    } catch (error) {
        alert(error.message);
    }
}

function renderTasks() {
    const taskList = document.getElementById("task-list");
    taskList.innerHTML = "";

    tasks.forEach(task => {
        const item = document.createElement("div");
        item.className = "task-item";

        const title = document.createElement("h4");
        title.textContent = task.title;

        const description = document.createElement("p");
        description.textContent = task.description || "";

        const priority = document.createElement("p");
        priority.textContent = `Priority: ${task.priority}`;

        const status = document.createElement("p");
        status.textContent = task.completed ? "Completed" : "Pending";

        const completeButton = document.createElement("button");
        completeButton.textContent = task.completed ? "Undo" : "Complete";
        completeButton.addEventListener("click", () => toggleTask(task));

        const deleteButton = document.createElement("button");
        deleteButton.textContent = "Delete";
        deleteButton.addEventListener("click", () => deleteTask(task.id));

        item.append(title, description, priority, status,
                    completeButton, deleteButton);
        taskList.appendChild(item);
    });

    document.getElementById("total-count").textContent = tasks.length;
    document.getElementById("completed-count").textContent =
        tasks.filter(task => task.completed).length;
    document.getElementById("pending-count").textContent =
        tasks.filter(task => !task.completed).length;
}

document.getElementById("task-form").addEventListener("submit", async (e) => {
    e.preventDefault();

    try {
        await apiRequest("/tasks", {
            method: "POST",
            body: JSON.stringify({
                title: document.getElementById("task-title").value,
                description: document.getElementById("task-description").value,
                priority: document.getElementById("task-priority").value,
                due_date: document.getElementById("task-date").value || null
            })
        });

        e.target.reset();
        await loadTasks();
    } catch (error) {
        alert(error.message);
    }
});

async function toggleTask(task) {
    try {
        await apiRequest(`/tasks/${task.id}`, {
            method: "PATCH",
            body: JSON.stringify({ completed: !task.completed })
        });
        await loadTasks();
    } catch (error) {
        alert(error.message);
    }
}

async function deleteTask(id) {
    if (!confirm("Delete this task?")) return;

    try {
        await apiRequest(`/tasks/${id}`, { method: "DELETE" });
        await loadTasks();
    } catch (error) {
        alert(error.message);
    }
}

async function restoreSession() {
    try {
        const data = await apiRequest("/auth/me");
        showDashboard(data.user);
    } catch {
        showLogin();
    }
}

restoreSession();

