# Auto: a small workflow automation app

Auto is a small tool in plain JavaScript. You build a workflow from blocks on a canvas, connect the blocks, and run the workflow.
n8n inspired it. It does not use n8n code. It is a learning project and not a replacement for n8n.

- `server/`: Express API with Postgres storage and the run engine.
- `client/`: React app (Vite) with the canvas editor.

## What the app can do

- Sign up and sign in. Each user sees only their own workflows.
- Create, open, save, rename and delete workflows.
- Edit a workflow on a canvas: add blocks, move them, connect them, set the settings of each block, delete blocks.
- Run a workflow and see the output of each block.
- Create and edit block types in a **Blocks** tab.
- Use a **Workflow** block to run another workflow inside a workflow.
- Use a **Loop** block to repeat blocks.

## Requirements

- Node.js 20 or newer (tested with Node 26).
- `pnpm`. Always use `pnpm`, not `npm`.
- A Postgres database.

## Quick start

### 1. Server

```
cd server
pnpm install --ignore-workspace
copy .env.example .env
```

Edit `.env` (see "Environment variables" below). Then:

```
pnpm dev
```

The server listens on port 3000 unless `PORT` is set. On start, it creates the tables and adds the built-in blocks.

### 2. Client

```
cd client
pnpm install --ignore-workspace
pnpm dev
```

Open `http://localhost:5174`. The client sends `/api` requests to `http://localhost:3000`.
To use another API address, set `VITE_API_URL`.

Note: use `--ignore-workspace` because this folder can be inside the n8n monorepo, where `workspace:` dependencies cause install errors.

## Environment variables (`server/.env`)

| Variable | Use |
| --- | --- |
| `DATABASE_URL` | Postgres connection string. |
| `JWT_SECRET` | Secret for the login token. Use a long random value. |
| `JWT_EXPIRES_IN` | Token lifetime, for example `7d`. |
| `PORT` | Server port. Default is 3000. |
| `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `SMTP_FROM` | Mail settings for the Send Email block. |
| `EMAILJS_PUBLIC_KEY`, `EMAILJS_PRIVATE_KEY` | Optional keys for the EmailJS block. |

Never commit `.env`. Pass secrets as environment variables.

The server scripts run Node with `--use-system-ca`. This lets Node trust the certificates of a company proxy. Without it, outgoing requests can fail with "fetch failed".

## Folder structure

```
auto/
  server/
    index.js            Starts Express, the DB setup and the API
    auth/               JWT helpers and the login middleware
    controllers/        Request logic (auth, workflows, blocks, execution)
    routes/             URL routes that call the controllers
    db/                 Postgres pool, schema.sql, init.js (creates tables, seeds blocks)
    engine/             The run engine and the built-in blocks
      index.js          Runs a workflow, sub-workflows and loops
      nodes.js          Code of each built-in block, and custom block code runner
      blocks.js         Reads and seeds the block definitions
      expressions.js    The {{ $json.field }} templates
      nodeDefinitions.json   Definitions of the built-in blocks
  client/
    src/App.jsx         Routes
    src/app/api/        Calls to the server
    src/app/views/      Pages (sign in, workflows, editor, blocks)
    src/app/components/ UI parts (canvas, block editor, forms)
    src/app/stores/     Auth and block type context
    src/main.css        All styles
