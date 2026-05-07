# ha-task-manager

A lightweight task queue manager for BMAD multi-agent Home Assistant systems.

Provides:
- **REST API server** — Express.js task board with filtering, stats, validation, and graceful shutdown
- **Web UI** — Dark-themed task board accessible in any browser
- **Claude Code skill** — `ha-task-manager` agent ("Tix") for managing the queue via Claude

---

## Quick Start

```bash
git clone https://github.com/crs2007/ha-task-manager.git
cd ha-task-manager
npm install
npm start
```

Server starts at **http://localhost:3001**

- Web UI: `http://localhost:3001/`
- API:    `http://localhost:3001/api/tasks`
- Stats:  `http://localhost:3001/api/tasks/stats`

---

## Environment Variables

| Variable | Default | Description |
|----------|---------|-------------|
| `PORT` | `3001` | HTTP port to listen on |
| `TASKS_DIR` | `./tasks` | Directory for `tasks.json` storage |

**HA_Agent integration example** — point the server at your existing task store:

```bash
# Windows PowerShell
$env:TASKS_DIR = "E:\GitHub\HA_Agent\_bmad\bmm\tasks"
npm start

# bash / WSL
TASKS_DIR="E:/GitHub/HA_Agent/_bmad/bmm/tasks" npm start
```

---

## API Reference

| Method | Path | Description |
|--------|------|-------------|
| `GET` | `/api/tasks` | List tasks. Supports `?status=`, `?agent=`, `?severity=`, `?category=`, `?q=` |
| `GET` | `/api/tasks/stats` | Summary counts by status, severity, agent, category |
| `POST` | `/api/tasks` | Create task. `title` required. |
| `PUT` | `/api/tasks/:id` | Update a single task |
| `DELETE` | `/api/tasks/:id` | Delete a task |
| `PUT` | `/api/tasks` | Bulk replace entire task array |

### Task Schema

```json
{
  "id":          "T001",
  "title":       "string (required)",
  "description": "string",
  "severity":    "low | medium | high | critical",
  "category":    "automation | script | fix | dashboard | config",
  "status":      "open | in-progress | done | planned | dismissed | ignored | archived",
  "agent":       "unassigned | ha-developer | ha-reviewer | ha-reviver | ha-dashboard-designer | ha-task-manager",
  "model":       "unassigned | sonnet | opus",
  "source":      "string",
  "plan":        "string",
  "log_count":   0,
  "notes":       "string",
  "created_at":  "ISO 8601",
  "updated_at":  "ISO 8601"
}
```

---

## Claude Code Skill Integration

The `skill/` directory contains a drop-in BMAD agent skill for Claude Code.

### Installation into HA_Agent

```powershell
# 1. Copy agent definition
Copy-Item "skill\agent.md" `
  "E:\GitHub\HA_Agent\_bmad\bmm\agents\ha-task-manager.md"

# 2. Copy knowledge file
Copy-Item "skill\knowledge.md" `
  "E:\GitHub\HA_Agent\_bmad\bmm\knowledge\task-management.md"

# 3. Create skill directory and copy SKILL.md
New-Item -ItemType Directory -Path "E:\GitHub\HA_Agent\.claude\skills\ha-task-manager" -Force
Copy-Item "skill\SKILL.md" `
  "E:\GitHub\HA_Agent\.claude\skills\ha-task-manager\SKILL.md"
```

### Register in config.yaml

Add to the `custom_agents` list in `_bmad/bmm/config.yaml`:

```yaml
  - name: ha-task-manager
    displayName: Tix
    title: BMAD Pipeline Task Manager
    model: sonnet
    file: "{project-root}/_bmad/bmm/agents/ha-task-manager.md"
```

### Invoke the skill

In Claude Code with the HA_Agent project open:

```
/ha-task-manager
```

Tix will:
1. Load config and knowledge
2. Ping the task server (offer to start it if offline)
3. Check pipeline health (warn on critical tasks or unassigned backlog)
4. Show the menu and wait for your input

---

## Tix — Menu Reference

| Cmd | Name | What it does |
|-----|------|-------------|
| `LT` | List Tasks | Display tasks with optional filter |
| `NT` | New Task | Create a task interactively |
| `UT` | Update Task | Edit status, agent, notes, etc. by ID |
| `AT` | Auto-Triage | Route all unassigned tasks using routing rules |
| `PR` | Pipeline Report | Full stats, health %, critical open list |
| `FT` | Find Tasks | Keyword search |
| `CL` | Cleanup | Archive done/dismissed tasks older than 7 days |
| `SS` | Server Status | Ping server, show stats, offer restart |
| `DA` | Dismiss Agent | Exit Tix |

---

## Triage Routing Rules

| Category | Primary Agent | Escalation Agent | Escalation Condition |
|----------|--------------|-----------------|----------------------|
| automation | ha-developer | ha-reviewer | critical |
| script | ha-developer | ha-reviewer | high or critical |
| fix | ha-developer | ha-reviewer | high or critical |
| dashboard | ha-dashboard-designer | ha-developer | config errors |
| config | ha-developer | ha-reviewer | critical |

Model assignment: `critical/high` → `opus` · `medium/low` → `sonnet`

---

## License

MIT — see [LICENSE](LICENSE)
