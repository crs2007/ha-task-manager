#!/usr/bin/env node
'use strict';

const express = require('express');
const fs = require('fs');
const path = require('path');

// ---------------------------------------------------------------------------
// Configuration — override via environment variables
// ---------------------------------------------------------------------------

const PORT = process.env.PORT || 3001;

// TASKS_DIR lets HA_Agent users point the server at their existing
// _bmad/bmm/tasks/ directory without touching this file:
//   TASKS_DIR=E:\GitHub\HA_Agent\_bmad\bmm\tasks node task-server.js
const TASKS_DIR = process.env.TASKS_DIR
  ? path.resolve(process.env.TASKS_DIR)
  : path.join(__dirname, 'tasks');

const TASKS_FILE = path.join(TASKS_DIR, 'tasks.json');
const PUBLIC_DIR = path.join(__dirname, 'public');

// ---------------------------------------------------------------------------
// Valid enum values — used for input validation on POST / PUT
// ---------------------------------------------------------------------------

const VALID = {
  severity: ['low', 'medium', 'high', 'critical'],
  category: ['automation', 'script', 'fix', 'dashboard', 'config'],
  status:   ['open', 'in-progress', 'done', 'planned', 'dismissed', 'ignored', 'archived'],
  agent:    ['unassigned', 'ha-developer', 'ha-reviewer', 'ha-reviver', 'ha-dashboard-designer', 'ha-task-manager'],
  model:    ['unassigned', 'sonnet', 'opus'],
};

// ---------------------------------------------------------------------------
// Utilities
// ---------------------------------------------------------------------------

function log(level, msg) {
  console.log(`[${new Date().toISOString()}] [${level}] ${msg}`);
}

function ensureTasksFile() {
  if (!fs.existsSync(TASKS_DIR)) {
    fs.mkdirSync(TASKS_DIR, { recursive: true });
    log('INFO', `Created tasks directory: ${TASKS_DIR}`);
  }
  if (!fs.existsSync(TASKS_FILE)) {
    fs.writeFileSync(TASKS_FILE, '[]', 'utf8');
    log('INFO', `Created empty tasks file: ${TASKS_FILE}`);
  }
}

function readTasks() {
  return JSON.parse(fs.readFileSync(TASKS_FILE, 'utf8'));
}

function writeTasks(tasks) {
  fs.writeFileSync(TASKS_FILE, JSON.stringify(tasks, null, 2), 'utf8');
}

function nextId(tasks) {
  const nums = tasks.map(t => parseInt(t.id.replace('T', ''), 10)).filter(n => !isNaN(n));
  const max = nums.length ? Math.max(...nums) : 0;
  return 'T' + String(max + 1).padStart(3, '0');
}

// Returns false and writes a 400 response if any enum field in body is invalid.
function validateEnums(body, res) {
  for (const [field, allowed] of Object.entries(VALID)) {
    if (body[field] !== undefined && !allowed.includes(body[field])) {
      res.status(400).json({
        error: `Invalid ${field}: "${body[field]}". Allowed values: ${allowed.join(', ')}`,
      });
      return false;
    }
  }
  return true;
}

// ---------------------------------------------------------------------------
// Express app
// ---------------------------------------------------------------------------

const app = express();
app.use(express.json());

// CORS for local dev / browser UI
app.use((req, res, next) => {
  res.header('Access-Control-Allow-Origin', '*');
  res.header('Access-Control-Allow-Methods', 'GET,POST,PUT,DELETE,OPTIONS');
  res.header('Access-Control-Allow-Headers', 'Content-Type');
  if (req.method === 'OPTIONS') return res.sendStatus(204);
  next();
});

// Request logger
app.use((req, res, next) => {
  const qs = Object.keys(req.query).length ? `?${new URLSearchParams(req.query)}` : '';
  log('REQ', `${req.method} ${req.path}${qs}`);
  next();
});

// Web UI — serves public/index.html and any static assets
app.use(express.static(PUBLIC_DIR));

// ---------------------------------------------------------------------------
// GET /api/tasks/stats — must be registered before /api/tasks/:id
// ---------------------------------------------------------------------------

app.get('/api/tasks/stats', (req, res) => {
  try {
    const tasks = readTasks();
    const inactive = new Set(['done', 'dismissed', 'ignored', 'archived']);

    const byStatus = {}, bySeverity = {}, byAgent = {}, byCategory = {};

    for (const t of tasks) {
      byStatus[t.status]     = (byStatus[t.status]     || 0) + 1;
      bySeverity[t.severity] = (bySeverity[t.severity] || 0) + 1;
      byAgent[t.agent]       = (byAgent[t.agent]       || 0) + 1;
      byCategory[t.category] = (byCategory[t.category] || 0) + 1;
    }

    res.json({
      total:          tasks.length,
      active:         tasks.filter(t => !inactive.has(t.status)).length,
      critical_open:  tasks.filter(t => t.severity === 'critical' && t.status === 'open').length,
      unassigned:     tasks.filter(t => t.agent === 'unassigned' && !inactive.has(t.status)).length,
      by_status:      byStatus,
      by_severity:    bySeverity,
      by_agent:       byAgent,
      by_category:    byCategory,
    });
  } catch (e) {
    log('ERROR', e.message);
    res.status(500).json({ error: e.message });
  }
});