```

## API

All routes start with `/api`. All routes except `register` and `login` need the login token.

| Route | Use |
| --- | --- |
| `POST /auth/register`, `POST /auth/login`, `GET /auth/me` | Accounts. |
| `GET /workflows`, `POST /workflows`, `GET /workflows/:id`, `PATCH /workflows/:id`, `DELETE /workflows/:id` | Workflow list, create, open, save and delete. |
| `POST /workflows/:id/execute` | Runs the graph that the editor sends. |
| `GET /node-types` | The block definitions for the palette and settings panel. |
| `GET/POST /blocks`, `PUT/DELETE /blocks/:type` | Manage block definitions. |

## Data model (Postgres)

- `users`: email and password hash (bcrypt).
- `workflows`: `name` and `data` (JSON with `nodes` and `edges`), linked to a user.
- `block_definitions`: one row for each block type: label, colour, inputs, outputs, default settings, setting fields, `builtin` flag and custom `code`.

## Blocks

Built-in blocks (added from `nodeDefinitions.json` when the server starts):

| Block | What it does |
| --- | --- |
| Manual Trigger | Starts a workflow with one empty item. |
| Webhook | Starts a workflow with test data (JSON). It does not listen for real web requests yet. |
| HTTP Request | Calls a URL. Method, headers, body and timeout are settings. |
| Code | Runs JavaScript on the items. |
| IF | Sends each item to the `true` or `false` output. |
| Set | Adds fields to every item. |
| Send Email | Sends mail through SMTP. |
| EmailJS | Sends mail through the EmailJS API. |
| Workflow | Runs another workflow. See below. |
| Loop | Repeats blocks. See below. |

Values in settings can use `{{ $json.field }}` to read data from the item.

## How a run works

- A run needs a trigger block (Manual Trigger or Webhook).
- Data moves as a list of items. Each block gets the items from the blocks before it and returns new items.
- Blocks run in order. A block with no input data is skipped.
- A block with many outputs (for example IF) sends items to one output handle.
- A cycle in the graph is an error. Use the Loop block to repeat things.
- Limits: 100 blocks in a workflow, 300 block runs in total for one run, 1 second for custom block code, and 10 seconds by default for an HTTP call.
- The run panel shows the status, the items and the time of each block. Nested blocks (sub-workflow and loop rounds) show below their parent.

## The Blocks tab

Open **Blocks** in the top bar to manage block types. All users share the blocks.

- **Create a block:** set the name, the type id, the colour and the outputs. Add settings (name, label, type, default, help text). Write JavaScript.
  - Type id: a short unique key such as `my_block`. Use lowercase letters, digits and `_`. Do not change it after a workflow uses it.
  - Setting types: `text`, `textarea`, `select` (options separated by commas), `keyvalue` (list of name and value rows) and `workflow` (workflow picker).
  - Code: gets `items` and `params`. Return a list of items, or an object with one list for each output name.
- **Edit a built-in block:** you can add, edit and delete settings. The name and type of the original settings are locked, because the engine code depends on them.
- **Delete a block:** not possible while a workflow uses it.
- The block definition cannot be changed in the workflow editor. Only the values of the settings can.

Custom code runs in Node `vm`. This limits the run time only. It is **not** a security boundary. Do not use the app with users that you do not trust.

## Workflow block (sub-workflow)

- Pick a workflow in the block settings. The block stores a **copy** of that workflow. Editing the copy never changes the original, and later changes to the original do not reach the copy. Pick the workflow again to refresh the copy. This replaces your edits.
- Click the arrow on the block to expand the copy inside the canvas. You can edit it there: change settings, move, connect, delete, and add blocks (drop a block on the dashed frame, or click a block in the palette while a block of the copy is selected). Save stores the copy with the parent workflow.
- Data: the items that go into the block start the copy (through its trigger). The output of the last block that ran in the copy goes out of the block.
- Limits: nesting is at most 3 levels deep. Nested expansion in the editor is not supported. Blocks of different workflows cannot be connected.
- Older blocks that only point to a workflow by id still run the original until you expand them once.

## Loop block

The Loop block has two outputs:

- `loop`: connect the blocks that you want to repeat.
- `done`: connect the blocks that run after the loop.

The blocks on `loop` run once for each round. The output of the last block of a round is the result of the round.

| Mode | Behavior |
| --- | --- |
| `each` | One round for each batch of items (set the batch size). `done` gets all results together. |
| `times` | A fixed number of rounds. Each round gets the output of the round before. `done` gets the last output. |
| `until` | Repeats until a condition is true (same operators as IF, checked on the first output item). Runs at least once. `done` gets the last output. |

- **Maximum rounds** is from 1 to 100 (default 50). The run fails if the loop needs more rounds.
- The blocks on `loop` cannot connect back to the Loop block, and a block cannot be on both the `loop` and `done` paths.

## Limits and known gaps

- The Webhook block uses test data. Real web request triggers and schedules do not exist.
- No credential store. Keys that you type into block settings are saved in the workflow.
- No execution history. A run is not saved.
- All users can edit all custom blocks.
- Custom block code is not sandboxed for security.
- Almost no automated tests.

## How it compares with n8n

n8n has many more integrations, encrypted credentials, real triggers, execution history, queues, roles and security work. Auto is much smaller. It is useful to learn how a workflow tool works and as a base for a small internal tool.

## History of this project

1. Created `server/` (Express, Postgres, JWT login) with `routes`, `controllers`, `auth` and `db` folders.
2. Created `client/` (React, Vite) with sign in, sign up and a workflow list.
3. Added the canvas editor (`@xyflow/react`) with a block palette and a settings panel.
4. Added the run engine, the Run button and the run panel.
5. Added Send Email and EmailJS blocks, and the key/value setting type.
6. Moved block definitions into the database and added the Blocks tab.
7. Added the Workflow block with expand and edit, then changed it to store a copy.
8. Added the Loop block.
9. Moved `server/` and `client/` into this `auto/` folder.