// ---------------------------------------------------------------------------
// GET /api/tasks — list with optional query-param filters
//
// Supported params:
//   ?status=   filter by status enum
//   ?agent=    filter by agent enum
//   ?severity= filter by severity enum
//   ?category= filter by category enum
//   ?q=        full-text search across id, title, description, notes
// ---------------------------------------------------------------------------

app.get('/api/tasks', (req, res) => {
  try {
    let tasks = readTasks();
    const { status, agent, severity, category, q } = req.query;

    if (status)   tasks = tasks.filter(t => t.status === status);
    if (agent)    tasks = tasks.filter(t => t.agent === agent);
    if (severity) tasks = tasks.filter(t => t.severity === severity);
    if (category) tasks = tasks.filter(t => t.category === category);

    if (q) {
      const lq = q.toLowerCase();
      tasks = tasks.filter(t =>
        (t.id          || '').toLowerCase().includes(lq) ||
        (t.title       || '').toLowerCase().includes(lq) ||
        (t.description || '').toLowerCase().includes(lq) ||
        (t.notes       || '').toLowerCase().includes(lq)
      );
    }

    res.json(tasks);
  } catch (e) {
    log('ERROR', e.message);
    res.status(500).json({ error: e.message });
  }
});

// ---------------------------------------------------------------------------
// POST /api/tasks — create task
// ---------------------------------------------------------------------------

app.post('/api/tasks', (req, res) => {
  try {
    if (!req.body.title || typeof req.body.title !== 'string' || !req.body.title.trim()) {
      return res.status(400).json({ error: 'title is required and must be a non-empty string' });
    }
    if (!validateEnums(req.body, res)) return;

    const tasks = readTasks();
    const now = new Date().toISOString();
    const task = {
      id:          nextId(tasks),
      title:       '',
      description: '',
      severity:    'medium',
      category:    'automation',
      source:      '',
      status:      'open',
      agent:       'unassigned',
      model:       'unassigned',
      plan:        '',
      log_count:   0,
      created_at:  now,
      updated_at:  now,
      notes:       '',
      ...req.body,
    };
    task.updated_at = now;
    tasks.push(task);
    writeTasks(tasks);
    log('INFO', `Created task ${task.id}: ${task.title}`);
    res.status(201).json(task);
  } catch (e) {
    log('ERROR', e.message);
    res.status(500).json({ error: e.message });
  }
});

// ---------------------------------------------------------------------------
// PUT /api/tasks/:id — update single task
// ---------------------------------------------------------------------------

app.put('/api/tasks/:id', (req, res) => {
  try {
    if (!validateEnums(req.body, res)) return;

    const tasks = readTasks();
    const idx = tasks.findIndex(t => t.id === req.params.id);
    if (idx === -1) return res.status(404).json({ error: `Task ${req.params.id} not found` });

    tasks[idx] = {
      ...tasks[idx],
      ...req.body,
      id:         tasks[idx].id,
      created_at: tasks[idx].created_at,
      updated_at: new Date().toISOString(),
    };
    writeTasks(tasks);
    log('INFO', `Updated task ${tasks[idx].id}`);
    res.json(tasks[idx]);
  } catch (e) {
    log('ERROR', e.message);
    res.status(500).json({ error: e.message });
  }
});

// ---------------------------------------------------------------------------
// DELETE /api/tasks/:id — delete task
// ---------------------------------------------------------------------------

app.delete('/api/tasks/:id', (req, res) => {
  try {
    const tasks = readTasks();
    const idx = tasks.findIndex(t => t.id === req.params.id);
    if (idx === -1) return res.status(404).json({ error: `Task ${req.params.id} not found` });

    const [removed] = tasks.splice(idx, 1);
    writeTasks(tasks);
    log('INFO', `Deleted task ${removed.id}: ${removed.title}`);
    res.sendStatus(204);
  } catch (e) {
    log('ERROR', e.message);
    res.status(500).json({ error: e.message });
  }
});

// ---------------------------------------------------------------------------
// PUT /api/tasks — bulk replace (used by auto-triage and import)
// ---------------------------------------------------------------------------

app.put('/api/tasks', (req, res) => {
  try {
    if (!Array.isArray(req.body)) {
      return res.status(400).json({ error: 'Expected array of tasks' });
    }
    writeTasks(req.body);
    log('INFO', `Bulk replaced tasks (${req.body.length} tasks)`);
    res.json(req.body);
  } catch (e) {
    log('ERROR', e.message);
    res.status(500).json({ error: e.message });
  }
});

// ---------------------------------------------------------------------------
// Startup and graceful shutdown
// ---------------------------------------------------------------------------

ensureTasksFile();

const server = app.listen(PORT, () => {
  log('INFO', `HA Task Manager running at http://localhost:${PORT}`);
  log('INFO', `Tasks file: ${TASKS_FILE}`);
  log('INFO', `Web UI:     http://localhost:${PORT}/`);
});

function shutdown(signal) {
  log('INFO', `Received ${signal}. Shutting down…`);
  server.close(() => {
    log('INFO', 'Server closed. Bye.');
    process.exit(0);
  });
  setTimeout(() => {
    log('WARN', 'Forced exit after 5s timeout.');
    process.exit(1);
  }, 5000);
}

process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT',  () => shutdown('SIGINT'));
